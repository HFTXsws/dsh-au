#!/usr/bin/env node
/**
 * dsh-au 后台故障注入压测沙盒 + 真实网络日志一键体检脚本。
 *
 * 用法：
 *   node scripts/sandbox-bench.mjs diagnose [--log <path>] [--json]
 *   node scripts/sandbox-bench.mjs bench [--json]
 *   node scripts/sandbox-bench.mjs [--json]
 */
import http from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveNetLogPath } from '../lib/net-log.js';
import { createRemoteProxyPool } from '../lib/remote-proxy-pool.js';
import { createSessionPreloadCache } from '../lib/session-preload.js';
import { createStatusTracker } from '../lib/status-tracker.js';
import { proxyHttpRequest } from '../lib/proxy-core.js';
import { registerTodoRoutes } from '../lib/todo/index.js';

const __filename = fileURLToPath(import.meta.url);
const LEVEL_RANK = { ok: 0, warn: 1, fail: 2 };

function maxLevel(...levels) {
  let best = 'ok';
  for (const level of levels) {
    if ((LEVEL_RANK[level] ?? 0) > (LEVEL_RANK[best] ?? 0)) best = level;
  }
  return best;
}

function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function roundRatio(numerator, denominator) {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 10000) / 10000;
}

function sanitizeDiagnosticToken(raw, fallback = 'unknown') {
  const text = String(raw ?? '').trim();
  if (!text) return fallback;
  if (/(password|passwd|secret|cookie|authorization|token=|bearer\s)/i.test(text)) return 'redacted';
  if (/^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?$/.test(text) || /^\[?[0-9a-f:]{3,}\]?(?::\d+)?$/i.test(text)) {
    return 'ip-redacted';
  }
  if (/^https?:\/\//i.test(text) || /\.[a-z]{2,}(?::\d+)?(?:\/|$)/i.test(text)) {
    return 'url-redacted';
  }
  const clean = text.replace(/[^A-Za-z0-9._:/-]/g, '_').slice(0, 64);
  return clean || fallback;
}

function anonymizeKey(raw, prefix = 'id') {
  const text = String(raw ?? '').trim();
  if (!text) return `${prefix}-none`;
  const digest = createHash('sha256').update(text).digest('hex').slice(0, 8);
  return `${prefix}-${digest}`;
}

function parseLogEntries(lines) {
  const entries = [];
  let invalidLines = 0;
  for (const rawLine of Array.isArray(lines) ? lines : []) {
    if (typeof rawLine !== 'string') continue;
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') entries.push(parsed);
      else invalidLines += 1;
    } catch {
      invalidLines += 1;
    }
  }
  return { entries, invalidLines };
}

function topCountList(map, limit = 5) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([reason, count]) => ({ reason, count }));
}

