import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempDir = mkdtempSync(join(tmpdir(), 'dsh-au-pin-sync-'));
process.env.DSH_AU_NET_LOG = join(tempDir, 'net.jsonl');
test.after(() => rmSync(tempDir, { recursive: true, force: true }));

const { createLocalTodoActions, registerTodoRoutes } = await import('../lib/todo/index.js');
const { createRemoteProxyPool } = await import('../lib/remote-proxy-pool.js');

function createMockRouteInvoker(registerFn) {
  let registeredHandler = null;
  const server = {
    register(entry) {
      registeredHandler = entry.handler;
      return () => {
        registeredHandler = null;
      };
    },
  };
  const dispose = registerFn(server);
  const callRoute = async (payload) => {
    let statusCode = 0;
    let bodyText = '';
    const req = {
      method: 'POST',
      setEncoding() {},
      on(event, cb) {
        if (event === 'data') cb(JSON.stringify(payload));
        if (event === 'end') cb();
      },
    };
    const res = {
      writeHead(code) { statusCode = code; },
      end(str) { bodyText = str; },
    };
    await registeredHandler(req, res);
    return { statusCode, data: JSON.parse(bodyText) };
  };
  return { dispose, callRoute };
}

test('getLocalWorkspaces 严格跟随原生置顶且不被 Todo 暂存污染，Todo 卡片仍保留暂存置顶', async () => {
  const prevTodoPath = process.env.DSH_AU_TODO_PATH;
  process.env.DSH_AU_TODO_PATH = join(tempDir, 'todo-decouple.json');
  try {
    const actions = createLocalTodoActions({
      getLocalDevice: () => ({ deviceId: 'demo-local', name: '示例本机' }),
      listLocalSessions: async () => [
        { sessionId: 's-stash', title: '仅 Todo 暂存置顶', updatedAt: 2000, workspace: 'demo-workspace', status: 'idle' },
        { sessionId: 's-native', title: '原生工作区置顶', updatedAt: 1000, workspace: 'demo-workspace', status: 'idle' },
      ],
      listLocalWorkspaces: async () => [
        {
          workspaceId: 'ws-demo',
          title: 'demo-workspace',
          path: '/tmp/demo-workspace',
          updatedAt: 2000,
          sessions: [
            { sessionId: 's-stash', title: '仅 Todo 暂存置顶', updatedAt: 2000, pinned: false, status: 'idle' },
            { sessionId: 's-native', title: '原生工作区置顶', updatedAt: 1000, pinned: true, status: 'idle' },
          ],
        },
      ],
      getSessionState: () => ({ status: 'idle' }),
    });

    // 在 Todo 面板将 s-stash 设为暂存置顶
    const pinRes = await actions.dispatchLocal('setPinned', { sessionId: 's-stash', pinned: true });
    assert.equal(pinRes.ok, true);

    const cards = await actions.getLocalSessions();
    const stashCard = cards.find((c) => c.sessionId === 's-stash');
    const nativeCard = cards.find((c) => c.sessionId === 's-native');
    assert.equal(stashCard?.pinned, true, 'Todo 卡片应保留暂存置顶');
    assert.equal(nativeCard?.pinned, false, '未在 Todo 暂存的会话卡片 pinned 应为 false');

    const workspaces = await actions.getLocalWorkspaces();
    assert.equal(workspaces.length, 1);
    const wsSessions = workspaces[0].sessions;
    // 原生置顶的 s-native 必须排在前面，且 s-stash 保持 pinned: false
    assert.deepEqual(wsSessions.map((s) => s.sessionId), ['s-native', 's-stash']);
    assert.equal(wsSessions.find((s) => s.sessionId === 's-native')?.pinned, true);
    assert.equal(wsSessions.find((s) => s.sessionId === 's-stash')?.pinned, false);
  } finally {
    if (prevTodoPath === undefined) delete process.env.DSH_AU_TODO_PATH;
    else process.env.DSH_AU_TODO_PATH = prevTodoPath;
  }
});

test('collectRemoteCardsAndWorkspaces 补充未归属卡片时不把 Todo 暂存 card.pinned 混入工作区置顶', async (t) => {
  const prevTodoPath = process.env.DSH_AU_TODO_PATH;
  process.env.DSH_AU_TODO_PATH = join(tempDir, 'todo-remote-supplement.json');
  const { dispose, callRoute } = createMockRouteInvoker((server) => registerTodoRoutes({
    server,
    isEnabled: () => true,
    bridge: {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: '示例本机' }),
      listLocalSessions: async () => [],
      listLocalWorkspaces: async () => [],
      getDevices: async () => [
        { deviceId: 'example-mac', name: '示例 MacBook Pro', online: true, status: 'idle', pinnedSessionIds: ['m-native'] },
      ],
      requestDevice: async (deviceId, path) => {
        if (deviceId === 'example-mac' && path === '/dsh-au-todo/api') {
          return {
            ok: true,
            cards: [
              { sessionId: 'm-stash-extra', title: '未归属 Todo 暂存卡', workspaceId: 'ws-mac', updatedAt: 3000, pinned: true, status: 'idle' },
              { sessionId: 'm-native', title: '未归属原生置顶卡', workspaceId: 'ws-mac', updatedAt: 1000, pinned: false, status: 'idle' },
            ],
            workspaces: [
              {
                workspaceId: 'ws-mac',
                title: 'demo-workspace',
                path: '/Users/demo/demo-workspace',
                sessions: [
                  { sessionId: 'm-in-ws', title: '已在工作区内会话', updatedAt: 2000, pinned: false, status: 'idle' },
                ],
              },
            ],
          };
        }
        return { ok: false, httpStatus: 404 };
      },
    },
  }));
  t.after(() => {
    dispose();
    if (prevTodoPath === undefined) delete process.env.DSH_AU_TODO_PATH;
    else process.env.DSH_AU_TODO_PATH = prevTodoPath;
  });

  const res = await callRoute({ action: 'getRemoteWorkspaces' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.data.ok, true);
  const sessions = res.data.remoteWorkspaces[0].sessions;
  assert.equal(sessions.find((s) => s.sessionId === 'm-stash-extra')?.pinned, false, 'Todo 暂存 pinned 不能污染工作区');
  assert.equal(sessions.find((s) => s.sessionId === 'm-native')?.pinned, true, '远端权威 pinnedSessionIds 应生效');
  assert.equal(sessions[0].sessionId, 'm-native');
});

