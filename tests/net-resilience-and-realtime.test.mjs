import './isolate-net-log.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import dgram from 'node:dgram';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
import { gzipSync } from 'node:zlib';

import { createUpstreamRequest, destroyUpstreamAgents } from '../lib/upstream-proxy.js';
import { proxyHttpRequest, proxyWebSocketUpgrade } from '../lib/proxy-core.js';
import { createRemoteProxyPool, probeRemoteTarget } from '../lib/remote-proxy-pool.js';
import { createStatusTracker } from '../lib/status-tracker.js';
import { createCookieJar } from '../lib/proxy-core.js';
import { readNetLog, recordClientEvent } from '../lib/net-log.js';
import { registerTodoRoutes } from '../lib/todo/index.js';
import { loadTodoStore, savePinned } from '../lib/todo/todo-store.js';
import { createRuntimeBridge } from '../lib/runtime-bridge.js';
import { createSessionPreloadCache } from '../lib/session-preload.js';
import { apply } from '../lib/index.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeHttpRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function listenServer(t, handler) {
  const sockets = new Set();
  const server = http.createServer(handler);
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

test('upstream-proxy reuses Keep-Alive TCP connections across requests and respects agent:false / Upgrade exclusions', async (t) => {
  destroyUpstreamAgents();
  t.after(() => destroyUpstreamAgents());

  let tcpConnections = 0;
  const { server, origin } = await listenServer(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(`ok:${req.url}`);
  });
  server.on('connection', () => { tcpConnections += 1; });

  const target = new URL(`${origin}/dsh-au/api`);
  for (let i = 0; i < 3; i += 1) {
    const req = await createUpstreamRequest(target, { method: 'GET' });
    const body = await new Promise((resolve, reject) => {
      req.once('response', (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { raw += c; });
        res.on('end', () => resolve(raw));
      });
      req.once('error', reject);
      req.end();
    });
    assert.equal(body, 'ok:/dsh-au/api');
  }
  assert.equal(tcpConnections, 1, 'sequential requests should reuse single Keep-Alive connection');

  // 显式 keepAlive:false 不得复用池内连接
  const freshReq = await createUpstreamRequest(target, { method: 'GET', keepAlive: false });
  await new Promise((resolve, reject) => {
    freshReq.once('response', (res) => { res.resume(); res.on('end', resolve); });
    freshReq.once('error', reject);
    freshReq.end();
  });
  assert.equal(tcpConnections, 2, 'keepAlive:false should open a dedicated connection');

  destroyUpstreamAgents();
});

test('proxyHttpRequest clears 15s pending timer for text/event-stream SSE and disables caching', async (t) => {
  let upstreamRes;
  const upstreamEntered = new Promise((resolve) => {
    t._resolveEntered = resolve;
  });
  const upstream = await listenServer(t, (_req, res) => {
    upstreamRes = res;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    });
    res.write('event: ping\ndata: 1\n\n');
    t._resolveEntered();
  });

  const traceEvents = [];
  const assetCache = new Map();
  const proxy = await listenServer(t, (req, res) => {
    proxyHttpRequest(req, res, upstream.origin, {
      assetCache,
      onTransferTrace(kind, info) { traceEvents.push({ kind, info }); },
    });
  });

  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000 });
  const headersReady = new Promise((resolve) => { t._headersReady = resolve; });
  let receivedChunk = '';
  let responseHeaders = null;
  const req = http.get(`${proxy.origin}/plugins/events`, { agent: false }, (res) => {
    responseHeaders = res.headers;
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      receivedChunk += chunk;
      if (receivedChunk.includes('event: ping')) t._headersReady();
    });
  });
  req.on('error', () => {});

  await upstreamEntered;
  await headersReady;
  assert.match(responseHeaders['cache-control'], /no-cache/);
  assert.equal(responseHeaders['x-accel-buffering'], 'no');

  // 推进超过 15 秒，确认 SSE 流绝不触发 pending 事件
  t.mock.timers.tick(20_000);
  assert.equal(traceEvents.some((item) => item.kind === 'pending'), false);
  assert.equal(assetCache.size, 0);

  upstreamRes.end();
  req.destroy();
});

