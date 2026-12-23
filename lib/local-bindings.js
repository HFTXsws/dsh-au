import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname as osHostname } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  getRepoRoot,
  hasSyncRepo,
  resolveMachineSyncDir,
  resolveOverlaySyncRepoRoot,
  resolvePathAcrossLayers,
  syncRepoUnavailableMessage,
} from './sync-repo.js';
import { normalizeGitWatchDirs } from './git-watch.js';
import { isSameWindowGeometry, normalizeWindowGeometry } from './window-state.js';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const SYNC_DIR = path.resolve(LIB_DIR, '..', 'sync');

/** 本机目录：只放「当前用哪一份」和频繁变动的开关，整体被 .gitignore 忽略。 */
const LOCAL_DIR = path.join(SYNC_DIR, 'local');

/** 旧版固定文件名，仅用于一次性迁移。 */
const LEGACY_NAME = 'manifest.local.json';
/** 指针：只写 machineId，不写路径，目录搬家不用改。 */
const POINTER_NAME = 'active.json';
/** 开关镜像：勾选一次就变一次，必须留在本地，否则每点一下就脏一棵树。 */
const STATE_NAME = 'state.json';
/** 窗口大小与位置：拖一次窗口、换一次屏就变一次，仅存 Git 忽略的 local/ 目录。 */
const WINDOW_GEOMETRY_NAME = 'window-geometry.json';

/** 凭据类字段一律禁止出现在本机绑定里，和公共账本用同一套红线。 */
const FORBIDDEN_FIELD = /(?:password|passwd|token|secret|api[_-]?key|credential|cookie)/i;
/** 四个本机服务开关：随单机备份保存在 machines/<machineId>.json 的 services.<id> 中。 */
const RUNTIME_FLAGS = ['enabled', 'autoStartOnBoot', 'autoStartOnDsh', 'cloud'];
/** 会被写成 ~/ 缩写的本机路径字段。 */
const HOME_PATH_FIELDS = ['scriptPath', 'stopScriptPath', 'workdir', 'log', 'configPath', 'cacheDir', 'plist'];

/** 允许把本机文件指到临时目录的 env；有任意一个就不走「未配置写保护」。 */
const LOCAL_PATH_ENV_KEYS = [
  'DSH_AU_LOCAL_DIR',
  'DSH_AU_LOCAL_BINDINGS_PATH',
  'DSH_AU_LOCAL_POINTER_PATH',
  'DSH_AU_LOCAL_STATE_PATH',
  'DSH_AU_MACHINES_DIR',
];

function hasLocalPathOverride() {
  return LOCAL_PATH_ENV_KEYS.some((key) => String(process.env[key] || '').trim());
}

/** 未配置私人仓库且无 env 覆盖时，禁止往插件自带 sync/ 写本机/私人文件。 */
function isPluginSyncWriteBlocked() {
  return !hasSyncRepo() && !hasLocalPathOverride();
}

function blockedWriteResult(extra = {}) {
  return { ok: false, reason: syncRepoUnavailableMessage(), ...extra };
}

function assertCanWriteLocalFiles() {
  if (isPluginSyncWriteBlocked()) throw new Error(syncRepoUnavailableMessage());
}

/** 环境变量可整体换掉本机目录（测试与多实例用），其余路径都由它推导。 */
function localDir() {
  if (process.env.DSH_AU_LOCAL_DIR) return path.resolve(process.env.DSH_AU_LOCAL_DIR);
  const override = process.env.DSH_AU_LOCAL_BINDINGS_PATH;
  if (override) return path.dirname(path.resolve(override));
  return path.join(resolveMachineSyncDir(), 'local');
}

/** 云备份目录默认是 sync/machines（本机目录的同级），测试可用 env 单独指定。 */
function machinesDir() {
  if (process.env.DSH_AU_MACHINES_DIR) return path.resolve(process.env.DSH_AU_MACHINES_DIR);
  if (process.env.DSH_AU_LOCAL_DIR || process.env.DSH_AU_LOCAL_BINDINGS_PATH) {
    return path.join(localDir(), 'machines');
  }
  return path.join(resolveMachineSyncDir(), 'machines');
}

const pointerPath = () => (process.env.DSH_AU_LOCAL_POINTER_PATH
  ? path.resolve(process.env.DSH_AU_LOCAL_POINTER_PATH)
  : path.join(localDir(), POINTER_NAME));
const statePath = () => (process.env.DSH_AU_LOCAL_STATE_PATH
  ? path.resolve(process.env.DSH_AU_LOCAL_STATE_PATH)
  : path.join(localDir(), STATE_NAME));
const windowGeometryPath = () => (process.env.DSH_AU_LOCAL_WINDOW_GEOMETRY_PATH
  ? path.resolve(process.env.DSH_AU_LOCAL_WINDOW_GEOMETRY_PATH)
  : path.join(localDir(), WINDOW_GEOMETRY_NAME));
const legacyPath = () => (process.env.DSH_AU_LOCAL_BINDINGS_PATH
  || path.join(localDir(), LEGACY_NAME));

/**
 * 主机名 → 备份文件名。去掉 .local / .lan 这类后缀，
 * 避免同一台机器在不同网络下算出两个文件名。
 */
export function slugifyMachine(value = osHostname()) {
  const raw = String(value || '').trim().toLowerCase();
  const trimmed = raw.replace(/\.(local|lan|localdomain|home)$/u, '');
  const slug = trimmed.replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '');
  return slug || 'machine';
}

/** 一台电脑一份备份文件：machines/<machineId>.json。 */
export function machineFilePath(machineId) {
  return path.join(machinesDir(), `${machineId}.json`);
}

/** 本机窗口大小与位置文件（位于 Git 忽略的 local/ 目录）。 */
export function windowGeometryFilePath() {
  return windowGeometryPath();
}

/** 读指针；损坏或缺失都当没有，交给后续回落逻辑。 */
export function readActivePointer() {
  const filePath = pointerPath();
  if (!existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const machineId = typeof raw?.machineId === 'string' ? raw.machineId.trim() : '';
    return machineId ? { machineId, filePath, switchedAt: String(raw.switchedAt || '') } : null;
  } catch {
    return null;
  }
}

/** 写指针：只改这一个文件，不动任何备份内容。 */
export function writeActivePointer(machineId) {
  // 未配置私人仓库时绝不能在插件目录落下 active.json。
  assertCanWriteLocalFiles();
  const id = String(machineId || '').trim();
  if (!id) throw new Error('切换本机绑定缺少 machineId');
  const filePath = pointerPath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = { schemaVersion: 1, machineId: id, switchedAt: new Date().toISOString() };
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return { filePath, ...payload };
}