export function analyzeNetLogLines(lines = []) {
  const { entries, invalidLines } = parseLogEntries(lines);

  // 1. unknownBurst: client.unknown 总数与 session-sort-diag 刷屏次数
  let unknownCount = 0;
  let sessionSortDiagCount = 0;
  for (const item of entries) {
    if (item.event === 'client.unknown') {
      unknownCount += 1;
      if (item.reason === 'session-sort-diag' || item.stage === 'session-sort-diag') {
        sessionSortDiagCount += 1;
      }
    } else if (item.event === 'client.session-sort-diag') {
      sessionSortDiagCount += 1;
    }
  }
  const unknownBurstLevel = (unknownCount >= 20 || sessionSortDiagCount >= 10)
    ? 'fail'
    : (unknownCount > 0 || sessionSortDiagCount > 0 ? 'warn' : 'ok');

  // 2. authFlood: bridge.auth_failed 总数与按分钟峰值
  let authFailedTotal = 0;
  const authByMinute = new Map();
  for (const item of entries) {
    if (item.event !== 'bridge.auth_failed') continue;
    authFailedTotal += 1;
    const ms = Date.parse(item.ts || '');
    const bucket = Number.isFinite(ms) ? Math.floor(ms / 60_000) : 'unknown';
    authByMinute.set(bucket, (authByMinute.get(bucket) || 0) + 1);
  }
  let authPeakPerMinute = 0;
  for (const [bucket, count] of authByMinute.entries()) {
    if (bucket !== 'unknown' && count > authPeakPerMinute) authPeakPerMinute = count;
  }
  if (authPeakPerMinute === 0 && authByMinute.has('unknown')) {
    authPeakPerMinute = authByMinute.get('unknown');
  }
  const authFloodLevel = (authPeakPerMinute >= 20 || authFailedTotal >= 100)
    ? 'fail'
    : (authFailedTotal > 0 ? 'warn' : 'ok');

  // 3. probeHealth: probe.change 中 status_miss/unknown 占比，以及 route.change 30s 内往返横跳次数
  let probeChangeTotal = 0;
  let statusMissCount = 0;
  let probeUnknownCount = 0;
  let probeDegradedCount = 0;
  const routeEventsByDevice = new Map();
  for (let i = 0; i < entries.length; i += 1) {
    const item = entries[i];
    if (item.event === 'probe.change') {
      probeChangeTotal += 1;
      const isMiss = item.stage === 'status_miss' || item.to === 'status_miss';
      const isUnknown = item.to === 'unknown';
      if (isMiss) statusMissCount += 1;
      if (isUnknown) probeUnknownCount += 1;
      if (isMiss || isUnknown) probeDegradedCount += 1;
    } else if (item.event === 'route.change') {
      const devKey = anonymizeKey(item.deviceId || 'default', 'dev');
      if (!routeEventsByDevice.has(devKey)) routeEventsByDevice.set(devKey, []);
      const ms = Date.parse(item.ts || '');
      routeEventsByDevice.get(devKey).push({
        tsMs: Number.isFinite(ms) ? ms : i * 1000,
        from: sanitizeDiagnosticToken(item.from || item.fromRouteId || '', ''),
        to: sanitizeDiagnosticToken(item.to || item.toRouteId || item.routeId || '', ''),
      });
    }
  }
  let flapCount = 0;
  let routeChangeTotal = 0;
  for (const list of routeEventsByDevice.values()) {
    list.sort((a, b) => a.tsMs - b.tsMs);
    routeChangeTotal += list.length;
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const curr = list[i];
      if (
        prev.from && prev.to && prev.from !== prev.to
        && curr.from === prev.to && curr.to === prev.from
        && (curr.tsMs - prev.tsMs) <= 30_000
      ) {
        flapCount += 1;
      }
    }
  }
  const degradedRatio = roundRatio(probeDegradedCount, probeChangeTotal);
  const probeHealthLevel = (flapCount >= 3 || (probeChangeTotal >= 5 && degradedRatio >= 0.5))
    ? 'fail'
    : (flapCount > 0 || statusMissCount > 0 || probeUnknownCount > 0 ? 'warn' : 'ok');

  // 4. preloadEfficiency: client.session-preload 与 session.preload 命中率、skipped/timeout 原因 Top 分布
  const clientPreload = { total: 0, ready: 0, skipped: 0, timeout: 0, error: 0, unsupported: 0, cacheHitStageCount: 0 };
  const backendPreload = { total: 0, ready: 0, skipped: 0, failed: 0, unsupported: 0 };
  const preloadMissReasons = new Map();
  for (const item of entries) {
    if (item.event === 'client.session-preload') {
      clientPreload.total += 1;
      const res = item.result || '';
      if (res === 'ready') clientPreload.ready += 1;
      else if (res === 'skipped') clientPreload.skipped += 1;
      else if (res === 'timeout') clientPreload.timeout += 1;
      else if (res === 'unsupported') clientPreload.unsupported += 1;
      else clientPreload.error += 1;
      if (res === 'skipped' || res === 'timeout' || res === 'error') {
        const reason = sanitizeDiagnosticToken(item.reason || res, res);
        preloadMissReasons.set(reason, (preloadMissReasons.get(reason) || 0) + 1);
      }
    } else if (item.event === 'client.session-preload-stage') {
      if (item.cacheHit === true || item.stage === 'cache-hit') {
        clientPreload.cacheHitStageCount += 1;
      }
    } else if (item.event === 'session.preload') {
      backendPreload.total += 1;
      const res = item.result || '';
      if (res === 'ready') backendPreload.ready += 1;
      else if (res === 'skipped') backendPreload.skipped += 1;
      else if (res === 'unsupported') backendPreload.unsupported += 1;
      else backendPreload.failed += 1;
      if (res === 'skipped' || res === 'failed') {
        const reason = sanitizeDiagnosticToken(item.reason || res, `backend:${res}`);
        preloadMissReasons.set(reason, (preloadMissReasons.get(reason) || 0) + 1);
      }
    }
  }
  const preloadTotal = clientPreload.total + backendPreload.total;
  const preloadReady = clientPreload.ready + backendPreload.ready;
  const preloadHitRate = preloadTotal ? roundRatio(preloadReady, preloadTotal) : null;
  const preloadEfficiencyLevel = (preloadTotal >= 5 && preloadHitRate < 0.3) || clientPreload.timeout >= 5
    ? 'fail'
    : (preloadTotal > 0 && (preloadHitRate < 0.7 || clientPreload.timeout > 0) ? 'warn' : 'ok');

  // 5. sessionOpenLatency: client.session-open 中 follow-settled / window-ready 的样本数、P50/P95 耗时与 cacheHit 命中率
  const followSettledLatencies = [];
  const windowReadyLatencies = [];
  const combinedOpenLatencies = [];
  let openTotal = 0;
  let followCacheHitKnown = 0;
  let followCacheHitTrue = 0;
  let allCacheHitKnown = 0;
  let allCacheHitTrue = 0;
  for (const item of entries) {
    if (item.event !== 'client.session-open') continue;
    openTotal += 1;
    const ms = Number(item.elapsedMs);
    if (item.stage === 'follow-settled' && Number.isFinite(ms) && ms >= 0) {
      followSettledLatencies.push(ms);
      combinedOpenLatencies.push(ms);
    } else if (item.stage === 'window-ready' && Number.isFinite(ms) && ms >= 0) {
      windowReadyLatencies.push(ms);
      combinedOpenLatencies.push(ms);
    }
    if (typeof item.cacheHit === 'boolean') {
      allCacheHitKnown += 1;
      if (item.cacheHit) allCacheHitTrue += 1;
      if (item.stage === 'follow-settled' || item.stage === 'window-ready') {
        followCacheHitKnown += 1;
        if (item.cacheHit) followCacheHitTrue += 1;
      }
    }
  }
  const primaryLatencies = followSettledLatencies.length ? followSettledLatencies : combinedOpenLatencies;
  const openP50Ms = percentile(primaryLatencies, 50);
  const openP95Ms = percentile(primaryLatencies, 95);
  const cacheHitDenom = followCacheHitKnown || allCacheHitKnown;
  const cacheHitNum = followCacheHitKnown ? followCacheHitTrue : allCacheHitTrue;
  const openCacheHitRate = cacheHitDenom ? roundRatio(cacheHitNum, cacheHitDenom) : null;
  const sessionOpenLevel = (openP95Ms !== null && openP95Ms > 5000)
    ? 'fail'
    : ((openP95Ms !== null && openP95Ms > 2000) ? 'warn' : 'ok');

  // 6. disconnects: remote.http.error/pending/aborted (区分 /plugins/events SSE 与普通请求) 与 remote.ws.close/error/rejected
  const httpStats = {
    total: 0,
    error: 0,
    pending: 0,
    aborted: 0,
    sse: { total: 0, error: 0, pending: 0, aborted: 0 },
    normal: { total: 0, error: 0, pending: 0, aborted: 0 },
  };
  const wsStats = { total: 0, close: 0, error: 0, rejected: 0 };
  const wsReasonMap = new Map();
  for (const item of entries) {
    if (item.event === 'remote.http.error' || item.event === 'remote.http.pending' || item.event === 'remote.http.aborted') {
      const kind = item.event.slice('remote.http.'.length);
      const isSse = typeof item.path === 'string' && item.path.includes('/plugins/events');
      const bucket = isSse ? httpStats.sse : httpStats.normal;
      httpStats.total += 1;
      httpStats[kind] += 1;
      bucket.total += 1;
      bucket[kind] += 1;
    } else if (item.event === 'remote.ws.close' || item.event === 'remote.ws.error' || item.event === 'remote.ws.rejected') {
      const kind = item.event.slice('remote.ws.'.length);
      wsStats.total += 1;
      wsStats[kind] += 1;
      const reason = sanitizeDiagnosticToken(
        item.firstCause || item.errorCode || item.result || (item.httpStatus ? `http-${item.httpStatus}` : kind),
        kind,
      );
      wsReasonMap.set(reason, (wsReasonMap.get(reason) || 0) + 1);
    }
  }
  const anomalyDisconnects = httpStats.normal.error + httpStats.normal.aborted + wsStats.error + wsStats.rejected;
  const disconnectsLevel = anomalyDisconnects >= 10
    ? 'fail'
    : (httpStats.total > 0 || wsStats.error > 0 || wsStats.rejected > 0 || wsStats.total >= 10 ? 'warn' : 'ok');

  const overallLevel = maxLevel(
    unknownBurstLevel,
    authFloodLevel,
    probeHealthLevel,
    preloadEfficiencyLevel,
    sessionOpenLevel,
    disconnectsLevel,
  );

  return {
    totalEvents: entries.length,
    invalidLines,
    level: overallLevel,
    dimensions: {
      unknownBurst: {
        level: unknownBurstLevel,
        unknownCount,
        sessionSortDiagCount,
      },
      authFlood: {
        level: authFloodLevel,
        total: authFailedTotal,
        peakPerMinute: authPeakPerMinute,
      },
      probeHealth: {
        level: probeHealthLevel,
        probeChangeTotal,
        statusMissCount,
        unknownCount: probeUnknownCount,
        statusMissRatio: roundRatio(statusMissCount, probeChangeTotal),
        unknownRatio: roundRatio(probeUnknownCount, probeChangeTotal),
        degradedRatio,
        routeChangeTotal,
        flapCount,
      },
      preloadEfficiency: {
        level: preloadEfficiencyLevel,
        total: preloadTotal,
        ready: preloadReady,
        hitRate: preloadHitRate,
        client: {
          ...clientPreload,
          hitRate: clientPreload.total ? roundRatio(clientPreload.ready, clientPreload.total) : null,
        },
        backend: {
          ...backendPreload,
          hitRate: backendPreload.total ? roundRatio(backendPreload.ready, backendPreload.total) : null,
        },
        topReasons: topCountList(preloadMissReasons, 5),
      },
      sessionOpenLatency: {
        level: sessionOpenLevel,
        openEventsTotal: openTotal,
        sampleCount: followSettledLatencies.length + windowReadyLatencies.length,
        p50Ms: openP50Ms,
        p95Ms: openP95Ms,
        cacheHitRate: openCacheHitRate,
        cacheHitCount: cacheHitNum,
        cacheHitSamples: cacheHitDenom,
        followSettled: {
          count: followSettledLatencies.length,
          p50Ms: percentile(followSettledLatencies, 50),
          p95Ms: percentile(followSettledLatencies, 95),
        },
        windowReady: {
          count: windowReadyLatencies.length,
          p50Ms: percentile(windowReadyLatencies, 50),
          p95Ms: percentile(windowReadyLatencies, 95),
        },
      },
      disconnects: {
        level: disconnectsLevel,
        http: httpStats,
        ws: {
          ...wsStats,
          reasons: topCountList(wsReasonMap, 5),
        },
      },
    },
  };
}