test('proxyWebSocketUpgrade enables TCP keepAlive/noDelay on both client and upstream sockets', async (t) => {
  let upstreamSocket;
  const upstream = await listenServer(t, (_req, res) => res.end('ok'));
  upstream.server.on('upgrade', (_req, socket) => {
    upstreamSocket = socket;
    socket.on('error', () => {});
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (chunk) => socket.write(chunk));
  });

  let clientSockSeen = null;
  let keepAliveCalled = 0;
  let noDelayCalled = 0;
  const proxy = await listenServer(t, (_req, res) => res.end('ok'));
  proxy.server.on('upgrade', (req, socket, head) => {
    clientSockSeen = socket;
    const origKeepAlive = socket.setKeepAlive.bind(socket);
    const origNoDelay = socket.setNoDelay.bind(socket);
    socket.setKeepAlive = (...args) => { keepAliveCalled += 1; return origKeepAlive(...args); };
    socket.setNoDelay = (...args) => { noDelayCalled += 1; return origNoDelay(...args); };
    proxyWebSocketUpgrade(req, socket, head, upstream.origin);
  });

  const conn = await new Promise((resolve, reject) => {
    const req = http.get(`${proxy.origin}/ws`, {
      agent: false,
      headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' },
    });
    req.once('upgrade', (_res, socket) => resolve(socket));
    req.once('error', reject);
  });
  assert.ok(clientSockSeen);
  assert.ok(keepAliveCalled >= 1);
  assert.ok(noDelayCalled >= 1);
  conn.destroy();
  upstreamSocket?.destroy();
});

test('remote-proxy-pool opens authCircuit on 401/429, logs redacted event, resets on credential change or force:true', async (t) => {
  let mode = '401';
  let hits = 0;
  const upstream = await listenServer(t, (req, res) => {
    hits += 1;
    if (mode === '401') {
      res.writeHead(401, { 'www-authenticate': 'Basic realm="DSH"' });
      res.end('denied');
      return;
    }
    if (mode === '429') {
      res.writeHead(429);
      res.end('rate limited');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, self: { status: 'idle', statusV2: 'idle', runningCount: 0 } }));
  });

  const pool = createRemoteProxyPool();
  t.after(() => pool.stopAll());

  const remote = {
    id: 'r-circuit',
    deviceId: 'peer-1',
    transport: 'tunnel',
    url: `${upstream.origin}/`,
    username: 'demo-user',
    password: 'wrong-password-secret',
  };

  // 第 1 次探活触达上游并返回 401 -> 触发熔断
  const beforeLogCount = readNetLog().length;
  await pool.probeAll([remote]);
  const hitsAfterFirst = hits;
  assert.ok(hitsAfterFirst >= 1);
  let [view] = await pool.syncRemotes([remote]);
  assert.equal(view.status, 'offline');
  assert.equal(view.accessReason, 'upstream_denied');

  // 第 2 次普通探活被熔断直接跳过（不再命中上游），且记录脱敏的 probe.auth_circuit_open
  await pool.probeAll([remote]);
  assert.equal(hits, hitsAfterFirst, 'circuit open should skip probing with unchanged bad credentials');
  const circuitLogs = readNetLog().slice(beforeLogCount).map((line) => JSON.parse(line)).filter((e) => e.event === 'probe.auth_circuit_open');
  assert.equal(circuitLogs.length, 1);
  assert.doesNotMatch(JSON.stringify(circuitLogs[0]), /wrong-password-secret|demo-user/);

  // force: true 绕过熔断，立即再打一次上游
  await pool.probeAll([remote], { force: true });
  assert.ok(hits > hitsAfterFirst, 'force:true should bypass authCircuit');

  // 429 限速同样触发熔断
  mode = '429';
  const hitsBefore429 = hits;
  await pool.probeAll([remote], { force: true });
  const hitsAfter429 = hits;
  assert.ok(hitsAfter429 > hitsBefore429);
  await pool.probeAll([remote]);
  assert.equal(hits, hitsAfter429, '429 rate limit should open authCircuit');

  // 用户修改密码 -> 立即重置熔断并探测恢复在线
  mode = 'ok';
  remote.password = 'new-password-secret';
  await pool.probeAll([remote]);
  assert.ok(hits > hitsAfter429, 'changing password should immediately reset authCircuit');
  [view] = await pool.syncRemotes([remote]);
  assert.equal(view.online, true);
  assert.equal(view.status, 'idle');
  assert.equal(typeof view.rttMs, 'number');
});