/** 递归拦截凭据字段，避免有人把令牌顺手写进本机绑定。 */
function assertNoSecrets(value, fieldPath = '$') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSecrets(item, `${fieldPath}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_FIELD.test(key)) {
      throw new Error(`本机绑定不得包含凭据字段：${fieldPath}.${key}`);
    }
    assertNoSecrets(child, `${fieldPath}.${key}`);
  }
}

/**
 * 若路径位于私人仓库或插件目录内部，换算为仓库相对路径（统一使用 / 分隔符）；
 * 已经是仓库相对路径的直接归一分隔符；不在仓库内则返回空串。
 */
export function toRepoRelativePath(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (
    !raw.startsWith('/')
    && !raw.startsWith('\\')
    && !raw.startsWith('~')
    && !/^[A-Za-z]:[\\/]/.test(raw)
    && !raw.startsWith('%')
  ) {
    const normalized = raw.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (normalized && !normalized.startsWith('..')) return normalized;
  }
  const expanded = expandHome(raw);
  const resolved = path.resolve(expanded);
  const candidateRoots = [];
  const overlayRoot = resolveOverlaySyncRepoRoot();
  if (overlayRoot) candidateRoots.push(path.resolve(overlayRoot));
  candidateRoots.push(path.resolve(getRepoRoot()));

  const isWin = process.platform === 'win32';
  const resolvedCmp = isWin ? resolved.toLowerCase() : resolved;
  for (const repoRoot of candidateRoots) {
    const repoCmp = isWin ? repoRoot.toLowerCase() : repoRoot;
    if (resolvedCmp.startsWith(`${repoCmp}${path.sep}`)) {
      return resolved.slice(repoRoot.length + 1).replace(/\\/g, '/');
    }
  }
  return '';
}

/**
 * 归一化本机绑定里的路径：
 * 1. 私人同步仓库或插件目录内的路径直接记录为仓库相对路径；
 * 2. 家目录下的仓库外路径写成 ~/，避免暴露用户名；
 * 3. 其它任意路径统一用 / 分隔符原样保留。
 */
export function toHomeRelative(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  const repoRelative = toRepoRelativePath(raw);
  if (repoRelative) return repoRelative;
  const home = homedir();
  if (home && (raw === home)) return '~';
  // 云备份统一用 /，避免 Windows 把可提交的 ~/ 路径写成平台专属的 ~\\。
  if (home && raw.startsWith(`${home}${path.sep}`)) return `~${raw.slice(home.length).replace(/\\/g, '/')}`;
  if (home) {
    const homeSlash = home.replace(/\\/g, '/');
    const rawSlash = raw.replace(/\\/g, '/');
    if (rawSlash.startsWith(`${homeSlash}/`)) return `~${rawSlash.slice(homeSlash.length)}`;
  }
  return raw;
}

/** ~/ 展开回绝对路径；其它写法原样返回，避免把仓库相对路径当成本机路径。 */
export function expandHome(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (raw === '~') return homedir();
  // 兼容旧版 Windows 已写入的 ~\\，新写入则始终使用跨平台的 ~/。
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(homedir(), raw.slice(2));
  return raw;
}

/**
 * 将本机绑定中的路径展开为当前机器可直接执行的绝对路径：
 * - 仓库内相对路径相对私人仓库根（或插件根）展开；
 * - ~/ 展开到当前用户家目录；
 * - 任意绝对路径（Windows 盘符路径或 POSIX / 路径）保持原样。
 */
export function expandLocalPath(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (raw === '~') return homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    const repoRel = toRepoRelativePath(raw);
    if (repoRel) {
      const candidate = resolvePathAcrossLayers(repoRel);
      if (candidate && existsSync(candidate)) return candidate;
    }
    return path.join(homedir(), raw.slice(2));
  }
  if (path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('/')) {
    return raw;
  }
  return resolvePathAcrossLayers(raw);
}

/**
 * 把一条云服务定义换算成本机绑定条目（「接入本机」时用）。
 * 仓库内的路径直接保持仓库相对路径；
 * 仓库外路径在家目录下写成 ~/，其余保持绝对路径并统一使用 / 分隔符；
 * launcher.label 只在 macOS 上保留；分类不进绑定，控制策略保留为本机安全限制。
 */
export function cloudDefinitionToLocalBinding(definition, platform = process.platform) {
  const source = definition && typeof definition === 'object' ? definition : {};
  const toLocalPath = (value) => {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return '';
    const repoRelative = toRepoRelativePath(raw);
    if (repoRelative) return repoRelative;
    const absolute = (path.isAbsolute(raw) || raw.startsWith('~')) ? expandHome(raw) : resolvePathAcrossLayers(raw);
    // 统一用 /：绑定文件随仓库提交，不该带平台专属的反斜杠。
    return toHomeRelative(absolute).replace(/\\/g, '/');
  };
  const entry = {};
  if (Object.hasOwn(source, 'control')) entry.control = restrictServiceControl('full', source.control);
  if (typeof source.name === 'string' && source.name) entry.name = source.name;
  if (typeof source.description === 'string' && source.description) entry.description = source.description;
  const scriptPath = toLocalPath(source.scriptPath);
  if (scriptPath) entry.scriptPath = scriptPath;
  // 独立停止脚本与启动参数只传递声明过的类型，不把对象转成命令行文本。
  const stopScriptPath = toLocalPath(source.stopScriptPath);
  // 云端可能将外部停止路径留空；保留声明，避免接入后降级为杀端口进程。
  if (Object.hasOwn(source, 'stopScriptPath')) entry.stopScriptPath = stopScriptPath;
  for (const key of ['args', 'stopArgs']) {
    const args = normalizeControlArgs(source[key]);
    if (args) entry[key] = args;
  }
  if (Number.isSafeInteger(source.controlTimeoutMs) && source.controlTimeoutMs > 0) {
    entry.controlTimeoutMs = source.controlTimeoutMs;
  }
  const health = normalizeHealth(source.health);
  if (health) entry.health = health;
  if (Number.isInteger(source.port)) entry.port = source.port;
  const log = toLocalPath(source.log);
  if (log) entry.log = log;
  // doc 本来就是仓库相对路径，原样保留。
  if (typeof source.doc === 'string' && source.doc) entry.doc = source.doc;
  const label = typeof source.launcher?.label === 'string' ? source.launcher.label.trim() : '';
  if (label && platform === 'darwin') entry.launcher = { label };
  if (typeof source.controller === 'string' && source.controller.trim()) {
    entry.controller = source.controller.trim();
  }
  if (typeof source.platformController === 'string' && source.platformController.trim()) {
    entry.platformController = source.platformController.trim();
  }
  return entry;
}

/** 本机或云端控制策略只能收紧既有权限；未知策略默认只读，不能放宽共享依赖保护。 */
export function restrictServiceControl(current, requested) {
  const modes = ['view', 'start-only', 'full'];
  const currentLevel = modes.indexOf(current);
  const requestedLevel = modes.indexOf(requested);
  return currentLevel < 0 || requestedLevel < 0 ? 'view' : modes[Math.min(currentLevel, requestedLevel)];
}

/** 归一化一条服务绑定：保留四个布尔开关，并将本机路径字段缩成 ~/ 或仓库相对路径。 */
function normalizeMachineServiceEntry(service) {
  if (!service || typeof service !== 'object') return {};
  const next = {};
  for (const [key, value] of Object.entries(service)) {
    if (RUNTIME_FLAGS.includes(key)) {
      if (typeof value === 'boolean') next[key] = value;
      continue;
    }
    if (HOME_PATH_FIELDS.includes(key) && typeof value === 'string') {
      next[key] = toHomeRelative(value);
      continue;
    }
    next[key] = value;
  }
  return next;
}

/**
 * 本机绑定文件解析顺序：
 * 1. 环境变量（测试与多实例隔离，最高优先级）
 * 2. 指针 active.json 指向的云备份
 * 3. 旧版 sync/local/manifest.local.json（迁移前）
 * 4. 本机主机名对应的云备份
 * 5. 该主机名将要写入的云备份路径（文件还没建）
 */
export function resolveLocalBindingsPath(targetHostname = osHostname()) {
  if (process.env.DSH_AU_LOCAL_BINDINGS_PATH) return process.env.DSH_AU_LOCAL_BINDINGS_PATH;

  const pointer = readActivePointer();
  if (pointer) {
    const filePath = machineFilePath(pointer.machineId);
    if (existsSync(filePath)) return filePath;
  }

  const legacy = legacyPath();
  if (existsSync(legacy)) return legacy;

  const hostFile = machineFilePath(slugifyMachine(targetHostname));
  if (existsSync(hostFile)) return hostFile;
  return hostFile;
}

/** 读一份云备份；不存在返回空表，不视为错误。 */
function readMachineFile(filePath) {
  if (!existsSync(filePath)) return { filePath, raw: null };
  try {
    return { filePath, raw: JSON.parse(readFileSync(filePath, 'utf8')) };
  } catch (err) {
    return { filePath, raw: null, error: err.message };
  }
}

/** 机器备份里的本机偏好与设置字段：其它写路径必须原样保留。 */
const PRESERVED_EXTRA_FIELDS = [
  'shortcutOverrides',
  'modelShortcuts',
  'disconnectRemotesOnLock',
  'cloudSync',
  'syncRepoRoot',
  'gitWatchDirs',
  'sidebarExtensions',
  'officialSettingsBackup',
  'pluginConfigs',
];

/** 读已有备份里的偏好与设置字段，避免保存收藏或插件名单时把它们抹掉。 */
function readPreservedFields(filePath) {
  const raw = readMachineFile(filePath).raw;
  if (!raw || typeof raw !== 'object') return {};
  const fields = {};
  for (const key of PRESERVED_EXTRA_FIELDS) {
    if (key === 'disconnectRemotesOnLock') {
      if (typeof raw[key] === 'boolean') fields[key] = raw[key];
      continue;
    }
    if (key === 'syncRepoRoot') {
      if (typeof raw[key] === 'string' && raw[key].trim()) fields[key] = raw[key].trim();
      continue;
    }
    if (key === 'gitWatchDirs') {
      if (Array.isArray(raw[key])) fields[key] = normalizeGitWatchDirs(raw[key]);
      continue;
    }
    if (raw[key] && typeof raw[key] === 'object' && !Array.isArray(raw[key])) fields[key] = raw[key];
  }
  return fields;
}

/** 剥离仅反映写入/采样时刻的易变字段（顶层 updatedAt 与已迁出的 windowGeometry），用于幂等写盘比对。 */
function stripVolatileMachineTimestamps(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const copy = { ...raw };
  delete copy.updatedAt;
  delete copy.windowGeometry;
  return copy;
}

/** 按 JSON 语义递归判断两个值是否相等（忽略对象键顺序与 undefined 属性）。 */
function isSameMachineJsonValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return false;
  if (aIsArray) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!isSameMachineJsonValue(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((key) => a[key] !== undefined);
  const keysB = Object.keys(b).filter((key) => b[key] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || b[key] === undefined) return false;
    if (!isSameMachineJsonValue(a[key], b[key])) return false;
  }
  return true;
}

/** 写一份云备份：保留四个开关、路径缩成 ~/，再落盘；不写入易变时间戳（updatedAt / windowGeometry.savedAt），避免 A→B→A 往返产生无意义 Git diff。 */
function writeMachineFile(filePath, machine) {
  assertCanWriteLocalFiles();
  const services = {};
  for (const [id, service] of Object.entries(machine.services || {})) {
    services[id] = normalizeMachineServiceEntry(service);
  }
  const pluginBundleOrder = normalizePlugins(machine.pluginBundleOrder);
  const preserved = readPreservedFields(filePath);
  const payload = {
    schemaVersion: 2,
    machineId: machine.machineId,
    displayName: machine.displayName || machine.machineId,
    hostname: machine.hostname || '',
    platform: machine.platform || process.platform,
    menuFavorites: normalizeMenuFavorites(machine.menuFavorites),
    // 只记「这台电脑接过哪些云插件」，不记启用状态：插件是 npm 包，换机时照单重连而不是自动安装。
    plugins: normalizePlugins(machine.plugins),
    ...(pluginBundleOrder.length ? { pluginBundleOrder } : {}),
    services,
    ...preserved,
    // 本机偏好显式传入时覆盖旧值；没传就沿用 preserved 读到的内容。
    ...(machine.shortcutOverrides !== undefined ? { shortcutOverrides: machine.shortcutOverrides } : {}),
    ...(machine.modelShortcuts !== undefined ? { modelShortcuts: machine.modelShortcuts } : {}),
  };
  delete payload.updatedAt;
  // 窗口大小位置已迁往 Git 忽略的 local/window-geometry.json，绝不写入受 Git 跟踪的 machines/<machineId>.json
  delete payload.windowGeometry;
  if (typeof machine.disconnectRemotesOnLock === 'boolean') {
    payload.disconnectRemotesOnLock = machine.disconnectRemotesOnLock;
  }
  if (machine.cloudSync !== undefined) {
    if (machine.cloudSync === null) delete payload.cloudSync;
    else if (machine.cloudSync && typeof machine.cloudSync === 'object' && !Array.isArray(machine.cloudSync)) {
      payload.cloudSync = machine.cloudSync;
    }
  }
  if (machine.syncRepoRoot !== undefined) {
    if (machine.syncRepoRoot === null || machine.syncRepoRoot === '') delete payload.syncRepoRoot;
    else if (typeof machine.syncRepoRoot === 'string' && machine.syncRepoRoot.trim()) {
      payload.syncRepoRoot = machine.syncRepoRoot.trim();
    }
  }
  if (machine.gitWatchDirs !== undefined) {
    if (machine.gitWatchDirs === null) delete payload.gitWatchDirs;
    else if (Array.isArray(machine.gitWatchDirs)) {
      const normalizedDirs = normalizeGitWatchDirs(machine.gitWatchDirs);
      if (normalizedDirs.length > 0) payload.gitWatchDirs = normalizedDirs;
      else delete payload.gitWatchDirs;
    }
  }
  if (machine.sidebarExtensions !== undefined) {
    if (machine.sidebarExtensions === null) delete payload.sidebarExtensions;
    else {
      const sanitized = sanitizeSidebarExtensions(machine.sidebarExtensions);
      if (sanitized) payload.sidebarExtensions = sanitized;
    }
  }
  if (machine.officialSettingsBackup !== undefined) {
    if (machine.officialSettingsBackup === null) delete payload.officialSettingsBackup;
    else {
      const sanitized = sanitizeOfficialSettingsBackup(machine.officialSettingsBackup);
      if (sanitized && Object.keys(sanitized).length > 0) payload.officialSettingsBackup = sanitized;
      else if (sanitized) delete payload.officialSettingsBackup;
    }
  }
  if (machine.pluginConfigs !== undefined) {
    if (machine.pluginConfigs === null) delete payload.pluginConfigs;
    else {
      const sanitized = sanitizePluginConfigs(machine.pluginConfigs);
      if (sanitized && Object.keys(sanitized).length > 0) payload.pluginConfigs = sanitized;
      else if (sanitized) delete payload.pluginConfigs;
    }
  }
  assertNoSecrets(payload);
  // 幂等保护：文件已存在且业务内容（忽略顶层 updatedAt 与 windowGeometry.savedAt）未变时跳过写盘，避免空刷 Git diff。
  const existingRaw = readMachineFile(filePath).raw;
  const hadLegacyWindowGeometry = Boolean(existingRaw && typeof existingRaw === 'object' && Object.hasOwn(existingRaw, 'windowGeometry'));
  if (!hadLegacyWindowGeometry && existingRaw && typeof existingRaw === 'object' && !Array.isArray(existingRaw)) {
    const prevBusiness = stripVolatileMachineTimestamps(existingRaw);
    const nextBusiness = stripVolatileMachineTimestamps(payload);
    if (isSameMachineJsonValue(prevBusiness, nextBusiness)) {
      return { filePath, payload: existingRaw, unchanged: true };
    }
  }
  mkdirSync(path.dirname(filePath), { recursive: true });
  // 保留既有文件的换行风格（Windows 下 Git core.autocrlf=true 检出为 CRLF 时不强写成 LF，杜绝纯换行符幽灵 diff）
  let eol = '\n';
  if (existsSync(filePath)) {
    try {
      const existingText = readFileSync(filePath, 'utf8');
      if (existingText.includes('\r\n')) eol = '\r\n';
    } catch {}
  }
  const serialized = `${JSON.stringify(payload, null, 2)}\n`.replace(/\n/g, eol);
  writeFileSync(filePath, serialized, 'utf8');
  return { filePath, payload, unchanged: false };
}

/** 解析指定 machineId 对应的单机备份文件路径（兼容测试 DSH_AU_LOCAL_BINDINGS_PATH 覆盖）。 */
function resolveMachineFileForId(machineId = '') {
  const id = machineId || readActivePointer()?.machineId || slugifyMachine(osHostname());
  if (machineId) {
    const candidate = machineFilePath(id);
    if (existsSync(candidate)) return { id, filePath: candidate };
    if (process.env.DSH_AU_LOCAL_BINDINGS_PATH) return { id, filePath: process.env.DSH_AU_LOCAL_BINDINGS_PATH };
    return { id, filePath: candidate };
  }
  return { id, filePath: resolveLocalBindingsPath() };
}

/** 读取旧 local/state.json 中指定机器的服务开关映射（仅用于向后兼容回退与一次性迁移）。 */
function readLegacyStateServices(machineId) {
  const sPath = statePath();
  if (!existsSync(sPath)) return { stateFilePath: null, services: {}, rawServices: {} };
  try {
    const raw = JSON.parse(readFileSync(sPath, 'utf8'));
    const entry = raw?.machines?.[machineId];
    const services = entry?.services && typeof entry.services === 'object' ? entry.services : {};
    return { stateFilePath: sPath, services, rawServices: services };
  } catch {
    return { stateFilePath: sPath, services: {}, rawServices: {} };
  }
}

/**
 * 读本机服务开关：
 * 1. 优先从 machines/<machineId>.json 的 services.<id> 读取四个布尔开关；
 * 2. 若某服务缺少某开关字段，回退读取旧 local/state.json 中对应布尔值；
 * 3. 都没有则默认 false。
 */
export function loadLocalBindingState(machineId = '') {
  const { id, filePath } = resolveMachineFileForId(machineId);
  const { stateFilePath: legacyStateFile, services: legacyServices } = readLegacyStateServices(id);
  let machineServices = {};
  let error = '';
  if (existsSync(filePath)) {
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8'));
      if (raw?.services && typeof raw.services === 'object') machineServices = raw.services;
    } catch (err) {
      error = err.message;
    }
  }
  const allIds = new Set([...Object.keys(machineServices), ...Object.keys(legacyServices)]);
  const services = {};
  const persistedServiceIds = [];
  for (const serviceId of allIds) {
    const mSvc = machineServices[serviceId];
    const lSvc = legacyServices[serviceId];
    const entry = {};
    let hasPersisted = false;
    for (const key of RUNTIME_FLAGS) {
      if (mSvc && typeof mSvc[key] === 'boolean') {
        entry[key] = mSvc[key];
        hasPersisted = true;
      } else if (lSvc && typeof lSvc[key] === 'boolean') {
        entry[key] = lSvc[key];
        hasPersisted = true;
      } else {
        entry[key] = false;
      }
    }
    if (hasPersisted) persistedServiceIds.push(serviceId);
    services[serviceId] = entry;
  }
  const result = {
    filePath: existsSync(filePath) ? filePath : (legacyStateFile || filePath),
    legacyStateFile,
    machineId: id,
    services,
    persistedServiceIds,
  };
  if (error) result.error = error;
  return result;
}

let migrationChecked = false;

/**
 * 一次性迁移：把旧版固定文件名里的内容迁成「单机备份 + 指针」。
 * 四个开关直接保留在 machines/<machineId>.json 中，旧文件保留为 manifest.local.json.bak。
 */
export function ensureLocalBindingMigrated(targetHostname = osHostname()) {
  // 未配置时连一次性迁移也不能写插件 sync/。
  if (isPluginSyncWriteBlocked()) return { migrated: false, reason: 'sync-repo-unavailable' };
  if (process.env.DSH_AU_LOCAL_BINDINGS_PATH) return { migrated: false, reason: 'env-override' };
  const pointer = readActivePointer();
  if (pointer && existsSync(machineFilePath(pointer.machineId))) {
    return { migrated: false, reason: 'pointer-ok', machineId: pointer.machineId };
  }
  const legacy = legacyPath();
  if (!existsSync(legacy)) return { migrated: false, reason: 'no-legacy' };

  let parsed;
  try {
    parsed = JSON.parse(readFileSync(legacy, 'utf8'));
  } catch (err) {
    return { migrated: false, reason: 'legacy-broken', error: err.message };
  }

  const machineId = slugifyMachine(parsed?.hostname || targetHostname);
  const filePath = machineFilePath(machineId);
  const existing = readMachineFile(filePath).raw;
  const machine = {
    machineId,
    // 已有同名备份（从别的电脑拉下来）时不覆盖它，只把本机服务并进去。
    displayName: existing?.displayName || parsed?.displayName || String(parsed?.hostname || machineId),
    hostname: String(parsed?.hostname || targetHostname),
    platform: existing?.platform || String(parsed?.platform || process.platform),
    menuFavorites: Array.isArray(parsed?.menuFavorites) ? parsed.menuFavorites : existing?.menuFavorites,
    services: { ...(existing?.services || {}), ...(parsed?.services || {}) },
  };
  // 凭据红线同样管着迁移：旧文件里有 token 就整体不动，别把红线绕过去。
  try {
    writeMachineFile(filePath, machine);
  } catch (err) {
    return { migrated: false, reason: 'legacy-rejected', error: err.message };
  }

  writeActivePointer(machineId);
  try {
    renameSync(legacy, `${legacy}.bak`);
  } catch { /* 改名失败不影响新结构可用，旧文件留着也不碍事 */ }
  return { migrated: true, machineId, filePath };
}

/** 进程内只尝试一次迁移，读路径不该反复碰磁盘。 */
function migrateOnce(targetHostname) {
  if (migrationChecked) return null;
  migrationChecked = true;
  try {
    return ensureLocalBindingMigrated(targetHostname);
  } catch {
    return null;
  }
}

/**
 * 读取本机绑定。文件不存在时返回空表，不视为错误；
 * 解析失败或含凭据字段时返回 error，由调用方决定是降级还是提示。
 */
export function loadLocalBindings(targetHostname = osHostname(), options = {}) {
  // 未配置且无 env 覆盖：不迁移、不读插件 sync/，给调用方一个空表。
  if (isPluginSyncWriteBlocked()) {
    return {
      filePath: '',
      machineId: slugifyMachine(targetHostname),
      services: {},
      plugins: [],
      pluginBundleOrder: [],
      flags: {},
      exists: false,
      unconfigured: true,
    };
  }
  // 体检只读原始事实；正常插件加载仍保留原有一次性迁移行为。
  if (options.migrate !== false) migrateOnce(targetHostname);
  const filePath = resolveLocalBindingsPath(targetHostname);
  const machineId = readActivePointer()?.machineId || slugifyMachine(targetHostname);
  if (!existsSync(filePath)) return { filePath, machineId, services: {}, plugins: [], pluginBundleOrder: [], flags: {}, exists: false };
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    assertNoSecrets(raw);
    let services = raw?.services && typeof raw.services === 'object' ? raw.services : {};
    // 一次性兼容迁移：若 machines/<machineId>.json 中某服务缺少开关字段而旧 local/state.json 中有记录，则合并写入机器备份。
    if (options.migrate !== false && Object.keys(services).length > 0) {
      const { services: legacyServices } = readLegacyStateServices(machineId);
      if (Object.keys(legacyServices).length > 0) {
        let migratedAny = false;
        const nextServices = { ...services };
        for (const [serviceId, svc] of Object.entries(services)) {
          if (!svc || typeof svc !== 'object') continue;
          const legacySvc = legacyServices[serviceId];
          if (!legacySvc || typeof legacySvc !== 'object') continue;
          const missingAnyFlag = RUNTIME_FLAGS.some((key) => typeof svc[key] !== 'boolean');
          const legacyHasFlag = RUNTIME_FLAGS.some((key) => typeof legacySvc[key] === 'boolean');
          if (!missingAnyFlag || !legacyHasFlag) continue;
          const mergedSvc = { ...svc };
          for (const key of RUNTIME_FLAGS) {
            if (typeof mergedSvc[key] !== 'boolean') {
              mergedSvc[key] = typeof legacySvc[key] === 'boolean' ? legacySvc[key] : false;
            }
          }
          nextServices[serviceId] = mergedSvc;
          migratedAny = true;
        }
        if (migratedAny) {
          try {
            const { payload } = writeMachineFile(filePath, {
              ...raw,
              machineId: raw?.machineId || machineId,
              services: nextServices,
            });
            services = payload.services;
          } catch { /* 合并写回失败不阻塞读取，后续仍可通过 loadLocalBindingState 回退 */ }
        }
      }
    }
    return {
      filePath,
      machineId,
      services,
      plugins: normalizePlugins(raw?.plugins),
      pluginBundleOrder: normalizePlugins(raw?.pluginBundleOrder),
      flags: loadLocalBindingState(machineId).services,
      displayName: String(raw?.displayName || ''),
      hostname: raw?.hostname || '',
      exists: true,
    };
  } catch (err) {
    return { filePath, machineId, services: {}, plugins: [], pluginBundleOrder: [], flags: {}, exists: true, error: err.message };
  }
}

/** 收藏项一律是两位菜单序号；归一化时顺手去重，脏数据直接丢弃。 */
export function normalizeMenuFavorites(favorites) {
  if (!Array.isArray(favorites)) return [];
  return [...new Set(favorites.filter((code) => typeof code === 'string' && /^\d{2}$/.test(code)))];
}

/** 插件名单只记包名/id 字符串：去空、去重，保持写入顺序。 */
export function normalizePlugins(plugins) {
  if (!Array.isArray(plugins)) return [];
  return [...new Set(plugins
    .filter((id) => typeof id === 'string')
    .map((id) => id.trim())
    .filter(Boolean))];
}

/**
 * 读取本机常用收藏。字段缺失时返回 favorites: null，由调用方回落到旧配置文件；
 * 文件不存在不算错误——换电脑后本来就没有绑定。
 */
export function loadMenuFavorites(targetHostname = osHostname()) {
  if (isPluginSyncWriteBlocked()) return { filePath: '', favorites: null, exists: false, unconfigured: true };
  migrateOnce(targetHostname);
  const filePath = resolveLocalBindingsPath(targetHostname);
  if (!existsSync(filePath)) return { filePath, favorites: null, exists: false };
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    assertNoSecrets(raw);
    if (!Array.isArray(raw?.menuFavorites)) return { filePath, favorites: null, exists: true };
    return { filePath, favorites: normalizeMenuFavorites(raw.menuFavorites), exists: true };
  } catch (err) {
    return { filePath, favorites: null, exists: true, error: err.message };
  }
}

/**
 * 把常用收藏写进当前云备份：一机一份，收藏不再跨电脑共享。
 * 文件不存在时按最小骨架新建，只写收藏，不伪造任何服务绑定。
 */
export function saveMenuFavorites(favorites, targetHostname = osHostname(), options = {}) {
  if (isPluginSyncWriteBlocked()) return blockedWriteResult();
  migrateOnce(targetHostname);
  const filePath = resolveLocalBindingsPath(targetHostname);
  const normalized = normalizeMenuFavorites(favorites);
  try {
    const existing = existsSync(filePath) ? JSON.parse(readFileSync(filePath, 'utf8')) : null;
    const machineId = existing?.machineId || readActivePointer()?.machineId || slugifyMachine(targetHostname);
    const { payload } = writeMachineFile(filePath, {
      machineId,
      displayName: existing?.displayName,
      hostname: existing?.hostname || targetHostname,
      platform: existing?.platform,
      menuFavorites: normalized,
      // 调用方给了插件名单就用新的，没给就保留原样，别把已有记录抹掉。
      plugins: options.plugins === undefined ? existing?.plugins : options.plugins,
      pluginBundleOrder: options.pluginBundleOrder === undefined ? existing?.pluginBundleOrder : options.pluginBundleOrder,
      // 写备份时必须带上原有服务，否则一次收藏保存就把服务绑定清空。
      services: existing?.services || {},
    });
    assertNoSecrets(payload);
    return { ok: true, filePath, favorites: normalized, plugins: payload.plugins };
  } catch (err) {
    return { ok: false, filePath, reason: err.message };
  }
}

/**
 * 刷新当前云备份里的插件名单与加载顺序：默认备份不存在就什么都不做；
 * 若显式传入 createIfMissing: true（如用户点击「一键备份本机全部插件」），则按最小骨架新建本机备份。
 */
export function updateMachinePlugins(pluginIds, targetHostname = osHostname(), options = {}) {
  if (isPluginSyncWriteBlocked()) return blockedWriteResult();
  migrateOnce(targetHostname);
  const filePath = resolveLocalBindingsPath(targetHostname);
  const exists = existsSync(filePath);
  if (!exists && options.createIfMissing !== true) return { ok: true, skipped: true, filePath };
  try {
    const existing = exists ? JSON.parse(readFileSync(filePath, 'utf8')) : null;
    const machineId = existing?.machineId || readActivePointer()?.machineId || slugifyMachine(targetHostname);
    const plugins = normalizePlugins(pluginIds);
    const previous = normalizePlugins(existing?.plugins);
    const nextBundleOrder = options.bundleOrder === undefined
      ? normalizePlugins(existing?.pluginBundleOrder)
      : normalizePlugins(options.bundleOrder);
    const previousBundleOrder = normalizePlugins(existing?.pluginBundleOrder);
    const samePlugins = exists
      && previous.length === plugins.length
      && previous.every((id, i) => id === plugins[i]);
    const sameOrder = exists
      && previousBundleOrder.length === nextBundleOrder.length
      && previousBundleOrder.every((pkg, i) => pkg === nextBundleOrder[i]);
    if (samePlugins && sameOrder) {
      return { ok: true, changed: false, filePath, plugins, pluginBundleOrder: nextBundleOrder };
    }
    const { payload } = writeMachineFile(filePath, {
      ...(existing || {}),
      machineId,
      displayName: existing?.displayName || String(targetHostname || machineId),
      hostname: existing?.hostname || String(targetHostname || ''),
      platform: existing?.platform || process.platform,
      plugins,
      pluginBundleOrder: nextBundleOrder,
      services: existing?.services || {},
    });
    return {
      ok: true,
      changed: true,
      filePath,
      plugins: payload.plugins,
      pluginBundleOrder: payload.pluginBundleOrder || [],
    };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/** 参数只保留非空字符串，保留原始空格以免改变命令行语义。 */
function normalizeControlArgs(value) {
  if (!Array.isArray(value)) return null;
  return value.filter((arg) => typeof arg === 'string' && arg.trim());
}

/** 健康地址允许写字符串或数组：统一成「字符串」或「非空字符串数组」，空值一律返回空串。 */
function normalizeHealth(health) {
  if (Array.isArray(health)) {
    const list = health
      .filter((url) => typeof url === 'string' && url.trim())
      .map((url) => url.trim());
    return list.length ? list : '';
  }
  return typeof health === 'string' && health.trim() ? health.trim() : '';
}

/** 从健康地址里取端口，省得再单独维护一份 port 字段；数组取第一个能解析出端口的。 */
function portFromHealth(health) {
  const list = Array.isArray(health) ? health : [health];
  for (const url of list) {
    if (typeof url !== 'string' || !url) continue;
    try {
      const parsed = new URL(url);
      if (parsed.port) return Number(parsed.port);
      return parsed.protocol === 'https:' ? 443 : 80;
    } catch { /* 这条地址写坏了就继续看下一条 */ }
  }
  return null;
}

/** launchd 的 plist 位置由标签推导，标签以外的路径不单独存。 */
function plistFromLabel(label) {
  if (!label) return '';
  return path.join(process.env.HOME || '', 'Library', 'LaunchAgents', `${label}.plist`);
}

/** 仓库内路径缩成仓库相对路径，家目录下的路径缩成 ~/ 开头，面板显示更短且不暴露用户名。 */
function shortHomePath(targetPath) {
  const repoRelative = toRepoRelativePath(targetPath);
  if (repoRelative) return repoRelative;
  const home = homedir();
  if (home && targetPath.startsWith(`${home}${path.sep}`)) {
    // 面板与云备份都展示统一的 ~/ 形式，不能泄露 Windows 的路径分隔符。
    return `~${targetPath.slice(home.length).replace(/\\/g, '/')}`;
  }
  return targetPath;
}

/**
 * 把本机绑定合并到目录条目上。绑定只存「不能推导」的事实：
 * 脚本路径、健康地址、日志位置、launchd 标签、中文描述和四个状态位。
 * 脚本名、工作目录、端口、plist 路径都由这些字段推导，避免同一信息写两遍。
 * 备份里的路径支持仓库内相对路径、~/ 缩写或任意绝对路径，这里展开成绝对路径再交给执行层。
 */
export function applyLocalBinding(entry, services = loadLocalBindings().services, flags = loadLocalBindingState().services) {
  if (!entry) return entry;
  const bound = services?.[entry.id];
  if (!bound || typeof bound !== 'object') return entry;
  const rawScriptPath = typeof bound.scriptPath === 'string' ? bound.scriptPath.trim() : '';
  const scriptPath = expandLocalPath(rawScriptPath);
  const stopScriptPath = expandLocalPath(bound.stopScriptPath);
  const args = normalizeControlArgs(bound.args);
  const stopArgs = normalizeControlArgs(bound.stopArgs);
  const health = normalizeHealth(bound.health);
  const label = typeof bound.launcher?.label === 'string' ? bound.launcher.label : '';
  const log = expandLocalPath(typeof bound.log === 'string' ? bound.log : '');
  const configPath = expandLocalPath(typeof bound.configPath === 'string' ? bound.configPath : '');
  const cacheDir = expandLocalPath(typeof bound.cacheDir === 'string' ? bound.cacheDir : '');
  const derivedPort = portFromHealth(health);
  // 开关以本地镜像为准；镜像还没这一条时回落到旧文件里内联的字段。
  const state = flags?.[entry.id] || {};
  const flag = (key) => (typeof state[key] === 'boolean' ? state[key] : bound[key] === true);
  return {
    ...entry,
    ...(Object.hasOwn(bound, 'control') ? {
      control: restrictServiceControl(entry.control || (scriptPath || label ? 'full' : 'view'), bound.control),
    } : {}),
    ...(typeof bound.name === 'string' && bound.name ? { name: bound.name } : {}),
    ...(scriptPath ? {
      scriptPath,
      scriptName: path.basename(scriptPath),
      workdir: path.dirname(scriptPath),
      // 面板里显示 ~ 缩写版，路径短一截也不暴露用户名；实际执行仍用绝对路径。
      scriptPathShort: shortHomePath(scriptPath),
    } : {}),
    // 停止入口不参与 cwd 推导；仍以启动脚本所在目录为准。
    ...(Object.hasOwn(bound, 'stopScriptPath') ? { stopScriptPath } : {}),
    ...(args ? { args } : {}),
    ...(stopArgs ? { stopArgs } : {}),
    ...(Number.isSafeInteger(bound.controlTimeoutMs) && bound.controlTimeoutMs > 0
      ? { controlTimeoutMs: bound.controlTimeoutMs } : {}),
    ...(health ? { health } : {}),
    ...(derivedPort ? { port: derivedPort } : {}),
    ...(log ? { log } : {}),
    // 配置文件与缓存目录是不同用途的本机事实，不能互相替代。
    ...(configPath ? { configPath } : {}),
    ...(cacheDir ? { cacheDir } : {}),
    ...(typeof bound.description === 'string' && bound.description ? { description: bound.description } : {}),
    // 接入文档路径：非必填，换电脑时照着它做初始化。仓库相对路径，不展开。
    ...(typeof bound.doc === 'string' && bound.doc ? { doc: bound.doc } : {}),
    // 盘符探活只属于本机事实，例如 Q: / N:，不从开源内建目录猜。
    ...(typeof bound.drive === 'string' && bound.drive.trim() ? { drive: bound.drive.trim() } : {}),
    // 无端口常驻进程（如 socat 转发）按命令行特征探活；特征属于本机部署事实，只从绑定读取。
    ...(typeof bound.processPattern === 'string' && bound.processPattern.trim()
      ? { processPattern: bound.processPattern.trim() } : {}),
    ...(typeof bound.controller === 'string' && bound.controller.trim()
      ? { controller: bound.controller.trim() } : {}),
    ...(typeof bound.platformController === 'string' && bound.platformController.trim()
      ? { platformController: bound.platformController.trim() } : {}),
    ...(label ? { launchd: { label, plist: plistFromLabel(label) } } : {}),
    localState: {
      enabled: flag('enabled'),
      autoStartOnBoot: flag('autoStartOnBoot'),
      autoStartOnDsh: flag('autoStartOnDsh'),
      cloud: flag('cloud'),
    },
  };
}

/**
 * 写入当前电脑的服务开关到 machines/<machineId>.json 的 services.<id> 中：
 * - 支持两种调用方式：
 *   1. writeLocalBindingState(targetHostname, (serviceId) => nextState | null)
 *   2. writeLocalBindingState(updatesMap, machineId?)
 * - 只写绑定 JSON 里已登记的服务；更新后的 4 个开关均作为显式布尔值写出，不再写 local/state.json。
 */
export function writeLocalBindingState(arg1, arg2) {
  if (isPluginSyncWriteBlocked()) return blockedWriteResult();
  const isCallback = typeof arg2 === 'function';
  const targetHostname = isCallback ? arg1 : osHostname();
  const explicitMachineId = !isCallback && typeof arg2 === 'string' ? arg2.trim() : '';
  const updatesMap = !isCallback && arg1 && typeof arg1 === 'object' ? arg1 : {};
  const machineId = explicitMachineId || readActivePointer()?.machineId || slugifyMachine(targetHostname);
  const filePath = explicitMachineId
    ? resolveMachineFileForId(explicitMachineId).filePath
    : resolveLocalBindingsPath(targetHostname);
  if (!existsSync(filePath)) return { ok: false, reason: '本机绑定文件不存在' };
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const services = raw?.services && typeof raw.services === 'object' ? { ...raw.services } : {};
    const currentFlags = loadLocalBindingState(machineId).services;
    let changed = false;
    for (const serviceId of Object.keys(services)) {
      const nextState = isCallback ? arg2(serviceId) : updatesMap[serviceId];
      if (!nextState || typeof nextState !== 'object') continue;
      const prevEntry = services[serviceId] && typeof services[serviceId] === 'object' ? services[serviceId] : {};
      const entry = { ...prevEntry };
      const fallbackFlags = currentFlags[serviceId] || {};
      for (const key of RUNTIME_FLAGS) {
        let targetVal;
        if (typeof nextState[key] === 'boolean') targetVal = nextState[key];
        else if (typeof entry[key] === 'boolean') targetVal = entry[key];
        else if (typeof fallbackFlags[key] === 'boolean') targetVal = fallbackFlags[key];
        else targetVal = false;
        if (entry[key] !== targetVal) {
          entry[key] = targetVal;
          changed = true;
        }
      }
      services[serviceId] = entry;
    }
    if (!changed) return { ok: true, changed: false, ...loadLocalBindingState(machineId) };
    writeMachineFile(filePath, {
      ...raw,
      machineId: raw?.machineId || machineId,
      services,
    });
    return { ok: true, changed: true, ...loadLocalBindingState(machineId) };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/**
 * 列出所有云备份：换机时看得到「这台电脑的绑定」，也看得到「别的电脑的备份」。
 * 只读目录，不改任何文件；当前使用中的那份单独标出来。
 */
export function listMachineBindings(targetHostname = osHostname()) {
  if (isPluginSyncWriteBlocked()) {
    return {
      dir: '',
      activeId: '',
      currentHostId: slugifyMachine(targetHostname),
      items: [],
      unconfigured: true,
    };
  }
  const dir = machinesDir();
  const activeId = readActivePointer()?.machineId || '';
  const currentHostId = slugifyMachine(targetHostname);
  const items = [];
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0, -'.json'.length);
      const filePath = path.join(dir, name);
      let raw = null;
      try {
        raw = JSON.parse(readFileSync(filePath, 'utf8'));
      } catch { /* 坏文件也列出来，让用户看得见问题 */ }
      items.push({
        machineId: id,
        filePath,
        displayName: String(raw?.displayName || ''),
        hostname: String(raw?.hostname || ''),
        platform: String(raw?.platform || ''),
        updatedAt: String(raw?.updatedAt || ''),
        serviceCount: raw?.services && typeof raw.services === 'object' ? Object.keys(raw.services).length : 0,
        favoriteCount: Array.isArray(raw?.menuFavorites) ? raw.menuFavorites.length : 0,
        plugins: normalizePlugins(raw?.plugins),
        pluginBundleOrder: normalizePlugins(raw?.pluginBundleOrder),
        pluginCount: normalizePlugins(raw?.plugins).length,
        broken: !raw,
        active: id === activeId,
        currentHost: id === currentHostId,
      });
    }
  }
  items.sort((a, b) => Number(b.active) - Number(a.active) || Number(b.currentHost) - Number(a.currentHost) || a.machineId.localeCompare(b.machineId));
  return { dir, activeId, currentHostId, items };
}

/**
 * 将一条云服务定义接入当前本机绑定，或移除已接入条目。
 * 服务“是否接入本机”只由 machines/<machineId>.json 的 services 键决定。
 */
export function setLocalBindingService(serviceId, definition = null, targetHostname = osHostname()) {
  if (isPluginSyncWriteBlocked()) return blockedWriteResult();
  migrateOnce(targetHostname);
  const id = String(serviceId || '').trim();
  const filePath = resolveLocalBindingsPath(targetHostname);
  if (!id) return { ok: false, reason: '本机服务缺少 id', filePath };
  if (!existsSync(filePath)) return { ok: false, reason: '本机绑定文件不存在，请先保存本机绑定', filePath };
  try {
    const existing = JSON.parse(readFileSync(filePath, 'utf8'));
    const services = { ...(existing?.services || {}) };
    if (definition && typeof definition === 'object') services[id] = { ...definition };
    else delete services[id];
    const { payload } = writeMachineFile(filePath, { ...existing, services });
    return { ok: true, filePath, connected: Boolean(payload.services[id]), services: payload.services };
  } catch (err) {
    return { ok: false, reason: err.message, filePath };
  }
}

/**
 * 切换当前使用的云备份：只改指针，不动任何备份内容。
 * 切到别的电脑的备份时，那些路径在本机大概率不存在，面板会显示「未安装」，属于预期。
 */
export function switchActiveBinding(machineId) {
  if (isPluginSyncWriteBlocked()) return blockedWriteResult();
  const id = String(machineId || '').trim();
  if (!id) return { ok: false, reason: '切换备份缺少 machineId' };
  const filePath = machineFilePath(id);
  if (!existsSync(filePath)) return { ok: false, reason: `云备份不存在：${path.basename(filePath)}` };
  try {
    const written = writeActivePointer(id);
    return { ok: true, machineId: id, filePath, switchedAt: written.switchedAt };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/**
 * 读取当前机器备份里的本机偏好：设备/页面切换快捷键与模型快捷槽位。
 * 字段缺失返回 null，由调用方决定回落还是保持本机现状。
 */
export function loadMachinePreferences(targetHostname = osHostname()) {
  if (isPluginSyncWriteBlocked()) {
    return {
      filePath: '',
      machineId: slugifyMachine(targetHostname),
      exists: false,
      shortcutOverrides: null,
      modelShortcuts: null,
      updatedAt: '',
      unconfigured: true,
    };
  }
  migrateOnce(targetHostname);
  const filePath = resolveLocalBindingsPath(targetHostname);
  const fallbackId = readActivePointer()?.machineId || slugifyMachine(targetHostname);
  if (!existsSync(filePath)) {
    return { filePath, machineId: fallbackId, exists: false, shortcutOverrides: null, modelShortcuts: null, updatedAt: '' };
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    assertNoSecrets(raw);
    return {
      filePath,
      machineId: typeof raw?.machineId === 'string' && raw.machineId ? raw.machineId : fallbackId,
      exists: true,
      shortcutOverrides: raw?.shortcutOverrides && typeof raw.shortcutOverrides === 'object' && !Array.isArray(raw.shortcutOverrides)
        ? raw.shortcutOverrides : null,
      modelShortcuts: raw?.modelShortcuts && typeof raw.modelShortcuts === 'object' && !Array.isArray(raw.modelShortcuts)
        ? raw.modelShortcuts : null,
      updatedAt: String(raw?.updatedAt || ''),
    };
  } catch (err) {
    return { filePath, machineId: fallbackId, exists: true, shortcutOverrides: null, modelShortcuts: null, updatedAt: '', error: err.message };
  }
}

/**
 * 保存当前机器备份里的本机偏好。
 * 只更新显式传入的字段：传 null 表示清空该字段，未传则保持原值。
 */
export function saveMachinePreferences(patch = {}, targetHostname = osHostname()) {
  if (isPluginSyncWriteBlocked()) return blockedWriteResult();
  migrateOnce(targetHostname);
  const filePath = resolveLocalBindingsPath(targetHostname);
  let existing = null;
  try {
    existing = existsSync(filePath) ? JSON.parse(readFileSync(filePath, 'utf8')) : null;
  } catch (err) {
    return { ok: false, filePath, reason: err.message };
  }
  const machineId = existing?.machineId || readActivePointer()?.machineId || slugifyMachine(targetHostname);
  const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const next = {
    ...(existing || {}),
    machineId,
    displayName: existing?.displayName || String(targetHostname || machineId),
    hostname: existing?.hostname || String(targetHostname || ''),
    platform: existing?.platform || process.platform,
    menuFavorites: existing?.menuFavorites,
    plugins: existing?.plugins,
    pluginBundleOrder: existing?.pluginBundleOrder,
    services: existing?.services || {},
  };
  if (Object.hasOwn(patch, 'shortcutOverrides')) {
    next.shortcutOverrides = isPlainObject(patch.shortcutOverrides) ? patch.shortcutOverrides : {};
  }
  if (Object.hasOwn(patch, 'modelShortcuts')) {
    // 槽位配置是完整对象；传 null 时显式留空，读取方会回落到默认值。
    next.modelShortcuts = isPlainObject(patch.modelShortcuts) ? patch.modelShortcuts : null;
  }
  try {
    const { payload } = writeMachineFile(filePath, next);
    return { ok: true, filePath, machineId, payload };
  } catch (err) {
    return { ok: false, filePath, reason: err.message };
  }
}

/**
 * 找云端最近更新、且含本机偏好的一份机器备份。
 * 新电脑第一次同步时用它作为初值；本机那份永远排除，避免自己抄自己。
 * 两个字段分别取各自最近的来源，互不牵连。
 */
export function findLatestMachinePreferences(targetHostname = osHostname(), options = {}) {
  const dir = machinesDir();
  const currentId = options.excludeMachineId
    || readActivePointer()?.machineId
    || slugifyMachine(targetHostname);
  if (!existsSync(dir)) return null;
  const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  let latestShortcuts = null;
  let latestModels = null;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const id = name.slice(0, -'.json'.length);
    if (!id || id === currentId) continue;
    const fullPath = path.join(dir, name);
    let raw;
    try {
      raw = JSON.parse(readFileSync(fullPath, 'utf8'));
    } catch { /* 坏文件跳过，继续找下一份 */ continue; }
    let updatedAt = String(raw?.updatedAt || '');
    if (!updatedAt) {
      try { updatedAt = statSync(fullPath).mtime.toISOString(); } catch { updatedAt = ''; }
    }
    if (isPlainObject(raw?.shortcutOverrides) && (!latestShortcuts || updatedAt > latestShortcuts.updatedAt)) {
      latestShortcuts = { machineId: id, updatedAt, value: raw.shortcutOverrides };
    }
    if (isPlainObject(raw?.modelShortcuts) && (!latestModels || updatedAt > latestModels.updatedAt)) {
      latestModels = { machineId: id, updatedAt, value: raw.modelShortcuts };
    }
  }
  if (!latestShortcuts && !latestModels) return null;
  return {
    shortcutOverrides: latestShortcuts?.value || null,
    shortcutSource: latestShortcuts?.machineId || '',
    modelShortcuts: latestModels?.value || null,
    modelSource: latestModels?.machineId || '',
  };
}

/**
 * 清洗 cloudSync 配置用于单机备份：
 * 仅保留持久化配置字段，严格剔除运行态字段（lastSyncedHash, lastSyncedAt, lastLocalHash, conflict, conflictReason）。
 */
export function sanitizeCloudSyncBackup(cloudSync) {
  if (!cloudSync || typeof cloudSync !== 'object' || Array.isArray(cloudSync)) return null;
  const filterStrings = (arr) => (Array.isArray(arr)
    ? [...new Set(arr.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()))]
    : undefined);
  const out = {};
  if (typeof cloudSync.enabled === 'boolean') out.enabled = cloudSync.enabled;
  if (typeof cloudSync.profile === 'string') out.profile = cloudSync.profile;
  const selectedItems = filterStrings(cloudSync.selectedItems);
  if (selectedItems !== undefined) out.selectedItems = selectedItems;
  const selectedPlugins = filterStrings(cloudSync.selectedPlugins);
  if (selectedPlugins !== undefined) out.selectedPlugins = selectedPlugins;
  const syncPluginConfigs = filterStrings(cloudSync.syncPluginConfigs);
  if (syncPluginConfigs !== undefined) out.syncPluginConfigs = syncPluginConfigs;
  const selectedPreferences = filterStrings(cloudSync.selectedPreferences);
  if (selectedPreferences !== undefined) out.selectedPreferences = selectedPreferences;
  if (typeof cloudSync.customized === 'boolean') out.customized = cloudSync.customized;
  if (typeof cloudSync.pluginsCustomized === 'boolean') out.pluginsCustomized = cloudSync.pluginsCustomized;
  return out;
}

/**
 * 清洗 sidebarExtensions 配置用于单机备份：
 * 只保留键为非空字符串、值为 boolean 的 plain object。
 */
export function sanitizeSidebarExtensions(sidebarExtensions) {
  if (!sidebarExtensions || typeof sidebarExtensions !== 'object' || Array.isArray(sidebarExtensions)) return null;
  const out = {};
  for (const [key, value] of Object.entries(sidebarExtensions)) {
    const id = typeof key === 'string' ? key.trim() : '';
    if (!id || typeof value !== 'boolean') continue;
    out[id] = value;
  }
  return out;
}

/**
 * 清洗 officialSettingsBackup 配置用于单机备份：
 * 接受 plain object，每个 key 为非空 itemId，value 为 plain object，仅允许
 * cordisBlocks（非空 patchId -> string）、desktopPreferences（string）、watchedFiles（非空相对路径 -> string）。
 * 仅保留至少含有一个有效子字段的条目；非 plain object 返回 null，外层空对象返回 {}。
 */
export function sanitizeOfficialSettingsBackup(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const isPlain = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const out = {};
  for (const [rawItemId, rawEntry] of Object.entries(input)) {
    const itemId = typeof rawItemId === 'string' ? rawItemId.trim() : '';
    if (!itemId || !isPlain(rawEntry)) continue;
    const entry = {};
    if (isPlain(rawEntry.cordisBlocks)) {
      const cordisBlocks = {};
      for (const [rawPatchId, val] of Object.entries(rawEntry.cordisBlocks)) {
        const patchId = typeof rawPatchId === 'string' ? rawPatchId.trim() : '';
        if (!patchId || typeof val !== 'string') continue;
        cordisBlocks[patchId] = val;
      }
      if (Object.keys(cordisBlocks).length > 0) entry.cordisBlocks = cordisBlocks;
    }
    if (typeof rawEntry.desktopPreferences === 'string') {
      entry.desktopPreferences = rawEntry.desktopPreferences;
    }
    if (isPlain(rawEntry.watchedFiles)) {
      const watchedFiles = {};
      for (const [rawRelPath, val] of Object.entries(rawEntry.watchedFiles)) {
        const relPath = typeof rawRelPath === 'string' ? rawRelPath.trim() : '';
        if (!relPath || typeof val !== 'string') continue;
        watchedFiles[relPath] = val;
      }
      if (Object.keys(watchedFiles).length > 0) entry.watchedFiles = watchedFiles;
    }
    if (Object.keys(entry).length > 0) out[itemId] = entry;
  }
  return out;
}

/**
 * 清洗 pluginConfigs 配置用于单机备份：
 * 接受 plain object，仅保留键为非空字符串、值为 string 的条目。
 */
export function sanitizePluginConfigs(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out = {};
  for (const [rawKey, value] of Object.entries(input)) {
    const id = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!id || typeof value !== 'string') continue;
    out[id] = value;
  }
  return out;
}

/** 剥离窗口几何中易变的 savedAt 字段，便于稳定写盘。 */
function stripWindowGeometrySavedAt(geometry) {
  if (!geometry || typeof geometry !== 'object' || Array.isArray(geometry)) return null;
  const normalized = normalizeWindowGeometry(geometry);
  if (!normalized) return null;
  const copy = { ...geometry };
  delete copy.savedAt;
  return copy;
}

/**
 * 读取本机窗口大小与位置：
 * 1. 优先读 Git 忽略的 local/window-geometry.json；
 * 2. 若尚未生成，兜底兼容读取旧 machines/<machineId>.json 里的 windowGeometry 字段。
 */
export function loadLocalWindowGeometry(machineId = '') {
  if (isPluginSyncWriteBlocked()) return null;
  const localFile = windowGeometryPath();
  if (existsSync(localFile)) {
    try {
      const raw = JSON.parse(readFileSync(localFile, 'utf8'));
      const geom = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw.windowGeometry && typeof raw.windowGeometry === 'object' ? raw.windowGeometry : raw)
        : null;
      if (geom && normalizeWindowGeometry(geom)) return stripWindowGeometrySavedAt(geom);
    } catch {}
  }
  const { filePath } = resolveMachineFileForId(machineId);
  if (!existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    if (raw?.windowGeometry && typeof raw.windowGeometry === 'object' && !Array.isArray(raw.windowGeometry)) {
      if (normalizeWindowGeometry(raw.windowGeometry)) return stripWindowGeometrySavedAt(raw.windowGeometry);
    }
  } catch {}
  return null;
}

/**
 * 保存本机窗口大小与位置到 Git 忽略的 local/window-geometry.json（绝不写入 machines/<machineId>.json）。
 */
export function saveLocalWindowGeometry(geometry) {
  if (isPluginSyncWriteBlocked()) return { ok: false, reason: 'no-sync-repo' };
  const filePath = windowGeometryPath();
  if (geometry === null) {
    try {
      if (existsSync(filePath)) rmSync(filePath, { force: true });
      return { ok: true, filePath, geometry: null, unchanged: false };
    } catch (err) {
      return { ok: false, filePath, reason: err.message };
    }
  }
  const cleaned = stripWindowGeometrySavedAt(geometry);
  if (!cleaned) return { ok: false, filePath, reason: 'invalid-window-geometry' };
  try {
    if (existsSync(filePath)) {
      const existingRaw = JSON.parse(readFileSync(filePath, 'utf8'));
      const prevGeom = existingRaw?.windowGeometry || existingRaw;
      if (prevGeom && isSameWindowGeometry(prevGeom, cleaned)) {
        return { ok: true, filePath, geometry: stripWindowGeometrySavedAt(prevGeom), unchanged: true };
      }
    }
  } catch {}
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    const payload = { schemaVersion: 1, windowGeometry: cleaned };
    writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return { ok: true, filePath, geometry: cleaned, unchanged: false };
  } catch (err) {
    return { ok: false, filePath, reason: err.message };
  }
}

/**
 * 从 machines/<machineId>.json 读取单机备份设置：
 * { windowGeometry, disconnectRemotesOnLock, cloudSync, syncRepoRoot, sidebarExtensions, officialSettingsBackup, pluginConfigs }
 * （仅返回实际存在且合法的字段）。
 */
export function loadMachineSettingsBackup(machineId = '') {
  if (isPluginSyncWriteBlocked()) return {};
  const result = {};
  const localGeom = loadLocalWindowGeometry(machineId);
  if (localGeom) result.windowGeometry = localGeom;
  const { filePath } = resolveMachineFileForId(machineId);
  if (!existsSync(filePath)) return result;
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
    assertNoSecrets(raw);
    if (typeof raw.disconnectRemotesOnLock === 'boolean') {
      result.disconnectRemotesOnLock = raw.disconnectRemotesOnLock;
    }
    if (raw.cloudSync && typeof raw.cloudSync === 'object' && !Array.isArray(raw.cloudSync)) {
      const sanitized = sanitizeCloudSyncBackup(raw.cloudSync);
      if (sanitized && Object.keys(sanitized).length > 0) result.cloudSync = sanitized;
    }
    if (typeof raw.syncRepoRoot === 'string' && raw.syncRepoRoot.trim()) {
      result.syncRepoRoot = raw.syncRepoRoot.trim();
    }
    if (Array.isArray(raw.gitWatchDirs)) {
      const normalizedDirs = normalizeGitWatchDirs(raw.gitWatchDirs);
      if (normalizedDirs.length > 0) result.gitWatchDirs = normalizedDirs;
    }
    if (raw.sidebarExtensions && typeof raw.sidebarExtensions === 'object' && !Array.isArray(raw.sidebarExtensions)) {
      const sanitized = sanitizeSidebarExtensions(raw.sidebarExtensions);
      if (sanitized && Object.keys(sanitized).length > 0) result.sidebarExtensions = sanitized;
    }
    if (raw.officialSettingsBackup && typeof raw.officialSettingsBackup === 'object' && !Array.isArray(raw.officialSettingsBackup)) {
      const sanitized = sanitizeOfficialSettingsBackup(raw.officialSettingsBackup);
      if (sanitized && Object.keys(sanitized).length > 0) result.officialSettingsBackup = sanitized;
    }
    if (raw.pluginConfigs && typeof raw.pluginConfigs === 'object' && !Array.isArray(raw.pluginConfigs)) {
      const sanitized = sanitizePluginConfigs(raw.pluginConfigs);
      if (sanitized && Object.keys(sanitized).length > 0) result.pluginConfigs = sanitized;
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * 将单机备份设置合并写入 machines/<machineId>.json（通过 writeMachineFile）：
 * 不破坏已有 services/menuFavorites/plugins/shortcutOverrides/modelShortcuts；
 * cloudSync 经过 sanitizeCloudSyncBackup 过滤；无同步仓库时安全返回 { ok: false, reason: 'no-sync-repo' }。
 */
export function saveMachineSettingsBackup(patch = {}, machineId = '') {
  if (isPluginSyncWriteBlocked()) return { ok: false, reason: 'no-sync-repo' };
  const explicitId = typeof machineId === 'string' ? machineId.trim() : '';
  if (!explicitId) migrateOnce(osHostname());
  const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  let geomResult = null;
  if (isPlainObject(patch) && Object.hasOwn(patch, 'windowGeometry')) {
    geomResult = saveLocalWindowGeometry(patch.windowGeometry);
  }
  const nonGeomKeys = isPlainObject(patch)
    ? Object.keys(patch).filter((key) => key !== 'windowGeometry')
    : [];
  if (geomResult && nonGeomKeys.length === 0) {
    return {
      ok: geomResult.ok,
      filePath: geomResult.filePath,
      machineId: explicitId || readActivePointer()?.machineId || slugifyMachine(osHostname()),
      windowGeometry: geomResult.geometry,
      unchanged: geomResult.unchanged,
      ...(geomResult.reason ? { reason: geomResult.reason } : {}),
    };
  }
  const { id: resolvedId, filePath } = resolveMachineFileForId(explicitId);
  let existing = null;
  try {
    existing = existsSync(filePath) ? JSON.parse(readFileSync(filePath, 'utf8')) : null;
  } catch (err) {
    return { ok: false, filePath, reason: err.message };
  }
  const finalId = existing?.machineId || resolvedId;
  const next = {
    ...(existing || {}),
    machineId: finalId,
    displayName: existing?.displayName || String(finalId),
    hostname: existing?.hostname || '',
    platform: existing?.platform || process.platform,
    menuFavorites: existing?.menuFavorites,
    plugins: existing?.plugins,
    pluginBundleOrder: existing?.pluginBundleOrder,
    services: existing?.services || {},
  };
  if (isPlainObject(patch)) {
    if (Object.hasOwn(patch, 'disconnectRemotesOnLock') && typeof patch.disconnectRemotesOnLock === 'boolean') {
      next.disconnectRemotesOnLock = patch.disconnectRemotesOnLock;
    }
    if (Object.hasOwn(patch, 'cloudSync')) {
      if (patch.cloudSync === null) next.cloudSync = null;
      else {
        const sanitized = sanitizeCloudSyncBackup(patch.cloudSync);
        if (sanitized) next.cloudSync = sanitized;
      }
    }
    if (Object.hasOwn(patch, 'syncRepoRoot')) {
      if (patch.syncRepoRoot === null || patch.syncRepoRoot === '') next.syncRepoRoot = null;
      else if (typeof patch.syncRepoRoot === 'string' && patch.syncRepoRoot.trim()) {
        next.syncRepoRoot = patch.syncRepoRoot.trim();
      }
    }
    if (Object.hasOwn(patch, 'gitWatchDirs')) {
      if (patch.gitWatchDirs === null) next.gitWatchDirs = null;
      else if (Array.isArray(patch.gitWatchDirs)) {
        const normalizedDirs = normalizeGitWatchDirs(patch.gitWatchDirs);
        next.gitWatchDirs = normalizedDirs.length > 0 ? normalizedDirs : null;
      }
    }
    if (Object.hasOwn(patch, 'sidebarExtensions')) {
      if (patch.sidebarExtensions === null) next.sidebarExtensions = null;
      else {
        const sanitized = sanitizeSidebarExtensions(patch.sidebarExtensions);
        if (sanitized) next.sidebarExtensions = sanitized;
      }
    }
    if (Object.hasOwn(patch, 'officialSettingsBackup')) {
      if (patch.officialSettingsBackup === null) next.officialSettingsBackup = null;
      else {
        const sanitized = sanitizeOfficialSettingsBackup(patch.officialSettingsBackup);
        if (sanitized) next.officialSettingsBackup = sanitized;
      }
    }
    if (Object.hasOwn(patch, 'pluginConfigs')) {
      if (patch.pluginConfigs === null) next.pluginConfigs = null;
      else {
        const sanitized = sanitizePluginConfigs(patch.pluginConfigs);
        if (sanitized) next.pluginConfigs = sanitized;
      }
    }
  }
  try {
    const { payload } = writeMachineFile(filePath, next);
    return { ok: true, filePath, machineId: finalId, payload };
  } catch (err) {
    return { ok: false, filePath, reason: err.message };
  }
}