export function resolveDefaultNetLogFile() {
  if (process.env.DSH_AU_NET_LOG) return process.env.DSH_AU_NET_LOG;
  const base = resolveNetLogPath();
  return base || path.join(homedir(), '.dsh', 'logs', 'dsh-au-net.jsonl');
}

export function diagnoseNetLogFile(logPath = resolveDefaultNetLogFile()) {
  const candidates = [`${logPath}.1`, logPath];
  const existingFiles = candidates.filter((file) => existsSync(file));
  if (existingFiles.length === 0) {
    return {
      exists: false,
      filesRead: 0,
      message: '未找到网络诊断日志文件（可使用 --log <path> 或设置 DSH_AU_NET_LOG）',
      analysis: null,
    };
  }
  const lines = [];
  for (const file of existingFiles) {
    const content = readFileSync(file, 'utf8');
    lines.push(...content.split('\n').filter(Boolean));
  }
  return {
    exists: true,
    filesRead: existingFiles.length,
    lineCount: lines.length,
    analysis: analyzeNetLogLines(lines),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function listenLocal(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

async function closeServer(server) {
  if (!server) return;
  try { server.closeAllConnections?.(); } catch {}
  await new Promise((resolve) => {
    try {
      server.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

function httpRequestOnce(url, { method = 'GET', body = null, agent = false, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const payload = body !== null ? JSON.stringify(body) : null;
    const headers = payload ? {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(payload)),
    } : {};
    const req = http.request({
      hostname: parsed.hostname,
      port: parsed.port,
      path: `${parsed.pathname}${parsed.search}`,
      method,
      headers,
      agent,
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
      res.on('error', reject);
    });
    req.once('timeout', () => {
      req.destroy(new Error('ETIMEDOUT'));
    });
    req.once('error', reject);
    if (payload) req.end(payload);
    else req.end();
  });
}

export async function runTcpReuseBench({ requestCount = 15, requestDelayMs = 30 } = {}) {
  let upstreamConnections = 0;
  let upstreamRequests = 0;
  const timers = new Set();
  const upstream = http.createServer((req, res) => {
    upstreamRequests += 1;
    const timer = setTimeout(() => {
      timers.delete(timer);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    }, requestDelayMs);
    timers.add(timer);
    res.once('close', () => {
      if (timers.has(timer)) {
        clearTimeout(timer);
        timers.delete(timer);
      }
    });
  });
  upstream.on('connection', () => {
    upstreamConnections += 1;
  });

  const pool = createRemoteProxyPool();
  const clientAgent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const port = await listenLocal(upstream);
    const entry = await pool.ensureProxy({
      id: 'bench-tcp',
      deviceId: 'demo-remote-tcp',
      name: '示例远端设备',
      url: `http://127.0.0.1:${port}/`,
      transport: 'lan',
      username: 'demo-user',
      password: 'demo-password',
    });
    const latencies = [];
    const startedAt = performance.now();
    for (let i = 0; i < requestCount; i += 1) {
      const t0 = performance.now();
      const res = await httpRequestOnce(`http://127.0.0.1:${entry.port}/api/ping`, { agent: clientAgent });
      if (res.statusCode !== 200) throw new Error(`unexpected status ${res.statusCode}`);
      latencies.push(Math.round((performance.now() - t0) * 100) / 100);
    }
    const totalMs = Math.round((performance.now() - startedAt) * 100) / 100;
    return {
      ok: upstreamRequests === requestCount,
      requests: requestCount,
      upstreamRequests,
      upstreamConnections,
      keepAliveEnabled: upstreamConnections < requestCount,
      reuseRatio: roundRatio(Math.max(0, requestCount - upstreamConnections), requestCount),
      totalMs,
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
    };
  } finally {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    clientAgent.destroy();
    pool.stopAll();
    await closeServer(upstream);
  }
}

export async function runSlowDeviceIsolationBench({ fastDelayMs = 15, slowDelayMs = 3500 } = {}) {
  const timers = new Set();
  const activeRequests = new Set();
  const now = Date.now();
  const fastCards = [1, 2, 3].map((idx) => ({
    sessionId: `demo-fast-s${idx}`,
    title: `示例快设备会话 ${idx}`,
    summary: '正常响应测试卡片',
    workspace: 'demo-workspace',
    updatedAt: now - idx * 1000,
    status: 'idle',
  }));

  const fastServer = http.createServer((req, res) => {
    req.resume();
    const timer = setTimeout(() => {
      timers.delete(timer);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, cards: fastCards, workspaces: [], hiddenSessionIds: [] }));
    }, fastDelayMs);
    timers.add(timer);
    res.once('close', () => {
      if (timers.has(timer)) {
        clearTimeout(timer);
        timers.delete(timer);
      }
    });
  });

  const slowServer = http.createServer((req, res) => {
    req.resume();
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!res.writableEnded) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          cards: [{ sessionId: 'demo-slow-s1', title: '示例慢设备会话', summary: '慢远端', updatedAt: now - 5000, status: 'idle' }],
          workspaces: [],
          hiddenSessionIds: [],
        }));
      }
    }, slowDelayMs);
    timers.add(timer);
    res.once('close', () => {
      if (timers.has(timer)) {
        clearTimeout(timer);
        timers.delete(timer);
      }
    });
  });

  let disposeRoutes = null;
  try {
    const [fastPort, slowPort] = await Promise.all([listenLocal(fastServer), listenLocal(slowServer)]);
    const portByDevice = new Map([
      ['demo-fast', fastPort],
      ['demo-slow', slowPort],
    ]);

    let capturedHandler = null;
    const mockServer = {
      register(def) {
        if (def?.path === '/dsh-au-todo/api') capturedHandler = def.handler;
        return () => { capturedHandler = null; };
      },
    };
    const bridge = {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: '示例本机' }),
      listLocalSessions: async () => [],
      listLocalWorkspaces: async () => [],
      getDevices: async () => [
        { deviceId: 'demo-fast', name: '示例快设备', online: true, status: 'idle' },
        { deviceId: 'demo-slow', name: '示例慢黑洞设备', online: true, status: 'idle' },
      ],
      requestDevice: (deviceId, reqPath, body) => new Promise((resolve) => {
        const port = portByDevice.get(deviceId);
        if (!port) {
          resolve({ ok: false, error: 'unknown device' });
          return;
        }
        const serialized = JSON.stringify(body || {});
        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: reqPath,
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(serialized)),
          },
          agent: false,
        }, (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => { raw += chunk; });
          res.on('end', () => {
            activeRequests.delete(req);
            try { resolve(JSON.parse(raw)); } catch { resolve({ ok: false, httpStatus: res.statusCode || 0 }); }
          });
        });
        activeRequests.add(req);
        req.once('error', () => {
          activeRequests.delete(req);
          resolve({ ok: false, error: 'request failed' });
        });
        req.end(serialized);
      }),
    };

    disposeRoutes = registerTodoRoutes({ server: mockServer, bridge });
    if (!capturedHandler) throw new Error('registerTodoRoutes did not register handler');

    const { PassThrough } = await import('node:stream');
    const callGetState = () => new Promise((resolve) => {
      const fakeReq = new PassThrough();
      fakeReq.method = 'POST';
      fakeReq.end(JSON.stringify({ action: 'getState' }));
      const t0 = performance.now();
      const fakeRes = {
        writeHead() {},
        end(raw) {
          const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
          let payload = {};
          try { payload = JSON.parse(raw); } catch {}
          resolve({ payload, elapsedMs });
        },
      };
      void Promise.resolve(capturedHandler(fakeReq, fakeRes));
    });

    // 第 1 轮冷启动：校验超时预算截断慢黑洞（不被 3500ms 拖死）；第 2 轮 SWR：慢设备已进退避窗口，快设备毫秒级返回。
    const first = await callGetState();
    const second = await callGetState();
    const responsePayload = second.payload;
    const cards = Array.isArray(responsePayload?.cards) ? responsePayload.cards : [];
    const fastCardsReturned = cards.filter((c) => c.deviceId === 'demo-fast').length;
    const slowCardsReturned = cards.filter((c) => c.deviceId === 'demo-slow').length;
    const elapsedMs = second.elapsedMs;

    return {
      ok: responsePayload?.ok === true && fastCardsReturned === fastCards.length,
      fastDelayMs,
      slowDelayMs,
      coldBudgetMs: first.elapsedMs,
      elapsedMs,
      fastCardsReturned,
      fastCardsExpected: fastCards.length,
      slowCardsReturned,
      isolated: first.elapsedMs < slowDelayMs * 0.75 && second.elapsedMs < 300,
    };
  } finally {
    for (const req of activeRequests) {
      try { req.destroy(); } catch {}
    }
    activeRequests.clear();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    try { disposeRoutes?.(); } catch {}
    await Promise.all([closeServer(fastServer), closeServer(slowServer)]);
  }
}

