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

// dshSessionId -> { extId, itemId, title, cwd, modelSpec, turnCount, entryCount }
const bridgedSessionMap = new Map();
// `${extId}::${itemId}` -> { dshSessionId, generation, firstEntryId, entryCount, turnCount }
const bridgedItemState = new Map();
// extId -> { models, defaultModelId }：扩展声明的模型清单缓存（由已安装的转接层刷新）
const extModelCatalogCache = new Map();
const EXT_MODEL_REFRESH_MS = 60_000;
// 开场消息的 id 后缀：重新打开时据此把开场轮从「已同步回合数」里扣掉
const WELCOME_MESSAGE_SUFFIX = ':welcome';
const PENDING_REPLY_TEXT = '（等待回复中…）';

/** 已落盘事件里是否残留「等待回复」占位（旧版本会把没回完的一轮固化下来）。 */
function hasStalePendingReply(events = []) {
  return events.some((e) => e?.type === 'assistant/message'
    && (e?.data?.message?.content || []).some((b) => b?.type === 'text' && b.text === PENDING_REPLY_TEXT));
}

/** 已落盘事件里开场轮的个数（0 或 1）。 */
function countWelcomeTurns(events = []) {
  return events.some((e) => e?.type === 'assistant/message' && String(e?.data?.message?.id || '').endsWith(WELCOME_MESSAGE_SUFFIX)) ? 1 : 0;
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
 * 转接会话归属表：DSH 会话 id → { extId, itemId }。
 * 内存表在 DSH 重启后会丢失，这里同步落盘一份，扩展提供方按请求里的会话 id 找回归属。
 */
function readOwnerFile(filePath) {
  try {
    if (!existsSync(filePath)) return {};
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    return raw && typeof raw.owners === 'object' && !Array.isArray(raw.owners) ? raw.owners : {};
  } catch {
    return {};
  }
}

export function rememberBridgedOwner(dshSessionId, { extId, itemId }, filePath = resolveBridgedOwnerFilePath()) {
  const id = String(dshSessionId || '').trim();
  if (!id || !extId || !itemId) return;
  const owners = readOwnerFile(filePath);
  const prev = owners[id];
  if (prev && prev.extId === extId && prev.itemId === itemId) return;
  delete owners[id];
  owners[id] = { extId: String(extId), itemId: String(itemId) };
  const ids = Object.keys(owners);
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX_OWNER_ENTRIES))) delete owners[old];
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, owners }), 'utf8');
    renameSync(tmp, filePath);
  } catch {
    // 写盘失败只影响重启后的找回，本次进程内仍可用内存表
  }
}

/** 先查内存表，再查落盘文件；找不到返回 null。 */
export function lookupBridgedOwner(dshSessionId, filePath = resolveBridgedOwnerFilePath()) {
  const id = String(dshSessionId || '').trim();
  if (!id) return null;
  const live = bridgedSessionMap.get(id);
  if (live?.extId && live?.itemId) return { extId: live.extId, itemId: live.itemId };
  const saved = readOwnerFile(filePath)[id];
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
      for (const img of entry.images) {
        const url = img?.resolvedUrl || (String(img?.url || '').startsWith('http') ? img.url : '');
        const alt = img?.alt || '图片';
        parts.push(url ? `![${alt}](${url})` : `*[图片: ${alt}]*`);
      }
    }
    return parts.join('\n\n').trim();
  };

  for (const raw of Array.isArray(entries) ? entries : []) {
    const text = formatEntryMarkdown(raw);
    if (!text) continue;
    const ts = Number(raw.timestampMs) > 0 ? Number(raw.timestampMs) : Date.now();
    const isUser = raw.role === 'user';

    if (isUser) {
      if (pendingUser) {
        turns.push({
          userText: pendingUser.text,
          userTime: pendingUser.ts,
          assistantText: pendingUser.assistantText || '（此提问无记录回复）',
          assistantTime: pendingUser.assistantTime || (pendingUser.ts + 1),
          model: pendingUser.model || extId,
        });
      }
      pendingUser = { text, ts, assistantText: '', assistantTime: ts, model: extId };
    } else {
      if (!pendingUser) {
        pendingUser = {
          text: '（历史记录上下文）',
          ts: Math.max(1, ts - 1),
          assistantText: '',
          assistantTime: ts,
          model: raw.model || extId,
        };
      }
      pendingUser.assistantText = pendingUser.assistantText
        ? `${pendingUser.assistantText}\n\n${text}`
        : text;
      pendingUser.assistantTime = Math.max(pendingUser.assistantTime || pendingUser.ts, ts);
      if (raw.model) pendingUser.model = raw.model;
    }
  }

  if (pendingUser) {
    turns.push({
      userText: pendingUser.text,
      userTime: pendingUser.ts,
      // 最后一轮外部还没回完：标记出来，同步时不落盘，避免占位文字被当成完整一轮固化下来
      ...(pendingUser.assistantText ? {} : { pending: true }),
      assistantText: pendingUser.assistantText || PENDING_REPLY_TEXT,
      assistantTime: Math.max(pendingUser.ts + 1, pendingUser.assistantTime || 0),
      model: pendingUser.model || extId,
    });
  }
  return turns;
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