test('probeRemoteTarget prioritizes status API without extra home GET and retries status API after Set-Cookie', async (t) => {
  let homeHits = 0;
  let apiHits = 0;
  const direct = await listenServer(t, (req, res) => {
    if (req.url === '/dsh-au/api') {
      apiHits += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, self: { status: 'busy', statusV2: 'busy', runningCount: 1 } }));
      return;
    }
    homeHits += 1;
    res.writeHead(200);
    res.end('home');
  });

  const directRes = await probeRemoteTarget({ id: 'fast', url: `${direct.origin}/`, transport: 'lan' }, createCookieJar());
  assert.equal(directRes.status, 'busy');
  assert.equal(directRes.stage, 'status');
  assert.equal(typeof directRes.rttMs, 'number');
  assert.equal(apiHits, 1);
  assert.equal(homeHits, 0, 'status API hit should skip redundant homepage GET');

  // 缺 Cookie 时状态接口先 401，首页 200 下发 Set-Cookie，补试状态接口成功避免 status_miss
  const cookieTarget = await listenServer(t, (req, res) => {
    if (req.url === '/dsh-au/api') {
      if ((req.headers.cookie || '').includes('session=valid')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, self: { status: 'done', statusV2: 'done', runningCount: 0 } }));
      } else {
        res.writeHead(401);
        res.end('cookie required');
      }
      return;
    }
    res.writeHead(200, { 'set-cookie': 'session=valid; Path=/; HttpOnly; SameSite=Strict; Secure' });
    res.end('home');
  });

  const cookieRes = await probeRemoteTarget({ id: 'cookie-peer', url: `${cookieTarget.origin}/`, transport: 'tunnel' }, createCookieJar());
  assert.equal(cookieRes.status, 'done');
  assert.equal(cookieRes.stage, 'status');
  assert.equal(cookieRes.online, true);
});

test('probeAll absorbs a single transient ECONNRESET with degraded:true and flips offline only on 2nd consecutive failure', async (t) => {
  let dropConnections = false;
  const probeChanges = [];
  const upstream = await listenServer(t, (req, res) => {
    if (dropConnections) {
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, self: { status: 'busy', statusV2: 'busy', runningCount: 1 } }));
  });

  const pool = createRemoteProxyPool({
    onProbeChange: (info) => probeChanges.push(info),
  });
  t.after(() => pool.stopAll());

  const remote = { id: 'flap-route', deviceId: 'peer-flap', transport: 'tunnel', url: `${upstream.origin}/` };
  await pool.probeAll([remote]);
  let [view] = await pool.syncRemotes([remote]);
  assert.equal(view.online, true);
  assert.equal(view.status, 'busy');
  assert.equal(view.degraded, false);
  const initialChanges = probeChanges.length;

  // 第 1 次瞬态 ECONNRESET：保持在线与状态，仅标 degraded: true，不触发掉线事件
  dropConnections = true;
  await pool.probeAll([remote]);
  [view] = await pool.syncRemotes([remote]);
  assert.equal(view.online, true);
  assert.equal(view.status, 'busy');
  assert.equal(view.degraded, true);
  assert.equal(probeChanges.length, initialChanges, 'single transient glitch must not fire offline onProbeChange');

  // 第 2 次连续瞬态 ECONNRESET：真正翻离线
  await pool.probeAll([remote]);
  [view] = await pool.syncRemotes([remote]);
  assert.equal(view.online, false);
  assert.equal(view.status, 'offline');
  assert.equal(view.degraded, false);
  assert.equal(probeChanges.length, initialChanges + 1);
});

