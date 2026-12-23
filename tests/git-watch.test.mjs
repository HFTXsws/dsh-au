import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  DEFAULT_MAX_SCAN_DEPTH,
  IGNORED_SCAN_DIRS,
  discoverGitRepos,
  expandWatchDirPath,
  getGitMarkerKind,
  inspectGitRepo,
  loadIgnoredWorktreePaths,
  normalizeGitWatchDirs,
  parseGitStatusPorcelain,
  resolveIgnoredWorktreesPath,
  scanGitWatchDirs,
} from '../lib/git-watch.js';
import {
  buildGitWatchTerminalLaunch,
  listGitWatchActionsForClient,
  loadGitWatchActions,
  runGitWatchActionById,
} from '../lib/git-watch-actions.js';

const execFileAsync = promisify(execFile);

test('normalizeGitWatchDirs 去重、去引号与 Windows 大小写路径分隔符去重', () => {
  assert.deepEqual(normalizeGitWatchDirs(null), []);
  assert.deepEqual(normalizeGitWatchDirs('not-an-array'), []);

  assert.deepEqual(
    normalizeGitWatchDirs(
      [
        '  "/demo/workspace"  ',
        "'/demo/workspace'",
        '   ',
        '',
        '/demo/other',
        '/demo/other',
      ],
      'linux',
    ),
    ['/demo/workspace', '/demo/other'],
  );

  assert.deepEqual(
    normalizeGitWatchDirs(
      [
        '"C:\\Demo-Workspace\\Repos"',
        'c:/demo-workspace/repos',
        'C:\\Demo-Workspace\\Other',
      ],
      'win32',
    ),
    ['C:\\Demo-Workspace\\Repos', 'C:\\Demo-Workspace\\Other'],
  );
});

test('expandWatchDirPath 展开 ~ 前缀并规范化路径', () => {
  assert.equal(expandWatchDirPath('~'), path.resolve(os.homedir()));
  assert.equal(
    expandWatchDirPath('~/demo-workspace/repos'),
    path.resolve(path.join(os.homedir(), 'demo-workspace/repos')),
  );
});

test('parseGitStatusPorcelain 兼容干净、修改、暂存、未跟踪、detached、unborn、ahead/behind 与 CRLF', () => {
  const clean = parseGitStatusPorcelain('## main...origin/main\n');
  assert.deepEqual(clean, {
    branch: 'main',
    upstream: 'origin/main',
    ahead: 0,
    behind: 0,
    upstreamGone: false,
    noUpstream: false,
    detached: false,
    unborn: false,
    clean: true,
    staged: 0,
    modified: 0,
    untracked: 0,
    totalChanges: 0,
  });

  // 首条变更即为 " M file.js"，验证未对整段 trim 导致前导空格丢失
  const dirtyCrlf = parseGitStatusPorcelain(
    '## feat/demo\r\n M modified.js\r\nA  staged.js\r\nMM both.js\r\n?? untracked.txt\r\n',
  );
  assert.deepEqual(dirtyCrlf, {
    branch: 'feat/demo',
    upstream: '',
    ahead: 0,
    behind: 0,
    upstreamGone: false,
    noUpstream: true,
    detached: false,
    unborn: false,
    clean: false,
    staged: 2,
    modified: 2,
    untracked: 1,
    totalChanges: 4,
  });

  const aheadBehind = parseGitStatusPorcelain('## main...origin/main [ahead 3, behind 2]\n');
  assert.equal(aheadBehind.branch, 'main');
  assert.equal(aheadBehind.upstream, 'origin/main');
  assert.equal(aheadBehind.ahead, 3);
  assert.equal(aheadBehind.behind, 2);
  assert.equal(aheadBehind.upstreamGone, false);
  assert.equal(aheadBehind.noUpstream, false);
  assert.equal(aheadBehind.clean, true);

  const gone = parseGitStatusPorcelain('## feat/old...origin/feat/old [gone]\n');
  assert.equal(gone.upstreamGone, true);
  assert.equal(gone.ahead, 0);
  assert.equal(gone.behind, 0);

  const detached = parseGitStatusPorcelain('## HEAD (no branch)\n M a.txt\n');
  assert.equal(detached.detached, true);
  assert.equal(detached.unborn, false);
  assert.equal(detached.branch, '');
  assert.equal(detached.modified, 1);

  const unbornNew = parseGitStatusPorcelain('## No commits yet on main\n?? README.md\n');
  assert.deepEqual(unbornNew, {
    branch: 'main',
    upstream: '',
    ahead: 0,
    behind: 0,
    upstreamGone: false,
    noUpstream: true,
    detached: false,
    unborn: true,
    clean: false,
    staged: 0,
    modified: 0,
    untracked: 1,
    totalChanges: 1,
  });

  const unbornLegacy = parseGitStatusPorcelain('## Initial commit on develop\n');
  assert.equal(unbornLegacy.branch, 'develop');
  assert.equal(unbornLegacy.unborn, true);
  assert.equal(unbornLegacy.clean, true);
});

