import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { lstat, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_MAX_SCAN_DEPTH = 4;

/** 命中 Git 仓库后仍会额外探测的直接子目录名（如公私分层叠加仓 `private/`）。 */
export const NESTED_OVERLAY_REPO_DIRS = ['private'];

export const IGNORED_SCAN_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.idea',
  '.vscode',
  'vendor',
  'coverage',
]);

/**
 * 归一化监控目录列表：去空白、去成对首尾引号、过滤空项并按平台规则去重。
 */
export function normalizeGitWatchDirs(raw, platform = process.platform) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const result = [];
  const isWin = platform === 'win32';

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    let cleaned = item.trim();
    if (
      cleaned.length >= 2 &&
      ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
        (cleaned.startsWith("'") && cleaned.endsWith("'")))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    if (!cleaned) continue;

    const dedupeKey = isWin ? cleaned.replaceAll('\\', '/').toLowerCase() : cleaned;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push(cleaned);
  }

  return result;
}

/**
 * 展开 ~ 前缀并规范化为绝对路径。
 */
export function expandWatchDirPath(dirPath) {
  const raw = typeof dirPath === 'string' ? dirPath.trim() : '';
  if (!raw) return path.resolve('');
  if (raw === '~') return path.resolve(os.homedir());
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return path.resolve(path.join(os.homedir(), raw.slice(2)));
  }
  return path.resolve(raw);
}

/**
 * 解析 `git status --porcelain=v1 --branch` 输出（绝不对整段做 trim，保留首行前导状态空格）。
 * 同时提取本地分支跟踪的上游状态（ahead / behind / gone / noUpstream），全程纯本地只读。
 */
export function parseGitStatusPorcelain(stdout) {
  const text = typeof stdout === 'string' ? stdout : String(stdout ?? '');
  const lines = text.split(/\r?\n/);

  let branch = '';
  let upstream = '';
  let ahead = 0;
  let behind = 0;
  let upstreamGone = false;
  let noUpstream = false;
  let detached = false;
  let unborn = false;
  let startIndex = 0;

  if (lines.length > 0 && lines[0].startsWith('## ')) {
    startIndex = 1;
    const header = lines[0].slice(3);
    if (header.startsWith('No commits yet on ')) {
      branch = header.slice('No commits yet on '.length);
      unborn = true;
      noUpstream = true;
    } else if (header.startsWith('Initial commit on ')) {
      branch = header.slice('Initial commit on '.length);
      unborn = true;
      noUpstream = true;
    } else if (header === 'HEAD (no branch)') {
      branch = '';
      detached = true;
    } else {
      const dotsIdx = header.indexOf('...');
      if (dotsIdx >= 0) {
        branch = header.slice(0, dotsIdx);
        const rest = header.slice(dotsIdx + 3);
        const bracketMatch = /\s\[([^\]]+)\]$/.exec(rest);
        if (bracketMatch) {
          upstream = rest.slice(0, bracketMatch.index).trim();
          const meta = bracketMatch[1];
          const aheadMatch = /\bahead\s+(\d+)\b/.exec(meta);
          const behindMatch = /\bbehind\s+(\d+)\b/.exec(meta);
          if (aheadMatch) ahead = Number.parseInt(aheadMatch[1], 10) || 0;
          if (behindMatch) behind = Number.parseInt(behindMatch[1], 10) || 0;
          if (/\bgone\b/.test(meta)) upstreamGone = true;
        } else {
          upstream = rest.trim();
        }
      } else {
        branch = header;
        noUpstream = true;
      }
    }
  }

  let staged = 0;
  let modified = 0;
  let untracked = 0;
  let totalChanges = 0;

  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    if (line.startsWith('?? ')) {
      untracked += 1;
      totalChanges += 1;
      continue;
    }
    const indexStatus = line[0] ?? ' ';
    const workTreeStatus = line[1] ?? ' ';
    if (indexStatus !== ' ' && indexStatus !== '?') {
      staged += 1;
    }
    if (workTreeStatus !== ' ' && workTreeStatus !== '?') {
      modified += 1;
    }
    totalChanges += 1;
  }

  return {
    branch,
    upstream,
    ahead,
    behind,
    upstreamGone,
    noUpstream,
    detached,
    unborn,
    clean: totalChanges === 0,
    staged,
    modified,
    untracked,
    totalChanges,
  };
}

