import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { resolveSyncLayers, resolveSyncRepoRoot } from './sync-repo.js';
import { normalizePlatformOs, resolveWindowsPowerShellCommand } from './menu-runner.js';

const VALID_ACTION_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const VALID_ACTION_TYPES = new Set(['session', 'terminal']);
const VALID_ICONS = new Set(['send', 'terminal', 'play', 'refresh']);
const VALID_VARIANTS = new Set(['accent', 'default']);

function expandActionPath(rawPath, repoRoot = '') {
  const raw = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!raw) return '';
  if (raw === '~') return homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return path.resolve(path.join(homedir(), raw.slice(2)));
  }
  if (path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw)) {
    return path.resolve(raw);
  }
  return repoRoot ? path.resolve(repoRoot, raw) : path.resolve(raw);
}

function normalizePlatforms(rawPlatforms) {
  if (!Array.isArray(rawPlatforms)) return [];
  return [...new Set(
    rawPlatforms
      .map((item) => String(item || '').trim().toLowerCase())
      .filter((item) => item === 'win32' || item === 'darwin' || item === 'linux'),
  )];
}

function normalizeActionRecord(raw, { sourceLayer = 'base', sourceRepoRoot = '' } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.enabled === false) return null;
  const id = String(raw.id || '').trim();
  const label = String(raw.label || '').trim();
  if (!VALID_ACTION_ID_RE.test(id) || !label) return null;

  const rawType = String(raw.type || 'session').trim().toLowerCase();
  const type = VALID_ACTION_TYPES.has(rawType) ? rawType : 'session';
  const order = Number.isFinite(Number(raw.order)) ? Number(raw.order) : 100;
  const platforms = normalizePlatforms(raw.platforms);
  const rawIcon = String(raw.icon || '').trim().toLowerCase();
  const icon = VALID_ICONS.has(rawIcon) ? rawIcon : (type === 'terminal' ? 'terminal' : 'send');
  const rawVariant = String(raw.variant || 'accent').trim().toLowerCase();
  const variant = VALID_VARIANTS.has(rawVariant) ? rawVariant : 'accent';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';

  if (type === 'session') {
    const command = String(raw.command || label).trim();
    if (!command) return null;
    return {
      id,
      label,
      type,
      order,
      platforms,
      icon,
      variant,
      description,
      command,
      sourceLayer,
      sourceRepoRoot,
    };
  }

  const rawTarget = typeof raw.target === 'string' && raw.target.trim()
    ? raw.target.trim()
    : (typeof raw.scriptPath === 'string' ? raw.scriptPath.trim() : '');
  const resolvedTarget = expandActionPath(rawTarget, sourceRepoRoot);
  if (!resolvedTarget) return null;

  const args = Array.isArray(raw.args)
    ? raw.args.map((arg) => String(arg ?? '')).filter((arg) => arg.length > 0)
    : [];
  const rawCwd = typeof raw.cwd === 'string' ? raw.cwd.trim() : '';
  const resolvedCwd = rawCwd ? expandActionPath(rawCwd, sourceRepoRoot) : '';

  return {
    id,
    label,
    type,
    order,
    platforms,
    icon,
    variant,
    description,
    target: resolvedTarget,
    args,
    cwd: resolvedCwd,
    keepOpen: raw.keepOpen === true,
    sourceLayer,
    sourceRepoRoot,
  };
}

/** 只读体检用：判断单条动作声明能否被加载（与运行时同一套规则，enabled:false 视为有效的禁用声明）。 */
export function isValidGitWatchActionRecord(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.enabled === false) return true;
  return normalizeActionRecord(raw) !== null;
}

/** 安全解析同步层声明的相对路径，拒绝绝对路径与 .. 越界。 */
function resolveLayerRelativeFile(repoRoot, rawRelPath) {
  if (!repoRoot || typeof rawRelPath !== 'string') return '';
  const trimmed = rawRelPath.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('\\') || path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) {
    return '';
  }
  const parts = trimmed.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((seg) => seg === '..')) return '';
  const resolved = path.resolve(repoRoot, ...parts);
  const rel = path.relative(path.resolve(repoRoot), resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return resolved;
}