export async function runAuthCircuitBreakerBench({ rounds = 5 } = {}) {
  let upstreamHits = 0;
  const upstream = http.createServer((req, res) => {
    req.resume();
    upstreamHits += 1;
    res.writeHead(401, { 'www-authenticate': 'Basic realm="dsh-au-sandbox"' });
    res.end('Unauthorized');
  });

  const pool = createRemoteProxyPool();
  try {
    const port = await listenLocal(upstream);
    const remote = {
      id: 'bench-auth',
      deviceId: 'demo-auth-device',
      name: '示例鉴权失败设备',
      url: `http://127.0.0.1:${port}/`,
      transport: 'lan',
      username: 'demo-user',
      password: 'wrong-demo-password',
    };
    for (let i = 0; i < rounds; i += 1) {
      await pool.probeAll([remote]);
    }
    const views = await pool.syncRemotes([remote]);
    const finalStatus = views[0]?.status || 'unknown';
    return {
      ok: upstreamHits >= 1,
      rounds,
      upstreamHits,
      circuitBroken: upstreamHits < rounds,
      finalStatus,
    };
  } finally {
    pool.stopAll();
    await closeServer(upstream);
  }
}

export async function runPreloadCacheBench({ sessionCount = 10, observeDelayMs = 8 } = {}) {
  const now = Date.now();
  let observeCalls = 0;
  let cacheHitDiagnostics = 0;
  const sessions = [];
  for (let i = 0; i < sessionCount; i += 1) {
    const sessionId = `demo-preload-s${String(i + 1).padStart(2, '0')}`;
    sessions.push({
      sessionId,
      updatedAt: now - (i + 1) * 60_000,
    });
  }

  const records = sessions.map((item, idx) => ({
    header: { id: item.sessionId, workspaceId: 'demo-ws-1', createdAt: item.updatedAt - 10_000 },
    formatStatus: 'current',
    revision: `rev-${idx + 1}`,
    projections: { values: { sessionListMetadata: { lastPromptAt: item.updatedAt } } },
  }));
  const recordMap = new Map(records.map((r, idx) => [r.header.id, { record: r, updatedAt: sessions[idx].updatedAt }]));

  const ctx = {
    get(name) {
      if (name === 'sessionQuery') {
        return {
          listSessions: async () => records,
          observeSession: async (sessionId) => {
            observeCalls += 1;
            await sleep(observeDelayMs);
            const item = recordMap.get(sessionId);
            const obs = {
              events: [{ type: 'user/message', time: item?.updatedAt ?? now }],
              cursor: 10,
              revision: item?.record?.revision || 'rev-1',
            };
            if (typeof Symbol.dispose === 'symbol') {
              obs[Symbol.dispose] = () => {};
            }
            return obs;
          },
        };
      }
      if (name === 'sessionPersistence') {
        return {
          stat: async (sessionId) => ({
            header: { id: sessionId },
            revision: recordMap.get(sessionId)?.record?.revision || 'rev-1',
            formatStatus: 'current',
          }),
        };
      }
      if (name === 'workspaceRegistry') {
        return {
          archivedSessionIds: [],
          list: () => [{ workspaceId: 'demo-ws-1', sessionIds: sessions.map((s) => s.sessionId) }],
        };
      }
      return null;
    },
  };

  const cache = createSessionPreloadCache({
    ctx,
    onDiagnostic: (diag) => {
      if (diag?.stage === 'cache-hit' && diag?.cacheHit === true) {
        cacheHitDiagnostics += 1;
      }
    },
  });

  try {
    const coldLatencies = [];
    for (let i = 0; i < sessions.length; i += 1) {
      const t0 = performance.now();
      const res = await cache.preload({
        sessionId: sessions[i].sessionId,
        clientId: 'bench-client',
        requestId: `req-cold-${i}`,
        updatedAt: sessions[i].updatedAt,
      });
      if (res.result !== 'ready') throw new Error(`cold preload failed: ${res.result}`);
      coldLatencies.push(Math.round((performance.now() - t0) * 100) / 100);
    }

    const warmLatencies = [];
    let warmHits = 0;
    for (let i = 0; i < sessions.length; i += 1) {
      const t0 = performance.now();
      const res = await cache.preload({
        sessionId: sessions[i].sessionId,
        clientId: 'bench-client',
        requestId: `req-warm-${i}`,
        updatedAt: sessions[i].updatedAt,
      });
      if (res.result === 'ready') warmHits += 1;
      warmLatencies.push(Math.round((performance.now() - t0) * 100) / 100);
    }

    return {
      ok: warmHits === sessionCount && observeCalls === sessionCount,
      sessionCount,
      observeCalls,
      warmHits,
      cacheHitDiagnostics,
      hitRate: roundRatio(warmHits, sessionCount),
      coldP50Ms: percentile(coldLatencies, 50),
      coldP95Ms: percentile(coldLatencies, 95),
      warmP50Ms: percentile(warmLatencies, 50),
      warmP95Ms: percentile(warmLatencies, 95),
    };
  } finally {
    cache.dispose();
  }
}