test('statusTracker.subscribeChange emits debounced notifications on state change and cleans up on dispose', async (t) => {
  let agents = [];
  const tracker = createStatusTracker(() => ({ list: () => agents }));
  t.after(() => tracker.dispose());

  const snapshots = [];
  const unsub = tracker.subscribeChange((snap) => snapshots.push(snap));

  // 初次空对账不误发
  tracker.refresh();
  await sleep(100);
  assert.equal(snapshots.length, 0);

  // 触发 turn/start -> 60ms 内合并通知
  agents = [{ id: 's1', status: 'running' }];
  tracker.ingest('s1', [{ type: 'turn/start', seq: 0, time: Date.now(), data: { turn: 1 } }]);
  await sleep(120);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].statusV2, 'busy');

  // 同状态重复 refresh 不重复触发
  tracker.refresh();
  await sleep(100);
  assert.equal(snapshots.length, 1);

  // 回合结束并 confirm -> 分别触发变化
  agents = [{ id: 's1', status: 'idle' }];
  tracker.ingest('s1', [{ type: 'turn/end', seq: 1, time: Date.now(), data: { reason: { kind: 'completed' } } }]);
  await sleep(120);
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1].statusV2, 'done');

  assert.equal(tracker.confirm('s1', 1), true);
  await sleep(120);
  assert.equal(snapshots.length, 3);
  assert.equal(snapshots[2].statusV2, 'idle');

  unsub();
  tracker.ingest('s1', [{ type: 'turn/start', seq: 2, time: Date.now(), data: { turn: 2 } }]);
  await sleep(120);
  assert.equal(snapshots.length, 3, 'unsubscribed listener must not receive events');
});

test('GET /dsh-au/events enforces auth, pushes ready + state-changed SSE frames, accepts new net-log client events, and cleans up on dispose', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-sse-test-'));
  const envPatch = {
    DSH_HOME: dir,
    DSH_AU_LOCAL_DIR: join(dir, 'local'),
    DSH_AU_CLOUD_MANIFEST_PATH: join(dir, 'cloud.json'),
    DSH_AU_DISABLE_AUTO_START: '1',
  };
  const previous = Object.fromEntries(Object.keys(envPatch).map((key) => [key, process.env[key]]));
  Object.assign(process.env, envPatch);
  writeFileSync(envPatch.DSH_AU_CLOUD_MANIFEST_PATH, JSON.stringify({ schemaVersion: 1, services: {}, devices: [], plugins: {} }));

  const routes = new Map();
  const sseServer = http.createServer((req, res) => {
    if (req.url === '/dsh-au/events') return routes.get('/dsh-au/events')?.(req, res);
    if (req.url === '/dsh-au-todo/api') return routes.get('/dsh-au-todo/api')?.(req, res);
    if (req.url === '/dsh-au/api') return routes.get('/dsh-au/api')?.(req, res);
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => sseServer.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    sseServer.closeAllConnections?.();
    await new Promise((resolve) => sseServer.close(resolve));
  });

  t.mock.method(http.Server.prototype, 'listen', function (...args) {
    this.address = () => ({ port: 49103 });
    this.close = () => this;
    queueMicrotask(() => args.at(-1)?.());
    return this;
  });
  t.mock.method(dgram, 'createSocket', () => Object.assign(new EventEmitter(), {
    bind(_port, ready) { ready?.(); },
    setBroadcast() {},
    send() {},
    close() {},
  }));
  t.mock.method(childProcess, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding() {} }),
      stderr: new EventEmitter(),
      kill() {},
    });
    queueMicrotask(() => {
      child.stdout.emit('data', '{"services":[]}');
      child.emit('close', 0);
    });
    return child;
  });
  syncBuiltinESMExports();

  const cleanups = [];
  let currentRejection;
  const agents = [];
  const webServer = {
    port: 0,
    register(route) {
      routes.set(route.path, route.handler);
      return () => routes.delete(route.path);
    },
  };
  const ctx = {
    webServer,
    get(name) {
      if (name === 'connection') return { requestRejection: () => currentRejection };
      if (name === 'webServer') return webServer;
      if (name === 'agents') return { list: () => agents };
      return undefined;
    },
    on() { return () => {}; },
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') cleanups.push(dispose);
      return dispose;
    },
    inject(deps, fn) {
      if (!Array.isArray(deps) || !deps.includes('webServer')) return () => {};
      const dispose = fn(ctx);
      if (typeof dispose === 'function') cleanups.push(dispose);
      return dispose;
    },
  };

  t.after(() => {
    for (const dispose of cleanups.reverse()) dispose();
    for (const [key, val] of Object.entries(previous)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  apply(ctx);
  const eventsHandler = routes.get('/dsh-au/events');
  const todoHandler = routes.get('/dsh-au-todo/api');
  assert.equal(typeof eventsHandler, 'function');

  // 1. 鉴权拦截测试
  currentRejection = 401;
  const unauthChunks = [];
  let unauthStatus = 0;
  await eventsHandler(
    { method: 'GET', headers: {}, on() {} },
    { writeHead(s) { unauthStatus = s; }, end(c) { unauthChunks.push(c); } },
  );
  assert.equal(unauthStatus, 401);

  // 2. 启动真实 HTTP server 测试 SSE 长流推送
  currentRejection = undefined;
  const sseUrl = `http://127.0.0.1:${sseServer.address().port}/dsh-au/events`;

  const received = [];
  let gotReadyResolve;
  let gotStateChangedResolve;
  const gotReady = new Promise((r) => { gotReadyResolve = r; });
  const gotStateChanged = new Promise((r) => { gotStateChangedResolve = r; });

  const sseReq = http.get(sseUrl, { agent: false }, (res) => {
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'], /text\/event-stream/);
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      received.push(chunk);
      const joined = received.join('');
      if (joined.includes('event: ready')) gotReadyResolve();
      if (joined.includes('event: state-changed')) gotStateChangedResolve();
    });
  });

  await gotReady;
  assert.ok(received.join('').includes('data: {"ok":true}'));
  assert.equal(typeof todoHandler, 'function');

  // 触发 Todo 变更（setPriority）应通过 SSE 广播 state-changed
  const todoRes = await makeHttpRequest(`http://127.0.0.1:${sseServer.address().port}/dsh-au-todo/api`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'setPriority', sessionId: 's-sse-1', priority: 'P1' }),
  });
  assert.equal(todoRes.status, 200);
  await gotStateChanged;
  const allSseText = received.join('');
  const dataLine = allSseText.split('\n').find((line) => line.startsWith('data: {"reason"'));
  assert.ok(dataLine);
  const parsedEvent = JSON.parse(dataLine.slice('data: '.length));
  assert.equal(parsedEvent.reason, 'todo');
  assert.ok(parsedEvent.self && typeof parsedEvent.self.statusV2 === 'string');

  // 验证 GET /dsh-au/api 在 x-dsh-au-scope: status 下仅返回轻量 self 状态快照，不携带 privateExtensions 等大字段
  const apiHandler = routes.get('/dsh-au/api');
  assert.equal(typeof apiHandler, 'function');
  const probeBody = [];
  let probeStatus = 0;
  await apiHandler(
    { method: 'GET', url: '/dsh-au/api', headers: { 'x-dsh-au-scope': 'status' }, socket: {} },
    { writeHead(s) { probeStatus = s; }, end(c) { probeBody.push(c); } },
  );
  assert.equal(probeStatus, 200);
  const probeJson = JSON.parse(probeBody.join(''));
  assert.equal(probeJson.ok, true);
  assert.ok(probeJson.self && typeof probeJson.self.status === 'string');
  assert.equal('privateExtensions' in probeJson, false);
  assert.equal('remotes' in probeJson, false);

  sseReq.destroy();
  for (const dispose of cleanups.splice(0).reverse()) dispose();
  assert.equal(routes.has('/dsh-au/events'), false, 'dispose should unregister /dsh-au/events');

  // 3. 验证新增 CLIENT_EVENTS 白名单
  for (const name of ['network-wake', 'sse-connected', 'sse-reconnecting', 'route-flap-suppressed', 'preload-catalog-ready']) {
    const rec = recordClientEvent({ event: name, deviceId: 'demo-device' });
    assert.equal(rec.event, name);
  }
});