/** 优先读取同步层 dsh-profiles.json 声明的 gitWatchActionsFile，未声明时回退 git-watch-actions.json。 */
export function resolveLayerActionsManifestPath(layer) {
  const profilesPath = path.join(layer.syncDir, 'cloud', 'dsh-profiles.json');
  if (existsSync(profilesPath)) {
    try {
      const manifest = JSON.parse(readFileSync(profilesPath, 'utf8').replace(/^\uFEFF/, ''));
      const declared = typeof manifest?.gitWatchActionsFile === 'string' ? manifest.gitWatchActionsFile.trim() : '';
      if (declared) return resolveLayerRelativeFile(layer.repoRoot, declared);
    } catch { /* 清单解析失败时回退默认文件名 */ }
  }
  return path.join(layer.syncDir, 'git-watch-actions.json');
}

/**
 * 按 local → base → overlay 顺序加载 Git 工作区动作按钮；支持未配置 syncRepoRoot 时仅由本机配置生效。
 */
export function loadGitWatchActions(pathOpts = {}, { platformOs = normalizePlatformOs(), localActions = [] } = {}) {
  const byId = new Map();
  const applyItems = (items, { sourceLayer, sourceRepoRoot }) => {
    for (const rawItem of items) {
      if (rawItem && typeof rawItem === 'object' && rawItem.enabled === false) {
        const disabledId = String(rawItem.id || '').trim();
        if (disabledId) byId.delete(disabledId);
        continue;
      }
      const normalized = normalizeActionRecord(rawItem, { sourceLayer, sourceRepoRoot });
      if (normalized) byId.set(normalized.id, normalized);
    }
  };

  if (Array.isArray(localActions) && localActions.length > 0) {
    applyItems(localActions, { sourceLayer: 'local', sourceRepoRoot: '' });
  }

  const baseRepoRoot = resolveSyncRepoRoot(pathOpts);
  const layers = baseRepoRoot
    ? resolveSyncLayers(pathOpts).filter((layer) => layer.layer !== 'plugin')
    : [];
  for (const layer of layers) {
    const manifestPath = resolveLayerActionsManifestPath(layer);
    if (!manifestPath || !existsSync(manifestPath)) continue;
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      continue;
    }
    const items = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.actions) ? parsed.actions : []);
    applyItems(items, { sourceLayer: layer.layer, sourceRepoRoot: layer.repoRoot });
  }

  const currentPlatform = String(platformOs || normalizePlatformOs()).toLowerCase();
  const list = [...byId.values()].filter(
    (item) => item.platforms.length === 0 || item.platforms.includes(currentPlatform),
  );
  list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return list;
}

/**
 * 生成下发给前端的脱敏按钮列表（不暴露本机绝对路径或源码位置）。
 */
export function listGitWatchActionsForClient(pathOpts = {}, opts = {}) {
  const exists = typeof opts.exists === 'function' ? opts.exists : existsSync;
  return loadGitWatchActions(pathOpts, opts).map((item) => {
    if (item.type === 'session') {
      return {
        id: item.id,
        label: item.label,
        type: 'session',
        icon: item.icon,
        variant: item.variant,
        description: item.description,
        command: item.command,
        available: true,
        unavailableReason: '',
      };
    }
    let available = false;
    try {
      available = Boolean(exists(item.target));
    } catch {
      available = false;
    }
    return {
      id: item.id,
      label: item.label,
      type: 'terminal',
      icon: item.icon,
      variant: item.variant,
      description: item.description,
      available,
      unavailableReason: available ? '' : '未在本机找到对应脚本或快捷方式',
    };
  });
}

function quotePowerShellArg(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function quotePosixArg(value) {
  return `'${String(value).replace(/'/g, "'\"'\"'")}'`;
}

function resolveRunnerCommand(targetPath, platformOs) {
  const ext = path.extname(targetPath).toLowerCase();
  if (ext === '.lnk' || ext === '.url') {
    return { kind: 'shortcut', runner: '' };
  }
  if (ext === '.ps1') {
    return { kind: 'ps1', runner: platformOs === 'win32' ? resolveWindowsPowerShellCommand() : 'pwsh' };
  }
  if (ext === '.bat' || ext === '.cmd') {
    return { kind: 'batch', runner: 'cmd.exe' };
  }
  if (ext === '.py' || ext === '.pyw') {
    return { kind: 'script', runner: platformOs === 'win32' ? 'python' : 'python3' };
  }
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    return { kind: 'script', runner: process.execPath || 'node' };
  }
  if (ext === '.sh' || ext === '.bash' || ext === '.zsh') {
    return { kind: 'script', runner: ext === '.zsh' ? 'zsh' : 'bash' };
  }
  return { kind: 'binary', runner: '' };
}