/**
 * 返回本机 Au总结 忽略 worktree 名单文件路径。
 */
export function resolveIgnoredWorktreesPath() {
  return path.join(os.homedir(), '.au-commands', 'ignored-worktrees.json');
}

function normalizeComparePath(targetPath, platform = process.platform) {
  const resolved = path.resolve(targetPath);
  return platform === 'win32'
    ? resolved.replaceAll('\\', '/').toLowerCase()
    : resolved;
}

/**
 * 读取并归一化已忽略 worktree 路径集合；显式传 null 或空串则关闭过滤，文件缺失或损坏静默返回空 Set。
 */
export function loadIgnoredWorktreePaths({ ignoredWorktreesFile, platform = process.platform } = {}) {
  if (ignoredWorktreesFile === null || ignoredWorktreesFile === '') {
    return new Set();
  }
  const targetFile = typeof ignoredWorktreesFile === 'string'
    ? ignoredWorktreesFile.trim()
    : resolveIgnoredWorktreesPath();
  if (!targetFile) {
    return new Set();
  }
  const resolvedFile = expandWatchDirPath(targetFile);

  let parsed;
  try {
    const raw = readFileSync(resolvedFile, 'utf8').replace(/^\uFEFF/, '');
    parsed = JSON.parse(raw);
  } catch {
    return new Set();
  }

  const list = Array.isArray(parsed?.ignored) ? parsed.ignored : [];
  const result = new Set();
  for (const item of list) {
    const rawPath = typeof item?.path === 'string' ? item.path.trim() : '';
    if (!rawPath) continue;
    result.add(normalizeComparePath(rawPath, platform));
  }
  return result;
}

/**
 * 区分目录根部的 .git 标记类型：文件为 worktree，目录为普通主仓 repo，其余为 null。
 */
export async function getGitMarkerKind(dirPath) {
  try {
    const markerStat = await lstat(path.join(dirPath, '.git'));
    if (markerStat.isFile()) return 'worktree';
    if (markerStat.isDirectory()) return 'repo';
    return null;
  } catch {
    return null;
  }
}

/** 合并内置与用户配置的额外忽略目录名（统一小写）。 */
function buildIgnoredDirSet(extraIgnoreDirs = []) {
  if (!Array.isArray(extraIgnoreDirs) || extraIgnoreDirs.length === 0) {
    return IGNORED_SCAN_DIRS;
  }
  const merged = new Set(IGNORED_SCAN_DIRS);
  for (const dir of extraIgnoreDirs) {
    if (typeof dir !== 'string') continue;
    const cleaned = dir.trim().toLowerCase();
    if (cleaned) merged.add(cleaned);
  }
  return merged;
}

/**
 * 递归发现指定根目录下的 Git 仓库（命中 .git 后停止常规下钻，但仍探测直接子目录中的嵌套叠加仓如 `private/`；跳过符号链接、忽略目录与命中忽略名单的 worktree）。
 */