test('remoteEntityAction 调用 pinSession / unpinSession 优先请求 /api 与 request 参数并透传 pinnedSessionIds', async (t) => {
  const prevTodoPath = process.env.DSH_AU_TODO_PATH;
  process.env.DSH_AU_TODO_PATH = join(tempDir, 'todo-rpc.json');
  const calls = [];
  const { dispose, callRoute } = createMockRouteInvoker((server) => registerTodoRoutes({
    server,
    isEnabled: () => true,
    bridge: {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: '示例本机' }),
      listLocalSessions: async () => [],
      listLocalWorkspaces: async () => [],
      getDevices: async () => [],
      requestDevice: async (deviceId, path, body) => {
        calls.push({ deviceId, path, body });
        if (path === '/api' && body?.method === 'workspace/pinSession' && body?.payload?.args?.request?.sessionId === 's-1') {
          return { result: { ok: true, value: { pinnedSessionIds: ['s-1', 's-2'] } } };
        }
        if (path === '/api' && body?.method === 'workspace/unpinSession' && body?.payload?.args?.request?.sessionId === 's-1') {
          return { result: { ok: true, value: { pinnedSessionIds: ['s-2'] } } };
        }
        return { ok: false, httpStatus: 404 };
      },
    },
  }));
  t.after(() => {
    dispose();
    if (prevTodoPath === undefined) delete process.env.DSH_AU_TODO_PATH;
    else process.env.DSH_AU_TODO_PATH = prevTodoPath;
  });

  const pinRes = await callRoute({
    action: 'remoteEntityAction',
    deviceId: 'example-laptop',
    entityAction: 'pinSession',
    sessionId: 's-1',
  });
  assert.equal(pinRes.statusCode, 200);
  assert.deepEqual(pinRes.data, { ok: true, pinnedSessionIds: ['s-1', 's-2'] });
  assert.equal(calls[0].path, '/api');
  assert.equal(calls[0].body.method, 'workspace/pinSession');
  assert.deepEqual(calls[0].body.payload, { args: { request: { sessionId: 's-1' } } });

  const unpinRes = await callRoute({
    action: 'remoteEntityAction',
    deviceId: 'example-laptop',
    entityAction: 'unpinSession',
    sessionId: 's-1',
  });
  assert.equal(unpinRes.statusCode, 200);
  assert.deepEqual(unpinRes.data, { ok: true, pinnedSessionIds: ['s-2'] });
  assert.equal(calls[1].path, '/api');
  assert.equal(calls[1].body.method, 'workspace/unpinSession');
  assert.deepEqual(calls[1].body.payload, { args: { request: { sessionId: 's-1' } } });
});

test('remote-proxy-pool 探活正确透传 pinnedSessionIds（含空数组保留、清洗去重及旧版 undefined）', async (t) => {
  let mode = 'empty';
  const upstream = http.createServer((req, res) => {
    if (req.url === '/dsh-au/api') {
      const self = {
        instanceId: 'inst-demo',
        hostname: 'example-laptop',
        ips: ['127.0.0.1'],
        status: 'idle',
        statusV2: 'idle',
        runningCount: 0,
        waitingCount: 0,
      };
      if (mode === 'empty') {
        self.pinnedSessionIds = [];
      } else if (mode === 'populated') {
        self.pinnedSessionIds = ['s-a', '', '   ', 123, null, 's-b', 's-a', ' s-c '];
      }
      // mode === 'legacy' 时不设置 pinnedSessionIds
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, self }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
  });

  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const port = upstream.address().port;
  const pool = createRemoteProxyPool();
  t.after(async () => {
    pool.stopAll();
    await new Promise((resolve) => upstream.close(resolve));
  });

  const remote = {
    id: 'r_pin_probe',
    name: '示例远端',
    deviceId: 'example-laptop',
    transport: 'lan',
    url: `http://127.0.0.1:${port}/`,
    username: '',
    password: '',
  };

  // 1. 新版远端返回空数组 []，必须保留为空数组而非 undefined
  mode = 'empty';
  await pool.probeAll([remote]);
  let views = await pool.syncRemotes([remote]);
  assert.deepEqual(views[0].pinnedSessionIds, []);

  // 2. 新版远端返回含空白/重复/非字符串项的数组，应清洗去重
  mode = 'populated';
  await pool.probeAll([remote]);
  views = await pool.syncRemotes([remote]);
  assert.deepEqual(views[0].pinnedSessionIds, ['s-a', 's-b', 's-c']);

  // 3. 旧版远端未下发 pinnedSessionIds，应为 undefined
  mode = 'legacy';
  await pool.probeAll([remote]);
  views = await pool.syncRemotes([remote]);
  assert.equal(views[0].pinnedSessionIds, undefined);

  // 4. 锁屏挂起视图中 pinnedSessionIds 应为 undefined
  pool.suspendConnections();
  views = await pool.syncRemotes([remote]);
  assert.equal(views[0].pinnedSessionIds, undefined);
});
