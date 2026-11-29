import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import {
  PLUGIN_ROOT,
  getRepoRoot,
  resolveOverlaySyncRepoInfo,
  resolveOverlaySyncRepoRoot,
  resolveSyncDir,
  resolveSyncLayers,
  toLayerRelativePath,
} from './sync-repo.js';

export {
  PLUGIN_ROOT,
  REPO_ROOT,
  getRepoRoot,
  resolveOverlaySyncRepoInfo,
  resolveOverlaySyncRepoRoot,
  resolveSyncDir,
  resolveSyncLayers,
  resolveSyncRepoRoot,
} from './sync-repo.js';

/**
 * 云服务清单文件：全机器共用一份，随仓库提交。
 * 只放跨机器可复用的定义，绝不放绝对路径、运行状态或凭据。
 */
export function resolveCloudManifestPath() {
  if (process.env.DSH_AU_CLOUD_MANIFEST_PATH) return process.env.DSH_AU_CLOUD_MANIFEST_PATH;
  return path.join(resolveSyncDir(), 'cloud', 'manifest.cloud.json');
}

/** 路径字段：只有落在本仓库内才写相对路径，其余一律留空。 */
const PATH_FIELDS = new Set(['scriptPath', 'stopScriptPath', 'workdir', 'log', 'configPath', 'plist']);