test('Todo getState runs local and remote in parallel, enforces remote timeout budget, and falls back to stale cache', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-todo-stale-'));
  const prevTodoPath = process.env.DSH_AU_TODO_PATH;
  process.env.DSH_AU_TODO_PATH = join(dir, 'todo.json');
  t.after(() => {
    if (prevTodoPath === undefined) delete process.env.DSH_AU_TODO_PATH;
    else process.env.DSH_AU_TODO_PATH = prevTodoPath;
    rmSync(dir, { recursive: true, force: true });
  });

  let slowMode = false;
  let fastOffline = false;
  const now = Date.now();
  const bridge = {
    getLocalDevice: () => ({ deviceId: 'local', name: '本机' }),
    listLocalSessions: async () => [{ sessionId: 'local-1', title: '本机会话', status: 'idle', updatedAt: now - 100 }],
    getDevices: async () => [
      { deviceId: 'fast-peer', name: '快设备', online: !fastOffline, status: fastOffline ? 'offline' : 'idle' },
      { deviceId: 'slow-peer', name: '慢设备', online: true, status: 'busy' },
    ],
    async requestDevice(deviceId) {
      if (deviceId === 'slow-peer') {
        if (slowMode) {
          await sleep(2000);
        }
        return {
          ok: true,
          cards: [{ sessionId: 'slow-1', title: '慢远端任务', status: 'busy', updatedAt: now - 50 }],
          workspaces: [{ workspaceId: 'ws-slow', title: 'SlowRepo', path: '/slow', sessions: [{ sessionId: 'slow-1', title: '慢远端任务', status: 'busy', updatedAt: now - 50 }] }],
        };
      }
      return {
        ok: true,
        cards: [{ sessionId: 'fast-1', title: '快远端任务', status: 'idle', updatedAt: now - 200 }],
        workspaces: [{ workspaceId: 'ws-fast', title: 'FastRepo', path: '/fast', sessions: [{ sessionId: 'fast-1', title: '快远端任务', status: 'idle', updatedAt: now - 200 }] }],
      };
    },
  };

  let handler;
  const dispose = registerTodoRoutes({
    server: { register(spec) { handler = spec.handler; return () => {}; } },
    bridge,
    remoteFetchTimeoutMs: 120,
  });
  t.after(dispose);

  const call = async (body) => {
    const req = new PassThrough();
    req.method = 'POST';
    let payload;
    const res = { writeHead() {}, end(text) { payload = JSON.parse(text); } };
    const p = handler(req, res);
    req.end(JSON.stringify(body));
    await p;
    return payload;
  };

  // 第 1 轮：全部正常，填充缓存
  const first = await call({ action: 'getState' });
  assert.equal(first.ok, true);
  assert.deepEqual(first.staleDeviceIds, []);
  assert.ok(first.cards.some((c) => c.sessionId === 'slow-1' && c.stale !== true));

  // 第 2 轮：slow-peer 超时（2000ms > 120ms），fast-peer 离线 -> 120ms 预算内快速返回 stale 缓存
  slowMode = true;
  fastOffline = true;
  const startedAt = Date.now();
  const second = await call({ action: 'getState' });
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed < 600, `getState should finish near 120ms budget, took ${elapsed}ms`);
  assert.deepEqual(second.staleDeviceIds.sort(), ['fast-peer', 'slow-peer']);
  const slowCard = second.cards.find((c) => c.sessionId === 'slow-1');
  const fastCard = second.cards.find((c) => c.sessionId === 'fast-1');
  assert.equal(slowCard?.stale, true);
  assert.equal(fastCard?.stale, true);
  assert.equal(second.remoteWorkspaces.find((w) => w.deviceId === 'slow-peer')?.stale, true);
});

