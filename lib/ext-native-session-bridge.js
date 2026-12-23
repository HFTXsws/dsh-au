import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  hasPrivateExtensionStream,
  invokePrivateExtensionAction,
  invokePrivateExtensionStream,
  loadPrivateExtensionDescriptors,
} from './private-extensions.js';

export const BRIDGED_EXT_SESSION_PREFIX = '0000e870-';
export const BRIDGED_EXT_LLM_PROVIDER = 'dsh-au-ext-bridge';
const SESSION_FORMAT_VERSION = 4;

// dshSessionId -> { extId, itemId, title, cwd, modelSpec }
const bridgedSessionMap = new Map();
// `${ownerFilePath}::${extId}::${itemId}` -> { dshSessionId, generation, snapshotHash, updatedAt }
const bridgedItemState = new Map();
// `${extId}::${itemId}` -> { dshSessionId, token }：正在通过 streamToExtension 活跃输出中的会话
const activeExtStreams = new Map();
// extId -> { models, defaultModelId }：扩展声明的模型清单缓存（由已安装的转接层刷新）
const extModelCatalogCache = new Map();
const EXT_MODEL_REFRESH_MS = 60_000;
const WELCOME_MESSAGE_SUFFIX = ':welcome';
const PENDING_REPLY_TEXT = '（等待回复中…）';

/** 测试辅助：清空桥接层内存态（模拟 DSH 进程重启，保留磁盘账本）。 */
export function resetBridgedSessionMemoryState() {
  bridgedSessionMap.clear();
  bridgedItemState.clear();
  activeExtStreams.clear();
}

/** 空会话开场白：扩展在 listModels 里给了就用扩展的，否则用通用文案。 */
function resolveWelcomeText(extId, pathOpts = {}) {
  const custom = extModelCatalogCache.get(String(extId || ''))?.welcomeText;
  if (custom) return custom;
  let title = String(extId || '');
  try {
    title = loadPrivateExtensionDescriptors(pathOpts).find((item) => item.id === extId)?.title || title;
  } catch {}
  return `已连接「${title}」，直接在下方输入开始对话。`;
}
// 当前已安装转接层的刷新函数；新建会话时若缓存为空先刷新一次，确保初始模型选择正确
let activeExtModelRefresh = null;

/** 扩展声明了模型清单时，返回新会话应使用的初始选择；否则返回 null。 */
export function defaultExtModelSelection(extId) {
  const entry = extModelCatalogCache.get(String(extId || ''));
  if (!entry || entry.models.length === 0) return null;
  const model = entry.models.find((m) => m.id === entry.defaultModelId) || entry.models[0];
  return {
    provider: toExtModelProviderId(extId),
    model: model.id,
    ...(model.reasoning?.defaultEffort ? { reasoningEffort: model.reasoning.defaultEffort } : {}),
  };
}

/** 声明了模型清单的扩展各自独立的提供方路由前缀：`dsh-au-ext:<extId>`。 */
export const EXT_MODEL_PROVIDER_PREFIX = 'dsh-au-ext:';
const MAX_OWNER_ENTRIES = 1000;

export function toExtModelProviderId(extId) {
  return `${EXT_MODEL_PROVIDER_PREFIX}${String(extId || '').trim()}`;
}

/** 从扩展提供方路由取回扩展 ID；不是扩展提供方时返回空串。 */
export function extIdFromModelProvider(provider) {
  const raw = String(provider || '');
  return raw.startsWith(EXT_MODEL_PROVIDER_PREFIX) ? raw.slice(EXT_MODEL_PROVIDER_PREFIX.length).trim() : '';
}

export function resolveBridgedOwnerFilePath() {
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-au.bridged-sessions.json');
}

/**
 * 转接会话持久化账本：
 * - owners[dshSessionId] = { extId, itemId }
 * - items[`${extId}::${itemId}`] = { dshSessionId, generation, snapshotHash, updatedAt }
 * 内存表在 DSH 重启后会丢失，这里同步落盘一份，重启后按账本恢复最新代次与内容哈希。
 */
function readBridgedLedger(filePath) {
  try {
    if (!existsSync(filePath)) return { owners: {}, items: {} };
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const owners = raw && typeof raw.owners === 'object' && !Array.isArray(raw.owners) ? { ...raw.owners } : {};
    const items = raw && typeof raw.items === 'object' && !Array.isArray(raw.items) ? { ...raw.items } : {};
    return { owners, items };
  } catch {
    return { owners: {}, items: {} };
  }
}

function writeBridgedLedger(filePath, ledger) {
  const owners = ledger?.owners && typeof ledger.owners === 'object' ? { ...ledger.owners } : {};
  const items = ledger?.items && typeof ledger.items === 'object' ? { ...ledger.items } : {};
  const ownerIds = Object.keys(owners);
  for (const old of ownerIds.slice(0, Math.max(0, ownerIds.length - MAX_OWNER_ENTRIES))) {
    delete owners[old];
  }
  const itemKeys = Object.keys(items);
  for (const old of itemKeys.slice(0, Math.max(0, itemKeys.length - MAX_OWNER_ENTRIES))) {
    delete items[old];
  }
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 2, owners, items }), 'utf8');
    renameSync(tmp, filePath);
  } catch {
    // 写盘失败只影响重启后的找回，本次进程内仍可用内存表
  }
}

function readSavedItemState(itemKey, filePath = resolveBridgedOwnerFilePath()) {
  const memKey = `${filePath}::${itemKey}`;
  const mem = bridgedItemState.get(memKey);
  if (mem?.dshSessionId) return mem;
  const saved = readBridgedLedger(filePath).items[itemKey];
  if (saved && typeof saved === 'object' && saved.dshSessionId) {
    const normalized = {
      dshSessionId: String(saved.dshSessionId),
      generation: Number.isFinite(Number(saved.generation)) ? Number(saved.generation) : 0,
      snapshotHash: typeof saved.snapshotHash === 'string' ? saved.snapshotHash : '',
      updatedAt: Number(saved.updatedAt || 0),
    };
    bridgedItemState.set(memKey, normalized);
    return normalized;
  }
  return null;
}

function writeSavedItemState(itemKey, record, filePath = resolveBridgedOwnerFilePath(), { purgeForItem = null, keepPrevId = '' } = {}) {
  const memKey = `${filePath}::${itemKey}`;
  const normalized = {
    dshSessionId: String(record.dshSessionId || ''),
    generation: Number.isFinite(Number(record.generation)) ? Number(record.generation) : 0,
    snapshotHash: typeof record.snapshotHash === 'string' ? record.snapshotHash : '',
    updatedAt: Number(record.updatedAt || Date.now()),
  };
  bridgedItemState.set(memKey, normalized);

  const ledger = readBridgedLedger(filePath);
  ledger.items[itemKey] = normalized;

  const purgedOwnerIds = [];
  if (purgeForItem?.extId && purgeForItem?.itemId && purgeForItem?.keepSessionId) {
    const { extId, itemId, keepSessionId } = purgeForItem;
    delete ledger.owners[keepSessionId];
    ledger.owners[keepSessionId] = { extId: String(extId), itemId: String(itemId) };
    const sameItemOldIds = Object.keys(ledger.owners).filter((id) => (
      id !== keepSessionId
      && ledger.owners[id]?.extId === extId
      && ledger.owners[id]?.itemId === itemId
    ));
    // 最多只保留最新 1 个旧代次以防竞态，其余更早代次从 owners 清理
    const retainedOldId = keepPrevId && sameItemOldIds.includes(keepPrevId)
      ? keepPrevId
      : (sameItemOldIds.length > 0 ? sameItemOldIds[sameItemOldIds.length - 1] : '');
    for (const oldId of sameItemOldIds) {
      if (oldId === retainedOldId) continue;
      delete ledger.owners[oldId];
      bridgedSessionMap.delete(oldId);
      purgedOwnerIds.push(oldId);
    }
  }

  writeBridgedLedger(filePath, ledger);
  return { purgedOwnerIds };
}

