import './isolate-net-log.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import {
  LAN_SESSION_COOKIE_NAME,
  createLanAuthLimiter,
  createLanSessionStore,
  hashLanPassword,
  normalizeLanPasswordHash,
  readBasicAuthPassword,
  readLanSessionCookie,
  stripLanSessionCookie,
  verifyLanPassword,
} from '../lib/lan-auth.js';
import { createLanBridge } from '../lib/lan-bridge.js';
import { buildUpstreamHeaders } from '../lib/proxy-core.js';

test('局域网密码只存哈希，校验正确与错误密码', () => {
  const stored = hashLanPassword('lan-secret');
  assert.doesNotMatch(stored, /lan-secret/);
  assert.equal(normalizeLanPasswordHash(stored), stored);
  assert.equal(verifyLanPassword('lan-secret', stored), true);
  assert.equal(verifyLanPassword('wrong', stored), false);
  assert.equal(verifyLanPassword('lan-secret', 'broken'), false);
  assert.equal(normalizeLanPasswordHash('plain-text'), '');
});

test('Basic Auth 头只取密码，账号任意', () => {
  const header = `Basic ${Buffer.from('anyone:p:w').toString('base64')}`;
  assert.equal(readBasicAuthPassword(header), 'p:w');
  assert.equal(readBasicAuthPassword(''), null);
  assert.equal(readBasicAuthPassword('Bearer x'), null);
});

test('连续输错后锁定，到期解锁', () => {
  let clock = 0;
  const limiter = createLanAuthLimiter({ maxFailures: 3, lockMs: 1000, now: () => clock });
  for (let i = 0; i < 3; i += 1) limiter.fail('10.0.0.2');
  assert.equal(limiter.isLocked('10.0.0.2'), true);
  assert.equal(limiter.isLocked('10.0.0.3'), false);
  clock = 1001;
  assert.equal(limiter.isLocked('10.0.0.2'), false);
});

test('createLanSessionStore 签发、滑动续期、改密作废与 maxSessions 淘汰', () => {
  let clock = 1000;
  const store = createLanSessionStore({ ttlMs: 500, maxSessions: 2, now: () => clock });
  const hashA = hashLanPassword('secret-a');
  const hashB = hashLanPassword('secret-b');

  const t1 = store.issue(hashA);
  assert.match(t1, /^[0-9a-f]{64}$/);
  assert.equal(store.verify(t1, hashA), true);

  // 未到期前验证触发滑动续期，超过原到期时间仍有效，超过续期时间失效。
  clock = 1300;
  assert.equal(store.verify(t1, hashA), true);
  clock = 1600;
  assert.equal(store.verify(t1, hashA), true);
  clock = 2100;
  assert.equal(store.verify(t1, hashA), false);
  // 失效条目已被清理，即使时间回退也不可复用。
  clock = 1000;
  assert.equal(store.verify(t1, hashA), false);

  // 密码哈希变更后旧 token 立即作废。
  const t2 = store.issue(hashA);
  assert.equal(store.verify(t2, hashB), false);
  assert.equal(store.verify(t2, hashA), false);

  // 超过 maxSessions 淘汰最旧条目。
  const s1 = store.issue(hashA);
  const s2 = store.issue(hashA);
  const s3 = store.issue(hashA);
  assert.equal(store.verify(s1, hashA), false);
  assert.equal(store.verify(s2, hashA), true);
  assert.equal(store.verify(s3, hashA), true);
});

test('readLanSessionCookie 与 stripLanSessionCookie 安全解析并剥离会话 Cookie', () => {
  assert.equal(LAN_SESSION_COOKIE_NAME, 'dsh_au_lan_sid');
  assert.equal(readLanSessionCookie(undefined), '');
  assert.equal(readLanSessionCookie(''), '');
  assert.equal(readLanSessionCookie('other_dsh_au_lan_sid=wrong; foo=1'), '');
  assert.equal(readLanSessionCookie('foo=1; dsh_au_lan_sid=abc123; bar=x=y'), 'abc123');
  assert.equal(readLanSessionCookie('custom=tok', 'custom'), 'tok');

  assert.equal(stripLanSessionCookie(undefined), '');
  assert.equal(stripLanSessionCookie('dsh_au_lan_sid=abc123'), '');
  assert.equal(stripLanSessionCookie('foo=1; dsh_au_lan_sid=abc123; bar=x=y'), 'foo=1; bar=x=y');
  assert.equal(stripLanSessionCookie('other_dsh_au_lan_sid=keep; dsh_au_lan_sid=drop'), 'other_dsh_au_lan_sid=keep');
});

