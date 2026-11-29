import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

/** dsh-au 插件自身根目录。禁止再用 `../..` 去猜上层私人仓库。 */
export const PLUGIN_ROOT = path.resolve(LIB_DIR, '..');

const UNCONFIGURED_SYNC_REPO = '未配置私人同步仓库 (syncRepoRoot)';

function expandHome(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw === '~') return homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(homedir(), raw.slice(2));
  return raw;
}

function samePath(a, b) {
  if (!a || !b) return false;
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** 只读本机配置文件里的路径字段，避免和 config-store 循环依赖。 */
function readUserSyncConfigField(fieldName) {
  try {
    const dshHome = process.env.DSH_HOME || path.join(homedir(), '.dsh');
    const cfgPath = process.env.DSH_AU_CONFIG_PATH || path.join(dshHome, 'dsh-au.config.json');
    if (!existsSync(cfgPath)) return '';
    // 本机配置可能带 UTF-8 BOM（Windows 编辑器常见），先剥掉再解析。
    const raw = JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
    return typeof raw?.[fieldName] === 'string' ? raw[fieldName].trim() : '';
  } catch {
    return '';
  }
}

function readUserSyncRepoRoot() {
  return readUserSyncConfigField('syncRepoRoot');
}

function readUserOverlayRepoRoot() {
  return readUserSyncConfigField('overlayRepoRoot');
}

/**
 * 私人同步仓库根。未配置时返回 null，调用方必须降级。
 * 顺序：options.repoRoot / options.syncRepoRoot → env DSH_AU_SYNC_REPO → ~/.dsh/dsh-au.config.json
 */
export function resolveSyncRepoRoot(options = {}) {
  const fromOptions = typeof options.repoRoot === 'string' && options.repoRoot.trim()
    ? options.repoRoot.trim()
    : (typeof options.syncRepoRoot === 'string' && options.syncRepoRoot.trim() ? options.syncRepoRoot.trim() : '');
  const raw = fromOptions || String(process.env.DSH_AU_SYNC_REPO || '').trim() || readUserSyncRepoRoot();
  if (!raw) return null;
  const resolved = path.resolve(expandHome(raw));
  // 插件根不是私人仓库；调用方把 PLUGIN_ROOT 当默认 repoRoot 时仍视为未配置。
  if (samePath(resolved, PLUGIN_ROOT)) return null;
  return resolved;
}

/**
 * 解析可选叠加同步仓库（Overlay）及其来源：
 * 1. 显式传入 options.overlayRepoRoot（传入空串/null 时显式关闭叠加与自动探测）
 * 2. 环境变量 DSH_AU_OVERLAY_SYNC_REPO
 * 3. 本机配置 ~/.dsh/dsh-au.config.json 的 overlayRepoRoot
 * 4. 自动探测嵌套私有层：<baseRepoRoot>/private/dsh-sync 存在时自动启用 <baseRepoRoot>/private
 */
export function resolveOverlaySyncRepoInfo(options = {}) {
  const baseRepoRoot = resolveSyncRepoRoot(options);
  if (!baseRepoRoot) {
    return { baseRepoRoot: null, overlayRepoRoot: null, source: 'none' };
  }

  const normalizeCandidate = (rawValue) => {
    const raw = typeof rawValue === 'string' ? rawValue.trim() : '';
    if (!raw) return null;
    const resolved = path.resolve(expandHome(raw));
    if (samePath(resolved, PLUGIN_ROOT) || samePath(resolved, baseRepoRoot)) return null;
    return resolved;
  };

  if (Object.hasOwn(options, 'overlayRepoRoot')) {
    const resolved = normalizeCandidate(options.overlayRepoRoot);
    return { baseRepoRoot, overlayRepoRoot: resolved, source: resolved ? 'explicit' : 'none' };
  }

  const fromEnv = normalizeCandidate(process.env.DSH_AU_OVERLAY_SYNC_REPO);
  if (fromEnv) {
    return { baseRepoRoot, overlayRepoRoot: fromEnv, source: 'env' };
  }

  const fromConfig = normalizeCandidate(readUserOverlayRepoRoot());
  if (fromConfig) {
    return { baseRepoRoot, overlayRepoRoot: fromConfig, source: 'config' };
  }

  const autoPrivateRoot = path.join(baseRepoRoot, 'private');
  if (existsSync(path.join(autoPrivateRoot, 'dsh-sync'))) {
    const resolved = normalizeCandidate(autoPrivateRoot);
    if (resolved) {
      return { baseRepoRoot, overlayRepoRoot: resolved, source: 'auto-private' };
    }
  }

  return { baseRepoRoot, overlayRepoRoot: null, source: 'none' };
}

/** 可选叠加同步仓库根目录；未配置且无嵌套 private/dsh-sync 时返回 null。 */
export function resolveOverlaySyncRepoRoot(options = {}) {
  return resolveOverlaySyncRepoInfo(options).overlayRepoRoot;
}

/**
 * 私人仓库内的 sync 目录：优先 `<root>/dsh-sync`，否则 `<root>/dsh-au/sync`。
 * 两者都不存在时，若已有 `dsh-au` 目录则回退旧布局，否则用未来的 `dsh-sync`。
 */
export function resolveSyncDirForRoot(syncRepoRoot) {
  if (!syncRepoRoot) return null;
  const root = path.resolve(syncRepoRoot);
  const preferred = path.join(root, 'dsh-sync');
  if (existsSync(preferred)) return preferred;
  const legacy = path.join(root, 'dsh-au', 'sync');
  if (existsSync(legacy)) return legacy;
  if (existsSync(path.join(root, 'dsh-au'))) return legacy;
  return preferred;
}

/** 开源默认：插件自带 sync/；私人仓库存在时改走仓库内 sync 目录。 */
export function resolveSyncDir(options = {}) {
  const root = resolveSyncRepoRoot(options);
  if (root) return resolveSyncDirForRoot(root);
  return path.join(PLUGIN_ROOT, 'sync');
}

/** 叠加仓的 sync 目录；未启用叠加仓时返回 null。 */
export function resolveOverlaySyncDir(options = {}) {
  const overlayRoot = resolveOverlaySyncRepoRoot(options);
  return overlayRoot ? resolveSyncDirForRoot(overlayRoot) : null;
}

/**
 * 按合并优先级从低到高返回同步层列表（base 在前，overlay 在后；后层覆盖前层）。
 * 未配置主仓时仅返回插件内置 plugin 层。
 */
export function resolveSyncLayers(options = {}) {
  const { baseRepoRoot, overlayRepoRoot, source } = resolveOverlaySyncRepoInfo(options);
  if (!baseRepoRoot) {
    return [{ layer: 'plugin', source: 'plugin', repoRoot: PLUGIN_ROOT, syncDir: path.join(PLUGIN_ROOT, 'sync') }];
  }
  const layers = [
    { layer: 'base', source: 'base', repoRoot: baseRepoRoot, syncDir: resolveSyncDirForRoot(baseRepoRoot) },
  ];
  if (overlayRepoRoot) {
    layers.push({ layer: 'overlay', source, repoRoot: overlayRepoRoot, syncDir: resolveSyncDirForRoot(overlayRepoRoot) });
  }
  return layers;
}

/**
 * 本机绑定（machines/ 与 local/）归属的 sync 目录：
 * 启用叠加仓时统一落在叠加仓（防止私人机器备份写回公共主仓），否则回落主仓。
 */
export function resolveMachineSyncDir(options = {}) {
  return resolveOverlaySyncDir(options) || resolveSyncDir(options);
}

/**
 * 将相对路径按仓库层展开（优先 preferredRepoRoot → overlay → base）。
 * 绝对路径或 ~/ 路径直接展开；若都未命中文件则回落首个候选根拼接。
 */
export function resolvePathAcrossLayers(rawRelPath, options = {}) {
  const raw = typeof rawRelPath === 'string' ? rawRelPath.trim() : '';
  if (!raw) return '';
  const expanded = expandHome(raw);
  if (path.isAbsolute(expanded) || /^[A-Za-z]:[\\/]/.test(expanded)) return expanded;

  const candidates = [];
  const pushRoot = (candidateRoot) => {
    if (!candidateRoot) return;
    const resolved = path.resolve(candidateRoot);
    if (!candidates.some((item) => samePath(item, resolved))) candidates.push(resolved);
  };

  if (typeof options.preferredRepoRoot === 'string' && options.preferredRepoRoot.trim()) {
    pushRoot(expandHome(options.preferredRepoRoot));
  }
  const { baseRepoRoot, overlayRepoRoot } = resolveOverlaySyncRepoInfo(options);
  if (overlayRepoRoot) pushRoot(overlayRepoRoot);
  pushRoot(baseRepoRoot || PLUGIN_ROOT);

  for (const root of candidates) {
    const full = path.resolve(root, expanded);
    if (existsSync(full)) return full;
  }
  return path.resolve(candidates[0] || PLUGIN_ROOT, expanded);
}

/** 判断绝对/波浪号/相对路径是否位于指定仓库根内，命中且存在时返回 posix 相对路径，否则返回空串。 */
export function toLayerRelativePath(value, repoRoot) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || !repoRoot) return '';
  const root = path.resolve(repoRoot);
  const expanded = expandHome(raw);
  const candidate = (path.isAbsolute(expanded) || /^[A-Za-z]:[\\/]/.test(expanded))
    ? path.resolve(expanded)
    : path.resolve(root, expanded);
  const rel = path.relative(root, candidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return existsSync(candidate) ? rel.split(path.sep).join('/') : '';
}