test('runtimeBridge requestDevice forwards timeoutMs and sessionPreloadCache tolerates minor clock skew', async (t) => {
  let seenTimeout = 0;
  const bridge = createRuntimeBridge({
    ctx: {},
    getConfig: () => ({ remotes: [{ id: 'r1', deviceId: 'peer', transport: 'tunnel', url: 'http://192.0.2.10:31990/' }] }),
    getEffectiveDevices: () => [{ id: 'peer', name: 'Peer', routes: [{ id: 'r1', type: 'tunnel', url: 'http://192.0.2.10:31990/' }] }],
    remotePool: {
      syncRemotes: async () => [{ id: 'r1', online: true, status: 'idle', transport: 'tunnel' }],
      requestJson: async (_id, _path, _body, timeoutMs) => { seenTimeout = timeoutMs; return { ok: true }; },
    },
    statusTracker: { getSessionStatus: () => 'idle' },
    getLocalHostInfo: () => ({ hostname: 'demo-host', ips: ['127.0.0.1'] }),
  });

  const res = await bridge.requestDevice('peer', '/dsh-au-todo/api', { action: 'getLocalSessions' }, { timeoutMs: 2500 });
  assert.equal(res.ok, true);
  assert.equal(seenTimeout, 2500);

  // sessionPreloadCache 允许 5s 轻微时钟漂移，但拒绝 +60s 的明显未来时间
  const now = 2_000_000_000_000;
  const observation = { events: [{ type: 'user/message', time: now - 1000 }], cursor: 3, revision: 'r1' };
  if (typeof Symbol.dispose === 'symbol') observation[Symbol.dispose] = () => {};
  const cache = createSessionPreloadCache({
    ctx: {
      get: (key) => ({
        sessionQuery: {
          listSessions: async () => [{ header: { id: 's-skew', workspaceId: 'ws1' }, formatStatus: 'current' }],
          observeSession: async () => observation,
        },
        workspaceRegistry: { archivedSessionIds: [], list: () => [{ workspaceId: 'ws1', sessionIds: ['s-skew'] }] },
        sessionPersistence: { stat: async () => ({ header: { id: 's-skew' }, revision: 'r1', formatStatus: 'current' }) },
      }[key] || null),
    },
    now: () => now,
  });
  t.after(() => cache.dispose());

  const minorSkew = await cache.preload({ clientId: 'c1', requestId: 'req-minor', sessionId: 's-skew', updatedAt: now + 5_000 });
  assert.equal(minorSkew.result, 'ready');
  const majorFuture = await cache.preload({ clientId: 'c1', requestId: 'req-major', sessionId: 's-skew', updatedAt: now + 60_000 });
  assert.equal(majorFuture.result, 'skipped');
});

