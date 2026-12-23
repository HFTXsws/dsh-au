import http from 'node:http';
import { getLocalHostInfo } from './config-store.js';
import { createCookieJar, detectClientIpVersion, proxyHttpRequest, proxyWebSocketUpgrade, rejectUntrustedProxyOrigin } from './proxy-core.js';
import { logNet, sanitizePath } from './net-log.js';
import {
  LAN_SESSION_COOKIE_NAME,
  createLanAuthLimiter,
  createLanSessionStore,
  readBasicAuthPassword,
  readLanSessionCookie,
  stripLanSessionCookie,
  verifyLanPassword,
} from './lan-auth.js';

// 桥接诊断阈值：超过 SLOW_MS 记慢请求；超过 STALL_MS 仍无上游响应记“卡住”。
const SLOW_MS = 2000;
const STALL_MS = 5000;
const MAX_LOGIN_BODY_BYTES = 4096;

/**
 * 本机局域网桥接服务 (0.0.0.0:<bridgePort>)：
 * - 响应 /__dsh_au_ping 供局域网其他电脑自发现与状态同步
 * - 自动通过宿主 connection.authenticatedUrl 换取本机 BrowserAuth 会话 Cookie
 * - 校验局域网接入密码（Basic Auth，账号任意）后，把 HTTP 与 WebSocket 请求桥接到本机 127.0.0.1:<localDshPort>
 */