async function runGit(cwd, args) {
  return execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C',
    },
  });
}

async function initCommitRepo(repoDir, branch = 'main') {
  mkdirSync(repoDir, { recursive: true });
  await runGit(repoDir, ['init']);
  await runGit(repoDir, ['checkout', '-B', branch]);
  writeFileSync(path.join(repoDir, 'README.md'), '# demo repo\n', 'utf8');
  await runGit(repoDir, ['add', 'README.md']);
  await runGit(repoDir, [
    '-c', 'user.name=Demo User',
    '-c', 'user.email=demo@example.com',
    'commit', '-m', 'init demo repo',
  ]);
}

test('discoverGitRepos 与 scanGitWatchDirs 真实 Git 仓库扫描、深度限制与忽略目录', async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-watch-'));
  t.after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  // 1. 根目录自身就是仓库
  const selfRepo = path.join(tempRoot, 'demo-self-repo');
  await initCommitRepo(selfRepo, 'main');

  // 2. 多状态嵌套工作区
  const workspaceDir = path.join(tempRoot, 'demo-workspace');
  const cleanRepo = path.join(workspaceDir, 'clean-repo');
  await initCommitRepo(cleanRepo, 'main');

  const dirtyRepo = path.join(workspaceDir, 'nested', 'dirty-repo');
  await initCommitRepo(dirtyRepo, 'main');
  writeFileSync(path.join(dirtyRepo, 'README.md'), '# modified\n', 'utf8');
  writeFileSync(path.join(dirtyRepo, 'staged.txt'), 'staged\n', 'utf8');
  await runGit(dirtyRepo, ['add', 'staged.txt']);
  writeFileSync(path.join(dirtyRepo, 'untracked.txt'), 'untracked\n', 'utf8');

  const detachedRepo = path.join(workspaceDir, 'detached-repo');
  await initCommitRepo(detachedRepo, 'main');
  await runGit(detachedRepo, ['checkout', '--detach']);

  const unbornRepo = path.join(workspaceDir, 'unborn-repo');
  mkdirSync(unbornRepo, { recursive: true });
  await runGit(unbornRepo, ['init']);
  await runGit(unbornRepo, ['checkout', '-B', 'main']);

  // node_modules 内的假 .git 必须被忽略
  const fakeNodeModulesGit = path.join(workspaceDir, 'node_modules', 'fake-pkg', '.git');
  mkdirSync(fakeNodeModulesGit, { recursive: true });

  // 超出 maxDepth=2 的深层仓库必须被跳过（depth 0=workspace, 1=a, 2=b, 3=deep-repo）
  const deepRepo = path.join(workspaceDir, 'a', 'b', 'deep-repo');
  await initCommitRepo(deepRepo, 'main');

  const missingDir = path.join(tempRoot, 'does-not-exist');

  const scanResult = await scanGitWatchDirs([selfRepo, workspaceDir, missingDir], {
    maxDepth: 2,
    concurrency: 3,
  });

  assert.equal(DEFAULT_MAX_SCAN_DEPTH, 4);
  assert.equal(IGNORED_SCAN_DIRS.has('node_modules'), true);
  assert.equal(scanResult.ok, true);
  assert.equal(scanResult.summary.watchDirCount, 3);
  assert.equal(scanResult.summary.repoCount, 5);
  assert.equal(scanResult.summary.cleanCount, 4); // selfRepo, cleanRepo, detachedRepo, unbornRepo
  assert.equal(scanResult.summary.dirtyCount, 1); // dirtyRepo
  assert.equal(scanResult.summary.errorCount, 0);
  assert.equal(scanResult.summary.missingDirCount, 1);

  // 注意 unbornRepo：无提交且无工作区文件，clean === true -> 实际上 cleanCount 为 4，dirtyCount 为 1
  // 下面分别断言每个 group 与 repo 详情
  const selfGroup = scanResult.groups[0];
  assert.equal(selfGroup.exists, true);
  assert.equal(selfGroup.repos.length, 1);
  assert.equal(selfGroup.repos[0].relPath, '.');
  assert.equal(selfGroup.repos[0].clean, true);

  const wsGroup = scanResult.groups[1];
  assert.equal(wsGroup.exists, true);
  const byRel = new Map(wsGroup.repos.map((r) => [r.relPath, r]));
  assert.equal(byRel.has('node_modules/fake-pkg'), false);
  assert.equal(byRel.has('a/b/deep-repo'), false);

  assert.equal(byRel.get('clean-repo')?.clean, true);

  const dirty = byRel.get('nested/dirty-repo');
  assert.equal(dirty?.ok, true);
  assert.equal(dirty?.clean, false);
  assert.equal(dirty?.staged, 1);
  assert.equal(dirty?.modified, 1);
  assert.equal(dirty?.untracked, 1);
  assert.equal(dirty?.totalChanges, 3);

  const detached = byRel.get('detached-repo');
  assert.equal(detached?.detached, true);
  assert.match(detached?.branch || '', /^HEAD@[0-9a-f]+$/);

  const unborn = byRel.get('unborn-repo');
  assert.equal(unborn?.unborn, true);
  assert.equal(unborn?.clean, true);

  const missingGroup = scanResult.groups[2];
  assert.equal(missingGroup.exists, false);
  assert.equal(missingGroup.repos.length, 0);
});

