import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_FILES = 30;
const EXPORT_FILE_PATTERN = /^dsh-session-.*\.zip$/i;

// 预计算标准 IEEE 802.3 CRC32 查找表，用于纯 JS ZIP Store 兜底打包。
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 1) ? (0xEDB88320 ^ (crc >>> 1)) : (crc >>> 1);
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function toDosDateTime(timestamp = Date.now()) {
  const d = new Date(timestamp);
  const year = Math.max(1980, d.getFullYear());
  const dosTime = ((d.getHours() & 0x1F) << 11)
    | ((d.getMinutes() & 0x3F) << 5)
    | ((d.getSeconds() >> 1) & 0x1F);
  const dosDate = (((year - 1980) & 0x7F) << 9)
    | (((d.getMonth() + 1) & 0x0F) << 5)
    | (d.getDate() & 0x1F);
  return { dosTime, dosDate };
}

/** 解析本机导出压缩包的存储目录，优先读取环境变量以便测试隔离。 */
export function resolveExportsDir() {
  if (process.env.DSH_AU_EXPORTS_DIR) return process.env.DSH_AU_EXPORTS_DIR;
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'exports');
}

/**
 * 清理过期的历史导出压缩包：
 * 仅处理匹配 `dsh-session-*.zip` 的普通文件，先按保留时长淘汰，再按保留份数裁剪最旧文件。
 */