export function createLanBridge({ instanceId, preferredPort, getLanShareEnabled, getLanPasswordHash, getLocalDshTarget, getStatus, getDeviceId, getAllowedOrigins }) {
  const cookieJar = createCookieJar();
  let server = null;
  let boundPort = 0;
  let bootstrappedAuthUrl = '';
  let bootstrapPromise = null;
  const authLimiter = createLanAuthLimiter();
  const sessionStore = createLanSessionStore();

  /** 提取脱敏后的失败请求来源特征，便于定位是本机、对端电脑还是手机浏览器在重复发错密码（绝不落盘密码或凭证）。 */
  function authFailureDetails(req, ip, password) {
    const xff = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    const xRealIp = String(req.headers?.['x-real-ip'] || '').trim();
    const forwardedFor = (xff || xRealIp).slice(0, 64);
    const userAgent = String(req.headers?.['user-agent'] || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 96);
    const viaProxy = Boolean(forwardedFor || req.headers?.via || req.headers?.['x-forwarded-proto']);
    return {
      remote: ip,
      path: sanitizePath(req.url),
      method: String(req.method || 'GET').slice(0, 16),
      viaProxy,
      emptyPassword: password === '',
      ...(forwardedFor ? { forwardedFor } : {}),
      ...(userAgent ? { userAgent } : {}),
    };
  }

  /**
   * 局域网接入密码校验：
   * 1. 未设置密码 → 一律拒绝（不允许免密）；
   * 2. 携带有效会话 Cookie（且密码哈希未变更）→ 剥离会话 Cookie 后直接放行；
   * 3. 否则走同一来源限速 + Basic Auth 校验，通过后删除 Authorization 头。
   * 返回 'ok' | 'no_password' | 'locked' | 'denied'。
   */
  function checkLanAuth(req) {
    const stored = getLanPasswordHash?.() || '';
    if (!stored) return 'no_password';
    const sid = readLanSessionCookie(req.headers?.cookie);
    if (sid && sessionStore.verify(sid, stored)) {
      const stripped = stripLanSessionCookie(req.headers?.cookie);
      if (stripped) req.headers.cookie = stripped;
      else delete req.headers.cookie;
      delete req.headers.authorization;
      return 'ok';
    }
    const ip = req.socket?.remoteAddress || '';
    if (authLimiter.isLocked(ip)) return 'locked';
    const password = readBasicAuthPassword(req.headers?.authorization);
    if (password === null) return 'denied';
    if (password === '') {
      // 未填密码只填了用户名时客户端会带空密码，仍拒绝访问但不拉黑共享源 IP，避免公网入口被连坐成 429。
      logNet('bridge.auth_failed', authFailureDetails(req, ip, password));
      return 'denied';
    }
    if (!verifyLanPassword(password, stored)) {
      authLimiter.fail(ip);
      logNet('bridge.auth_failed', authFailureDetails(req, ip, password));
      return 'denied';
    }
    authLimiter.succeed(ip);
    if (sid && req.headers?.cookie) {
      const stripped = stripLanSessionCookie(req.headers.cookie);
      if (stripped) req.headers.cookie = stripped;
      else delete req.headers.cookie;
    }
    delete req.headers.authorization;
    return 'ok';
  }

  /** 把校验失败写成 HTTP 响应；denied 带 WWW-Authenticate，浏览器会弹出密码框。 */
  function rejectLanAuth(res, result) {
    const headers = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };
    if (result === 'no_password') {
      res.writeHead(403, headers);
      res.end('本机尚未设置局域网接入密码，请先在 dsh-au「设备与连接路径」里设置');
    } else if (result === 'locked') {
      res.writeHead(429, headers);
      res.end('密码错误次数过多，请稍后再试');
    } else {
      res.writeHead(401, { ...headers, 'www-authenticate': 'Basic realm="dsh-au LAN", charset="UTF-8"' });
      res.end('需要局域网接入密码');
    }
  }

  /** 桥接禁止转发的路径：兼容 /dsh/ 等子路径部署，大小写与重复斜杠都按同一路径处理。 */
  function isBridgeBlockedPath(rawUrl) {
    // 直接截取原始请求路径；用 URL 解析会把 //dsh-au/... 误当成主机名。
    const pathname = String(rawUrl || '/').split(/[?#]/)[0];
    let decoded = pathname;
    try { decoded = decodeURIComponent(pathname); } catch { return true; }
    const normalized = decoded.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
    return normalized.endsWith('/dsh-au/connect');
  }

  /** 判断是否为会话换票入口（兼容子路径部署，匹配 pathname 末尾 /__dsh_au_login）。 */
  function isLanLoginPath(rawUrl) {
    const pathname = String(rawUrl || '/').split(/[?#]/)[0];
    let decoded = pathname;
    try { decoded = decodeURIComponent(pathname); } catch { return false; }
    const normalized = decoded.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    return normalized.endsWith('/__dsh_au_login');
  }

  /** 读取最多 MAX_LOGIN_BODY_BYTES 字节的 JSON 请求体，超限或解析失败返回 null。 */
  function readJsonBody(req, maxBytes = MAX_LOGIN_BODY_BYTES) {
    return new Promise((resolve) => {
      const chunks = [];
      let total = 0;
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      req.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total > maxBytes) {
          req.resume?.();
          done(null);
          return;
        }
        chunks.push(chunk);
      });
      req.once('end', () => {
        if (settled) return;
        if (total === 0) { done(null); return; }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks, total).toString('utf8'));
          done(parsed && typeof parsed === 'object' ? parsed : null);
        } catch {
          done(null);
        }
      });
      req.once('error', () => done(null));
      req.once('aborted', () => done(null));
    });
  }

  /** 处理 POST /__dsh_au_login：验证局域网密码并签发 HttpOnly 会话 Cookie（不发 WWW-Authenticate）。 */
  async function handleLanLogin(req, res) {
    const reqOrigin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
    const baseHeaders = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(reqOrigin ? {
        'access-control-allow-origin': reqOrigin,
        'access-control-allow-credentials': 'true',
        vary: 'Origin',
      } : {}),
    };
    if (!getLanShareEnabled()) {
      req.resume?.();
      res.writeHead(403, baseHeaders);
      res.end(JSON.stringify({ ok: false, disabled: true }));
      return;
    }
    const stored = getLanPasswordHash?.() || '';
    if (!stored) {
      req.resume?.();
      res.writeHead(403, baseHeaders);
      res.end(JSON.stringify({ ok: false, error: 'no_password' }));
      return;
    }
    const ip = req.socket?.remoteAddress || '';
    if (authLimiter.isLocked(ip)) {
      req.resume?.();
      res.writeHead(429, baseHeaders);
      res.end(JSON.stringify({ ok: false, error: 'locked' }));
      return;
    }
    let password = readBasicAuthPassword(req.headers?.authorization);
    if (password === null || password === '') {
      const body = await readJsonBody(req, MAX_LOGIN_BODY_BYTES);
      if (res.writableEnded || res.destroyed) return;
      if (body && typeof body.password === 'string') {
        password = body.password;
      }
    } else {
      req.resume?.();
    }
    if (typeof password !== 'string' || !verifyLanPassword(password, stored)) {
      authLimiter.fail(ip);
      logNet('bridge.auth_failed', authFailureDetails(req, ip, password));
      res.writeHead(401, baseHeaders);
      res.end(JSON.stringify({ ok: false, error: 'invalid_credentials' }));
      return;
    }
    authLimiter.succeed(ip);
    const token = sessionStore.issue(stored);
    const isHttps = Boolean(req.socket?.encrypted) || String(req.headers?.['x-forwarded-proto'] || '').toLowerCase().includes('https');
    res.writeHead(200, {
      ...baseHeaders,
      'set-cookie': `${LAN_SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${isHttps ? '; Secure' : ''}`,
    });
    res.end(JSON.stringify({ ok: true }));
  }

  /** 与远程池共享宿主的显式可信入口；注册 hostname 必须由宿主配置授信，不从 Host 猜。 */
  function trustedOrigins(localOrigin) {
    const origins = localOrigin ? [localOrigin] : [];
    try {
      const configured = getAllowedOrigins?.();
      if (Array.isArray(configured)) origins.push(...configured);
    } catch {}
    return origins;
  }

  /** 单飞换取本机 BrowserAuth / Token 会话 Cookie；若未拿到 Cookie 则不缓存，避免永久卡死在 401。 */
  async function ensureLocalSessionCookie(targetOrigin) {
    const { authUrl } = getLocalDshTarget();
    if (!authUrl) return;
    if (bootstrappedAuthUrl === authUrl) return;
    if (bootstrapPromise) {
      await bootstrapPromise;
      return;
    }
    bootstrapPromise = new Promise((resolve) => {
      const req = http.get(authUrl, { headers: { host: new URL(targetOrigin).host } }, (res) => {
        const setCookie = res.headers['set-cookie'];
        const hasCookie = Boolean(setCookie && (!Array.isArray(setCookie) || setCookie.length > 0));
        if (hasCookie) cookieJar.capture(setCookie);
        res.resume();
        const status = res.statusCode || 0;
        if (hasCookie || (status >= 200 && status < 300)) {
          bootstrappedAuthUrl = authUrl;
        } else {
          bootstrappedAuthUrl = '';
          if (status >= 400) logNet('bridge.bootstrap_error', { errorCode: `HTTP_${status}` });
        }
        resolve();
      });
      req.on('error', (err) => {
        // 换取本机会话失败会让后续转发全部 401/挂起，单独记录便于定位。
        logNet('bridge.bootstrap_error', { errorCode: err?.code || 'ERROR' });
        bootstrappedAuthUrl = '';
        resolve();
      });
    }).finally(() => {
      bootstrapPromise = null;
    });
    await bootstrapPromise;
  }

  function handleRequest(req, res) {
    // 探测当前请求的客户端 IP 版本
    const clientIpVersion = detectClientIpVersion(req.headers, req.socket?.remoteAddress);

    if (req.url?.startsWith('/__dsh_au_ping')) {
      if (!getLanShareEnabled()) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, disabled: true }));
        return;
      }
      const { hostname } = getLocalHostInfo();
      const { status, statusV2, runningCount, waitingCount } = getStatus();
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      // deviceId 是云清单里的设备绑定，不含密码；扫描端靠它把探测地址写到对应 lan 路径。
      // status / runningCount 保持旧四值语义供旧设备读取，statusV2 / waitingCount 是新版设备可选读取的扩展。
      res.end(JSON.stringify({
        ok: true,
        dshAu: true,
        instanceId,
        deviceId: getDeviceId?.() || '',
        hostname,
        status,
        statusV2,
        runningCount,
        waitingCount,
        bridgePort: boundPort,
        // 告知扫描端本机需要密码，便于提示补填。
        authRequired: true,
      }));
      return;
    }
    if (!getLanShareEnabled()) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('本机已关闭局域网接入（可在 dsh-au「设备与连接路径」里开启）');
      return;
    }
    // 跳转接口会在响应里带出已保存的远端凭据，只允许本机直接访问，局域网桥接一律拒绝。
    if (isBridgeBlockedPath(req.url)) {
      logNet('bridge.blocked_path', { path: sanitizePath(req.url) });
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('该接口不允许通过局域网接入访问');
      return;
    }
    const { origin } = getLocalDshTarget();
    const allowedOrigins = trustedOrigins(origin);
    // 必须先拒绝外来网页，再换取本机 BrowserAuth 会话；core 转发时仍会复核。
    if (rejectUntrustedProxyOrigin(req, res, allowedOrigins)) return;
    if (req.method === 'POST' && isLanLoginPath(req.url)) {
      void handleLanLogin(req, res);
      return;
    }
    // 来源可信后再校验局域网接入密码，通过后才换取本机会话并转发。
    const authResult = checkLanAuth(req);
    if (authResult !== 'ok') { rejectLanAuth(res, authResult); return; }
    if (!origin) {
      logNet('bridge.no_local_dsh', { path: sanitizePath(req.url) });
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('本机 DSH 服务端口尚未就绪');
      return;
    }
    const trace = createRequestTrace(req, res);
    void ensureLocalSessionCookie(origin).then(() => {
      trace.mark('bootstrap_done');
      // 透传 clientIpVersion，供 proxy-core 注入安全的内部客户端 IP 版本头
      proxyHttpRequest(req, res, origin, { cookieJar, allowedOrigins, onTrace: trace.onUpstream, clientIpVersion });
    });
  }

  /**
   * 单个桥接请求的诊断追踪，用阶段区分“卡在哪一层”：
   * - bootstrap：等待换取本机 BrowserAuth Cookie；
   * - upstream：已转发给本机 DSH，等待首包。
   * 正常快速请求不落盘；慢请求、出错、超过 STALL_MS 仍未响应、调用方提前断开才记录。
   */
  function createRequestTrace(req, res) {
    const startedAt = Date.now();
    const path = sanitizePath(req.url);
    const remote = req.socket?.remoteAddress || '';
    let stage = 'bootstrap';
    let bootstrapMs = -1;
    let responded = false;
    const elapsed = () => Date.now() - startedAt;
    const stallTimer = setTimeout(() => {
      logNet('bridge.stalled', { path, method: req.method, remote, stage, bootstrapMs, elapsedMs: elapsed() });
    }, STALL_MS);
    stallTimer.unref?.();
    res.on('close', () => {
      clearTimeout(stallTimer);
      // 未拿到上游响应就被关闭：通常是对端探测超时放弃，正是“局域网无法访问”的现场。
      if (!responded) logNet('bridge.aborted', { path, method: req.method, remote, stage, bootstrapMs, elapsedMs: elapsed() });
    });
    return {
      mark(name) {
        if (name === 'bootstrap_done') {
          bootstrapMs = elapsed();
          stage = 'upstream';
          if (bootstrapMs >= SLOW_MS) logNet('bridge.bootstrap_slow', { path, bootstrapMs, authed: Boolean(bootstrappedAuthUrl) });
        }
      },
      onUpstream(kind, info) {
        responded = true;
        clearTimeout(stallTimer);
        if (kind === 'response' && info?.statusCode === 401) {
          bootstrappedAuthUrl = '';
        }
        const totalMs = elapsed();
        if (kind === 'error') logNet('bridge.upstream_error', { path, method: req.method, remote, bootstrapMs, elapsedMs: totalMs, ...info });
        else if (totalMs >= SLOW_MS) logNet('bridge.slow', { path, method: req.method, remote, bootstrapMs, elapsedMs: totalMs, ...info });
      },
    };
  }

  return {
    async start() {
      if (server) return boundPort;
      for (let offset = 0; offset < 20; offset += 1) {
        const tryPort = preferredPort + offset;
        const ok = await new Promise((resolve) => {
          const srv = http.createServer(handleRequest);
          srv.on('upgrade', (req, socket, head) => {
            if (!getLanShareEnabled()) { socket.destroy(); return; }
            const { origin } = getLocalDshTarget();
            const allowedOrigins = trustedOrigins(origin);
            if (rejectUntrustedProxyOrigin(req, socket, allowedOrigins)) return;
            // WebSocket 同样需要密码；失败直接断开，不进入转发。
            if (checkLanAuth(req) !== 'ok') { socket.destroy(); return; }
            if (!origin) { socket.destroy(); return; }
            void ensureLocalSessionCookie(origin).then(() => {
              proxyWebSocketUpgrade(req, socket, head, origin, { cookieJar, allowedOrigins });
            });
          });
          srv.once('error', () => resolve(false));
          srv.listen(tryPort, '0.0.0.0', () => {
            server = srv;
            boundPort = srv.address().port;
            resolve(true);
          });
        });
        if (ok) return boundPort;
      }
      return 0;
    },
    getPort: () => boundPort,
    stop() {
      if (server) {
        try {
          server.closeAllConnections?.();
          server.close();
        } catch {}
        server = null;
        boundPort = 0;
      }
    },
  };
}