test('inspectGitRepo 与 scanGitWatchDirs 仅调用纯本地只读 git 命令且均带 --no-optional-locks', async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-spy-'));
  t.after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  const repoDir = path.join(tempRoot, 'demo-spy-repo');
  await initCommitRepo(repoDir, 'main');
  await runGit(repoDir, ['checkout', '--detach']);

  const calls = [];
  const spyExecFile = async (cmd, args, opts) => {
    calls.push({ cmd, args: [...args], opts });
    return execFileAsync(cmd, args, opts);
  };

  const result = await scanGitWatchDirs([tempRoot], { execFileImpl: spyExecFile });
  assert.equal(result.summary.repoCount, 1);
  assert.equal(calls.length, 2); // status + rev-parse

  const forbidden = new Set(['fetch', 'pull', 'push', 'ls-remote']);
  for (const call of calls) {
    assert.equal(call.cmd, 'git');
    assert.equal(call.args[0], '--no-optional-locks');
    for (const arg of call.args) {
      assert.equal(forbidden.has(arg), false, `禁止调用远端命令: ${arg}`);
    }
  }

  // 验证单仓直接调用错误处理
  const errRepo = await inspectGitRepo(path.join(tempRoot, 'missing-repo'), {
    execFileImpl: async () => {
      throw new Error('mocked git failure');
    },
  });
  assert.equal(errRepo.ok, false);
  assert.equal(errRepo.clean, false);
  assert.equal(errRepo.error, 'mocked git failure');

  const notADirFile = path.join(tempRoot, 'plain-file.txt');
  writeFileSync(notADirFile, 'hello', 'utf8');
  const fileDiscovery = await discoverGitRepos(notADirFile);
  assert.equal(fileDiscovery.exists, false);
  assert.equal(fileDiscovery.error, '路径不是目录');
});