/**
 * 路径换算用的“仓库根”：配置了私人仓库就用它，否则用插件根。
 * 不再猜测插件的上一级目录。
 */
export function getRepoRoot(options = {}) {
  return resolveSyncRepoRoot(options) || PLUGIN_ROOT;
}

/** 旧 import 名保留为插件根，避免再把上层目录当成仓库。 */
export const REPO_ROOT = PLUGIN_ROOT;

export function isPluginRoot(dir) {
  return samePath(dir, PLUGIN_ROOT);
}

/** 插件快照目录：私人仓库走 dsh-sync/plugins 或 dsh-au/sync/plugins，否则用插件自带 sync/plugins。 */
export function resolvePluginBundlesDir(repoRoot) {
  const explicit = typeof repoRoot === 'string' && repoRoot.trim() ? path.resolve(repoRoot) : resolveSyncRepoRoot();
  if (!explicit || isPluginRoot(explicit)) return path.join(PLUGIN_ROOT, 'sync', 'plugins');
  return path.join(resolveSyncDirForRoot(explicit), 'plugins');
}

export function syncRepoUnavailableMessage() {
  return UNCONFIGURED_SYNC_REPO;
}

export function hasSyncRepo(options = {}) {
  return Boolean(resolveSyncRepoRoot(options));
}