export function rememberBridgedOwner(dshSessionId, { extId, itemId }, filePath = resolveBridgedOwnerFilePath()) {
  const id = String(dshSessionId || '').trim();
  if (!id || !extId || !itemId) return;
  const ledger = readBridgedLedger(filePath);
  const prev = ledger.owners[id];
  if (prev && prev.extId === extId && prev.itemId === itemId) return;
  delete ledger.owners[id];
  ledger.owners[id] = { extId: String(extId), itemId: String(itemId) };
  writeBridgedLedger(filePath, ledger);
}

/** 先查内存表，再查落盘文件；找不到返回 null。 */
export function lookupBridgedOwner(dshSessionId, filePath = resolveBridgedOwnerFilePath()) {
  const id = String(dshSessionId || '').trim();
  if (!id) return null;
  const live = bridgedSessionMap.get(id);
  if (live?.extId && live?.itemId) return { extId: live.extId, itemId: live.itemId };
  const saved = readBridgedLedger(filePath).owners[id];
  return saved?.extId && saved?.itemId ? { extId: saved.extId, itemId: saved.itemId } : null;
}

/** 判断会话 ID 是否为外部扩展转接生成的 DSH 原生会话（用于在本机默认工作区列表中隐藏）。 */
export function isBridgedExtSessionId(sessionId) {
  return typeof sessionId === 'string' && sessionId.toLowerCase().startsWith(BRIDGED_EXT_SESSION_PREFIX);
}

/** 根据扩展 ID、条目 ID 与代次生成确定性的合法 v4 UUID（固定以 0000e870- 开头）。 */
export function toBridgedDshSessionId(extId, itemId, generation = 0) {
  const hash = createHash('sha256')
    .update(`${extId}::${itemId}::${generation}`)
    .digest('hex');
  return `0000e870-${hash.slice(0, 4)}-4${hash.slice(4, 7)}-8${hash.slice(7, 10)}-${hash.slice(10, 22)}`;
}

