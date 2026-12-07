import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runConfigFilesDoctor } from '../lib/config-doctor.js';

function setupRepo(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-au-config-doctor-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const syncDir = path.join(root, 'dsh-sync');
  mkdirSync(path.join(syncDir, 'cloud'), { recursive: true });
  const write = (rel, content) => {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
  };
  return { root, write, pathOpts: { syncRepoRoot: root, overlayRepoRoot: '' } };
}

const find = (report, kind, layer = 'base') => report.entries.find((e) => e.kind === kind && e.layer === layer);

test('配置体检：未配置同步仓与本机动作时通过且无条目', (t) => {
  // 隔离真实 ~/.dsh 配置与环境变量，避免回退读到本机已配置的同步仓库
  const saved = { cfg: process.env.DSH_AU_CONFIG_PATH, repo: process.env.DSH_AU_SYNC_REPO };
  const isolated = mkdtempSync(path.join(tmpdir(), 'dsh-au-config-doctor-home-'));
  process.env.DSH_AU_CONFIG_PATH = path.join(isolated, 'missing.json');
  delete process.env.DSH_AU_SYNC_REPO;
  t.after(() => {
    if (saved.cfg === undefined) delete process.env.DSH_AU_CONFIG_PATH; else process.env.DSH_AU_CONFIG_PATH = saved.cfg;
    if (saved.repo === undefined) delete process.env.DSH_AU_SYNC_REPO; else process.env.DSH_AU_SYNC_REPO = saved.repo;
    rmSync(isolated, { recursive: true, force: true });
  });
  const report = runConfigFilesDoctor({ localConfig: {}, pathOpts: { syncRepoRoot: '', overlayRepoRoot: '' } });
  assert.equal(report.ok, true);
  assert.deepEqual(report.entries, []);
});

test('配置体检：坏 JSON、无效 Git 动作、菜单重复 code 均判为失败', (t) => {
  const { write, pathOpts } = setupRepo(t);
  write('dsh-sync/git-watch-actions.json', [{ id: 'good-one', label: '好', type: 'session' }, { id: 'Bad ID', label: '' }]);
  write('dsh-sync/plain-report.json', '{ broken');
  write('dsh-sync/menu.json', { groups: [{ id: 'ops', items: [{ code: '81', label: 'a', script: 'x' }, { code: '81', label: 'b', script: 'y' }] }] });
  const report = runConfigFilesDoctor({
    localConfig: { gitWatchActions: [{ id: 'local-ok', label: '本机', type: 'session' }] },
    pathOpts,
  });
  assert.equal(report.ok, false);
  assert.equal(find(report, 'gitWatchActions', 'local').status, 'pass');
  assert.equal(find(report, 'gitWatchActions').status, 'fail');
  assert.match(find(report, 'gitWatchActions').issues[0], /第 2 条无效/);
  assert.match(find(report, 'plainReport').issues[0], /JSON 解析失败/);
  assert.match(find(report, 'menu').issues[0], /code「81」重复/);
});

test('配置体检：声明路径从同步仓库根目录算起，越界或缺失时明确报错', (t) => {
  const { write, pathOpts } = setupRepo(t);
  // 按 dsh-sync 目录理解写的相对路径：文件在 dsh-sync/custom 下，运行时却按仓库根找，必须报缺失
  write('dsh-sync/custom/report.json', { doneTitle: '自定义' });
  write('dsh-sync/cloud/dsh-profiles.json', { plainReportFile: 'custom/report.json', gitWatchActionsFile: '../outside.json' });
  let report = runConfigFilesDoctor({ pathOpts });
  assert.equal(report.ok, false);
  assert.match(find(report, 'plainReport').issues[0], /不是从 dsh-sync 目录算起/);
  assert.match(find(report, 'gitWatchActions').issues[0], /被拒绝/);

  // 改为从仓库根算起的正确写法后通过
  write('dsh-sync/cloud/dsh-profiles.json', { plainReportFile: 'dsh-sync/custom/report.json' });
  report = runConfigFilesDoctor({ pathOpts });
  assert.equal(report.ok, true);
  assert.equal(find(report, 'plainReport').status, 'pass');
});