test('inspectGitRepo 与 scanGitWatchDirs 纯本地检测 ahead 未推送与未关联远程分支且零远端命令', async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-unpushed-'));
  t.after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  const bareOrigin = path.join(tempRoot, 'remotes', 'demo.git');
  mkdirSync(bareOrigin, { recursive: true });
  await runGit(bareOrigin, ['init', '--bare']);

  const wsRoot = path.join(tempRoot, 'ws');
  mkdirSync(wsRoot, { recursive: true });

  // 1. 已同步仓库
  const syncedRepo = path.join(wsRoot, 'synced-repo');
  await initCommitRepo(syncedRepo, 'main');
  await runGit(syncedRepo, ['remote', 'add', 'origin', bareOrigin]);
  await runGit(syncedRepo, ['push', '-u', 'origin', 'main']);

  // 2. 有本地未推送提交的仓库（工作区干净但 ahead = 1）
  const aheadRepo = path.join(wsRoot, 'ahead-repo');
  await runGit(wsRoot, ['clone', bareOrigin, 'ahead-repo']);
  await runGit(aheadRepo, ['checkout', '-B', 'main']);
  writeFileSync(path.join(aheadRepo, 'local-only.txt'), 'unpushed\n', 'utf8');
  await runGit(aheadRepo, ['add', 'local-only.txt']);
  await runGit(aheadRepo, [
    '-c', 'user.name=Demo User',
    '-c', 'user.email=demo@example.com',
    'commit', '-m', 'local unpushed commit',
  ]);

  // 3. 新建分支未推送、无 upstream 的仓库
  const noUpstreamRepo = path.join(wsRoot, 'no-upstream-repo');
  await initCommitRepo(noUpstreamRepo, 'feat/local-only');
  await runGit(noUpstreamRepo, ['remote', 'add', 'origin', bareOrigin]);

  // 4. 纯本地无任何 remote 的仓库（不应误判为未推送）
  const localOnlyRepo = path.join(wsRoot, 'local-only-repo');
  await initCommitRepo(localOnlyRepo, 'main');

  const calls = [];
  const spyExecFile = async (cmd, args, opts) => {
    calls.push({ cmd, args: [...args] });
    return execFileAsync(cmd, args, opts);
  };

  const scanResult = await scanGitWatchDirs([wsRoot], { execFileImpl: spyExecFile });
  const byName = new Map(scanResult.groups[0].repos.map((r) => [r.relPath, r]));

  assert.equal(byName.get('synced-repo')?.unpushed, false);
  assert.equal(byName.get('synced-repo')?.ahead, 0);

  assert.equal(byName.get('ahead-repo')?.clean, true);
  assert.equal(byName.get('ahead-repo')?.unpushed, true);
  assert.equal(byName.get('ahead-repo')?.ahead >= 1, true);

  assert.equal(byName.get('no-upstream-repo')?.noUpstream, true);
  assert.equal(byName.get('no-upstream-repo')?.hasRemote, true);
  assert.equal(byName.get('no-upstream-repo')?.unpushed, true);

  assert.equal(byName.get('local-only-repo')?.hasRemote, false);
  assert.equal(byName.get('local-only-repo')?.unpushed, false);

  assert.equal(scanResult.summary.unpushedCount, 2);
  assert.equal(scanResult.summary.aheadCommitTotal >= 1, true);

  const forbidden = new Set(['fetch', 'pull', 'push', 'ls-remote']);
  for (const call of calls) {
    assert.equal(call.cmd, 'git');
    assert.equal(call.args[0], '--no-optional-locks');
    for (const arg of call.args) {
      assert.equal(forbidden.has(arg), false, `禁止调用远端命令: ${arg}`);
    }
  }
});