test('probeRemoteTarget sends lightweight scope header and parses oversized (>256KB) plain & gzip status payloads', async (t) => {
  const seenHeaders = [];
  const hugePad = 'x'.repeat(420 * 1024);
  const oversizedPayload = JSON.stringify({
    ok: true,
    self: { status: 'idle', statusV2: 'idle', runningCount: 0, hostname: 'example-peer', instanceId: 'au_demo_01' },
    privateExtensions: [{ id: 'demo-ext', clientScript: hugePad }],
  });
  assert.ok(Buffer.byteLength(oversizedPayload, 'utf8') > 256 * 1024);

  const plainSrv = await listenServer(t, (req, res) => {
    seenHeaders.push({ scope: req.headers['x-dsh-au-scope'], ae: req.headers['accept-encoding'] });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(oversizedPayload);
  });
  const plainRes = await probeRemoteTarget({ id: 'oversized-plain', url: `${plainSrv.origin}/`, transport: 'tunnel' }, createCookieJar());
  assert.equal(plainRes.status, 'idle');
  assert.equal(plainRes.stage, 'status');
  assert.equal(plainRes.hostname, 'example-peer');
  assert.equal(seenHeaders[0].scope, 'status');
  assert.match(String(seenHeaders[0].ae || ''), /gzip/i);

  const gzipBody = gzipSync(Buffer.from(oversizedPayload, 'utf8'));
  const gzipSrv = await listenServer(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip' });
    res.end(gzipBody);
  });
  const gzipRes = await probeRemoteTarget({ id: 'oversized-gzip', url: `${gzipSrv.origin}/`, transport: 'tunnel' }, createCookieJar());
  assert.equal(gzipRes.status, 'idle');
  assert.equal(gzipRes.stage, 'status');
  assert.equal(gzipRes.instanceId, 'au_demo_01');
});

test('loadTodoStore falls back to last-known-good snapshot on transient read corruption and picks up valid external edits', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-todo-lkg-'));
  const prevPath = process.env.DSH_AU_TODO_PATH;
  const filePath = join(dir, 'todo.json');
  process.env.DSH_AU_TODO_PATH = filePath;
  t.after(() => {
    if (prevPath === undefined) delete process.env.DSH_AU_TODO_PATH;
    else process.env.DSH_AU_TODO_PATH = prevPath;
    rmSync(dir, { recursive: true, force: true });
  });

  assert.equal(savePinned('sess-pinned-1', true).ok, true);
  assert.equal(loadTodoStore().conversations['sess-pinned-1']?.pinned, true);

  // 模拟 Windows 并发读写撞锁/半写导致的 JSON 截断，绝不能返回空账本抹掉已有固定项
  writeFileSync(filePath, '{"version":1,"conversations":', 'utf8');
  const recovered = loadTodoStore();
  assert.equal(recovered.conversations['sess-pinned-1']?.pinned, true);

  // 外部正常写入完整新 JSON 后应立即感知
  writeFileSync(filePath, JSON.stringify({
    version: 1,
    conversations: {
      'sess-pinned-1': { priority: 'P4', sortOrder: 0, todos: [], hidden: false, pinned: true },
      'sess-pinned-2': { priority: 'P1', sortOrder: 0, todos: [], hidden: false, pinned: true },
    },
  }), 'utf8');
  const updated = loadTodoStore();
  assert.equal(updated.conversations['sess-pinned-2']?.pinned, true);
  assert.equal(updated.conversations['sess-pinned-2']?.priority, 'P1');

  // 文件被明确删除后应回到空账本
  rmSync(filePath, { force: true });
  assert.deepEqual(loadTodoStore().conversations, {});
});

