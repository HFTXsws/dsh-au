import './isolate-sync.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRemoteProxyPool } from '../lib/remote-proxy-pool.js';
import { createRuntimeBridge } from '../lib/runtime-bridge.js';
import { createRemoteGitWatch, isRemoteGitWatchTarget } from '../lib/remote-git-watch.js';

const temp = mkdtempSync(join(tmpdir(), 'dsh-au-remote-git-watch-'));
const manifestPath = join(temp, 'manifest.cloud.json');
const previousManifestPath = process.env.DSH_AU_CLOUD_MANIFEST_PATH;
process.env.DSH_AU_CLOUD_MANIFEST_PATH = manifestPath;
after(() => {
  if (previousManifestPath === undefined) delete process.env.DSH_AU_CLOUD_MANIFEST_PATH;
  else process.env.DSH_AU_CLOUD_MANIFEST_PATH = previousManifestPath;
  rmSync(temp, { recursive: true, force: true });
});

async function listen(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

function writeManifest(devices) {
  writeFileSync(manifestPath, JSON.stringify({ schemaVersion: 1, devices, services: {}, plugins: {} }), 'utf8');
}

function makeRemote(route, deviceId) {
  return {
    id: route.id,
    deviceId,
    url: route.url,
    transport: route.type,
    username: '',
    password: '',
  };
}

async function makeBridge(devices, t) {
  writeManifest(devices);
  const remotes = devices.flatMap((device) => (device.routes || [])
    .filter((route) => route.type !== 'local')
    .map((route) => makeRemote(route, device.id)));
  const remotePool = createRemoteProxyPool();
  t.after(() => remotePool.stopAll());
  await remotePool.syncRemotes(remotes);
  const config = { remotes };
  const runtimeBridge = createRuntimeBridge({
    ctx: {},
    getConfig: () => config,
    remotePool,
    statusTracker: {
      getSessionStatus: () => 'idle',
      confirm() {},
    },
    getLocalHostInfo: () => ({ hostname: 'example-host', ips: [] }),
  });
  return { config, runtimeBridge, remoteGitWatch: createRemoteGitWatch({ runtimeBridge }) };
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, body, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

test('isRemoteGitWatchTarget 正确区分本机与远端设备', () => {
  assert.equal(isRemoteGitWatchTarget('', { localDeviceId: 'dev-local', cfgLocalDeviceId: 'dev-cfg' }), false);
  assert.equal(isRemoteGitWatchTarget('local', { localDeviceId: 'dev-local' }), false);
  assert.equal(isRemoteGitWatchTarget('dev-local', { localDeviceId: 'dev-local' }), false);
  assert.equal(isRemoteGitWatchTarget('dev-cfg', { cfgLocalDeviceId: 'dev-cfg' }), false);
  assert.equal(isRemoteGitWatchTarget('example-laptop', { localDeviceId: 'dev-local', cfgLocalDeviceId: 'dev-cfg' }), true);
});

test('remote-git-watch 按指定 routeId 转发扫描和目录保存，并强制禁用远端终端动作', async (t) => {
  const received = [];
  const primary = await listen(t, async (req, res) => {
    const body = await readBody(req);
    received.push({ target: 'primary', path: req.url, body });
    if (body.action === 'getGitWatchStatus') {
      sendJson(res, {
        ok: true,
        dirs: ['demo-workspace'],
        scannedAt: '2026-12-07T01:00:00.000Z',
        summary: { repoCount: 1, dirtyCount: 1 },
        groups: [{ dir: 'demo-workspace', exists: true, error: '', repos: [] }],
        actions: [
          { id: 'demo-session', label: '示例总结', type: 'session', command: 'demo-summary', available: true },
          { id: 'demo-terminal', label: '示例终端', type: 'terminal', available: true },
        ],
      });
      return;
    }
    if (body.action === 'saveGitWatchDirs') {
      sendJson(res, {
        ok: true,
        dirs: body.dirs,
        scannedAt: '2026-12-07T01:01:00.000Z',
        summary: { repoCount: 0 },
        groups: [],
        actions: [],
      });
      return;
    }
    sendJson(res, { ok: false }, 404);
  });

  const backup = await listen(t, async (req, res) => {
    received.push({ target: 'backup', path: req.url, body: await readBody(req) });
    sendJson(res, { ok: true, dirs: [], groups: [] });
  });

  const { remoteGitWatch } = await makeBridge([
    {
      id: 'example-laptop',
      name: '示例笔记本',
      routes: [
        { id: 'route-primary', type: 'tunnel', url: primary.url },
        { id: 'route-backup', type: 'tunnel', url: backup.url },
      ],
    },
  ], t);

  const statusRes = await remoteGitWatch.getRemoteGitWatchStatus({
    deviceId: 'example-laptop',
    routeId: 'route-primary',
  });
  assert.equal(statusRes.ok, true);
  assert.equal(statusRes.remote, true);
  assert.deepEqual(statusRes.dirs, ['demo-workspace']);
  assert.equal(statusRes.actions.length, 2);
  assert.equal(statusRes.actions[0].available, true);
  assert.equal(statusRes.actions[1].available, false);
  assert.equal(statusRes.actions[1].unavailableReason, '独立终端动作仅本机可用');

  const saveRes = await remoteGitWatch.saveRemoteGitWatchDirs({
    deviceId: 'example-laptop',
    routeId: 'route-primary',
    dirs: ['demo-workspace/a', 'demo-workspace/b'],
  });
  assert.equal(saveRes.ok, true);
  assert.deepEqual(saveRes.dirs, ['demo-workspace/a', 'demo-workspace/b']);

  assert.equal(received.length, 2);
  assert.equal(received[0].target, 'primary');
  assert.equal(received[0].path, '/dsh-au/api');
  assert.deepEqual(received[0].body, { action: 'getGitWatchStatus' });
  assert.equal(received[1].target, 'primary');
  assert.deepEqual(received[1].body, { action: 'saveGitWatchDirs', dirs: ['demo-workspace/a', 'demo-workspace/b'] });
});

test('remote-git-watch 识别旧版远端状态快照伪成功和 404 为 501，不回退本机', async (t) => {
  const legacySnapshotServer = await listen(t, async (_req, res) => {
    // 模拟旧版 dsh-au 兜底返回的普通状态快照，缺少 dirs/groups
    sendJson(res, { ok: true, self: { deviceId: 'legacy-dev' }, devices: [] }, 200);
  });
  const missingEndpointServer = await listen(t, async (_req, res) => {
    sendJson(res, { ok: false, error: 'Not Found' }, 404);
  });

  const { remoteGitWatch } = await makeBridge([
    { id: 'legacy-snapshot-dev', name: '旧快照设备', routes: [{ id: 'r1', type: 'tunnel', url: legacySnapshotServer.url }] },
    { id: 'legacy-404-dev', name: '旧404设备', routes: [{ id: 'r2', type: 'tunnel', url: missingEndpointServer.url }] },
  ], t);

  const snapRes = await remoteGitWatch.getRemoteGitWatchStatus({ deviceId: 'legacy-snapshot-dev', routeId: 'r1' });
  assert.equal(snapRes.ok, false);
  assert.equal(snapRes.status, 501);
  assert.match(snapRes.error, /更新远端插件/);

  const notFoundRes = await remoteGitWatch.getRemoteGitWatchStatus({ deviceId: 'legacy-404-dev', routeId: 'r2' });
  assert.equal(notFoundRes.ok, false);
  assert.equal(notFoundRes.status, 501);
  assert.match(notFoundRes.error, /更新远端插件/);

  const offlineRes = await remoteGitWatch.getRemoteGitWatchStatus({ deviceId: 'non-existent-dev', routeId: 'r3' });
  assert.equal(offlineRes.ok, false);
  assert.equal(offlineRes.status, 400);
});