test('git-watch-actions 通用按钮注册表：出厂默认空、支持分层叠加/平台过滤/脱敏与终端安全执行', (t) => {
  const prevSync = process.env.DSH_AU_SYNC_REPO;
  const prevOverlay = process.env.DSH_AU_OVERLAY_SYNC_REPO;
  const prevCfg = process.env.DSH_AU_CONFIG_PATH;
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-actions-'));
  t.after(() => {
    if (prevSync === undefined) delete process.env.DSH_AU_SYNC_REPO;
    else process.env.DSH_AU_SYNC_REPO = prevSync;
    if (prevOverlay === undefined) delete process.env.DSH_AU_OVERLAY_SYNC_REPO;
    else process.env.DSH_AU_OVERLAY_SYNC_REPO = prevOverlay;
    if (prevCfg === undefined) delete process.env.DSH_AU_CONFIG_PATH;
    else process.env.DSH_AU_CONFIG_PATH = prevCfg;
    rmSync(tempRoot, { recursive: true, force: true });
  });

  // 未配置 syncRepoRoot 时出厂默认零按钮
  delete process.env.DSH_AU_SYNC_REPO;
  delete process.env.DSH_AU_OVERLAY_SYNC_REPO;
  process.env.DSH_AU_CONFIG_PATH = path.join(tempRoot, 'missing.config.json');
  assert.deepEqual(loadGitWatchActions(), []);
  assert.deepEqual(listGitWatchActionsForClient(), []);

  // 配置 base 与 overlay 两层同步仓
  const baseRepo = path.join(tempRoot, 'base-sync');
  const overlayRepo = path.join(tempRoot, 'overlay-sync');
  mkdirSync(path.join(baseRepo, 'dsh-sync'), { recursive: true });
  mkdirSync(path.join(overlayRepo, 'dsh-sync'), { recursive: true });

  const demoWinShortcut = path.join(tempRoot, 'demo-tool.lnk');
  const demoUnixScript = path.join(overlayRepo, 'scripts', 'demo-batch.sh');
  mkdirSync(path.dirname(demoUnixScript), { recursive: true });
  writeFileSync(demoWinShortcut, 'shortcut-placeholder', 'utf8');
  writeFileSync(demoUnixScript, '#!/usr/bin/env bash\necho ok\n', 'utf8');

  writeFileSync(
    path.join(baseRepo, 'dsh-sync', 'git-watch-actions.json'),
    JSON.stringify({
      actions: [
        { id: 'demo-summary', label: '示例总结', type: 'session', command: 'demo-summary-cmd', order: 10 },
        { id: 'demo-disabled', label: '将被覆盖禁用', type: 'session', order: 15 },
      ],
    }),
    'utf8',
  );
  writeFileSync(
    path.join(overlayRepo, 'dsh-sync', 'git-watch-actions.json'),
    JSON.stringify({
      actions: [
        { id: 'demo-disabled', enabled: false },
        { id: 'demo-win-script', label: 'Win批处理', type: 'terminal', platforms: ['win32'], target: demoWinShortcut, order: 20 },
        { id: 'demo-mac-script', label: 'Mac批处理', type: 'terminal', platforms: ['darwin'], target: 'scripts/demo-batch.sh', order: 25 },
      ],
    }),
    'utf8',
  );

  const pathOpts = { syncRepoRoot: baseRepo, overlayRepoRoot: overlayRepo };
  const winClientList = listGitWatchActionsForClient(pathOpts, { platformOs: 'win32' });
  assert.deepEqual(winClientList.map((x) => x.id), ['demo-summary', 'demo-win-script']);
  // 脱敏检查：不向前端暴露本机绝对路径 target / cwd
  assert.equal('target' in winClientList[1], false);
  assert.equal('cwd' in winClientList[1], false);
  assert.equal(winClientList[1].available, true);

  const macClientList = listGitWatchActionsForClient(pathOpts, { platformOs: 'darwin' });
  assert.deepEqual(macClientList.map((x) => x.id), ['demo-summary', 'demo-mac-script']);
  assert.equal(macClientList[1].available, true);

  // 启动参数生成与安全拒绝校验
  const spawnCalls = [];
  const fakeSpawn = (command, args, opts) => {
    spawnCalls.push({ command, args, opts });
    return { unref() {} };
  };

  assert.equal(runGitWatchActionById('not-exists', pathOpts, { platformOs: 'win32', spawnImpl: fakeSpawn }).ok, false);
  assert.equal(runGitWatchActionById('demo-summary', pathOpts, { platformOs: 'win32', spawnImpl: fakeSpawn }).ok, false);
  assert.equal(runGitWatchActionById('../evil', pathOpts, { platformOs: 'win32', spawnImpl: fakeSpawn }).ok, false);

  const runRes = runGitWatchActionById('demo-win-script', pathOpts, { platformOs: 'win32', spawnImpl: fakeSpawn });
  assert.equal(runRes.ok, true);
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].command, 'cmd.exe');
  assert.deepEqual(spawnCalls[0].args, ['/d', '/c', 'start', '""', demoWinShortcut]);
  assert.equal(spawnCalls[0].opts.detached, true);
  assert.equal(spawnCalls[0].opts.windowsHide, false);

  const psSpec = buildGitWatchTerminalLaunch({ target: 'C:\\demo\\run.ps1', args: ['--mode', 'push'] }, 'win32');
  assert.equal(psSpec.command, 'cmd.exe');
  assert.equal(psSpec.args[3], '""');
  assert.equal(psSpec.args.includes('-File'), true);

  const batSpec = buildGitWatchTerminalLaunch({ target: 'C:\\demo\\run.bat', args: ['--flag'] }, 'win32');
  assert.equal(batSpec.command, 'cmd.exe');
  assert.equal(batSpec.args[3], '""');
  assert.equal(batSpec.args.includes('/c'), true);
});