export async function runStatusLatencyBench() {
  const agents = [{ id: 'bench-status-s1', status: 'running' }];
  const tracker = createStatusTracker(() => ({ list: () => agents }));
  await tracker.start();
  try {
    const hasPush = typeof tracker.subscribeChange === 'function' || typeof tracker.onChange === 'function';
    let pushLatencyMs = null;
    let unsubscribe = null;
    let pushResolved = null;
    if (typeof tracker.subscribeChange === 'function') {
      pushResolved = new Promise((resolve) => {
        const startedAt = performance.now();
        unsubscribe = tracker.subscribeChange(() => {
          resolve(Math.round((performance.now() - startedAt) * 100) / 100);
        });
      });
    } else if (typeof tracker.onChange === 'function') {
      pushResolved = new Promise((resolve) => {
        const startedAt = performance.now();
        unsubscribe = tracker.onChange(() => {
          resolve(Math.round((performance.now() - startedAt) * 100) / 100);
        });
      });
    }

    const t0 = performance.now();
    tracker.ingest('bench-status-s1', [
      { type: 'turn/start', seq: 1, time: Date.now(), data: { turn: 1 } },
    ]);
    agents[0].status = 'idle';
    tracker.ingest('bench-status-s1', [
      { type: 'turn/end', seq: 2, time: Date.now(), data: { reason: { kind: 'completed' } } },
    ]);
    const snap = tracker.getSnapshot();
    const ingestToSnapshotMs = Math.round((performance.now() - t0) * 100) / 100;

    if (pushResolved) {
      pushLatencyMs = await Promise.race([pushResolved, sleep(500).then(() => null)]);
      try { unsubscribe?.(); } catch {}
    }

    return {
      ok: snap.sessionsV2?.['bench-status-s1'] === 'done',
      mode: hasPush && pushLatencyMs !== null ? 'push' : 'polling-baseline',
      hasSubscribeChange: hasPush,
      pushLatencyMs,
      baselineIntervalMs: hasPush ? null : 4000,
      ingestToSnapshotMs,
      finalLight: snap.sessionsV2?.['bench-status-s1'] || 'unknown',
    };
  } finally {
    tracker.dispose();
  }
}