test('remote setPinned patches remoteDeviceCache (RYOW) so subsequent slow timeout or stale inflight pull never drops pinned cards', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-todo-ryow-'));
  const prevTodoPath = process.env.DSH_AU_TODO_PATH;
  process.env.DSH_AU_TODO_PATH = join(dir, 'todo.json');
  t.after(() => {
    if (prevTodoPath === undefined) delete process.env.DSH_AU_TODO_PATH;
    else process.env.DSH_AU_TODO_PATH = prevTodoPath;
    rmSync(dir, { recursive: true, force: true });
  });

  const now = Date.now();
  let slowAfterPin = false;
  let pinnedOnRemote = false;
  let resolveSlowInflight = null;
  const bridge = {
    getLocalDevice: () => ({ deviceId: 'local-host', name: '本机' }),
    listLocalSessions: async () => [],
    getDevices: async () => [{ deviceId: 'example-peer', name: '示例远端', online: true, status: 'idle' }],
    async requestDevice(deviceId, _path, payload) {
      if (payload.action === 'setPinned') {
        pinnedOnRemote = payload.pinned === true;
        slowAfterPin = true;
        return { ok: true };
      }
      if (payload.action === 'getLocalSessions') {
        if (slowAfterPin) {
          // 模拟置顶后远端补齐历史超 1800ms 预算，同时在途旧快照（pinned=false）晚返回
          await new Promise((r) => { resolveSlowInflight = r; });
          return {
            ok: true,
            cards: [
              { sessionId: 'remote-old-pin', title: '既有置顶', status: 'idle', pinned: true, updatedAt: now - 500 },
              { sessionId: 'remote-target', title: '新置顶对话', status: 'idle', pinned: false, updatedAt: now - 100 },
            ],
            workspaces: [],
          };
        }
        return {
          ok: true,
          cards: [
            { sessionId: 'remote-old-pin', title: '既有置顶', status: 'idle', pinned: true, updatedAt: now - 500 },
            { sessionId: 'remote-target', title: '新置顶对话', status: 'idle', pinned: pinnedOnRemote, updatedAt: now - 100 },
          ],
          workspaces: [],
        };
      }
      return { ok: true };
    },
  };

  let handler = null;
  const server = { register(def) { handler = def.handler; return () => {}; } };
  const dispose = registerTodoRoutes({ server, bridge, remoteFetchTimeoutMs: 60 });
  t.after(() => dispose());

  const callTodo = async (body) => {
    const req = new PassThrough();
    req.method = 'POST';
    req.headers = { 'content-type': 'application/json' };
    const chunks = [];
    const res = { writeHead() {}, end(c) { chunks.push(c); } };
    const done = handler(req, res);
    req.end(JSON.stringify(body));
    await done;
    return JSON.parse(chunks.join(''));
  };

  // 1. 首轮预热缓存
  const first = await callTodo({ action: 'getState' });
  assert.equal(first.cards.find((c) => c.sessionId === 'remote-old-pin')?.pinned, true);
  assert.equal(first.cards.find((c) => c.sessionId === 'remote-target')?.pinned, false);

  // 2. 发起远端 setPinned -> 成功后立刻就地 patch 缓存
  const pinRes = await callTodo({ action: 'setPinned', deviceId: 'example-peer', sessionId: 'remote-target', pinned: true });
  assert.equal(pinRes.ok, true);

  // 3. 紧接着 getState 触发远端超预算（60ms），应从已 patch 缓存返回两条都为 pinned:true，绝不丢卡也不闪回
  const afterPin = await callTodo({ action: 'getState' });
  assert.equal(afterPin.cards.find((c) => c.sessionId === 'remote-old-pin')?.pinned, true);
  assert.equal(afterPin.cards.find((c) => c.sessionId === 'remote-target')?.pinned, true);
  if (resolveSlowInflight) resolveSlowInflight();
});