test('git-watch-actions 在 Windows 上真实执行 .ps1 与 .bat 终端动作并成功写盘', { skip: process.platform !== 'win32' }, async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-exec-'));
  t.after(() => {
    rmSync(tempRoot, { recursive: true, force: true, maxRetries: 15, retryDelay: 150 });
  });

  const syncRepo = path.join(tempRoot, 'sync');
  mkdirSync(path.join(syncRepo, 'dsh-sync'), { recursive: true });
  const psScript = path.join(tempRoot, 'demo-ok.ps1');
  const batScript = path.join(tempRoot, 'demo-ok.bat');
  const psMarker = path.join(tempRoot, 'ps-ran.txt');
  const batMarker = path.join(tempRoot, 'bat-ran.txt');

  writeFileSync(psScript, `Set-Content -LiteralPath '${psMarker.replaceAll("'", "''")}' -Value 'ok' -NoNewline\n`, 'utf8');
  writeFileSync(batScript, `@echo off\r\necho ok>"${batMarker}"\r\n`, 'utf8');

  writeFileSync(
    path.join(syncRepo, 'dsh-sync', 'git-watch-actions.json'),
    JSON.stringify({
      actions: [
        { id: 'real-ps', label: 'RealPS', type: 'terminal', platforms: ['win32'], target: psScript, cwd: os.tmpdir() },
        { id: 'real-bat', label: 'RealBat', type: 'terminal', platforms: ['win32'], target: batScript, cwd: os.tmpdir() },
      ],
    }),
    'utf8',
  );

  const pathOpts = { syncRepoRoot: syncRepo, overlayRepoRoot: '' };
  const psRes = runGitWatchActionById('real-ps', pathOpts, { platformOs: 'win32' });
  const batRes = runGitWatchActionById('real-bat', pathOpts, { platformOs: 'win32' });
  assert.equal(psRes.ok, true);
  assert.equal(batRes.ok, true);

  const deadline = Date.now() + 8000;
  let psDone = false;
  let batDone = false;
  while (Date.now() < deadline) {
    const { existsSync } = await import('node:fs');
    psDone = existsSync(psMarker);
    batDone = existsSync(batMarker);
    if (psDone && batDone) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.equal(psDone, true, 'Windows cmd start "" 应真实拉起并执行 .ps1 脚本');
  assert.equal(batDone, true, 'Windows cmd start "" 应真实拉起并执行 .bat 脚本');
});