export async function runSseStabilityBench() {
  let upstreamClosedResolve;
  const upstreamClosed = new Promise((resolve) => { upstreamClosedResolve = resolve; });
  let upstreamStreamTimer = null;

  const upstream = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    let seq = 0;
    const emitChunk = () => {
      seq += 1;
      if (seq <= 3 && !res.writableEnded) {
        res.write(`id: ${seq}\ndata: {"seq":${seq}}\n\n`);
      }
      if (seq < 3 && !res.writableEnded) {
        upstreamStreamTimer = setTimeout(emitChunk, 15);
      }
    };
    emitChunk();
    res.once('close', () => {
      if (upstreamStreamTimer) clearTimeout(upstreamStreamTimer);
      upstreamClosedResolve(true);
    });
  });

  const transferEvents = [];
  let proxyServer = null;
  let clientReq = null;
  try {
    const upstreamPort = await listenLocal(upstream);
    const upstreamBaseUrl = `http://127.0.0.1:${upstreamPort}/`;
    proxyServer = http.createServer((req, res) => {
      proxyHttpRequest(req, res, upstreamBaseUrl, {
        onTransferTrace(kind, info) {
          transferEvents.push({ kind, result: info.result, bytesReceived: info.bytesReceived });
        },
      });
    });
    const proxyPort = await listenLocal(proxyServer);

    let chunksReceived = 0;
    let contentType = '';
    const streamReady = new Promise((resolve, reject) => {
      clientReq = http.get(`http://127.0.0.1:${proxyPort}/plugins/events`, { agent: false }, (res) => {
        contentType = String(res.headers['content-type'] || '');
        res.setEncoding('utf8');
        let acc = '';
        res.on('data', (chunk) => {
          acc += chunk;
          const matches = acc.match(/\n\n/g);
          chunksReceived = matches ? matches.length : 0;
          if (chunksReceived >= 3) resolve();
        });
        res.on('error', () => resolve());
      });
      clientReq.on('error', (err) => {
        if (chunksReceived < 3) reject(err);
      });
    });

    await Promise.race([streamReady, sleep(3000).then(() => { throw new Error('SSE stream timeout'); })]);
    clientReq.destroy();
    const upstreamClosedOnAbort = await Promise.race([upstreamClosed, sleep(1000).then(() => false)]);
    await sleep(30);
    const proxyAbortedLogged = transferEvents.some((e) => e.kind === 'aborted');

    return {
      ok: chunksReceived >= 3 && contentType.includes('text/event-stream') && upstreamClosedOnAbort,
      passthroughOk: chunksReceived >= 3 && contentType.includes('text/event-stream'),
      chunksReceived,
      upstreamClosedOnAbort,
      proxyAbortedLogged,
    };
  } finally {
    if (upstreamStreamTimer) clearTimeout(upstreamStreamTimer);
    try { clientReq?.destroy(); } catch {}
    await Promise.all([closeServer(proxyServer), closeServer(upstream)]);
  }
}