async function writeOrAppendPersistence(ctx, header, { extId, itemId, title, turns, modelSelection = null, welcomeText = '' }, state) {
  const sessionsSvc = ctx?.get?.('sessions') || ctx?.sessions;
  const persistence = ctx?.get?.('sessionPersistence') || ctx?.sessionPersistence;
  const projectionCache = ctx?.get?.('sessionProjectionCache') || ctx?.sessionProjectionCache;

  const liveSession = typeof sessionsSvc?.get === 'function' ? sessionsSvc.get(header.id) : null;
  if (liveSession && typeof liveSession.append === 'function') {
    const deltaTurns = turns.slice(state.turnCount);
    if (deltaTurns.length > 0) {
      const newTurnEvents = buildDshSeedEvents({
        modelSelection,
        dshSessionId: header.id,
        extId,
        itemId,
        title,
        turns: deltaTurns,
        startSeq: state.seqCount,
        // 开场轮占用了第 1 轮，外部回合从其后编号
        startTurn: state.turnCount + (state.welcomeTurns || 0) + 1,
      });
      const batch = newTurnEvents.map((evt) => (
        evt.surfaceOp ? [evt.type, evt.data, { surfaceOp: evt.surfaceOp }] : [evt.type, evt.data]
      ));
      liveSession.append(batch);
      if (typeof sessionsSvc.flush === 'function') {
        await sessionsSvc.flush(liveSession);
      }
      state.seqCount += newTurnEvents.length;
      state.turnCount = turns.length;
    }
    return { persisted: true, mode: 'live', dshSessionId: header.id };
  }

  if (!persistence || typeof persistence.create !== 'function') {
    return { persisted: false, mode: 'memory-only', dshSessionId: header.id };
  }

  let handle = null;
  let created = false;
  let targetHeader = header;
  try {
    handle = await persistence.create(targetHeader);
    created = true;
  } catch {
    if (typeof persistence.open === 'function') {
      try {
        handle = await persistence.open(targetHeader.id, 'write');
      } catch {
        handle = null;
      }
    }
    // 已有磁盘文件损坏（如 stored log is corrupt）时，尝试删除或轮换到下一代 ID 重建
    if (!handle) {
      if (typeof persistence.delete === 'function') {
        try { await persistence.delete(targetHeader.id); } catch {}
      }
      try {
        handle = await persistence.create(targetHeader);
        created = true;
      } catch {
        state.generation += 1;
        targetHeader = {
          ...targetHeader,
          id: toBridgedDshSessionId(extId, itemId, state.generation),
        };
        state.dshSessionId = targetHeader.id;
        handle = await persistence.create(targetHeader);
        created = true;
      }
    }
  }
  if (!handle) return { persisted: false, mode: 'unavailable', dshSessionId: targetHeader.id };

  try {
    if (created) {
      const allEvents = buildDshSeedEvents({
        modelSelection,
        dshSessionId: targetHeader.id,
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
      projectionCache?.coldSnapshot?.(targetHeader, 0, allEvents);
      state.turnCount = turns.length;
      state.seqCount = allEvents.length;
      state.welcomeTurns = countWelcomeTurns(allEvents);
      return { persisted: true, mode: 'created', dshSessionId: targetHeader.id };
    }

    const existing = typeof handle.read === 'function' ? await handle.read() : { events: [] };
    const existingEvents = Array.isArray(existing?.events) ? existing.events : [];
    const existingTurnStarts = existingEvents.filter((e) => e?.type === 'turn/start').length;
    const welcomeTurns = countWelcomeTurns(existingEvents);
    // 只数外部真实回合：开场轮不在外部历史里
    const existingTurnEnds = existingEvents.filter((e) => e?.type === 'turn/end').length - welcomeTurns;

    // 若磁盘上存在未闭合的 turn 或已有回合数多于外部当前回合数，轮换到下一代 ID 重建
    // 旧版本落盘的空会话没有开场轮，DSH 会把它显示成首页并锁住输入框：同样轮换重建，补上开场轮
    const legacyEmpty = turns.length === 0 && existingTurnEnds === 0 && welcomeTurns === 0 && Boolean(welcomeText);
    // 旧版本固化下来的「等待回复」占位：外部已经回完了，重建成真实历史
    const stalePending = hasStalePendingReply(existingEvents);
    if (existingTurnStarts !== existingTurnEnds + welcomeTurns || existingTurnEnds > turns.length || legacyEmpty || stalePending) {
      if (typeof handle.close === 'function') await handle.close();
      else if (typeof handle[Symbol.asyncDispose] === 'function') await handle[Symbol.asyncDispose]();
      handle = null;

      state.generation += 1;
      const freshHeader = {
        ...targetHeader,
        id: toBridgedDshSessionId(extId, itemId, state.generation),
      };
      state.dshSessionId = freshHeader.id;
      const freshHandle = await persistence.create(freshHeader);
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
        if (allEvents.length > 0) await freshHandle.append(allEvents);
        await freshHandle.flush?.();
        projectionCache?.coldSnapshot?.(freshHeader, 0, allEvents);
        state.turnCount = turns.length;
        state.seqCount = allEvents.length;
        state.welcomeTurns = countWelcomeTurns(allEvents);
      } finally {
        if (typeof freshHandle.close === 'function') await freshHandle.close();
        else if (typeof freshHandle[Symbol.asyncDispose] === 'function') await freshHandle[Symbol.asyncDispose]();
      }
      return { persisted: true, mode: 'rebuilt', dshSessionId: freshHeader.id };
    }

    if (existingTurnEnds === turns.length) {
      state.turnCount = turns.length;
      state.seqCount = existingEvents.length;
      state.welcomeTurns = welcomeTurns;
      return { persisted: true, mode: 'up-to-date', dshSessionId: targetHeader.id };
    }

    const deltaTurns = turns.slice(existingTurnEnds);
    const newTurnEvents = buildDshSeedEvents({
        modelSelection,
      dshSessionId: targetHeader.id,
      extId,
      itemId,
      title,
      turns: deltaTurns,
      startSeq: existingEvents.length,
      startTurn: existingTurnEnds + welcomeTurns + 1,
    });
    if (newTurnEvents.length > 0) {
      await handle.append(newTurnEvents);
      await handle.flush?.();
      projectionCache?.coldSnapshot?.(targetHeader, 0, [...existingEvents, ...newTurnEvents]);
    }
    state.turnCount = turns.length;
    state.seqCount = existingEvents.length + newTurnEvents.length;
    state.welcomeTurns = welcomeTurns;
    return { persisted: true, mode: 'appended', dshSessionId: targetHeader.id };
  } finally {
    if (handle) {
      if (typeof handle.close === 'function') await handle.close();
      else if (typeof handle[Symbol.asyncDispose] === 'function') await handle[Symbol.asyncDispose]();
    }
  }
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
  pathOpts = {},
} = {}) {
  const cleanExtId = String(extId || '').trim();
  const cleanItemId = String(itemId || '').trim();
  if (!cleanExtId || !cleanItemId) {
    return { ok: false, error: 'extId 与 itemId 不能为空' };
  }

  let entries = Array.isArray(suppliedEntries) ? suppliedEntries : null;
  let resolvedTitle = String(title || '').trim();
  let resolvedCwd = String(cwd || '').trim();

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

  if (!extModelCatalogCache.has(cleanExtId) && typeof activeExtModelRefresh === 'function') {
    await activeExtModelRefresh().catch(() => {});
  }

  const allTurns = groupEntriesIntoTurns(entries, cleanExtId);
  // 末尾那轮外部还没回完时先不同步：DSH 自己的实时对话里已有这一轮，等外部回完再整体同步
  const turns = allTurns.length > 0 && allTurns[allTurns.length - 1].pending ? allTurns.slice(0, -1) : allTurns;
  const itemKey = `${cleanExtId}::${cleanItemId}`;
  const firstTurnSig = turns[0] ? `${turns[0].userText.slice(0, 64)}` : 'empty';
  let state = bridgedItemState.get(itemKey);

  if (!state || state.firstTurnSig !== firstTurnSig || turns.length < state.turnCount) {
    const nextGen = state ? state.generation + 1 : 0;
    const dshSessionId = toBridgedDshSessionId(cleanExtId, cleanItemId, nextGen);
    state = {
      dshSessionId,
      generation: nextGen,
      firstTurnSig,
      turnCount: 0,
      seqCount: 0,
    };
    bridgedItemState.set(itemKey, state);
  }

  const dshSessionId = state.dshSessionId;
  const effectiveCwd = (resolvedCwd && existsSync(resolvedCwd)) ? resolvedCwd : process.cwd();
  const createdAt = turns[0]?.userTime || Date.now();
  const header = {
    version: SESSION_FORMAT_VERSION,
    id: dshSessionId,
    createdAt,
    cwd: effectiveCwd,
    isSeeded: false,
  };

  const writeRes = await writeOrAppendPersistence(
    ctx,
    header,
    {
      extId: cleanExtId,
      itemId: cleanItemId,
      title: resolvedTitle || cleanItemId,
      turns,
      modelSelection: defaultExtModelSelection(cleanExtId),
      welcomeText: resolveWelcomeText(cleanExtId, pathOpts),
    },
    state,
  );
  const finalSessionId = writeRes.dshSessionId || dshSessionId;
  // 归属落盘：DSH 重启后扩展提供方仍能按会话 id 找回扩展与条目
  rememberBridgedOwner(finalSessionId, { extId: cleanExtId, itemId: cleanItemId }, pathOpts.ownerFilePath);

  bridgedSessionMap.set(finalSessionId, {
    dshSessionId: finalSessionId,
    extId: cleanExtId,
    itemId: cleanItemId,
    title: resolvedTitle || cleanItemId,
    cwd: effectiveCwd,
    modelSpec: itemKey,
  });

  return {
    ok: true,
    dshSessionId: finalSessionId,
    extId: cleanExtId,
    itemId: cleanItemId,
    title: resolvedTitle || cleanItemId,
    cwd: effectiveCwd,
    turnCount: turns.length,
    persisted: writeRes.persisted,
    mode: writeRes.mode,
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
      const { text, attachments } = await extractLatestPromptPayload(options?.messages, ctx);
      const signal = options?.signal;
      const payload = {
        sessionId: itemId,
        agentId: itemId,
        text: text || (attachments.length > 0 ? '请查看附带的文件' : ''),
        attachments,
        waitForReply: true,
        ...extraPayload,
      };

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