/** 整组参数拒绝上云：敏感标志及本机路径不能靠删除单个参数来修补。 */
function safeCloudArgs(value) {
  if (!Array.isArray(value)) return null;
  const credentialFlag = /(?:password|passwd|token|secret|apikey|credential|cookie|authorization|auth)/i;
  const hostPath = /(?:^|[=\s,;"']|:(?!\/\/))(?:[\\/]|[A-Za-z]:[\\/]|~(?:[\\/]|$)|\$(?:HOME\b|USERPROFILE\b|\{(?:HOME|USERPROFILE)\}|env:(?:HOME|USERPROFILE)\b)|%(?:HOME|USERPROFILE|HOMEDRIVE|HOMEPATH)%)|\bfile:\/\//i;
  const credentialUrl = /:\/\/[^/?#\s]*@|[?&](?:password|passwd|token|secret|api[_-]?key|credential|cookie|authorization|auth)=/i;
  for (const arg of value) {
    if (typeof arg !== 'string' || !arg.trim()) return null;
    const flagName = arg.trim().split(/[=:\s]/, 1)[0].replace(/[-_]/g, '');
    if (credentialFlag.test(flagName) || hostPath.test(arg) || credentialUrl.test(arg)) return null;
  }
  return [...value];
}

/**
 * 把本机绝对路径转成仓库内相对路径。
 * 不在仓库内（例如 ~/Library/Logs、别的项目）就返回空串——别的机器无法复用。
 */
export function toRepoRelativePath(value, targetRepoRoot = getRepoRoot()) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || !targetRepoRoot) return '';
  const expanded = raw === '~'
    ? homedir()
    : (raw.startsWith('~/') || raw.startsWith('~\\'))
      ? path.join(homedir(), raw.slice(2))
      : raw;
  const repoRoot = path.resolve(targetRepoRoot);
  // 允许直接写仓库内相对路径（如 docs/example.md），存在就规范成 posix 相对路径。
  if (!path.isAbsolute(expanded)) {
    const candidate = path.resolve(repoRoot, expanded);
    const rel = path.relative(repoRoot, candidate);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
    return existsSync(candidate) ? rel.split(path.sep).join('/') : '';
  }
  const absolute = path.resolve(expanded);
  const relative = path.relative(repoRoot, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return '';
  // 只登记真实存在的文件或目录，避免把写错的路径同步出去。
  if (!existsSync(absolute)) return '';
  return relative.split(path.sep).join('/');
}

const SENSITIVE_QUERY_KEY_RE = /^(?:password|passwd|token|secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|credential|authorization|auth)$/i;
const RAW_CREDENTIAL_URL_RE = /:\/\/[^/?#\s]*@|[?&](?:password|passwd|token|secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|credential|authorization|auth)=/i;

function hasSensitiveQueryParam(url) {
  for (const key of url.searchParams.keys()) {
    if (SENSITIVE_QUERY_KEY_RE.test(key)) return true;
  }
  return false;
}

function sanitizeCloudHealthUrl(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (url.username || url.password || hasSensitiveQueryParam(url)) return '';
    return trimmed;
  } catch {
    return RAW_CREDENTIAL_URL_RE.test(trimmed) ? '' : trimmed;
  }
}

/**
 * 把一条已解析的服务条目压成云端字段。
 * 路径类字段在本项目内就填相对路径，否则留空；其余字段照原样写。
 */
export function buildCloudServiceEntry(svc, targetRepoRoot = getRepoRoot()) {
  const source = svc && typeof svc === 'object' ? svc : {};
  const entry = {
    name: String(source.name || ''),
    description: String(source.description || ''),
    scriptPath: toRepoRelativePath(source.scriptPath, targetRepoRoot),
    workdir: toRepoRelativePath(source.workdir, targetRepoRoot),
    // health 允许字符串或数组：数组原样保留，别被 String() 拼成 "a,b" 这种废值；含凭据的 URL 过滤掉。
    health: Array.isArray(source.health)
      ? source.health.map((url) => sanitizeCloudHealthUrl(url)).filter(Boolean)
      : sanitizeCloudHealthUrl(source.health),
    port: Number.isInteger(source.port) ? source.port : null,
    log: toRepoRelativePath(source.log, targetRepoRoot),
    // 接入文档：非必填，只在文档位于本仓库内时才写相对路径。
    doc: toRepoRelativePath(source.doc, targetRepoRoot),
    launcher: {
      // 绑定层字段叫 launchd.label，目录层叫 launcher.label，两个都兼容。
      label: String(source.launcher?.label || source.launchd?.label || ''),
    },
  };
  // 可选停止脚本复用路径脱敏；未配置时不改变旧云条目形状。
  if (Object.hasOwn(source, 'stopScriptPath')) {
    entry.stopScriptPath = toRepoRelativePath(source.stopScriptPath, targetRepoRoot);
  }
  for (const key of ['args', 'stopArgs']) {
    const args = safeCloudArgs(source[key]);
    if (args) entry[key] = args;
  }
  if (Number.isSafeInteger(source.controlTimeoutMs) && source.controlTimeoutMs > 0) {
    entry.controlTimeoutMs = source.controlTimeoutMs;
  }
  if (source.category) entry.category = String(source.category);
  if (source.control) entry.control = String(source.control);
  if (Array.isArray(source.platforms)) entry.platforms = source.platforms.map(String);
  return entry;
}

/** 规范化已下线插件 tombstone 记录：每条结构 { id, package, patchId, removedAt }。 */
function normalizeRemovedPlugins(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const [key, entry] of Object.entries(source)) {
    const id = String(key || '').trim();
    if (!id || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const pkg = typeof entry.package === 'string' ? entry.package.trim() : '';
    if (!pkg) continue;
    result[id] = {
      id,
      package: pkg,
      patchId: typeof entry.patchId === 'string' ? entry.patchId.trim() : '',
      removedAt: typeof entry.removedAt === 'string' ? entry.removedAt : '',
    };
  }
  return result;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 兼容 plugins 对象或数组写法：统一规范为按 id/package 键索引的 plain object。 */
function normalizePluginsField(rawPlugins) {
  if (Array.isArray(rawPlugins)) {
    const result = {};
    for (const item of rawPlugins) {
      if (!isPlainObject(item)) continue;
      const key = String(item.id || item.package || '').trim();
      if (!key) continue;
      result[key] = item;
    }
    return result;
  }
  return isPlainObject(rawPlugins) ? rawPlugins : {};
}

/** 按 id 去重合并设备数组，后层同名 id 覆盖前层。 */
function mergeCloudDevices(baseList, overlayList) {
  const merged = [];
  const indexById = new Map();
  for (const list of [baseList, overlayList]) {
    if (!Array.isArray(list)) continue;
    for (const device of list) {
      if (!isPlainObject(device)) continue;
      const id = typeof device.id === 'string' ? device.id.trim() : '';
      if (id && indexById.has(id)) {
        merged[indexById.get(id)] = device;
      } else {
        if (id) indexById.set(id, merged.length);
        merged.push(device);
      }
    }
  }
  return merged;
}

/** 规范化云清单结构，保留并校验 services、devices、plugins 与 removedPlugins。 */
export function normalizeCloudManifest(parsed) {
  const source = parsed && typeof parsed === 'object' ? parsed : {};
  const services = isPlainObject(source.services) ? source.services : {};
  const devices = Array.isArray(source.devices) ? source.devices : [];
  const plugins = normalizePluginsField(source.plugins);
  const removedPlugins = normalizeRemovedPlugins(source.removedPlugins);
  return {
    schemaVersion: 1,
    updatedAt: String(source.updatedAt || ''),
    services,
    devices,
    plugins,
    removedPlugins,
  };
}

/** 读取单层云清单文件，不做跨层合并；写回时仅以目标层自身内容为底。 */
function readSingleCloudManifest(filePath) {
  const empty = { schemaVersion: 1, updatedAt: '', services: {}, devices: [], plugins: {}, removedPlugins: {} };
  if (!existsSync(filePath)) return { filePath, manifest: empty, error: '' };
  try {
    const raw = readFileSync(filePath, 'utf8').trim();
    if (!raw) return { filePath, manifest: empty, error: '' };
    const parsed = JSON.parse(raw);
    return {
      filePath,
      manifest: normalizeCloudManifest(parsed),
      error: '',
    };
  } catch (err) {
    return { filePath, manifest: empty, error: err.message };
  }
}

/** 解析当前写回目标层（base / overlay）及其仓库根。 */
function resolveCloudWriteContext() {
  if (process.env.DSH_AU_CLOUD_MANIFEST_PATH) {
    return {
      singleOverride: true,
      basePath: process.env.DSH_AU_CLOUD_MANIFEST_PATH,
      baseRepoRoot: getRepoRoot(),
      overlayPath: null,
      overlayRepoRoot: null,
    };
  }
  const layers = resolveSyncLayers();
  const overlayLayer = layers.find((item) => item.layer === 'overlay') || null;
  const baseLayer = layers.find((item) => item.layer === 'base') || layers[0];
  return {
    singleOverride: false,
    basePath: path.join(baseLayer.syncDir, 'cloud', 'manifest.cloud.json'),
    baseRepoRoot: baseLayer.repoRoot,
    overlayPath: overlayLayer ? path.join(overlayLayer.syncDir, 'cloud', 'manifest.cloud.json') : null,
    overlayRepoRoot: overlayLayer ? overlayLayer.repoRoot : null,
  };
}

/**
 * 读取云清单；文件缺失或内容损坏时返回空结构，不让调用方崩。
 * 未设 DSH_AU_CLOUD_MANIFEST_PATH 时按 base → overlay 层序合并读取，后层覆盖前层。
 */
export function readCloudManifest() {
  if (process.env.DSH_AU_CLOUD_MANIFEST_PATH) {
    return readSingleCloudManifest(process.env.DSH_AU_CLOUD_MANIFEST_PATH);
  }
  const layers = resolveSyncLayers();
  if (layers.length <= 1) {
    return readSingleCloudManifest(resolveCloudManifestPath());
  }
  let merged = { schemaVersion: 1, updatedAt: '', services: {}, devices: [], plugins: {}, removedPlugins: {} };
  const errors = [];
  for (const layer of layers) {
    const layerPath = path.join(layer.syncDir, 'cloud', 'manifest.cloud.json');
    const res = readSingleCloudManifest(layerPath);
    if (res.error) errors.push(res.error);
    merged = {
      schemaVersion: 1,
      updatedAt: res.manifest.updatedAt || merged.updatedAt,
      services: { ...merged.services, ...res.manifest.services },
      devices: mergeCloudDevices(merged.devices, res.manifest.devices),
      plugins: { ...merged.plugins, ...res.manifest.plugins },
      removedPlugins: { ...merged.removedPlugins, ...res.manifest.removedPlugins },
    };
  }
  return {
    filePath: resolveCloudManifestPath(),
    manifest: merged,
    error: errors.join('; '),
  };
}

/**
 * 返回云清单中每条服务与设备的归属层映射（'base' | 'overlay'）。
 * 仅在启用叠加仓且未覆盖 DSH_AU_CLOUD_MANIFEST_PATH 时返回 hasOverlay: true，单仓模式不产生多余 UI 标记。
 */
export function readCloudManifestLayerMap() {
  if (process.env.DSH_AU_CLOUD_MANIFEST_PATH) {
    return { hasOverlay: false, services: {}, devices: {} };
  }
  const layers = resolveSyncLayers();
  const hasOverlay = layers.some((layer) => layer.layer === 'overlay');
  if (!hasOverlay) {
    return { hasOverlay: false, services: {}, devices: {} };
  }
  const services = {};
  const devices = {};
  for (const layer of layers) {
    const tag = layer.layer === 'overlay' ? 'overlay' : 'base';
    const layerPath = path.join(layer.syncDir, 'cloud', 'manifest.cloud.json');
    const { manifest } = readSingleCloudManifest(layerPath);
    for (const id of Object.keys(manifest.services || {})) {
      services[id] = tag;
    }
    for (const device of manifest.devices || []) {
      const id = typeof device?.id === 'string' ? device.id.trim() : '';
      if (id) devices[id] = tag;
    }
  }
  return { hasOverlay: true, services, devices };
}

/** 读取磁盘现有清单的原始 JSON 对象；文件缺失、损坏或缺少合法 schemaVersion 时返回 null。 */
function readExistingCloudManifestRaw(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    const raw = readFileSync(filePath, 'utf8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed) || parsed.schemaVersion !== 1) return null;
    if (Object.hasOwn(parsed, 'updatedAt') && typeof parsed.updatedAt !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCloudManifest(manifest, targetFilePath = resolveCloudManifestPath()) {
  const filePath = targetFilePath;
  const removedPlugins = normalizeRemovedPlugins(manifest.removedPlugins);
  // 构造经 JSON 语义归一化的目标业务负载（不含 updatedAt），避免 undefined 等非 JSON 字段引发假差异
  const businessPayload = JSON.parse(JSON.stringify({
    schemaVersion: 1,
    services: isPlainObject(manifest.services) ? manifest.services : {},
    devices: Array.isArray(manifest.devices) ? manifest.devices : [],
    plugins: isPlainObject(manifest.plugins) ? manifest.plugins : {},
    ...(Object.keys(removedPlugins).length > 0 ? { removedPlugins } : {}),
  }));

  const existingRaw = readExistingCloudManifestRaw(filePath);
  if (existingRaw) {
    const { updatedAt = '', ...existingBusiness } = existingRaw;
    if (isDeepStrictEqual(existingBusiness, businessPayload)) {
      // 业务内容未发生变化：跳过写盘并保留现有 updatedAt，避免产生无意义 Git diff
      return {
        filePath,
        manifest: {
          schemaVersion: 1,
          updatedAt,
          services: businessPayload.services,
          devices: businessPayload.devices,
          plugins: businessPayload.plugins,
          ...(businessPayload.removedPlugins ? { removedPlugins: businessPayload.removedPlugins } : {}),
        },
        unchanged: true,
      };
    }
  }

  mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    services: businessPayload.services,
    devices: businessPayload.devices,
    plugins: businessPayload.plugins,
    ...(businessPayload.removedPlugins ? { removedPlugins: businessPayload.removedPlugins } : {}),
  };
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o644 });
  return { filePath, manifest: payload, unchanged: false };
}

/** 云端设备定义：v3 账本的 devices 已迁到这里，只有“怎么连到那台机器”这类共享信息。 */
export function readCloudDevices() {
  return readCloudManifest().manifest.devices;
}

/**
 * 覆盖写设备定义；按归属只写回各自层，互不污染另一层的 services/plugins。
 * 启用叠加仓时，仅原先明确在 base 且未被 overlay 覆盖的设备写回 base，其余（含新增设备）一律落入 overlay。
 */
export function writeCloudDevices(devices) {
  const list = Array.isArray(devices) ? devices : [];
  const ctx = resolveCloudWriteContext();
  if (ctx.singleOverride || !ctx.overlayPath) {
    const { manifest } = readSingleCloudManifest(ctx.basePath);
    return writeCloudManifest({ ...manifest, devices: list }, ctx.basePath);
  }
  const baseData = readSingleCloudManifest(ctx.basePath).manifest;
  const overlayData = readSingleCloudManifest(ctx.overlayPath).manifest;
  const baseIds = new Set(
    (baseData.devices || [])
      .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
      .filter(Boolean),
  );
  const overlayIds = new Set(
    (overlayData.devices || [])
      .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
      .filter(Boolean),
  );
  const nextOverlayDevices = [];
  const nextBaseDevices = [];
  for (const item of list) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    // 只有原本在 base 且不在 overlay 的设备才写回 base；新增设备默认落入 overlay 防误泄
    if (id && baseIds.has(id) && !overlayIds.has(id)) nextBaseDevices.push(item);
    else nextOverlayDevices.push(item);
  }
  const baseResult = writeCloudManifest({ ...baseData, devices: nextBaseDevices }, ctx.basePath);
  if (overlayData.devices.length > 0 || nextOverlayDevices.length > 0) {
    writeCloudManifest({ ...overlayData, devices: nextOverlayDevices }, ctx.overlayPath);
  }
  return baseResult;
}

/**
 * 按设备 id 写回对应层。
 * 启用叠加仓时默认写回 overlay（防止新增私人设备落入公共主仓）；仅显式 layer='base' 或原仅存于 base 的设备写回 base。
 */
export function upsertCloudDevice(device, deviceId, options = {}) {
  const source = isPlainObject(device) ? device : {};
  const id = String(deviceId || source.id || '').trim();
  if (!id) throw new Error('同步云设备缺少设备 id');
  const nextDevice = { ...source, id };
  const ctx = resolveCloudWriteContext();
  let targetPath = ctx.basePath;
  if (!ctx.singleOverride && ctx.overlayPath && options?.layer !== 'base') {
    const overlayManifest = readSingleCloudManifest(ctx.overlayPath).manifest;
    const baseManifest = readSingleCloudManifest(ctx.basePath).manifest;
    const existsInOverlay = (overlayManifest.devices || []).some((item) => String(item?.id || '').trim() === id);
    const existsInBase = (baseManifest.devices || []).some((item) => String(item?.id || '').trim() === id);
    if (options?.layer === 'overlay' || existsInOverlay || !existsInBase) {
      targetPath = ctx.overlayPath;
    }
  }
  const { manifest } = readSingleCloudManifest(targetPath);
  const nextDevices = mergeCloudDevices(manifest.devices, [nextDevice]);
  return writeCloudManifest({ ...manifest, devices: nextDevices }, targetPath);
}

/** 从所在层移除一条云设备定义（优先从 overlay 移除，否则从 base 移除）。 */
export function removeCloudDevice(deviceId) {
  const id = String(deviceId || '').trim();
  if (!id) throw new Error('删除云设备缺少设备 id');
  const ctx = resolveCloudWriteContext();
  const candidatePaths = (!ctx.singleOverride && ctx.overlayPath)
    ? [ctx.overlayPath, ctx.basePath]
    : [ctx.basePath];
  for (const targetPath of candidatePaths) {
    const { manifest } = readSingleCloudManifest(targetPath);
    const list = Array.isArray(manifest.devices) ? manifest.devices : [];
    const nextDevices = list.filter((item) => String(item?.id || '').trim() !== id);
    if (nextDevices.length !== list.length) {
      const result = writeCloudManifest({ ...manifest, devices: nextDevices }, targetPath);
      return { removed: true, ...result };
    }
  }
  return { removed: false, ...readCloudManifest().manifest };
}

const SERVICE_LAYER_PATH_FIELDS = ['scriptPath', 'stopScriptPath', 'workdir', 'doc', 'configPath'];

/**
 * 「同步到云」：把一条服务写进归属层云清单（同 id 覆盖），防止私人服务写回公共主仓。
 * 启用叠加仓后默认写回 overlay；仅显式 layer='base'，或未命中 overlay 且路径/存量明确归属 base 时才写回 base。
 */
export function upsertCloudService(svc, serviceId, options = {}) {
  const id = String(serviceId || svc?.id || '').trim();
  if (!id) throw new Error('同步到云缺少服务 id');
  const ctx = resolveCloudWriteContext();
  let targetPath = ctx.basePath;
  let targetRepoRoot = ctx.baseRepoRoot;
  if (!ctx.singleOverride && ctx.overlayPath && ctx.overlayRepoRoot && options?.layer !== 'base') {
    const hitsOverlayPath = SERVICE_LAYER_PATH_FIELDS.some((field) => {
      const raw = typeof svc?.[field] === 'string' ? svc[field].trim() : '';
      return raw ? Boolean(toLayerRelativePath(raw, ctx.overlayRepoRoot)) : false;
    });
    const hitsBasePath = SERVICE_LAYER_PATH_FIELDS.some((field) => {
      const raw = typeof svc?.[field] === 'string' ? svc[field].trim() : '';
      if (!raw) return false;
      // 嵌套私有仓（<base>/private）物理上位于 base 内，需排除已命中 overlay 的路径
      if (toLayerRelativePath(raw, ctx.overlayRepoRoot)) return false;
      return Boolean(toLayerRelativePath(raw, ctx.baseRepoRoot));
    });
    const existsInOverlay = Boolean(readSingleCloudManifest(ctx.overlayPath).manifest.services?.[id]);
    const existsInBase = Boolean(readSingleCloudManifest(ctx.basePath).manifest.services?.[id]);
    const shouldWriteBase = options?.layer !== 'overlay'
      && !hitsOverlayPath
      && !existsInOverlay
      && (hitsBasePath || existsInBase);
    if (!shouldWriteBase) {
      targetPath = ctx.overlayPath;
      targetRepoRoot = ctx.overlayRepoRoot;
    }
  }
  const { manifest } = readSingleCloudManifest(targetPath);
  const services = { ...manifest.services, [id]: buildCloudServiceEntry(svc, targetRepoRoot) };
  return writeCloudManifest({ ...manifest, services }, targetPath);
}

/** 从云清单移除一条服务：优先从 overlay 移除，否则从 base 移除；只动目标层文件。 */
export function removeCloudService(serviceId) {
  const id = String(serviceId || '').trim();
  if (!id) throw new Error('删除云服务缺少服务 id');
  const ctx = resolveCloudWriteContext();
  const candidatePaths = (!ctx.singleOverride && ctx.overlayPath)
    ? [ctx.overlayPath, ctx.basePath]
    : [ctx.basePath];
  for (const targetPath of candidatePaths) {
    const { manifest } = readSingleCloudManifest(targetPath);
    if (!manifest.services?.[id]) continue;
    const services = { ...manifest.services };
    delete services[id];
    const result = writeCloudManifest({ ...manifest, services }, targetPath);
    return { removed: true, ...result };
  }
  return { removed: false, ...readCloudManifest().manifest };
}

/**
 * 云端插件定义：只放「这个插件是什么、从哪装、配置快照在哪」，
 * 不放槽位、绝对路径、凭据与运行状态。键是插件的公共 id。
 */
export function readCloudPlugins() {
  const plugins = readCloudManifest().manifest.plugins || {};
  return Object.entries(plugins)
    .filter(([id, plugin]) => id && plugin && typeof plugin === 'object')
    .map(([id, plugin]) => ({ id, ...plugin }));
}

/** 仅持久化可安全传给 pnpm 的 http(s) registry，拒绝路径、其它协议、userinfo 与敏感 query 参数。 */
export function normalizeNpmRegistry(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    if (url.username || url.password || hasSensitiveQueryParam(url)) return '';
    return url.href;
  } catch {
    return '';
  }
}

/** 把插件基本字段压成云端定义；snapshot 只在落在仓库内时才写相对路径。 */
function buildCloudPluginEntry(plugin, targetRepoRoot = getRepoRoot()) {
  const source = plugin && typeof plugin === 'object' ? plugin : {};
  const entry = {
    name: String(source.name || source.package || ''),
    package: String(source.package || ''),
    source: source.source === 'local' ? 'local' : 'npm',
    version: String(source.version || ''),
  };
  // 公共插件省略此字段时同步器固定官方 npm；私有源才按清单带上显式 registry。
  const registry = normalizeNpmRegistry(source.registry);
  if (entry.source === 'npm' && registry) entry.registry = registry;
  const snapshot = toRepoRelativePath(source.snapshotDir || '', targetRepoRoot);
  if (snapshot) entry.snapshot = snapshot;
  return entry;
}

/** 读取云端已下线插件 tombstone 列表。 */
export function readRemovedCloudPlugins() {
  return Object.values(readCloudManifest().manifest.removedPlugins || {});
}

/** 「同步到云」：把一条插件定义写回 base 层云清单（同 id 覆盖），同时清理对应下线记录。 */
export function upsertCloudPlugin(plugin, pluginId) {
  const id = String(pluginId || plugin?.id || '').trim();
  if (!id) throw new Error('同步到云缺少插件 id');
  const ctx = resolveCloudWriteContext();
  const { manifest } = readSingleCloudManifest(ctx.basePath);
  const nextEntry = buildCloudPluginEntry(plugin, ctx.baseRepoRoot);
  const plugins = { ...manifest.plugins, [id]: nextEntry };
  const removedPlugins = { ...(manifest.removedPlugins || {}) };
  delete removedPlugins[id];
  if (nextEntry.package) {
    for (const [remId, rem] of Object.entries(removedPlugins)) {
      if (rem?.package === nextEntry.package) delete removedPlugins[remId];
    }
  }
  return writeCloudManifest({ ...manifest, plugins, removedPlugins }, ctx.basePath);
}

/** 从 base 层云清单移除一条插件定义并写入 tombstone 记录：只动这份文件，不碰本机安装。 */
export function removeCloudPlugin(pluginId) {
  const id = String(pluginId || '').trim();
  if (!id) throw new Error('删除云插件缺少插件 id');
  const ctx = resolveCloudWriteContext();
  const { manifest } = readSingleCloudManifest(ctx.basePath);
  if (!manifest.plugins?.[id]) return { removed: false, ...readCloudManifest().manifest };
  const existing = manifest.plugins[id];
  const plugins = { ...manifest.plugins };
  delete plugins[id];
  const removedPlugins = {
    ...(manifest.removedPlugins || {}),
    [id]: {
      id,
      package: String(existing.package || ''),
      patchId: String(existing.patchId || ''),
      removedAt: new Date().toISOString(),
    },
  };
  const result = writeCloudManifest({ ...manifest, plugins, removedPlugins }, ctx.basePath);
  return { removed: true, ...result };
}