export async function runBenchSuite(options = {}) {
  const prevNetLog = process.env.DSH_AU_NET_LOG;
  const tempLogDir = mkdtempSync(path.join(tmpdir(), 'dsh-au-sandbox-bench-'));
  process.env.DSH_AU_NET_LOG = path.join(tempLogDir, 'bench-net.jsonl');
  try {
    const tcpReuse = await runTcpReuseBench(options.tcpReuse);
    const slowDeviceIsolation = await runSlowDeviceIsolationBench(options.slowDeviceIsolation);
    const authCircuitBreaker = await runAuthCircuitBreakerBench(options.authCircuitBreaker);
    const preloadCache = await runPreloadCacheBench(options.preloadCache);
    const statusLatency = await runStatusLatencyBench(options.statusLatency);
    const sseStability = await runSseStabilityBench(options.sseStability);
    return {
      ok: true,
      scenarios: {
        tcpReuse,
        slowDeviceIsolation,
        authCircuitBreaker,
        preloadCache,
        statusLatency,
        sseStability,
      },
    };
  } finally {
    if (prevNetLog === undefined) delete process.env.DSH_AU_NET_LOG;
    else process.env.DSH_AU_NET_LOG = prevNetLog;
    try { rmSync(tempLogDir, { recursive: true, force: true }); } catch {}
  }
}

function levelBadge(level) {
  if (level === 'ok') return 'OK  ';
  if (level === 'warn') return 'WARN';
  if (level === 'fail') return 'FAIL';
  return String(level || '-').toUpperCase();
}

export function formatDiagnoseText(report) {
  if (!report.exists) {
    return `[日志体检] ${report.message}`;
  }
  const { analysis } = report;
  const d = analysis.dimensions;
  const lines = [
    `[日志体检] 总事件=${analysis.totalEvents} (解析失败=${analysis.invalidLines}) | 总体评级=${levelBadge(analysis.level)}`,
    '┌──────────────────────┬──────┬──────────────────────────────────────────────────────────┐',
    '│ 体检维度             │ 等级 │ 核心指标                                                 │',
    '├──────────────────────┼──────┼──────────────────────────────────────────────────────────┤',
    `│ 1. unknown 刷屏      │ ${levelBadge(d.unknownBurst.level)} │ client.unknown=${d.unknownBurst.unknownCount}, session-sort-diag=${d.unknownBurst.sessionSortDiagCount}`,
    `│ 2. 鉴权失败洪峰      │ ${levelBadge(d.authFlood.level)} │ auth_failed=${d.authFlood.total}, 峰值=${d.authFlood.peakPerMinute}/min`,
    `│ 3. 探活与选路抖动    │ ${levelBadge(d.probeHealth.level)} │ probe.change=${d.probeHealth.probeChangeTotal} (miss=${d.probeHealth.statusMissCount}, unknown=${d.probeHealth.unknownCount}), 横跳=${d.probeHealth.flapCount}`,
    `│ 4. 预加载命中效率    │ ${levelBadge(d.preloadEfficiency.level)} │ 命中率=${d.preloadEfficiency.hitRate === null ? '-' : `${(d.preloadEfficiency.hitRate * 100).toFixed(1)}%`} (client=${d.preloadEfficiency.client.ready}/${d.preloadEfficiency.client.total}, host=${d.preloadEfficiency.backend.ready}/${d.preloadEfficiency.backend.total})`,
    `│ 5. 打开会话延迟      │ ${levelBadge(d.sessionOpenLatency.level)} │ 样本=${d.sessionOpenLatency.sampleCount}, P50=${d.sessionOpenLatency.p50Ms ?? '-'}ms, P95=${d.sessionOpenLatency.p95Ms ?? '-'}ms, cacheHit=${d.sessionOpenLatency.cacheHitRate === null ? '-' : `${(d.sessionOpenLatency.cacheHitRate * 100).toFixed(1)}%`}`,
    `│ 6. 断连与长流异常    │ ${levelBadge(d.disconnects.level)} │ http(普通=${d.disconnects.http.normal.total}, SSE=${d.disconnects.http.sse.total}), ws(total=${d.disconnects.ws.total}, err=${d.disconnects.ws.error}, rej=${d.disconnects.ws.rejected})`,
    '└──────────────────────┴──────┴──────────────────────────────────────────────────────────┘',
  ];
  if (d.preloadEfficiency.topReasons.length > 0) {
    lines.push(`  预加载未命中 Top 原因: ${d.preloadEfficiency.topReasons.map((r) => `${r.reason}(${r.count})`).join(', ')}`);
  }
  if (d.disconnects.ws.reasons.length > 0) {
    lines.push(`  WS 关闭/异常 Top 原因: ${d.disconnects.ws.reasons.map((r) => `${r.reason}(${r.count})`).join(', ')}`);
  }
  return lines.join('\n');
}