export async function discoverGitRepos(
  rootDir,
  {
    maxDepth = DEFAULT_MAX_SCAN_DEPTH,
    extraIgnoreDirs = [],
    nestedRepoDirNames = NESTED_OVERLAY_REPO_DIRS,
    ignoredWorktreesFile,
  } = {},
) {
  const ignoredDirs = buildIgnoredDirSet(extraIgnoreDirs);
  const ignoredWorktreePaths = loadIgnoredWorktreePaths({ ignoredWorktreesFile });
  const nestedDirNames = Array.isArray(nestedRepoDirNames)
    ? nestedRepoDirNames.map((n) => (typeof n === 'string' ? n.trim() : '')).filter(Boolean)
    : NESTED_OVERLAY_REPO_DIRS;
  const resolvedDir = expandWatchDirPath(rootDir);
  let rootStat;
  try {
    rootStat = await stat(resolvedDir);
  } catch {
    return {
      exists: false,
      error: '目录不存在或不可访问',
      rootPath: resolvedDir,
      repos: [],
      skippedIgnoredWorktreeCount: 0,
    };
  }

  if (!rootStat.isDirectory()) {
    return {
      exists: false,
      error: '路径不是目录',
      rootPath: resolvedDir,
      repos: [],
      skippedIgnoredWorktreeCount: 0,
    };
  }

  const depthLimit = Number.isFinite(maxDepth) && maxDepth >= 0
    ? Math.floor(maxDepth)
    : DEFAULT_MAX_SCAN_DEPTH;
  const repos = [];
  let skippedIgnoredWorktreeCount = 0;

  async function probeNestedOverlayRepos(parentRepoDir, depth) {
    if (depth >= depthLimit || nestedDirNames.length === 0) return;
    for (const subName of nestedDirNames) {
      if (ignoredDirs.has(subName.toLowerCase())) continue;
      const subDir = path.join(parentRepoDir, subName);
      try {
        const subStat = await lstat(subDir);
        if (subStat.isSymbolicLink() || !subStat.isDirectory()) continue;
      } catch {
        continue;
      }
      const subMarkerKind = await getGitMarkerKind(subDir);
      if (subMarkerKind) {
        if (
          subMarkerKind === 'worktree' &&
          ignoredWorktreePaths.has(normalizeComparePath(subDir))
        ) {
          skippedIgnoredWorktreeCount += 1;
          continue;
        }
        repos.push(subDir);
      }
    }
  }

  async function walk(currentDir, depth) {
    const markerKind = await getGitMarkerKind(currentDir);
    if (markerKind) {
      if (
        markerKind === 'worktree' &&
        ignoredWorktreePaths.has(normalizeComparePath(currentDir))
      ) {
        skippedIgnoredWorktreeCount += 1;
        return;
      }
      repos.push(currentDir);
      await probeNestedOverlayRepos(currentDir, depth);
      return;
    }
    if (depth >= depthLimit) return;

    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
      if (ignoredDirs.has(entry.name.toLowerCase())) continue;
      await walk(path.join(currentDir, entry.name), depth + 1);
    }
  }

  await walk(resolvedDir, 0);
  repos.sort();

  return {
    exists: true,
    error: '',
    rootPath: resolvedDir,
    repos,
    skippedIgnoredWorktreeCount,
  };
}

/**
 * 仅使用纯本地只读 git 命令检查单个仓库状态，严禁任何远端/网络操作。
 */
export async function inspectGitRepo(repoPath, { execFileImpl } = {}) {
  const runExecFile = typeof execFileImpl === 'function' ? execFileImpl : execFileAsync;
  const options = {
    cwd: repoPath,
    windowsHide: true,
    timeout: 8000,
    maxBuffer: 2 * 1024 * 1024,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C',
    },
  };

  try {
    const statusRes = await runExecFile(
      'git',
      ['--no-optional-locks', 'status', '--porcelain=v1', '--branch'],
      options,
    );
    const statusStdout = typeof statusRes === 'string' ? statusRes : String(statusRes?.stdout ?? '');
    const parsed = parseGitStatusPorcelain(statusStdout);

    let branch = parsed.branch;
    let upstream = parsed.upstream;
    let ahead = parsed.ahead;
    let behind = parsed.behind;
    const upstreamGone = parsed.upstreamGone;
    let noUpstream = parsed.noUpstream;
    let hasRemote = Boolean(upstream);

    if (parsed.detached) {
      try {
        const revRes = await runExecFile(
          'git',
          ['--no-optional-locks', 'rev-parse', '--short', 'HEAD'],
          options,
        );
        const revStdout = typeof revRes === 'string' ? revRes : String(revRes?.stdout ?? '');
        const shortHash = revStdout.trim();
        branch = shortHash ? `HEAD@${shortHash}` : 'HEAD (detached)';
      } catch {
        branch = 'HEAD (detached)';
      }
    } else if (!parsed.unborn && noUpstream && branch) {
      try {
        const remoteRes = await runExecFile(
          'git',
          ['--no-optional-locks', 'remote'],
          options,
        );
        const remoteStdout = typeof remoteRes === 'string' ? remoteRes : String(remoteRes?.stdout ?? '');
        const remotes = remoteStdout.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
        hasRemote = remotes.length > 0;
        if (hasRemote) {
          const defaultRemote = remotes.includes('origin') ? 'origin' : remotes[0];
          const candidateRef = `${defaultRemote}/${branch}`;
          try {
            await runExecFile(
              'git',
              ['--no-optional-locks', 'rev-parse', '--verify', '--quiet', `refs/remotes/${candidateRef}`],
              options,
            );
            const countRes = await runExecFile(
              'git',
              ['--no-optional-locks', 'rev-list', '--left-right', '--count', `${candidateRef}...HEAD`],
              options,
            );
            const countStdout = typeof countRes === 'string' ? countRes : String(countRes?.stdout ?? '');
            const [behindRaw, aheadRaw] = countStdout.trim().split(/\s+/);
            behind = Number.parseInt(behindRaw, 10) || 0;
            ahead = Number.parseInt(aheadRaw, 10) || 0;
            upstream = candidateRef;
            noUpstream = false;
          } catch {
            // 本地缓存无对应远端分支引用：保持 noUpstream = true，标识该分支尚未推送建立跟踪
          }
        }
      } catch {
        hasRemote = false;
      }
    }

    const unpushed = ahead > 0 || (noUpstream && hasRemote && !parsed.unborn && !parsed.detached);

    return {
      path: repoPath,
      name: path.basename(repoPath),
      ok: true,
      error: '',
      branch,
      upstream,
      ahead,
      behind,
      upstreamGone,
      noUpstream,
      hasRemote,
      unpushed,
      detached: parsed.detached,
      unborn: parsed.unborn,
      clean: parsed.clean,
      staged: parsed.staged,
      modified: parsed.modified,
      untracked: parsed.untracked,
      totalChanges: parsed.totalChanges,
    };
  } catch (err) {
    return {
      path: repoPath,
      name: path.basename(repoPath),
      ok: false,
      error: err?.message || String(err),
      branch: '',
      upstream: '',
      ahead: 0,
      behind: 0,
      upstreamGone: false,
      noUpstream: false,
      hasRemote: false,
      unpushed: false,
      detached: false,
      unborn: false,
      clean: false,
      staged: 0,
      modified: 0,
      untracked: 0,
      totalChanges: 0,
    };
  }
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await mapper(items[idx], idx);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/**
 * 扫描多个监控目录，受限并发检查所有发现的仓库并汇总统计。
 */