/** 将扩展返回的混合历史条目归一为成对的 (user, assistant) 对话回合。 */
export function groupEntriesIntoTurns(entries = [], extId = '') {
  const turns = [];
  let pendingUser = null;

  const isRenderableImageUrl = (raw) => /^(https?:\/\/|data:image\/)/i.test(String(raw || '').trim());

  const formatEntryMarkdown = (entry) => {
    if (!entry || typeof entry !== 'object') return '';
    if (entry.type === 'attachment') {
      const title = `### 📄 ${entry.fileName || '附件'}`;
      const src = entry.sourcePath || entry.url || '';
      const body = entry.previewContent ? `\n\n\`\`\`markdown\n${entry.previewContent}\n\`\`\`` : '';
      return `${title}${src ? `\n> 路径: \`${src}\`` : ''}${body}`;
    }
    const parts = [];
    if (entry.role === 'peer' && entry.fromAgentName) {
      parts.push(`**[来自 ${entry.fromAgentName}]**`);
    }
    if (typeof entry.content === 'string' && entry.content.trim()) {
      parts.push(entry.content.trim());
    }
    if (Array.isArray(entry.images) && entry.images.length > 0) {
      for (const rawImg of entry.images) {
        const img = typeof rawImg === 'string' ? { url: rawImg } : rawImg;
        const resolved = typeof img?.resolvedUrl === 'string' ? img.resolvedUrl.trim() : '';
        const rawUrl = typeof img?.url === 'string' ? img.url.trim() : '';
        const url = isRenderableImageUrl(resolved)
          ? resolved
          : (isRenderableImageUrl(rawUrl) ? rawUrl : '');
        const alt = (typeof img?.alt === 'string' && img.alt.trim()) ? img.alt.trim() : '图片';
        parts.push(url ? `![${alt}](${url})` : `*[图片: ${alt}]*`);
      }
    }
    return parts.join('\n\n').trim();
  };

  const formatCommentaryBlockquote = (parts) => {
    const items = parts.map((p) => String(p || '').trim()).filter(Boolean);
    if (items.length === 0) return '';
    return items
      .map((item) => item.split(/\r?\n/).map((line) => (line ? `> ${line}` : '>')).join('\n'))
      .join('\n>\n');
  };

  const isInProgressFinishReason = (reason) => {
    const r = String(reason || '').trim().toLowerCase();
    return r === 'tool_calls' || r === 'tool-calls' || r === 'in_progress' || r === 'incomplete';
  };

  const finalizeAssistantSide = (pending, { isFinalTurn = false } = {}) => {
    const hasCommentary = pending.commentaryParts.length > 0;
    const hasFinal = pending.finalParts.length > 0;
    if (!hasCommentary && !hasFinal) {
      if (isFinalTurn) {
        return { pending: true, inProgress: true, assistantText: PENDING_REPLY_TEXT };
      }
      return { pending: false, inProgress: false, assistantText: '（此提问无记录回复）' };
    }
    if (hasCommentary && hasFinal) {
      const quote = formatCommentaryBlockquote(pending.commentaryParts);
      const body = pending.finalParts.join('\n\n');
      const inProgress = isFinalTurn && (pending.lastIsCommentary || isInProgressFinishReason(pending.lastFinishReason));
      return {
        pending: false,
        inProgress,
        assistantText: `${quote}\n\n${body}`,
      };
    }
    if (hasCommentary) {
      if (isFinalTurn) {
        const latestCommentary = pending.commentaryParts[pending.commentaryParts.length - 1];
        return {
          pending: false,
          inProgress: true,
          assistantText: formatCommentaryBlockquote([latestCommentary]),
        };
      }
      return {
        pending: false,
        inProgress: false,
        assistantText: formatCommentaryBlockquote(pending.commentaryParts),
      };
    }
    const inProgress = isFinalTurn && isInProgressFinishReason(pending.lastFinishReason);
    return {
      pending: false,
      inProgress,
      assistantText: pending.finalParts.join('\n\n'),
    };
  };

  for (const raw of Array.isArray(entries) ? entries : []) {
    const text = formatEntryMarkdown(raw);
    if (!text) continue;
    const ts = Number(raw.timestampMs) > 0 ? Number(raw.timestampMs) : Date.now();
    const isUser = raw.role === 'user';

    if (isUser) {
      if (pendingUser) {
        const finalized = finalizeAssistantSide(pendingUser, { isFinalTurn: false });
        turns.push({
          userText: pendingUser.text,
          userTime: pendingUser.ts,
          assistantText: finalized.assistantText,
          assistantTime: pendingUser.assistantTime || (pendingUser.ts + 1),
          inProgress: finalized.inProgress,
          model: pendingUser.model || extId,
        });
      }
      pendingUser = {
        text,
        ts,
        commentaryParts: [],
        finalParts: [],
        lastIsCommentary: false,
        lastFinishReason: '',
        assistantTime: ts,
        model: extId,
      };
    } else {
      if (!pendingUser) {
        pendingUser = {
          text: '（历史记录上下文）',
          ts: Math.max(1, ts - 1),
          commentaryParts: [],
          finalParts: [],
          lastIsCommentary: false,
          lastFinishReason: '',
          assistantTime: ts,
          model: raw.model || extId,
        };
      }
      if (raw.isCommentary === true) {
        pendingUser.commentaryParts.push(text);
        pendingUser.lastIsCommentary = true;
      } else {
        pendingUser.finalParts.push(text);
        pendingUser.lastIsCommentary = false;
      }
      pendingUser.lastFinishReason = raw.finishReason || '';
      pendingUser.assistantTime = Math.max(pendingUser.assistantTime || pendingUser.ts, ts);
      if (raw.model) pendingUser.model = raw.model;
    }
  }

  if (pendingUser) {
    const finalized = finalizeAssistantSide(pendingUser, { isFinalTurn: true });
    turns.push({
      userText: pendingUser.text,
      userTime: pendingUser.ts,
      ...(finalized.pending ? { pending: true } : {}),
      inProgress: finalized.inProgress,
      assistantText: finalized.assistantText,
      assistantTime: Math.max(pendingUser.ts + 1, pendingUser.assistantTime || 0),
      model: pendingUser.model || extId,
    });
  }
  return turns;
}

/** 对规范化后的对话回合计算确定性 SHA-256 哈希（不纳入易变的 title，避免焦点同步漏传标题触发假重建）。 */
export function computeBridgedSnapshotHash({ turns = [] } = {}) {
  const payload = {
    v: SESSION_FORMAT_VERSION,
    turns: (Array.isArray(turns) ? turns : []).map((t) => ({
      userText: String(t?.userText || ''),
      assistantText: String(t?.assistantText || ''),
      inProgress: Boolean(t?.inProgress),
    })),
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** 校验并规范化扩展模型选择，确保 provider 归属目标扩展且包含合法 model。 */
function normalizeExtModelSelection(extId, selection) {
  if (!selection || typeof selection !== 'object') return null;
  const expectedProvider = toExtModelProviderId(extId);
  const provider = String(selection.provider || '').trim();
  const model = String(selection.model || '').trim();
  if (!provider || !model || provider !== expectedProvider) return null;
  const reasoningEffort = String(selection.reasoningEffort || '').trim();
  return {
    provider,
    model,
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };
}

/** 从 DSH 持久化事件流里提取文本块拼接为纯文本。 */
function extractEventContentText(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join('\n\n').trim();
}

/**
 * 读取本地已有转接会话的真实聊天回合与最后一次模型选择：
 * 1) 用于在流式结束后（snapshotHash 置空）核对本地事件流是否已与远端一致，一致则就地补记指纹免重建；
 * 2) 用于确需重建新代次快照时保留用户在该会话中已选好的模型与思考强度。
 */
async function readLocalBridgedSessionSnapshot(ctx, dshSessionId, extId) {
  const persistence = ctx?.get?.('sessionPersistence') || ctx?.sessionPersistence;
  if (!dshSessionId || !persistence || typeof persistence.open !== 'function') return null;
  let handle = null;
  try {
    handle = await persistence.open(dshSessionId, 'read');
    if (!handle || typeof handle.read !== 'function') return null;
    const existing = await handle.read();
    const events = Array.isArray(existing?.events) ? existing.events : null;
    if (!events) return null;

    let lastModelSelection = null;
    const turns = [];
    let pendingUserText = null;
    for (const evt of events) {
      if (!evt || typeof evt !== 'object') continue;
      if (evt.type === 'model/selection') {
        const norm = normalizeExtModelSelection(extId, evt.data);
        if (norm) lastModelSelection = norm;
        continue;
      }
      if (evt.type === 'user/message') {
        const msg = evt.data?.message && typeof evt.data.message === 'object' ? evt.data.message : evt.data;
        const kind = msg?.source?.kind;
        if (kind !== undefined && kind !== 'user') continue;
        const text = extractEventContentText(msg?.content);
        if (!text) continue;
        if (pendingUserText !== null) {
          turns.push({ userText: pendingUserText, assistantText: '', inProgress: false });
        }
        pendingUserText = text;
        continue;
      }
      if (evt.type === 'assistant/message') {
        const msg = evt.data?.message && typeof evt.data.message === 'object' ? evt.data.message : evt.data;
        const msgId = String(msg?.id || '');
        if (msgId.endsWith(WELCOME_MESSAGE_SUFFIX)) continue;
        const text = extractEventContentText(msg?.content);
        if (pendingUserText !== null) {
          turns.push({ userText: pendingUserText, assistantText: text, inProgress: false });
          pendingUserText = null;
        } else if (turns.length > 0 && text) {
          const prev = turns[turns.length - 1];
          prev.assistantText = prev.assistantText ? `${prev.assistantText}\n\n${text}` : text;
        }
      }
    }
    if (pendingUserText !== null) {
      turns.push({ userText: pendingUserText, assistantText: '', inProgress: false });
    }
    return { turns, lastModelSelection };
  } catch {
    return null;
  } finally {
    if (handle) {
      if (typeof handle.close === 'function') await handle.close().catch(() => {});
      else if (typeof handle[Symbol.asyncDispose] === 'function') await handle[Symbol.asyncDispose]().catch(() => {});
    }
  }
}

/** 将归一化后的对话回合列表构造为符合 DSH v4 规范的连续事件流。 */
export function buildDshSeedEvents({
  dshSessionId,
  extId,
  itemId,
  title = '',
  turns = [],
  startSeq = 0,
  startTurn = 1,
  // 扩展声明了模型清单时，新会话的初始选择用扩展提供方 + 默认模型；未声明时为空，沿用旧转接标识
  modelSelection = null,
  // 空会话首次落盘时写入的开场白；DSH 把没有任何轮次的会话显示成首页并在找不到工作区时锁住输入框，补一轮开场即可正常输入
  welcomeText = '',
}) {
  const events = [];
  let seq = startSeq;
  let clock = turns[0]?.userTime || Date.now();
  const modelSpec = `${extId}::${itemId}`;
  const initialSelection = modelSelection?.provider && modelSelection?.model
    ? {
        provider: modelSelection.provider,
        model: modelSelection.model,
        ...(modelSelection.reasoningEffort ? { reasoningEffort: modelSelection.reasoningEffort } : {}),
      }
    : { provider: BRIDGED_EXT_LLM_PROVIDER, model: modelSpec };

  const add = (type, data, extra = {}) => {
    const evt = {
      seq,
      time: clock,
      type,
      data,
      ...extra,
    };
    seq += 1;
    events.push(evt);
    return evt;
  };

  if (startSeq === 0) {
    add('model/selection', initialSelection);
    const cleanTitle = String(title || itemId || extId).trim().slice(0, 60);
    if (cleanTitle) {
      add('session/title', {
        title: cleanTitle,
        messageSeqs: [],
        source: { kind: 'user' },
      });
    }
  }

  if (startSeq === 0 && turns.length === 0 && welcomeText) {
    add('turn/start', { turn: 1 });
    add('step/start', { turn: 1, step: 1 });
    add('system/message', {
      turn: 1,
      step: 1,
      message: { id: `${dshSessionId}:sys:1`, role: 'system', content: [], source: { kind: 'system-prompt' } },
    }, { surfaceOp: 'append' });
    const text = String(welcomeText);
    add('assistant/message', {
      turn: 1,
      step: 1,
      message: {
        id: `${dshSessionId}${WELCOME_MESSAGE_SUFFIX}`,
        role: 'assistant',
        content: [{ type: 'text', text }],
        source: { kind: 'model', provider: initialSelection.provider, model: initialSelection.model },
      },
      stream: [
        { type: 'chunk', time: clock, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
        { type: 'chunk', time: clock, chunk: { type: 'text-delta', index: 0, text } },
        { type: 'chunk', time: clock, chunk: { type: 'block-end', index: 0, block: { type: 'text', text } } },
        { type: 'chunk', time: clock, chunk: { type: 'finish', reason: { kind: 'stop' } } },
      ],
    }, { surfaceOp: 'append' });
    add('step/end', { turn: 1, step: 1 });
    add('turn/end', { turn: 1, reason: { kind: 'completed' } });
  }

  for (let i = 0; i < turns.length; i += 1) {
    const t = turns[i];
    const turnNum = startTurn + i;
    clock = Math.max(clock, Number(t.userTime) || Date.now());
    add('turn/start', { turn: turnNum });
    add('step/start', { turn: turnNum, step: 1 });

    if (turnNum === 1 && startSeq === 0) {
      add('system/message', {
        turn: 1,
        step: 1,
        message: {
          id: `${dshSessionId}:sys:1`,
          role: 'system',
          content: [],
          source: { kind: 'system-prompt' },
        },
      }, { surfaceOp: 'append' });
    }

    add('user/message', {
      id: `${dshSessionId}:u:${turnNum}`,
      role: 'user',
      content: [{ type: 'text', text: String(t.userText || '') }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' });

    clock = Math.max(clock, Number(t.assistantTime) || clock);
    const replyText = String(t.assistantText || '');
    add('assistant/message', {
      turn: turnNum,
      step: 1,
      message: {
        id: `${dshSessionId}:a:${turnNum}`,
        role: 'assistant',
        content: [{ type: 'text', text: replyText }],
        source: {
          kind: 'model',
          provider: initialSelection.provider,
          model: initialSelection.model,
        },
      },
      stream: [
        { type: 'chunk', time: clock, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
        { type: 'chunk', time: clock, chunk: { type: 'text-delta', index: 0, text: replyText } },
        { type: 'chunk', time: clock, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: replyText } } },
        { type: 'chunk', time: clock, chunk: { type: 'finish', reason: { kind: 'stop' } } },
      ],
    }, { surfaceOp: 'append' });

    add('step/end', { turn: turnNum, step: 1 });
    add('turn/end', { turn: turnNum, reason: { kind: 'completed' } });
  }

  return events;
}

async function checkBridgedSessionReadable(ctx, dshSessionId) {
  const sessionsSvc = ctx?.get?.('sessions') || ctx?.sessions;
  const liveSession = typeof sessionsSvc?.get === 'function' ? sessionsSvc.get(dshSessionId) : null;
  if (liveSession) return true;

  const persistence = ctx?.get?.('sessionPersistence') || ctx?.sessionPersistence;
  if (!persistence || typeof persistence.create !== 'function') {
    return true;
  }

  let statConfirmedMissing = false;
  if (typeof persistence.stat === 'function') {
    try {
      const st = await persistence.stat(dshSessionId);
      if (st) return true;
      statConfirmedMissing = true;
    } catch {
      // stat 异常时回退到 open 检查
    }
  }

  if (typeof persistence.open === 'function') {
    let handle = null;
    try {
      handle = await persistence.open(dshSessionId, 'read');
      if (!handle) return false;
      if (typeof handle.read === 'function') {
        const existing = await handle.read();
        return Array.isArray(existing?.events);
      }
      return true;
    } catch {
      return false;
    } finally {
      if (handle) {
        if (typeof handle.close === 'function') await handle.close().catch(() => {});
        else if (typeof handle[Symbol.asyncDispose] === 'function') await handle[Symbol.asyncDispose]().catch(() => {});
      }
    }
  }

  // 若 stat 已明确返回空，说明磁盘快照不存在；仅在未提供 stat/open 的最小桩环境下回退内存登记
  if (statConfirmedMissing) return false;
  return bridgedSessionMap.has(dshSessionId);
}

async function writeAuthoritativeSnapshot(
  ctx,
  {
    extId,
    itemId,
    title,
    cwd,
    createdAt,
    turns,
    modelSelection = null,
    welcomeText = '',
    startGeneration = 0,
    hadSavedRecord = false,
  },
) {
  const sessionsSvc = ctx?.get?.('sessions') || ctx?.sessions;
  const persistence = ctx?.get?.('sessionPersistence') || ctx?.sessionPersistence;
  const projectionCache = ctx?.get?.('sessionProjectionCache') || ctx?.sessionProjectionCache;

  let generation = Number.isFinite(Number(startGeneration)) && Number(startGeneration) >= 0
    ? Math.floor(Number(startGeneration))
    : 0;
  let finalSessionId = toBridgedDshSessionId(extId, itemId, generation);

  if (!persistence || typeof persistence.create !== 'function') {
    return {
      persisted: false,
      rebuilt: hadSavedRecord,
      mode: hadSavedRecord ? 'synced' : 'created',
      dshSessionId: finalSessionId,
      generation,
    };
  }

  let handle = null;
  let freshHeader = null;
  const maxAttempts = 50;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    finalSessionId = toBridgedDshSessionId(extId, itemId, generation);
    freshHeader = {
      version: SESSION_FORMAT_VERSION,
      id: finalSessionId,
      createdAt,
      cwd,
      isSeeded: false,
    };
    try {
      handle = await persistence.create(freshHeader);
      break;
    } catch {
      handle = null;
      generation += 1;
    }
  }

  if (!handle) {
    return {
      persisted: false,
      rebuilt: false,
      mode: 'unavailable',
      dshSessionId: finalSessionId,
      generation,
    };
  }

  try {
    const allEvents = buildDshSeedEvents({
      modelSelection,
      dshSessionId: freshHeader.id,
      extId,
      itemId,
      title,
      turns,
      startSeq: 0,
      startTurn: 1,
      welcomeText,
    });
    if (allEvents.length > 0) await handle.append(allEvents);
    await handle.flush?.();
    projectionCache?.coldSnapshot?.(freshHeader, 0, allEvents);
  } finally {
    if (typeof handle.close === 'function') await handle.close().catch(() => {});
    else if (typeof handle[Symbol.asyncDispose] === 'function') await handle[Symbol.asyncDispose]().catch(() => {});
  }

  const replacedLegacyOrPrior = hadSavedRecord || generation > startGeneration;
  return {
    persisted: true,
    rebuilt: replacedLegacyOrPrior,
    mode: replacedLegacyOrPrior ? 'synced' : 'created',
    dshSessionId: freshHeader.id,
    generation,
    sessionsSvc,
    persistence,
  };
}

/**
 * 将指定私人扩展会话（如自定义侧边栏扩展）同步为 DSH 原生会话，
 * 返回可供前端 uiWorkspace.openSession(dshSessionId) 直接打开的会话 ID。
 */
export async function syncExtSessionToNativeDsh(ctx, {
  extId,
  itemId,
  title = '',
  cwd = '',
  entries: suppliedEntries = null,
  force = false,
  preferCache = false,
  modelSelection: preferredModelSelection = null,
  pathOpts = {},
} = {}) {
  const cleanExtId = String(extId || '').trim();
  const cleanItemId = String(itemId || '').trim();
  if (!cleanExtId || !cleanItemId) {
    return { ok: false, error: 'extId 与 itemId 不能为空' };
  }

  const ownerFilePath = pathOpts.ownerFilePath || resolveBridgedOwnerFilePath();
  const itemKey = `${cleanExtId}::${cleanItemId}`;
  const saved = readSavedItemState(itemKey, ownerFilePath);

  // 正在通过 streamToExtension 活跃输出中且未传 force 时，复用当前活跃会话，避免半路新建副本撕裂流
  const activeStream = activeExtStreams.get(itemKey);
  if (activeStream && force !== true) {
    const streamSessionId = activeStream.dshSessionId
      || saved?.dshSessionId
      || toBridgedDshSessionId(cleanExtId, cleanItemId, saved?.generation || 0);
    const streamTitle = String(title || '').trim() || cleanItemId;
    const rawCwd = String(cwd || '').trim();
    const streamCwd = (rawCwd && existsSync(rawCwd)) ? rawCwd : process.cwd();
    return {
      ok: true,
      dshSessionId: streamSessionId,
      extId: cleanExtId,
      itemId: cleanItemId,
      title: streamTitle,
      cwd: streamCwd,
      turnCount: 0,
      persisted: true,
      rebuilt: false,
      mode: 'streaming',
    };
  }

  let entries = Array.isArray(suppliedEntries) ? suppliedEntries : null;
  let resolvedTitle = String(title || '').trim();
  let resolvedCwd = String(cwd || '').trim();

  // 秒开快路径：前台切换允许优先复用本地已有可读快照，跳过跨网 getTranscript，由前端随后后台静默对账更新
  if (preferCache === true && force !== true && !entries && saved?.dshSessionId) {
    const readable = await checkBridgedSessionReadable(ctx, saved.dshSessionId);
    if (readable) {
      const cachedTitle = resolvedTitle || cleanItemId;
      const cachedCwd = (resolvedCwd && existsSync(resolvedCwd)) ? resolvedCwd : process.cwd();
      rememberBridgedOwner(saved.dshSessionId, { extId: cleanExtId, itemId: cleanItemId }, ownerFilePath);
      bridgedSessionMap.set(saved.dshSessionId, {
        dshSessionId: saved.dshSessionId,
        extId: cleanExtId,
        itemId: cleanItemId,
        title: cachedTitle,
        cwd: cachedCwd,
        modelSpec: itemKey,
      });
      return {
        ok: true,
        dshSessionId: saved.dshSessionId,
        extId: cleanExtId,
        itemId: cleanItemId,
        title: cachedTitle,
        cwd: cachedCwd,
        turnCount: 0,
        persisted: true,
        rebuilt: false,
        mode: 'cached',
        needsBackgroundSync: true,
        snapshotHash: saved.snapshotHash || '',
      };
    }
  }

  if (!entries) {
    const trRes = await invokePrivateExtensionAction(
      cleanExtId,
      'getTranscript',
      { sessionId: cleanItemId, agentId: cleanItemId, limit: 160 },
      { ctx },
      pathOpts,
    );
    if (!trRes?.ok) {
      return { ok: false, error: trRes?.error || `读取扩展 ${cleanExtId} 历史记录失败` };
    }
    entries = Array.isArray(trRes.entries) ? trRes.entries : [];
    if (!resolvedTitle && trRes.title) resolvedTitle = String(trRes.title).trim();
    if (!resolvedCwd && trRes.cwd) resolvedCwd = String(trRes.cwd).trim();
  }

  // 拉取历史期间若用户已在秒开的缓存会话里发起了新一轮流式对话，立即让出，避免重建新快照撕裂活跃流
  const lateActiveStream = activeExtStreams.get(itemKey);
  if (lateActiveStream && force !== true) {
    const streamSessionId = lateActiveStream.dshSessionId
      || saved?.dshSessionId
      || toBridgedDshSessionId(cleanExtId, cleanItemId, saved?.generation || 0);
    const streamTitle = resolvedTitle || cleanItemId;
    const streamCwd = (resolvedCwd && existsSync(resolvedCwd)) ? resolvedCwd : process.cwd();
    return {
      ok: true,
      dshSessionId: streamSessionId,
      extId: cleanExtId,
      itemId: cleanItemId,
      title: streamTitle,
      cwd: streamCwd,
      turnCount: 0,
      persisted: true,
      rebuilt: false,
      mode: 'streaming',
    };
  }

  if (!extModelCatalogCache.has(cleanExtId) && typeof activeExtModelRefresh === 'function') {
    await activeExtModelRefresh().catch(() => {});
  }

  const allTurns = groupEntriesIntoTurns(entries, cleanExtId);
  // 末尾那轮外部还没任何回复（连旁白也没有）时先不落盘占位
  const turns = allTurns.length > 0 && allTurns[allTurns.length - 1].pending ? allTurns.slice(0, -1) : allTurns;
  const finalTitle = resolvedTitle || cleanItemId;
  const effectiveCwd = (resolvedCwd && existsSync(resolvedCwd)) ? resolvedCwd : process.cwd();
  const snapshotHash = computeBridgedSnapshotHash({ turns });

  // 辅助：内容未变时复用现有本地会话并同步内存归属
  const reuseExistingBridged = (reusedId, { backfillHash = false } = {}) => {
    if (backfillHash) {
      writeSavedItemState(
        itemKey,
        {
          dshSessionId: reusedId,
          generation: Number.isFinite(Number(saved?.generation)) ? Number(saved.generation) : 0,
          snapshotHash,
          updatedAt: Date.now(),
        },
        ownerFilePath,
        {
          purgeForItem: { extId: cleanExtId, itemId: cleanItemId, keepSessionId: reusedId },
        },
      );
    } else {
      rememberBridgedOwner(reusedId, { extId: cleanExtId, itemId: cleanItemId }, ownerFilePath);
    }
    bridgedSessionMap.set(reusedId, {
      dshSessionId: reusedId,
      extId: cleanExtId,
      itemId: cleanItemId,
      title: finalTitle,
      cwd: effectiveCwd,
      modelSpec: itemKey,
    });
    return {
      ok: true,
      dshSessionId: reusedId,
      extId: cleanExtId,
      itemId: cleanItemId,
      title: finalTitle,
      cwd: effectiveCwd,
      turnCount: turns.length,
      persisted: true,
      rebuilt: false,
      mode: 'up-to-date',
      snapshotHash,
    };
  };

  // 内容未变短路：哈希一致且磁盘/内存会话可读时直接复用，零重建、零僵尸文件
  if (saved?.dshSessionId && saved.snapshotHash && saved.snapshotHash === snapshotHash) {
    const readable = await checkBridgedSessionReadable(ctx, saved.dshSessionId);
    if (readable) {
      return reuseExistingBridged(saved.dshSessionId);
    }
  }

  // 若本地已有旧会话，读取其已有事件流：
  // 1) 当刚结束流式对话（saved.snapshotHash 为空）且本地回合已与远端完全一致时，就地补记指纹直接复用，避免打断当前对话；
  // 2) 当确需重建新快照时，继承用户在该会话中已选好的模型与思考强度。
  const localSnapshot = saved?.dshSessionId
    ? await readLocalBridgedSessionSnapshot(ctx, saved.dshSessionId, cleanExtId)
    : null;
  if (saved?.dshSessionId && !saved.snapshotHash && localSnapshot) {
    const localHash = computeBridgedSnapshotHash({ turns: localSnapshot.turns });
    if (localHash === snapshotHash) {
      return reuseExistingBridged(saved.dshSessionId, { backfillHash: true });
    }
  }

  const prevId = saved?.dshSessionId || '';
  const startGeneration = saved
    ? (Number.isFinite(Number(saved.generation)) ? Number(saved.generation) + 1 : 1)
    : 0;
  const createdAt = turns[0]?.userTime || Date.now();
  const effectiveModelSelection = normalizeExtModelSelection(cleanExtId, preferredModelSelection)
    || localSnapshot?.lastModelSelection
    || defaultExtModelSelection(cleanExtId);

  const writeRes = await writeAuthoritativeSnapshot(ctx, {
    extId: cleanExtId,
    itemId: cleanItemId,
    title: finalTitle,
    cwd: effectiveCwd,
    createdAt,
    turns,
    modelSelection: effectiveModelSelection,
    welcomeText: resolveWelcomeText(cleanExtId, pathOpts),
    startGeneration,
    hadSavedRecord: Boolean(saved),
  });

  if (writeRes.mode === 'unavailable') {
    return { ok: false, error: '无法创建原生会话快照' };
  }

  const finalSessionId = writeRes.dshSessionId;
  const sessionsSvc = writeRes.sessionsSvc || ctx?.get?.('sessions') || ctx?.sessions;
  const persistence = writeRes.persistence || ctx?.get?.('sessionPersistence') || ctx?.sessionPersistence;

  // 写入持久化账本（同时保留最多 1 个最新旧代次归属，清理更早过期代次）
  const { purgedOwnerIds } = writeSavedItemState(
    itemKey,
    {
      dshSessionId: finalSessionId,
      generation: writeRes.generation,
      snapshotHash,
      updatedAt: Date.now(),
    },
    ownerFilePath,
    {
      purgeForItem: { extId: cleanExtId, itemId: cleanItemId, keepSessionId: finalSessionId },
      keepPrevId: prevId && prevId !== finalSessionId ? prevId : '',
    },
  );

  // 即时安全清理旧僵尸磁盘文件（仅在未被 DSH 内存会话持有时删除）
  if (typeof persistence?.delete === 'function') {
    const deleteCandidates = new Set(purgedOwnerIds);
    if (prevId && prevId !== finalSessionId) deleteCandidates.add(prevId);
    for (const oldId of deleteCandidates) {
      const liveOld = typeof sessionsSvc?.get === 'function' ? sessionsSvc.get(oldId) : null;
      if (!liveOld) {
        await Promise.resolve(persistence.delete(oldId)).catch(() => {});
      }
    }
  }

  bridgedSessionMap.set(finalSessionId, {
    dshSessionId: finalSessionId,
    extId: cleanExtId,
    itemId: cleanItemId,
    title: finalTitle,
    cwd: effectiveCwd,
    modelSpec: itemKey,
  });

  return {
    ok: true,
    dshSessionId: finalSessionId,
    extId: cleanExtId,
    itemId: cleanItemId,
    title: finalTitle,
    cwd: effectiveCwd,
    turnCount: turns.length,
    persisted: writeRes.persisted,
    rebuilt: writeRes.rebuilt,
    mode: writeRes.mode,
    snapshotHash,
  };
}

/** 本机附件仓库根目录（与 DSH 本地附件后端一致：`<DSH_HOME>/attachments/v1`）。 */
function localAttachmentRoot() {
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'attachments', 'v1');
}

/** 把 `sha256:<hex>` 形式的附件编号拆成十六进制摘要；不合法返回空串。 */
function attachmentDigest(ref) {
  const m = /^sha256:([0-9a-f]{64})$/i.exec(String(ref?.attachmentId || ''));
  return m ? m[1].toLowerCase() : '';
}

/**
 * 读取图片附件字节：优先走附件服务（宿主路径 → readImage 校验读取），
 * 服务不可用时按本地附件后端的存储布局直接读对象文件。读不到返回 null。
 */
async function readImageAttachmentBytes(ref, attService) {
  if (!ref) return null;
  try {
    const hostPath = attService?.imageHostPath?.(ref);
    if (hostPath && existsSync(hostPath)) return readFileSync(hostPath);
  } catch {}
  try {
    const stored = await attService?.readImage?.(ref);
    if (stored?.data) return stored.data;
  } catch {}
  const digest = attachmentDigest(ref);
  if (!digest) return null;
  const objectPath = join(localAttachmentRoot(), 'objects', digest.slice(0, 2), digest);
  try {
    return existsSync(objectPath) ? readFileSync(objectPath) : null;
  } catch {
    return null;
  }
}

/** 文件附件的宿主路径：优先附件服务，回退本地附件后端的引用路径；找不到返回空串。 */
function resolveFileAttachmentHostPath(ref, attService) {
  try {
    const hostPath = attService?.fileHostPath?.(ref);
    if (hostPath && existsSync(hostPath)) return String(hostPath);
  } catch {}
  const digest = attachmentDigest(ref);
  if (!digest) return '';
  const root = localAttachmentRoot();
  const candidates = [
    ...(ref?.name ? [join(root, 'files', digest.slice(0, 2), digest, String(ref.name))] : []),
    join(root, 'file-objects', digest.slice(0, 2), digest),
  ];
  return candidates.find((c) => existsSync(c)) || '';
}

/** 从 DSH AgentLoop 传入的 messages 数组中提取最新一条人类消息的文本与图片/文件附件。 */
export async function extractLatestPromptPayload(messages = [], ctx = null) {
  const list = Array.isArray(messages) ? messages : [];
  let targetMsg = null;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const msg = list[i];
    // DSH 会在用户消息后追加多条 role=user 的上下文（agent-instructions / runtime-context / skill-catalog / time-context 等），
    // 只有 source.kind === 'user'（或旧数据缺省来源）才是用户本人输入，其余一律跳过
    const kind = msg?.source?.kind;
    if (msg?.role === 'user' && (kind === undefined || kind === 'user')) {
      targetMsg = msg;
      break;
    }
  }
  if (!targetMsg) return { text: '', attachments: [] };

  const textParts = [];
  const attachments = [];
  const content = Array.isArray(targetMsg.content) ? targetMsg.content : [];
  // 转接层所在上下文未必注入了附件服务（直接 get 会抛错），取不到时回退到本机附件仓库目录
  let attService = null;
  try { attService = ctx?.get?.('attachments') || ctx?.attachments || null; } catch { attService = null; }

  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      textParts.push(block.text.trim());
    } else if (block.type === 'image') {
      // DSH 消息里的图片只带内容编号（attachmentId），没有文件路径：
      // 读出字节后以 data URL 交给扩展，MIME 用附件自带的 mediaType（DSH 会把图片规范化成 webp 等格式）
      const ref = block.attachment || block;
      const name = String(ref?.name || 'pasted-image.png');
      const filePath = String(ref?.path || '');
      const bytes = filePath ? null : await readImageAttachmentBytes(ref, attService);
      const mediaType = String(ref?.mediaType || 'image/png');
      const dataUrl = bytes ? `data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}` : '';
      attachments.push({ type: 'image', name, path: filePath, dataUrl, mediaType });
    } else if (block.type === 'file') {
      const ref = block.attachment || block;
      attachments.push({
        type: 'file',
        name: String(ref?.name || 'file'),
        path: String(ref?.path || '') || resolveFileAttachmentHostPath(ref, attService),
      });
    }
  }

  return {
    text: textParts.join('\n\n').trim(),
    attachments,
  };
}

/**
 * 在 DSH 宿主注册外部扩展对话转接适配器（LlmAdapter）：
 * 使转接会话在 DSH 100% 原生对话界面中输入文字、粘贴图片、上传文件或点击停止时，
 * 自动转发给对应的私人仓扩展并流式回传回复。
 */
export function installExtNativeSessionBridge(ctx, pathOpts = {}) {
  const disposers = [];

  const resolveExtDisplayName = (extId) => {
    const cleanId = String(extId || '').trim();
    if (!cleanId) return 'External Extension';
    try {
      const found = loadPrivateExtensionDescriptors(pathOpts).find((item) => item.id === cleanId);
      if (found?.title) return found.title;
    } catch {
      // 清单不可读时降级使用扩展 ID
    }
    return cleanId;
  };

  const createBridgeLlmAdapter = () => ({
    providerInfo(provider) {
      return { id: provider, name: 'DSH-AU 外部会话转接' };
    },
    providerRetryPolicy() {
      return undefined;
    },
    imageRequestPricing() {
      return undefined;
    },
    imageRequestTarget(_provider, _model, image) {
      return { width: image.width, height: image.height, maxBytes: image.bytes };
    },
    async listModels(_provider) {
      // 仅用于侧边工作区内部转接，不在全局模型选择下拉菜单中暴露
      return [];
    },
    async resolveModel(provider, model) {
      const [rawExtId] = String(model || '').split('::', 2);
      const extId = String(rawExtId || '').trim();
      return {
        provider,
        id: model,
        name: resolveExtDisplayName(extId),
        inputModalities: ['text', 'image'],
      };
    },
    async prepareCall(provider, model, signal) {
      const resolved = await this.resolveModel(provider, model, signal);
      return {
        model: resolved,
        stream: (options) => this.stream({
          ...(options || {}),
          model: options?.model || model,
          signal: options?.signal || signal,
        }),
      };
    },
    async *stream(options) {
      const rawModel = String(options?.model || '').trim();
      const sepIdx = rawModel.indexOf('::');
      const extId = sepIdx > 0 ? rawModel.slice(0, sepIdx).trim() : '';
      const itemId = sepIdx > 0 ? rawModel.slice(sepIdx + 2).trim() : '';
      if (!extId || !itemId) {
        yield* textReply(`无效的外部扩展会话模型标识 "${rawModel || '(empty)'}"，期望格式为 "<extId>::<itemId>"`);
        return;
      }
      yield* streamToExtension(extId, itemId, options);
    },
  });

  /** 产出一段完整的纯文本回复（用于错误与提示）。 */
  async function* textReply(text) {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text };
    yield { type: 'block-end', index: 0, block: { type: 'text', text } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }

  /**
   * 把最新一条用户消息转给扩展的 sendMessage，并把扩展回复流式交还给 DSH。
   * extraPayload 用于携带扩展提供方的选项（modelOption / effort），旧转接提供方不传。
   */
  async function* streamToExtension(extId, itemId, options, extraPayload = {}) {
      const cleanExtId = String(extId || '').trim();
      const cleanItemId = String(itemId || '').trim();
      const itemKey = `${cleanExtId}::${cleanItemId}`;
      const ownerFilePath = pathOpts.ownerFilePath || resolveBridgedOwnerFilePath();
      const rawSessionId = String(options?.sessionId || '').trim();
      const savedBefore = readSavedItemState(itemKey, ownerFilePath);
      const streamSessionId = rawSessionId || savedBefore?.dshSessionId || '';
      const streamToken = Symbol('ext-stream');
      activeExtStreams.set(itemKey, { dshSessionId: streamSessionId, token: streamToken });

      const signal = options?.signal;
      const onAbort = () => {
        void invokePrivateExtensionAction(
          extId,
          'interruptRun',
          { sessionId: itemId, agentId: itemId },
          { ctx },
          pathOpts,
        ).catch(() => {});
      };
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        const { text, attachments } = await extractLatestPromptPayload(options?.messages, ctx);
        const payload = {
          sessionId: itemId,
          agentId: itemId,
          text: text || (attachments.length > 0 ? '请查看附带的文件' : ''),
          attachments,
          waitForReply: true,
          ...extraPayload,
        };
        yield { type: 'block-start', index: 0, blockType: 'text' };
        const canStream = await hasPrivateExtensionStream(extId, pathOpts);
        if (canStream) {
          let fullText = '';
          try {
            for await (const chunk of invokePrivateExtensionStream(extId, 'sendMessage', payload, { ctx, signal }, pathOpts)) {
              if (signal?.aborted) break;
              if (chunk?.type === 'error') {
                const errChunk = `${fullText ? '\n' : ''}发送失败: ${chunk.error || '未知错误'}`;
                fullText += errChunk;
                yield { type: 'text-delta', index: 0, text: errChunk };
                break;
              }
              const delta = typeof chunk === 'string'
                ? chunk
                : (chunk?.type === 'text-delta' && typeof chunk.text === 'string' ? chunk.text : '');
              if (delta) {
                fullText += delta;
                yield { type: 'text-delta', index: 0, text: delta };
              }
            }
          } catch (err) {
            if (!signal?.aborted) {
              const errChunk = `${fullText ? '\n' : ''}发送失败: ${err?.message || '流式调用异常'}`;
              fullText += errChunk;
              yield { type: 'text-delta', index: 0, text: errChunk };
            }
          }
          yield { type: 'block-end', index: 0, block: { type: 'text', text: fullText } };
          yield { type: 'finish', reason: { kind: 'stop' } };
          return;
        }

        const sendRes = await invokePrivateExtensionAction(
          extId,
          'sendMessage',
          payload,
          { ctx },
          pathOpts,
        );
        const replyText = sendRes?.ok
          ? String(sendRes.reply || '（已发送，等待外部客户端处理）')
          : `发送失败: ${sendRes?.error || '未知错误'}`;

        yield { type: 'text-delta', index: 0, text: replyText };
        yield { type: 'block-end', index: 0, block: { type: 'text', text: replyText } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      } finally {
        if (activeExtStreams.get(itemKey)?.token === streamToken) {
          activeExtStreams.delete(itemKey);
        }
        if (rawSessionId) {
          const currentSaved = readSavedItemState(itemKey, ownerFilePath);
          const generation = currentSaved?.dshSessionId === rawSessionId
            ? Number(currentSaved.generation || 0)
            : (Number.isFinite(Number(currentSaved?.generation)) ? Number(currentSaved.generation) : 0);
          writeSavedItemState(
            itemKey,
            {
              dshSessionId: rawSessionId,
              generation,
              snapshotHash: '',
              updatedAt: Date.now(),
            },
            ownerFilePath,
            {
              purgeForItem: { extId: cleanExtId, itemId: cleanItemId, keepSessionId: rawSessionId },
              keepPrevId: currentSaved?.dshSessionId && currentSaved.dshSessionId !== rawSessionId
                ? currentSaved.dshSessionId
                : '',
            },
          );
        }
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      }
  }

  // ── 扩展模型提供方：每个声明了 listModels 的扩展一个独立路由 `dsh-au-ext:<extId>` ──

  /** 规范化扩展 listModels 返回的单个模型；不合法时返回 null。 */
  const normalizeExtModel = (raw) => {
    const id = String(raw?.id || '').trim();
    if (!id) return null;
    const efforts = Array.isArray(raw?.reasoning?.efforts)
      ? raw.reasoning.efforts
        .map((e) => ({ id: String(e?.id || '').trim(), name: String(e?.name || e?.id || '').trim(), ...(e?.description ? { description: String(e.description) } : {}) }))
        .filter((e) => e.id && e.name)
      : [];
    const defaultEffort = String(raw?.reasoning?.defaultEffort || '').trim();
    return {
      id,
      name: String(raw?.name || id).trim() || id,
      ...(raw?.description ? { description: String(raw.description) } : {}),
      ...(raw?.badge && typeof raw.badge === 'object' ? { badge: raw.badge } : {}),
      ...(efforts.length > 0
        ? { reasoning: { efforts, ...(efforts.some((e) => e.id === defaultEffort) ? { defaultEffort } : {}) } }
        : {}),
    };
  };

  /** 读取一个扩展的模型清单；扩展未实现或返回失败时返回 null（不注册提供方）。 */
  const fetchExtModelCatalog = async (extId) => {
    try {
      const res = await invokePrivateExtensionAction(extId, 'listModels', {}, { ctx }, pathOpts);
      if (!res?.ok || !Array.isArray(res.models)) return null;
      const models = res.models.map(normalizeExtModel).filter(Boolean);
      if (models.length === 0) return null;
      const defaultModelId = models.some((m) => m.id === res.defaultModelId) ? res.defaultModelId : models[0].id;
      const welcomeText = String(res.welcomeText || '').trim();
      return { models, defaultModelId, ...(welcomeText ? { welcomeText } : {}) };
    } catch {
      return null;
    }
  };

  const createExtModelAdapter = () => ({
    providerInfo(provider) {
      const extId = extIdFromModelProvider(provider);
      return { id: provider, name: resolveExtDisplayName(extId) };
    },
    providerRetryPolicy() {
      return undefined;
    },
    imageRequestPricing() {
      return undefined;
    },
    imageRequestTarget(_provider, _model, image) {
      return { width: image.width, height: image.height, maxBytes: image.bytes };
    },
    async listModels(provider) {
      const entry = extModelCatalogCache.get(extIdFromModelProvider(provider));
      return (entry?.models || []).map((m) => ({
        provider,
        id: m.id,
        name: m.name,
        ...(m.description ? { description: m.description } : {}),
        ...(m.badge ? { badge: m.badge } : {}),
        inputModalities: ['text', 'image'],
      }));
    },
    async resolveModel(provider, model) {
      const entry = extModelCatalogCache.get(extIdFromModelProvider(provider));
      const found = entry?.models.find((m) => m.id === model);
      return {
        provider,
        id: model,
        name: found?.name || String(model || ''),
        inputModalities: ['text', 'image'],
        ...(found?.reasoning ? { reasoning: found.reasoning } : {}),
      };
    },
    async prepareCall(provider, model, signal) {
      const resolved = await this.resolveModel(provider, model, signal);
      return {
        model: resolved,
        stream: (options) => this.stream({
          ...(options || {}),
          provider,
          model: options?.model || model,
          signal: options?.signal || signal,
        }),
      };
    },
    async *stream(options) {
      const extId = extIdFromModelProvider(options?.provider);
      // 按 DSH 会话 id 找回归属：普通 DSH 会话误选扩展模型时找不到归属，拦下不发
      const owner = lookupBridgedOwner(options?.sessionId, pathOpts.ownerFilePath);
      if (!owner || owner.extId !== extId) {
        yield* textReply(`这条对话不属于「${resolveExtDisplayName(extId)}」，消息没有发出。请在侧边栏「${resolveExtDisplayName(extId)}」里新建对话后再选这个模型。`);
        return;
      }
      yield* streamToExtension(owner.extId, owner.itemId, options, {
        modelOption: String(options?.model || ''),
        ...(options?.reasoningEffort ? { effort: String(options.reasoningEffort) } : {}),
      });
    },
  });

  let extModelHandle = null;
  let extModelLlm = null;

  /**
   * 重新扫描声明了 listModels 的扩展，刷新模型缓存并增减提供方路由。
   * 路由变化时 DSH 收到 llm/adapters-updated 并重拉模型目录。
   */
  const refreshExtModelProviders = async () => {
    let descriptors = [];
    try { descriptors = loadPrivateExtensionDescriptors(pathOpts); } catch {}
    const nextIds = [];
    for (const desc of descriptors) {
      // 仅带 sidebar 聊天入口的扩展才允许注册为模型提供方，防止纯工作台管理页误长出假分组
      if (!Array.isArray(desc?.surfaces) || !desc.surfaces.includes('sidebar')) {
        extModelCatalogCache.delete(desc.id);
        continue;
      }
      const catalog = await fetchExtModelCatalog(desc.id);
      if (catalog) {
        extModelCatalogCache.set(desc.id, catalog);
        nextIds.push(desc.id);
      } else {
        extModelCatalogCache.delete(desc.id);
      }
    }
    const routes = nextIds.map(toExtModelProviderId);
    if (!extModelLlm) return routes;
    try {
      if (extModelHandle && typeof extModelHandle.replace === 'function') {
        extModelHandle.replace(routes);
      } else if (routes.length > 0) {
        extModelHandle = extModelLlm.registerAdapter(routes, createExtModelAdapter());
        if (typeof extModelHandle === 'function') disposers.push(extModelHandle);
      }
    } catch {}
    return routes;
  };

  const registerLlm = (llmSvc) => {
    if (!llmSvc || typeof llmSvc.registerAdapter !== 'function') return;
    try {
      const dispose = llmSvc.registerAdapter([BRIDGED_EXT_LLM_PROVIDER], createBridgeLlmAdapter());
      if (typeof dispose === 'function') disposers.push(dispose);
    } catch {}
    extModelLlm = llmSvc;
    void refreshExtModelProviders();
  };

  const immediateLlm = ctx?.get?.('llm') || ctx?.llm;
  if (immediateLlm) {
    registerLlm(immediateLlm);
  } else if (typeof ctx?.inject === 'function') {
    ctx.inject(['llm'], (childCtx) => {
      registerLlm(childCtx?.get?.('llm') || childCtx?.llm);
    });
  }

  // 扩展改了模型清单（如新增 Auu+ 模块）后约一分钟内自动反映到 DSH 模型菜单
  const refreshTimer = setInterval(() => { void refreshExtModelProviders(); }, EXT_MODEL_REFRESH_MS);
  refreshTimer.unref?.();
  activeExtModelRefresh = refreshExtModelProviders;

  const dispose = () => {
    clearInterval(refreshTimer);
    if (activeExtModelRefresh === refreshExtModelProviders) activeExtModelRefresh = null;
    while (disposers.length > 0) {
      const fn = disposers.pop();
      try { fn?.(); } catch {}
    }
  };
  dispose.refreshExtModelProviders = refreshExtModelProviders;
  return dispose;
}