export function formatBenchText(bench) {
  const s = bench.scenarios;
  const lines = [
    '[沙盒压测] 本地故障注入基线汇总（127.0.0.1:0 隔离运行）',
    '┌──────────────────────┬──────┬──────────────────────────────────────────────────────────┐',
    '│ 压测场景             │ 状态 │ 基线数字                                                 │',
    '├──────────────────────┼──────┼──────────────────────────────────────────────────────────┤',
    `│ 1. TCP 连接复用      │ ${s.tcpReuse.ok ? 'PASS' : 'FAIL'} │ 请求=${s.tcpReuse.requests}, 上游建连=${s.tcpReuse.upstreamConnections}, KeepAlive=${s.tcpReuse.keepAliveEnabled ? '是' : '否'}, 总耗时=${s.tcpReuse.totalMs}ms, P95=${s.tcpReuse.p95Ms}ms`,
    `│ 2. 弱网慢设备隔离    │ ${s.slowDeviceIsolation.ok ? 'PASS' : 'FAIL'} │ getState=${s.slowDeviceIsolation.elapsedMs}ms, 快卡=${s.slowDeviceIsolation.fastCardsReturned}/${s.slowDeviceIsolation.fastCardsExpected}, 隔离=${s.slowDeviceIsolation.isolated ? '是' : '否(被慢设备拖慢)'}`,
    `│ 3. 错密码探活熔断    │ ${s.authCircuitBreaker.ok ? 'PASS' : 'FAIL'} │ 5轮探测真实请求=${s.authCircuitBreaker.upstreamHits}, 熔断=${s.authCircuitBreaker.circuitBroken ? '是' : '否'}, 状态=${s.authCircuitBreaker.finalStatus}`,
    `│ 4. 预加载全链路命中  │ ${s.preloadCache.ok ? 'PASS' : 'FAIL'} │ 命中=${s.preloadCache.warmHits}/${s.preloadCache.sessionCount}, observe=${s.preloadCache.observeCalls}, 冷P95=${s.preloadCache.coldP95Ms}ms, 热P95=${s.preloadCache.warmP95Ms}ms`,
    `│ 5. 状态变更响应延迟  │ ${s.statusLatency.ok ? 'PASS' : 'FAIL'} │ 模式=${s.statusLatency.mode}, ${s.statusLatency.hasSubscribeChange ? `推送=${s.statusLatency.pushLatencyMs}ms` : `轮询基线=${s.statusLatency.baselineIntervalMs}ms`}, 归约=${s.statusLatency.ingestToSnapshotMs}ms`,
    `│ 6. SSE 长流稳定度    │ ${s.sseStability.ok ? 'PASS' : 'FAIL'} │ 透传=${s.sseStability.passthroughOk ? '是' : '否'}(${s.sseStability.chunksReceived}段), 客户端中断上游清理=${s.sseStability.upstreamClosedOnAbort ? '是' : '否'}`,
    '└──────────────────────┴──────┴──────────────────────────────────────────────────────────┘',
  ];
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let mode = 'all';
  let logPath = '';
  let json = false;
  let help = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === 'diagnose' || arg === 'bench') mode = arg;
    else if (arg === '--json') json = true;
    else if (arg === '--log' && args[i + 1]) logPath = path.resolve(args[++i]);
    else if (arg === '--help' || arg === '-h') help = true;
  }
  return { mode, logPath, json, help };
}

async function main() {
  const { mode, logPath, json, help } = parseArgs(process.argv);
  if (help) {
    console.log('用法:\n  node scripts/sandbox-bench.mjs diagnose [--log <path>] [--json]\n  node scripts/sandbox-bench.mjs bench [--json]\n  node scripts/sandbox-bench.mjs [--json]');
    return;
  }

  const out = {};
  if (mode === 'diagnose' || mode === 'all') {
    out.diagnose = diagnoseNetLogFile(logPath || resolveDefaultNetLogFile());
    if (!json) console.log(formatDiagnoseText(out.diagnose));
  }
  if (mode === 'bench' || mode === 'all') {
    out.bench = await runBenchSuite();
    if (!json) {
      if (mode === 'all') console.log('');
      console.log(formatBenchText(out.bench));
    }
  }
  if (json) {
    console.log(JSON.stringify(mode === 'diagnose' ? out.diagnose : mode === 'bench' ? out.bench : out, null, 2));
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  main().catch((err) => {
    console.error(`[sandbox-bench] 执行失败: ${err?.message || String(err)}`);
    process.exitCode = 1;
  });
}