function httpReq(url, { method = 'GET', headers = {}, body = '', upgrade = false } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers, agent: false }, (res) => {
      let received = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { received += chunk; });
      res.once('error', reject);
      res.once('end', () => resolve({ status: res.statusCode, headers: res.headers, body: received }));
    });
    if (upgrade) {
      req.once('upgrade', (res, socket) => {
        socket.on('error', () => {});
        socket.destroy();
        resolve({ status: res.statusCode, headers: res.headers, body: '' });
      });
    }
    req.setTimeout(3000, () => req.destroy(new Error('test request timed out')));
    req.once('error', reject);
    req.end(body);
  });
}

test('lan-bridge Cookie 换票、HTTP/WebSocket 双端鉴权、剥离与改密作废', async () => {
  const upstreamCalls = [];
  const upstream = http.createServer((req, res) => {
    upstreamCalls.push({ kind: 'http', url: req.url, cookie: req.headers.cookie, authorization: req.headers.authorization });
    if (req.url === '/bootstrap') {
      res.writeHead(200, { 'set-cookie': 'browser_session=local_ok; SameSite=Strict' });
      res.end('ok');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('upstream-ok');
  });
  const sockets = new Set();
  upstream.on('connection', (s) => {
    sockets.add(s);
    s.once('close', () => sockets.delete(s));
  });
  upstream.on('upgrade', (req, socket) => {
    upstreamCalls.push({ kind: 'ws', url: req.url, cookie: req.headers.cookie, authorization: req.headers.authorization });
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.end();
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`;

  let shareEnabled = true;
  let passwordHash = '';
  const bridge = createLanBridge({
    instanceId: 'cookie-auth-test',
    preferredPort: 0,
    getLanShareEnabled: () => shareEnabled,
    getLanPasswordHash: () => passwordHash,
    getLocalDshTarget: () => ({ origin: upstreamOrigin, authUrl: `${upstreamOrigin}/bootstrap` }),
    getStatus: () => ({ status: 'idle', runningCount: 0 }),
    getDeviceId: () => 'dev-1',
  });

  const port = await bridge.start();
  assert.ok(port > 0);
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 未设置密码时登录接口返回 403 且无 WWW-Authenticate。
    const noPwdRes = await httpReq(`${baseUrl}/__dsh_au_login`, { method: 'POST' });
    assert.equal(noPwdRes.status, 403);
    assert.equal(noPwdRes.headers['www-authenticate'], undefined);

    passwordHash = hashLanPassword('lan-secret-1');

    // 错误密码返回 401 JSON，且禁止返回 WWW-Authenticate。
    const badLogin = await httpReq(`${baseUrl}/__dsh_au_login`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from('u:wrong-pass').toString('base64')}` },
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.headers['www-authenticate'], undefined);
    assert.deepEqual(JSON.parse(badLogin.body), { ok: false, error: 'invalid_credentials' });

    // Basic Auth 正确密码换票返回 200 JSON 与 HttpOnly Cookie。
    const okLogin = await httpReq(`${baseUrl}/__dsh_au_login`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from('u:lan-secret-1').toString('base64')}` },
    });
    assert.equal(okLogin.status, 200);
    assert.deepEqual(JSON.parse(okLogin.body), { ok: true });
    const setCookies = okLogin.headers['set-cookie'] || [];
    assert.equal(setCookies.length, 1);
    assert.match(setCookies[0], /^dsh_au_lan_sid=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800$/);

    const sid = readLanSessionCookie(setCookies[0].split(';')[0]);
    assert.match(sid, /^[0-9a-f]{64}$/);

    // 兼容子路径与 JSON Body 换票，且反代 HTTPS 头下附带 Secure。
    const jsonLogin = await httpReq(`${baseUrl}/dsh/__dsh_au_login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ password: 'lan-secret-1' }),
    });
    assert.equal(jsonLogin.status, 200);
    assert.match((jsonLogin.headers['set-cookie'] || [])[0], /; HttpOnly; SameSite=Lax; Max-Age=604800; Secure$/);

    // 仅携带该 Cookie（不带 Authorization 头）访问 HTTP 与 WebSocket 均放行，且剥离 dsh_au_lan_sid。
    const httpViaCookie = await httpReq(`${baseUrl}/chat`, {
      headers: { cookie: `dsh_au_lan_sid=${sid}; client_pref=dark` },
    });
    assert.equal(httpViaCookie.status, 200);
    assert.equal(httpViaCookie.body, 'upstream-ok');
    const lastHttpCall = upstreamCalls.at(-1);
    assert.equal(lastHttpCall.kind, 'http');
    assert.equal(lastHttpCall.authorization, undefined);
    assert.doesNotMatch(lastHttpCall.cookie || '', /dsh_au_lan_sid/);
    assert.match(lastHttpCall.cookie || '', /client_pref=dark/);
    assert.match(lastHttpCall.cookie || '', /browser_session=local_ok/);

    const wsViaCookie = await httpReq(`${baseUrl}/ws`, {
      upgrade: true,
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        cookie: `dsh_au_lan_sid=${sid}; client_pref=dark`,
      },
    });
    assert.equal(wsViaCookie.status, 101);
    const lastWsCall = upstreamCalls.at(-1);
    assert.equal(lastWsCall.kind, 'ws');
    assert.equal(lastWsCall.authorization, undefined);
    assert.doesNotMatch(lastWsCall.cookie || '', /dsh_au_lan_sid/);
    assert.match(lastWsCall.cookie || '', /client_pref=dark/);

    // 切换密码哈希后，同一 Cookie 立即被拒（HTTP 401，WebSocket 直接断开）。
    passwordHash = hashLanPassword('lan-secret-2');
    const rejectedHttp = await httpReq(`${baseUrl}/chat`, {
      headers: { cookie: `dsh_au_lan_sid=${sid}` },
    });
    assert.equal(rejectedHttp.status, 401);

    await assert.rejects(() => httpReq(`${baseUrl}/ws`, {
      upgrade: true,
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        cookie: `dsh_au_lan_sid=${sid}`,
      },
    }));

    // 关闭局域网共享后，登录接口返回 403。
    shareEnabled = false;
    const disabledLogin = await httpReq(`${baseUrl}/__dsh_au_login`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from('u:lan-secret-2').toString('base64')}` },
    });
    assert.equal(disabledLogin.status, 403);
  } finally {
    bridge.stop();
    for (const s of sockets) s.destroy();
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test('lan-bridge 换票失败（无 Cookie 返回 401）时不锁死缓存，恢复后可重换 Cookie', async () => {
  let tokenReady = false;
  let upstreamAuthed = false;
  const sockets = new Set();
  const upstream = http.createServer((req, res) => {
    if (req.url === '/bootstrap') {
      if (tokenReady) {
        res.writeHead(303, { 'set-cookie': 'dsh-auth-local=valid_token; Path=/; HttpOnly', location: './' });
        res.end();
      } else {
        res.writeHead(401, { 'content-type': 'text/plain' });
        res.end('unauthorized');
      }
      return;
    }
    if (String(req.headers.cookie || '').includes('dsh-auth-local=valid_token') && upstreamAuthed) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(401, { 'content-type': 'text/plain' });
    res.end('unauthorized');
  });
  upstream.on('connection', (s) => {
    sockets.add(s);
    s.once('close', () => sockets.delete(s));
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`;
  const passwordHash = hashLanPassword('lan-secret-retry');
  const bridge = createLanBridge({
    instanceId: 'bootstrap-retry-test',
    preferredPort: 0,
    getLanShareEnabled: () => true,
    getLanPasswordHash: () => passwordHash,
    getLocalDshTarget: () => ({ origin: upstreamOrigin, authUrl: `${upstreamOrigin}/bootstrap` }),
    getStatus: () => ({ status: 'idle', runningCount: 0 }),
    getDeviceId: () => 'dev-1',
  });
  const port = await bridge.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeader = `Basic ${Buffer.from('u:lan-secret-retry').toString('base64')}`;

  try {
    const first = await httpReq(`${baseUrl}/chat`, { headers: { authorization: authHeader } });
    assert.equal(first.status, 401);

    tokenReady = true;
    upstreamAuthed = true;
    const second = await httpReq(`${baseUrl}/chat`, { headers: { authorization: authHeader } });
    assert.equal(second.status, 200);
    assert.equal(second.body, 'ok');

    // 空密码 Basic Auth 连续访问 6 次只返回 401，不触发 429 限速锁死同 IP 正常访客。
    const emptyPwdHeader = `Basic ${Buffer.from('demo-user:').toString('base64')}`;
    for (let i = 0; i < 6; i += 1) {
      const emptyAttempt = await httpReq(`${baseUrl}/chat`, { headers: { authorization: emptyPwdHeader } });
      assert.equal(emptyAttempt.status, 401);
    }
    const stillAllowed = await httpReq(`${baseUrl}/chat`, { headers: { authorization: authHeader } });
    assert.equal(stillAllowed.status, 200);
  } finally {
    bridge.stop();
    for (const s of sockets) s.destroy();
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test('buildUpstreamHeaders 在密码为空时不发送空密码 Basic Auth 头', () => {
  const target = new URL('https://example.com:8443/dsh/');
  const headersNoPwd = buildUpstreamHeaders({}, target, { basicAuth: { username: 'user', password: '' } });
  assert.equal(headersNoPwd.authorization, undefined);
  const headersWithPwd = buildUpstreamHeaders({}, target, { basicAuth: { username: 'user', password: 'secret' } });
  assert.equal(headersWithPwd.authorization, `Basic ${Buffer.from('user:secret').toString('base64')}`);
});
