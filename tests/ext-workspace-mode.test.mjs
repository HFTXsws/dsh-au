import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  inspectExtensionWorkspaceList,
  listPrivateExtensionsForClient,
  loadPrivateExtensionDescriptors,
  normalizeSidebarMode,
  runPrivateExtensionsDoctor,
} from '../lib/private-extensions.js';

test('normalizeSidebarMode 仅识别 workspaces，其余一律规范化为空字符串', () => {
  assert.equal(normalizeSidebarMode({ sidebarMode: 'workspaces' }), 'workspaces');
  assert.equal(normalizeSidebarMode({ sidebarMode: ' workshops ' }), '');
  assert.equal(normalizeSidebarMode({ sidebarMode: 'WORKSPACES' }), '');
  assert.equal(normalizeSidebarMode({ sidebarMode: 'other' }), '');
  assert.equal(normalizeSidebarMode({}), '');
  assert.equal(normalizeSidebarMode(null), '');
});

test('sidebarMode: workspaces 无 client.js 时可正常加载并透传字段', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ws-load-'));
  const okDir = join(root, 'dsh-sync', 'extensions', 'ws-ok');
  const noSrvDir = join(root, 'dsh-sync', 'extensions', 'ws-no-srv');
  const otherModeDir = join(root, 'dsh-sync', 'extensions', 'other-mode');
  mkdirSync(okDir, { recursive: true });
  mkdirSync(noSrvDir, { recursive: true });
  mkdirSync(otherModeDir, { recursive: true });

  writeFileSync(join(okDir, 'extension.json'), JSON.stringify({
    id: 'ws-ok',
    title: '工作区扩展',
    order: 10,
    sidebarMode: 'workspaces',
  }), 'utf8');
  writeFileSync(join(okDir, 'server.js'), `
    export async function handleAction({ action }) {
      if (action === 'listWorkspaces') return { ok: true, workspaces: [] };
      return { ok: false, error: 'unknown' };
    }
  `, 'utf8');

  // workspaces 扩展缺 server.js 时不加载
  writeFileSync(join(noSrvDir, 'extension.json'), JSON.stringify({
    id: 'ws-no-srv',
    title: '缺少服务端脚本',
    order: 20,
    sidebarMode: 'workspaces',
  }), 'utf8');

  // 非法 sidebarMode 规范化为 ''，且常规扩展照常加载
  writeFileSync(join(otherModeDir, 'extension.json'), JSON.stringify({
    id: 'other-mode',
    title: '普通扩展',
    order: 30,
    sidebarMode: 'invalid-mode',
  }), 'utf8');
  writeFileSync(join(otherModeDir, 'client.js'), 'return () => ({ renderCenter: () => null });', 'utf8');

  try {
    const descriptors = loadPrivateExtensionDescriptors({ syncRepoRoot: root });
    assert.equal(descriptors.length, 2);
    const wsDesc = descriptors.find((x) => x.id === 'ws-ok');
    assert.ok(wsDesc);
    assert.equal(wsDesc.sidebarMode, 'workspaces');
    assert.equal(wsDesc.clientPath, '');

    const noSrvDesc = descriptors.find((x) => x.id === 'ws-no-srv');
    assert.equal(noSrvDesc, undefined);

    const otherDesc = descriptors.find((x) => x.id === 'other-mode');
    assert.ok(otherDesc);
    assert.equal(otherDesc.sidebarMode, '');

    const clientList = listPrivateExtensionsForClient({ syncRepoRoot: root });
    const wsClient = clientList.find((x) => x.id === 'ws-ok');
    assert.ok(wsClient);
    assert.equal(wsClient.sidebarMode, 'workspaces');
    assert.equal(wsClient.clientScript, '');
    assert.equal(wsClient.styleText, '');

    const otherClient = clientList.find((x) => x.id === 'other-mode');
    assert.equal(otherClient.sidebarMode, '');
    assert.match(otherClient.clientScript, /renderCenter/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('inspectExtensionWorkspaceList 校验 listWorkspaces 返回结构', async () => {
  const mk = (impl) => ({ handleAction: impl });

  // 正常结构
  const okRes = await inspectExtensionWorkspaceList(mk(async () => ({
    ok: true,
    canCreateSession: true,
    workspaces: [
      {
        id: 'ws-1',
        title: '项目一',
        canCreateSession: false,
        sessions: [{ id: 's1', title: '对话一' }],
      },
    ],
  })));
  assert.deepEqual(okRes, { issues: [], warnings: [] });

  // 配置异常 -> issues
  const failNotOk = await inspectExtensionWorkspaceList(mk(async () => ({ ok: false, error: 'unknown action' })));
  assert.equal(failNotOk.issues.length, 1);
  assert.equal(failNotOk.warnings.length, 0);

  const failNotArr = await inspectExtensionWorkspaceList(mk(async () => ({ ok: true, workspaces: {} })));
  assert.equal(failNotArr.issues.length, 1);

  const failThrow = await inspectExtensionWorkspaceList(mk(async () => {
    throw new Error('boom');
  }));
  assert.match(failThrow.issues[0], /抛错/);

  // 字段不规范 -> warnings
  const warnRes = await inspectExtensionWorkspaceList(mk(async () => ({
    ok: true,
    canCreateSession: 'yes',
    workspaces: [
      { id: '', title: '', canCreateSession: 1, sessions: 'not-array' },
      { id: 'ws-2', title: '项目二', sessions: [{ id: '', title: '' }] },
    ],
  })));
  assert.equal(warnRes.issues.length, 0);
  assert.ok(warnRes.warnings.some((w) => w.includes('canCreateSession')));
  assert.ok(warnRes.warnings.some((w) => w.includes('缺少 id')));
  assert.ok(warnRes.warnings.some((w) => w.includes('缺少 title')));
  assert.ok(warnRes.warnings.some((w) => w.includes('sessions 不是数组')));
});

test('runPrivateExtensionsDoctor 对 workspaces 扩展与常规扩展分别执行对应契约校验', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ws-doc-'));
  const okDir = join(root, 'dsh-sync', 'extensions', 'ws-valid');
  const warnDir = join(root, 'dsh-sync', 'extensions', 'ws-warn');
  const failNoSrvDir = join(root, 'dsh-sync', 'extensions', 'ws-no-srv');
  const failBadActionDir = join(root, 'dsh-sync', 'extensions', 'ws-bad-action');
  const normalOkDir = join(root, 'dsh-sync', 'extensions', 'normal-ok');
  const normalNoClientDir = join(root, 'dsh-sync', 'extensions', 'normal-no-client');

  for (const d of [okDir, warnDir, failNoSrvDir, failBadActionDir, normalOkDir, normalNoClientDir]) {
    mkdirSync(d, { recursive: true });
  }

  // 1. 合法 workspaces 扩展（无 client.js）-> ok
  writeFileSync(join(okDir, 'extension.json'), JSON.stringify({
    id: 'ws-valid',
    title: '合法工作区扩展',
    order: 10,
    sidebarMode: 'workspaces',
  }), 'utf8');
  writeFileSync(join(okDir, 'server.js'), `
    export async function handleAction({ action }) {
      if (action === 'listWorkspaces') {
        return {
          ok: true,
          canCreateSession: true,
          workspaces: [
            { id: 'w1', title: '工作区 A', path: '/tmp/a', sessions: [{ id: 's1', title: '会话 1' }] },
          ],
        };
      }
      return { ok: false };
    }
  `, 'utf8');

  // 2. workspaces 字段不规范 -> warn
  writeFileSync(join(warnDir, 'extension.json'), JSON.stringify({
    id: 'ws-warn',
    title: '字段告警工作区扩展',
    order: 20,
    sidebarMode: 'workspaces',
  }), 'utf8');
  writeFileSync(join(warnDir, 'server.js'), `
    export async function handleAction({ action }) {
      if (action === 'listWorkspaces') {
        return {
          ok: true,
          workspaces: [{ id: 'w1', title: '', sessions: [{ id: 's1', title: '' }] }],
        };
      }
      return { ok: false };
    }
  `, 'utf8');

  // 3. workspaces 缺 server.js -> fail
  writeFileSync(join(failNoSrvDir, 'extension.json'), JSON.stringify({
    id: 'ws-no-srv',
    title: '缺服务端扩展',
    order: 30,
    sidebarMode: 'workspaces',
  }), 'utf8');

  // 4. workspaces 的 listWorkspaces 返回失败 -> fail
  writeFileSync(join(failBadActionDir, 'extension.json'), JSON.stringify({
    id: 'ws-bad-action',
    title: 'listWorkspaces 异常扩展',
    order: 40,
    sidebarMode: 'workspaces',
  }), 'utf8');
  writeFileSync(join(failBadActionDir, 'server.js'), `
    export async function handleAction() {
      return { ok: false, error: 'not implemented' };
    }
  `, 'utf8');

  // 5. 常规非 workspaces 扩展行为不变：正常 client.js -> ok，缺 client.js -> fail
  writeFileSync(join(normalOkDir, 'extension.json'), JSON.stringify({
    id: 'normal-ok',
    title: '常规正常扩展',
    order: 50,
  }), 'utf8');
  writeFileSync(join(normalOkDir, 'client.js'), 'return () => ({ renderCenter: () => null });', 'utf8');

  writeFileSync(join(normalNoClientDir, 'extension.json'), JSON.stringify({
    id: 'normal-no-client',
    title: '常规缺前端扩展',
    order: 60,
  }), 'utf8');

  try {
    const rep = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    assert.equal(rep.ok, false);
    assert.equal(rep.summary.total, 6);
    assert.equal(rep.summary.okCount, 2);
    assert.equal(rep.summary.warnCount, 1);
    assert.equal(rep.summary.failCount, 3);

    const wsValid = rep.extensions.find((x) => x.id === 'ws-valid');
    assert.equal(wsValid.status, 'ok');
    assert.equal(wsValid.sidebarMode, 'workspaces');
    assert.deepEqual(wsValid.issues, []);
    assert.deepEqual(wsValid.warnings, []);

    const wsWarn = rep.extensions.find((x) => x.id === 'ws-warn');
    assert.equal(wsWarn.status, 'warn');
    assert.equal(wsWarn.sidebarMode, 'workspaces');
    assert.ok(wsWarn.warnings.some((w) => w.includes('缺少 title')));

    const wsNoSrv = rep.extensions.find((x) => x.id === 'ws-no-srv');
    assert.equal(wsNoSrv.status, 'fail');
    assert.equal(wsNoSrv.sidebarMode, 'workspaces');
    assert.ok(wsNoSrv.issues.some((m) => m.includes('缺少服务端脚本')));

    const wsBadAction = rep.extensions.find((x) => x.id === 'ws-bad-action');
    assert.equal(wsBadAction.status, 'fail');
    assert.equal(wsBadAction.sidebarMode, 'workspaces');
    assert.ok(wsBadAction.issues.some((m) => m.includes('listWorkspaces')));

    const normalOk = rep.extensions.find((x) => x.id === 'normal-ok');
    assert.equal(normalOk.status, 'ok');
    assert.equal(normalOk.sidebarMode, '');

    const normalNoClient = rep.extensions.find((x) => x.id === 'normal-no-client');
    assert.equal(normalNoClient.status, 'fail');
    assert.equal(normalNoClient.sidebarMode, '');
    assert.ok(normalNoClient.issues.some((m) => m.includes('缺少前端脚本')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