export async function scanGitWatchDirs(
  dirs,
  {
    maxDepth = DEFAULT_MAX_SCAN_DEPTH,
    concurrency = 6,
    execFileImpl,
    extraIgnoreDirs = [],
    ignoredWorktreesFile,
  } = {},
) {
  const normalizedDirs = normalizeGitWatchDirs(dirs);
  const limit = Number.isFinite(concurrency) && concurrency >= 1 ? Math.floor(concurrency) : 6;

  const groups = [];
  let repoCount = 0;
  let cleanCount = 0;
  let dirtyCount = 0;
  let unpushedCount = 0;
  let aheadCommitTotal = 0;
  let errorCount = 0;
  let missingDirCount = 0;
  let skippedIgnoredWorktreeCount = 0;

  for (const dir of normalizedDirs) {
    const discovery = await discoverGitRepos(dir, {
      maxDepth,
      extraIgnoreDirs,
      ignoredWorktreesFile,
    });
    skippedIgnoredWorktreeCount += discovery.skippedIgnoredWorktreeCount || 0;
    if (!discovery.exists) {
      missingDirCount += 1;
      groups.push({
        dir,
        resolvedDir: discovery.rootPath,
        exists: false,
        error: discovery.error,
        repos: [],
      });
      continue;
    }

    const inspectedRepos = await mapWithConcurrency(
      discovery.repos,
      limit,
      async (repoPath) => {
        const status = await inspectGitRepo(repoPath, { execFileImpl });
        const relPath = repoPath === discovery.rootPath
          ? '.'
          : path.relative(discovery.rootPath, repoPath).split(path.sep).join('/');
        return {
          ...status,
          relPath,
        };
      },
    );

    for (const repo of inspectedRepos) {
      repoCount += 1;
      if (!repo.ok) {
        errorCount += 1;
      } else {
        if (repo.clean) cleanCount += 1;
        else dirtyCount += 1;
        if (repo.unpushed) unpushedCount += 1;
        if (repo.ahead > 0) aheadCommitTotal += repo.ahead;
      }
    }

    groups.push({
      dir,
      resolvedDir: discovery.rootPath,
      exists: true,
      error: '',
      repos: inspectedRepos,
    });
  }

  return {
    ok: true,
    dirs: normalizedDirs,
    scannedAt: new Date().toISOString(),
    summary: {
      watchDirCount: normalizedDirs.length,
      repoCount,
      cleanCount,
      dirtyCount,
      unpushedCount,
      aheadCommitTotal,
      errorCount,
      missingDirCount,
      skippedIgnoredWorktreeCount,
    },
    groups,
  };
}