export function pruneOldExports(dir = resolveExportsDir(), {
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  maxFiles = DEFAULT_MAX_FILES,
  now = Date.now(),
} = {}) {
  if (!dir || !existsSync(dir)) {
    return { removedCount: 0, keptCount: 0 };
  }
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return { removedCount: 0, keptCount: 0 };
  }

  let removedCount = 0;
  const remaining = [];
  for (const entry of entries) {
    if (!entry?.isFile?.() || !EXPORT_FILE_PATTERN.test(entry.name)) continue;
    const fullPath = join(dir, entry.name);
    let stat;
    try {
      stat = statSync(fullPath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    if (now - stat.mtimeMs > maxAgeMs) {
      try {
        unlinkSync(fullPath);
        removedCount += 1;
      } catch {}
      continue;
    }
    remaining.push({ fullPath, mtimeMs: stat.mtimeMs });
  }

  remaining.sort((left, right) => right.mtimeMs - left.mtimeMs);
  const keepLimit = Math.max(0, Number(maxFiles) || 0);
  const kept = remaining.slice(0, keepLimit);
  const overflow = remaining.slice(keepLimit);
  for (const item of overflow) {
    try {
      unlinkSync(item.fullPath);
      removedCount += 1;
    } catch {}
  }

  return { removedCount, keptCount: kept.length };
}

/**
 * 零外部依赖的标准 ZIP（Store 模式 + CRC32）打包器，供无宿主导出模块时的兜底与单测使用。
 */
export function buildMinimalZipBuffer(entries = []) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { dosTime, dosDate } = toDosDateTime();

  for (const entry of entries) {
    const rawName = typeof entry?.name === 'string' && entry.name ? entry.name : 'session.jsonl';
    const nameBuf = Buffer.from(rawName, 'utf8');
    const dataBuf = Buffer.isBuffer(entry?.data)
      ? entry.data
      : Buffer.from(entry?.data ?? '');
    const checksum = crc32(dataBuf);
    const size = dataBuf.length >>> 0;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034B50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // compression method: 0 (store)
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, dataBuf);

    // Central directory file header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014B50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // store
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function buildExportTargetPath(exportsDir, sessionId, now = Date.now()) {
  const safeSeg = String(sessionId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 16) || 'session';
  const d = new Date(now);
  const ymd = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  const hms = `${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  let fileName = `dsh-session-${safeSeg}-${ymd}-${hms}.zip`;
  let filePath = join(exportsDir, fileName);
  if (existsSync(filePath)) {
    fileName = `dsh-session-${safeSeg}-${ymd}-${hms}-${randomBytes(2).toString('hex')}.zip`;
    filePath = join(exportsDir, fileName);
  }
  return { fileName, filePath };
}

function serializeFallbackJsonl(sessionId, header, events) {
  const headerRecord = header && typeof header === 'object'
    ? { type: 'session', id: sessionId, ...header }
    : { type: 'session', id: sessionId };
  const lines = [JSON.stringify(headerRecord)];
  for (const event of Array.isArray(events) ? events : []) {
    lines.push(JSON.stringify(event));
  }
  return `${lines.join('\n')}\n`;
}

async function writeReadableStreamToFileAtomically(stream, tempPath, targetPath) {
  const reader = stream.getReader();
  const fd = openSync(tempPath, 'w');
  let closed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        writeSync(fd, value);
      }
    }
    closeSync(fd);
    closed = true;
    renameSync(tempPath, targetPath);
  } catch (error) {
    if (!closed) {
      try { closeSync(fd); } catch {}
    }
    try { unlinkSync(tempPath); } catch {}
    throw error;
  }
}

/**
 * 将指定会话完整日志导出为 ZIP 压缩包并原子落盘到导出目录。
 * 优先复用宿主 `@deepseek-ai/dsh-session-log-export`（包含子代理与附件）；精简环境回退为 JSONL 打包。
 */
export async function exportSessionLogZipToDisk(ctx, sessionId, {
  exportsDir = resolveExportsDir(),
  now = Date.now(),
  signal,
} = {}) {
  const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanSessionId) {
    return { ok: false, status: 400, error: '缺少有效的 sessionId' };
  }

  mkdirSync(exportsDir, { recursive: true });
  const pruned = pruneOldExports(exportsDir, { now });
  const { fileName, filePath } = buildExportTargetPath(exportsDir, cleanSessionId, now);
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const effectiveSignal = signal || new AbortController().signal;

  // 1. 优先复用 DSH 宿主官方导出模块
  try {
    const exporter = await import('@deepseek-ai/dsh-session-log-export');
    if (typeof exporter?.sessionLogExportDeps === 'function'
      && typeof exporter?.streamSessionLogZip === 'function'
      && typeof ctx?.get === 'function') {
      const deps = exporter.sessionLogExportDeps(ctx);
      if (deps?.sessionQuery && deps?.sessionPersistence && deps?.attachments) {
        if (typeof exporter.flushLiveSessionLog === 'function') {
          await exporter.flushLiveSessionLog(deps, cleanSessionId, effectiveSignal);
        }
        const rootContent = typeof exporter.readSessionLogText === 'function'
          ? await exporter.readSessionLogText(deps.sessionPersistence, cleanSessionId, effectiveSignal)
          : undefined;
        if (rootContent !== undefined) {
          const zipStream = exporter.streamSessionLogZip(deps, rootContent, cleanSessionId, true, 6, effectiveSignal);
          await writeReadableStreamToFileAtomically(zipStream, tempPath, filePath);
          const bytes = statSync(filePath).size;
          return { ok: true, filePath, fileName, bytes, pruned };
        }
      }
    }
  } catch (error) {
    try { unlinkSync(tempPath); } catch {}
    if (signal?.aborted) {
      return { ok: false, status: 499, error: error?.message || '导出已取消' };
    }
  }

  // 2. 兜底路径：通过 sessionQuery.readSession 序列化 JSONL 并使用内置 ZIP 打包落盘
  const sessionQuery = ctx?.get?.('sessionQuery') || ctx?.sessionQuery;
  let loaded = null;
  if (typeof sessionQuery?.readSession === 'function') {
    try {
      loaded = await sessionQuery.readSession(cleanSessionId);
    } catch {
      loaded = null;
    }
  }

  if (!loaded || (typeof loaded !== 'object')) {
    return { ok: false, status: 404, error: '未找到目标会话日志' };
  }

  const header = loaded.session || loaded.header || null;
  const events = Array.isArray(loaded.events) ? loaded.events : null;
  if (!header && !events) {
    return { ok: false, status: 404, error: '未找到目标会话日志' };
  }

  const jsonl = serializeFallbackJsonl(cleanSessionId, header, events);
  const zipBuffer = buildMinimalZipBuffer([
    { name: 'session.jsonl', data: Buffer.from(jsonl, 'utf8') },
  ]);
  try {
    writeFileSync(tempPath, zipBuffer);
    renameSync(tempPath, filePath);
  } catch (error) {
    try { unlinkSync(tempPath); } catch {}
    return { ok: false, status: 500, error: error?.message || '导出压缩包写入失败' };
  }

  return { ok: true, filePath, fileName, bytes: zipBuffer.length, pruned };
}

function extractModelSelection(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  const rawProvider = candidate.provider || candidate.providerId || '';
  const rawModel = candidate.model || candidate.modelId || '';
  const provider = typeof rawProvider === 'string' ? rawProvider.trim() : '';
  const model = typeof rawModel === 'string' ? rawModel.trim() : '';
  if (!provider || !model) return null;
  const rawEffort = candidate.reasoningEffort || candidate.reasoning?.effort || candidate.effort || '';
  const reasoningEffort = typeof rawEffort === 'string' ? rawEffort.trim() : '';
  return {
    provider,
    model,
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };
}

/** 读取指定会话当前或最近一次使用的模型与思考强度选择。 */
export async function readSessionModelSelection(ctx, sessionId) {
  const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanSessionId) return null;

  const sessionController = ctx?.get?.('sessionController') || ctx?.sessionController;
  if (typeof sessionController?.modelCatalog === 'function') {
    try {
      const res = await sessionController.modelCatalog({ sessionId: cleanSessionId });
      if (res && res.ok !== false && res.result?.ok !== false) {
        const candidates = [
          res.value?.current,
          res.result?.value?.current,
          res.current,
          res.value?.selected,
          res.result?.value?.selected,
          res.selected,
        ];
        for (const candidate of candidates) {
          const parsed = extractModelSelection(candidate);
          if (parsed) return parsed;
        }
      }
    } catch {}
  }

  const sessionQuery = ctx?.get?.('sessionQuery') || ctx?.sessionQuery;
  if (typeof sessionQuery?.readSession === 'function') {
    try {
      const loaded = await sessionQuery.readSession(cleanSessionId);
      const events = Array.isArray(loaded?.events) ? loaded.events : [];
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i];
        if (!ev || typeof ev !== 'object') continue;
        const candidates = [
          ev.data?.selection,
          ev.data?.modelSelection,
          ev.data?.message,
          ev.data?.attempt,
          ev.data,
          ev.payload?.selection,
          ev.payload?.message,
          ev.payload,
          ev,
        ];
        for (const candidate of candidates) {
          const parsed = extractModelSelection(candidate);
          if (parsed) return parsed;
        }
      }
    } catch {}
  }

  return null;
}

/** 构造用于填充新空白对话输入框的日志续接草稿文本。 */
export function buildContinuationDraftText(exportPath) {
  return `请先读取以下历史会话日志压缩包，基于其中的完整上下文继续后续工作：\n${exportPath}\n先告诉我目标，和预期执行的步骤，以及下一步是什么`;
}

function isRealWorkspaceId(workspaceId) {
  if (typeof workspaceId !== 'string') return false;
  const trimmed = workspaceId.trim();
  if (!trimmed) return false;
  if (trimmed === 'default' || trimmed === 'default-workspace') return false;
  if (trimmed.startsWith('cwd:') || trimmed.startsWith('ws:')) return false;
  return true;
}

function normalizePathKey(raw) {
  return typeof raw === 'string'
    ? raw.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    : '';
}

function extractWorkspaceEntityId(ws) {
  const id = ws?.workspaceId || ws?.id || '';
  return typeof id === 'string' ? id.trim() : '';
}

async function resolveWorkspaceContext(ctx, sessionId, rawWorkspaceId, rawCwd) {
  let cleanWsId = typeof rawWorkspaceId === 'string' ? rawWorkspaceId.trim() : '';
  let cleanCwd = typeof rawCwd === 'string' ? rawCwd.trim() : '';

  const registry = ctx?.get?.('workspaceRegistry') || ctx?.workspaceRegistry;
  const list = typeof registry?.list === 'function' ? registry.list() : [];

  if (!cleanWsId || !cleanCwd) {
    if (Array.isArray(list)) {
      const bySession = list.find((ws) => Array.isArray(ws?.sessionIds) && ws.sessionIds.includes(sessionId));
      if (bySession) {
        if (!cleanWsId) cleanWsId = extractWorkspaceEntityId(bySession);
        if (!cleanCwd && typeof bySession.path === 'string') cleanCwd = bySession.path.trim();
      }
    }
    const sessionQuery = ctx?.get?.('sessionQuery') || ctx?.sessionQuery;
    if ((!cleanWsId || !cleanCwd) && typeof sessionQuery?.readSession === 'function') {
      try {
        const loaded = await sessionQuery.readSession(sessionId);
        const header = loaded?.session || loaded?.header || {};
        if (!cleanWsId && typeof header.workspaceId === 'string') cleanWsId = header.workspaceId.trim();
        if (!cleanCwd && typeof header.cwd === 'string') cleanCwd = header.cwd.trim();
      } catch {}
    }
  }

  let resolvedWsId = isRealWorkspaceId(cleanWsId) ? cleanWsId : '';
  if (!resolvedWsId && cleanCwd && Array.isArray(list)) {
    const targetKey = normalizePathKey(cleanCwd);
    const matched = list.find((ws) => normalizePathKey(ws?.path) === targetKey);
    const matchedId = extractWorkspaceEntityId(matched);
    if (isRealWorkspaceId(matchedId)) resolvedWsId = matchedId;
  }

  if (!resolvedWsId && cleanCwd && typeof registry?.create === 'function') {
    try {
      const created = await registry.create({ path: cleanCwd });
      const wsId = typeof created === 'string'
        ? created
        : (extractWorkspaceEntityId(created)
          || extractWorkspaceEntityId(created?.workspace)
          || extractWorkspaceEntityId(created?.value)
          || extractWorkspaceEntityId(created?.value?.workspace)
          || '');
      if (isRealWorkspaceId(wsId)) resolvedWsId = wsId.trim();
    } catch {}
  }

  if (resolvedWsId && !cleanCwd && Array.isArray(list)) {
    const matched = list.find((ws) => extractWorkspaceEntityId(ws) === resolvedWsId);
    if (typeof matched?.path === 'string' && matched.path.trim()) {
      cleanCwd = matched.path.trim();
    }
  }

  return { resolvedWsId, cleanCwd };
}

/**
 * 一键导出源会话完整日志 ZIP 并新建同工作区、同模型的空白续接对话（仅建会话与选模，绝不代发消息）。
 */
export async function exportAndCreateContinuationSession(ctx, {
  sessionId,
  workspaceId = '',
  cwd = '',
} = {}) {
  const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanSessionId) {
    return { ok: false, status: 400, error: '缺少 sessionId' };
  }

  // 1. 导出源会话完整日志压缩包并落盘
  const exported = await exportSessionLogZipToDisk(ctx, cleanSessionId);
  if (!exported?.ok) {
    return exported;
  }

  // 2. 解析源会话工作区与工作目录
  const { resolvedWsId, cleanCwd } = await resolveWorkspaceContext(ctx, cleanSessionId, workspaceId, cwd);

  // 3. 读取源会话当前/历史模型选择
  const selection = await readSessionModelSelection(ctx, cleanSessionId);

  // 4. 创建新空白对话（严禁发送消息）
  const sessionController = ctx?.get?.('sessionController') || ctx?.sessionController;
  if (typeof sessionController?.create !== 'function') {
    return { ok: false, status: 501, error: '当前本机 DSH 不支持创建会话' };
  }

  const candidates = [];
  if (resolvedWsId) candidates.push({ workspaceId: resolvedWsId });
  if (cleanCwd) candidates.push({ cwd: cleanCwd });
  candidates.push({});

  let newSessionId = '';
  let finalWsId = resolvedWsId;
  let finalCwd = cleanCwd;
  let lastError = '创建空白续接会话失败';

  for (const payload of candidates) {
    try {
      const res = await sessionController.create(payload);
      if (res?.ok === false || res?.result?.ok === false) {
        lastError = res?.error?.message || res?.error || res?.result?.error?.message || lastError;
        continue;
      }
      const sid = res?.sessionId || res?.value?.sessionId || res?.session?.id || res?.result?.value?.sessionId || '';
      if (typeof sid === 'string' && sid.trim()) {
        newSessionId = sid.trim();
        finalWsId = String(
          res?.workspaceId || res?.value?.workspaceId || res?.session?.workspaceId || payload.workspaceId || resolvedWsId || '',
        ).trim();
        finalCwd = String(
          res?.cwd || res?.value?.cwd || res?.session?.cwd || payload.cwd || cleanCwd || '',
        ).trim();
        break;
      }
    } catch (error) {
      lastError = error?.message || lastError;
    }
  }

  if (!newSessionId) {
    return { ok: false, status: 502, error: lastError };
  }

  // 5. 复用模型设置（失败时记录警告但不阻断续接对话创建）
  let appliedSelection = null;
  let modelWarning = '';
  if (selection) {
    if (typeof sessionController.selectModel === 'function') {
      try {
        const selectRes = await sessionController.selectModel({
          sessionId: newSessionId,
          provider: selection.provider,
          model: selection.model,
          ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
        });
        if (selectRes?.ok === false || selectRes?.result?.ok === false) {
          modelWarning = selectRes?.error?.message || selectRes?.error || selectRes?.result?.error?.message || '设置模型失败';
        } else {
          appliedSelection = { ...selection };
        }
      } catch (error) {
        modelWarning = error?.message || '设置模型异常';
      }
    } else {
      modelWarning = '当前本机 DSH 不支持设置模型';
    }
  }

  return {
    ok: true,
    exportPath: exported.filePath,
    fileName: exported.fileName,
    newSessionId,
    workspaceId: finalWsId,
    cwd: finalCwd,
    selection: appliedSelection,
    ...(modelWarning ? { modelWarning } : {}),
    draftText: buildContinuationDraftText(exported.filePath),
    pruned: exported.pruned,
  };
}