test('git-watch-actions 支持 localActions 单机生效、dsh-profiles 声明路径及越界拦截', (t) => {
  const prevSync = process.env.DSH_AU_SYNC_REPO;
  const prevOverlay = process.env.DSH_AU_OVERLAY_SYNC_REPO;
  const prevCfg = process.env.DSH_AU_CONFIG_PATH;
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-local-'));
  t.after(() => {
    if (prevSync === undefined) delete process.env.DSH_AU_SYNC_REPO;
    else process.env.DSH_AU_SYNC_REPO = prevSync;
    if (prevOverlay === undefined) delete process.env.DSH_AU_OVERLAY_SYNC_REPO;
    else process.env.DSH_AU_OVERLAY_SYNC_REPO = prevOverlay;
    if (prevCfg === undefined) delete process.env.DSH_AU_CONFIG_PATH;
    else process.env.DSH_AU_CONFIG_PATH = prevCfg;
    rmSync(tempRoot, { recursive: true, force: true });
  });
  delete process.env.DSH_AU_SYNC_REPO;
  delete process.env.DSH_AU_OVERLAY_SYNC_REPO;
  process.env.DSH_AU_CONFIG_PATH = path.join(tempRoot, 'missing.config.json');
  try {
    // 1. 无同步仓时仅靠 localActions 即可加载与下发脱敏动作
    const localOnly = listGitWatchActionsForClient({}, {
      platformOs: 'win32',
      localActions: [{ id: 'local-cmd', label: '本机总结', type: 'session', command: 'run-summary', order: 5 }],
    });
    assert.deepEqual(localOnly.map((x) => x.id), ['local-cmd']);

    // 2. dsh-profiles.json 声明 gitWatchActionsFile 相对路径，且拒绝 .. 越界路径
    const baseRepo = path.join(tempRoot, 'sync-base');
    mkdirSync(path.join(baseRepo, 'dsh-sync', 'cloud'), { recursive: true });
    mkdirSync(path.join(baseRepo, 'custom'), { recursive: true });
    writeFileSync(
      path.join(baseRepo, 'dsh-sync', 'cloud', 'dsh-profiles.json'),
      JSON.stringify({ gitWatchActionsFile: 'custom/actions.json' }),
      'utf8',
    );
    writeFileSync(
      path.join(baseRepo, 'custom', 'actions.json'),
      JSON.stringify({ actions: [{ id: 'declared-act', label: '声明动作', type: 'session', command: 'go', order: 10 }] }),
      'utf8',
    );
    const loaded = loadGitWatchActions({ syncRepoRoot: baseRepo, overlayRepoRoot: '' }, {
      localActions: [{ id: 'local-cmd', label: '本机总结', type: 'session', command: 'run-summary', order: 5 }],
    });
    assert.deepEqual(loaded.map((x) => x.id), ['local-cmd', 'declared-act']);

    // 越界路径被拒绝
    writeFileSync(
      path.join(baseRepo, 'dsh-sync', 'cloud', 'dsh-profiles.json'),
      JSON.stringify({ gitWatchActionsFile: '../outside.json' }),
      'utf8',
    );
    assert.deepEqual(loadGitWatchActions({ syncRepoRoot: baseRepo, overlayRepoRoot: '' }), []);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('discoverGitRepos 与 scanGitWatchDirs 支持 extraIgnoreDirs 忽略自定义目录', async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-ignore-'));
  t.after(() => { rmSync(tempRoot, { recursive: true, force: true }); });
  await initCommitRepo(path.join(tempRoot, 'KeepRepo'), 'main');
  await initCommitRepo(path.join(tempRoot, 'TempCache', 'SkippedRepo'), 'main');

  const scanRes = await scanGitWatchDirs([tempRoot], { extraIgnoreDirs: ['tempcache'] });
  assert.deepEqual(scanRes.groups[0].repos.map((r) => r.relPath), ['KeepRepo']);
});

test('discoverGitRepos 与 scanGitWatchDirs 可发现仓库内嵌套的 private 叠加仓且不误扫其他嵌套子仓', async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-git-nested-private-'));
  t.after(() => { rmSync(tempRoot, { recursive: true, force: true }); });

  const outerRepo = path.join(tempRoot, 'ai-sync-config');
  await initCommitRepo(outerRepo, 'master');
  writeFileSync(path.join(outerRepo, '.gitignore'), 'private/\nother-nested/\n', 'utf8');
  await runGit(outerRepo, ['add', '.gitignore']);
  await runGit(outerRepo, [
    '-c', 'user.name=Demo User',
    '-c', 'user.email=demo@example.com',
    'commit', '-m', 'ignore nested dirs',
  ]);

  // 嵌套私有叠加仓 private/ 应被发现且独立检测脏状态
  const privateRepo = path.join(outerRepo, 'private');
  await initCommitRepo(privateRepo, 'master');
  writeFileSync(path.join(privateRepo, 'dirty.txt'), 'local change\n', 'utf8');

  // 非叠加白名单内的普通嵌套子目录不主动下钻
  const randomNested = path.join(outerRepo, 'other-nested');
  await initCommitRepo(randomNested, 'main');

  const scanRes = await scanGitWatchDirs([tempRoot]);
  const repos = scanRes.groups[0].repos;
  assert.deepEqual(repos.map((r) => r.relPath), ['ai-sync-config', 'ai-sync-config/private']);
  assert.equal(repos[0].clean, true);
  assert.equal(repos[1].clean, false);
  assert.equal(repos[1].untracked, 1);

  // 将 private 加入 extraIgnoreDirs 时可按需屏蔽
  const ignoredRes = await scanGitWatchDirs([tempRoot], { extraIgnoreDirs: ['private'] });
  assert.deepEqual(ignoredRes.groups[0].repos.map((r) => r.relPath), ['ai-sync-config']);
});

test('resolveIgnoredWorktreesPath 与 loadIgnoredWorktreePaths 兼容缺失、损坏、显式关闭与路径归一化', (t) => {
  assert.equal(
    resolveIgnoredWorktreesPath(),
    path.join(os.homedir(), '.au-commands', 'ignored-worktrees.json'),
  );

  assert.equal(loadIgnoredWorktreePaths({ ignoredWorktreesFile: null }).size, 0);
  assert.equal(loadIgnoredWorktreePaths({ ignoredWorktreesFile: '' }).size, 0);

  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-ignored-wt-cfg-'));
  t.after(() => { rmSync(tempRoot, { recursive: true, force: true }); });

  const missingFile = path.join(tempRoot, 'missing.json');
  assert.equal(loadIgnoredWorktreePaths({ ignoredWorktreesFile: missingFile }).size, 0);

  const brokenFile = path.join(tempRoot, 'broken.json');
  writeFileSync(brokenFile, '{ invalid json', 'utf8');
  assert.equal(loadIgnoredWorktreePaths({ ignoredWorktreesFile: brokenFile }).size, 0);

  const validFile = path.join(tempRoot, 'ignored-worktrees.json');
  const samplePath = path.join(tempRoot, 'Demo-Worktree');
  writeFileSync(
    validFile,
    JSON.stringify({
      ignored: [
        { path: samplePath },
        { path: '   ' },
        {},
      ],
    }),
    'utf8',
  );

  const loadedWin = loadIgnoredWorktreePaths({ ignoredWorktreesFile: validFile, platform: 'win32' });
  assert.equal(
    loadedWin.has(path.resolve(samplePath).replaceAll('\\', '/').toLowerCase()),
    true,
  );
  assert.equal(loadedWin.size, 1);
});

test('discoverGitRepos 与 scanGitWatchDirs 跳过命中忽略名单的 worktree 但保护普通主仓，并支持显式关闭过滤', async (t) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-au-ignored-wt-scan-'));
  t.after(() => { rmSync(tempRoot, { recursive: true, force: true }); });

  const wsDir = path.join(tempRoot, 'ws');
  const mainRepo = path.join(wsDir, 'main-repo');
  await initCommitRepo(mainRepo, 'main');

  const ignoredWorktree = path.join(wsDir, 'ignored-wt');
  const activeWorktree = path.join(wsDir, 'active-wt');
  await runGit(mainRepo, ['worktree', 'add', '-b', 'wt/ignored', ignoredWorktree]);
  await runGit(mainRepo, ['worktree', 'add', '-b', 'wt/active', activeWorktree]);

  // 在被忽略 worktree 内放一个嵌套仓库，验证跳过后不会继续向其下钻
  const nestedInsideIgnored = path.join(ignoredWorktree, 'nested-repo');
  await initCommitRepo(nestedInsideIgnored, 'main');

  assert.equal(await getGitMarkerKind(mainRepo), 'repo');
  assert.equal(await getGitMarkerKind(ignoredWorktree), 'worktree');
  assert.equal(await getGitMarkerKind(wsDir), null);

  const ignoredFile = path.join(tempRoot, 'ignored-worktrees.json');
  writeFileSync(
    ignoredFile,
    JSON.stringify({
      ignored: [
        { name: 'ignored-wt', path: ignoredWorktree.replaceAll('\\', '/') },
        // 故意把普通主仓路径也写进名单，验证不会被误隐藏
        { name: 'main-repo', path: mainRepo.replaceAll('\\', '/') },
      ],
    }),
    'utf8',
  );

  const discovery = await discoverGitRepos(wsDir, { ignoredWorktreesFile: ignoredFile });
  assert.equal(discovery.exists, true);
  assert.equal(discovery.skippedIgnoredWorktreeCount, 1);
  assert.deepEqual(
    discovery.repos.map((p) => path.basename(p)),
    ['active-wt', 'main-repo'],
  );

  const scanRes = await scanGitWatchDirs([wsDir], { ignoredWorktreesFile: ignoredFile });
  assert.equal(scanRes.summary.repoCount, 2);
  assert.equal(scanRes.summary.skippedIgnoredWorktreeCount, 1);
  assert.deepEqual(
    scanRes.groups[0].repos.map((r) => r.relPath),
    ['active-wt', 'main-repo'],
  );

  // 传入 ignoredWorktreesFile: null 关闭忽略过滤，所有 worktree 均应被扫描
  const unfilteredRes = await scanGitWatchDirs([wsDir], { ignoredWorktreesFile: null });
  assert.equal(unfilteredRes.summary.repoCount, 3);
  assert.equal(unfilteredRes.summary.skippedIgnoredWorktreeCount, 0);
  assert.deepEqual(
    unfilteredRes.groups[0].repos.map((r) => r.relPath),
    ['active-wt', 'ignored-wt', 'main-repo'],
  );
});