export function buildGitWatchTerminalLaunch(item, platformOs = normalizePlatformOs()) {
  const target = String(item?.target || '');
  const extraArgs = Array.isArray(item?.args) ? item.args : [];
  const cwd = item?.cwd || path.dirname(target) || process.cwd();
  const resolved = resolveRunnerCommand(target, platformOs);

  if (platformOs === 'win32') {
    if (resolved.kind === 'shortcut') {
      return {
        command: 'cmd.exe',
        args: ['/d', '/c', 'start', '""', target, ...extraArgs],
        cwd,
        preview: `start "" "${target}"${extraArgs.length ? ' ' + extraArgs.join(' ') : ''}`,
      };
    }
    if (resolved.kind === 'ps1') {
      const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass'];
      if (item?.keepOpen) {
        const invoke = `& ${[target, ...extraArgs].map(quotePowerShellArg).join(' ')}`;
        psArgs.push('-Command', `${invoke}; Read-Host "按 Enter 关闭窗口"`);
      } else {
        psArgs.push('-File', target, ...extraArgs);
      }
      return {
        command: 'cmd.exe',
        args: ['/d', '/c', 'start', '""', resolved.runner, ...psArgs],
        cwd,
        preview: `${path.basename(resolved.runner)} -File "${target}"${extraArgs.length ? ' ' + extraArgs.join(' ') : ''}`,
      };
    }
    if (resolved.kind === 'batch') {
      const batchArgs = ['/d', '/c', target, ...extraArgs];
      return {
        command: 'cmd.exe',
        args: ['/d', '/c', 'start', '""', 'cmd.exe', ...batchArgs],
        cwd,
        preview: `cmd.exe /c "${target}"${extraArgs.length ? ' ' + extraArgs.join(' ') : ''}`,
      };
    }
    const execArgs = resolved.runner ? [resolved.runner, target, ...extraArgs] : [target, ...extraArgs];
    return {
      command: 'cmd.exe',
      args: ['/d', '/c', 'start', '""', ...execArgs],
      cwd,
      preview: execArgs.join(' '),
    };
  }

  const cmdParts = resolved.runner ? [resolved.runner, target, ...extraArgs] : [target, ...extraArgs];
  const shellLine = [
    `cd ${quotePosixArg(cwd)}`,
    cmdParts.map(quotePosixArg).join(' '),
    ...(item?.keepOpen ? ['read -r -p "按 Enter 关闭窗口" _'] : []),
  ].join('\n');

  if (platformOs === 'darwin') {
    const scriptCmd = `bash -lc ${quotePosixArg(shellLine)}`;
    return {
      command: 'osascript',
      args: ['-e', `tell application "Terminal" to do script ${JSON.stringify(scriptCmd)}`],
      cwd,
      preview: cmdParts.join(' '),
    };
  }

  return {
    command: 'bash',
    args: ['-lc', shellLine],
    cwd,
    preview: cmdParts.join(' '),
  };
}

/**
 * 仅按已注册的 actionId 执行本机终端动作，绝不接受前端传入的任意路径或命令。
 */
export function runGitWatchActionById(actionId, pathOpts = {}, opts = {}) {
  const cleanId = String(actionId || '').trim();
  if (!VALID_ACTION_ID_RE.test(cleanId)) {
    return { ok: false, status: 400, error: '无效的动作 ID' };
  }
  const platformOs = opts.platformOs || normalizePlatformOs();
  const exists = typeof opts.exists === 'function' ? opts.exists : existsSync;
  const spawnFn = typeof opts.spawnImpl === 'function' ? opts.spawnImpl : spawn;

  const actions = loadGitWatchActions(pathOpts, { platformOs, localActions: opts.localActions });
  const item = actions.find((entry) => entry.id === cleanId);
  if (!item) {
    return { ok: false, status: 404, error: `未找到已注册动作: ${cleanId}` };
  }
  if (item.type !== 'terminal') {
    return { ok: false, status: 400, error: `动作 ${item.label} 属于会话启动类，不支持直接终端执行` };
  }
  if (!exists(item.target)) {
    return { ok: false, status: 404, error: `目标脚本或快捷方式不存在` };
  }

  const spec = buildGitWatchTerminalLaunch(item, platformOs);
  try {
    const child = spawnFn(spec.command, spec.args, {
      cwd: spec.cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child?.unref?.();
    return {
      ok: true,
      id: item.id,
      label: item.label,
      preview: spec.preview,
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: `启动失败: ${err?.message || String(err)}`,
    };
  }
}
