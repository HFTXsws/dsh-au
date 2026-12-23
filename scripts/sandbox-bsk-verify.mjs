#!/usr/bin/env node
/**
 * dsh-au BSK 后台 Agent Window 离屏交互验收脚本。
 *
 * 严格隔离：
 * - 仅绑定 127.0.0.1:0 随机空闲端口，绝对不访问 127.0.0.1:11347。
 * - 调用 bsk 时严禁传 --focus，统一使用 --scope dsh-au-sandbox，finally 必调 close。
 *
 * 用法：
 *   node scripts/sandbox-bsk-verify.mjs [--dry-run] [--screenshot <png路径>] [--json]
 */
import http from 'node:http';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BSK_SCOPE = 'dsh-au-sandbox';

const PRELOAD_SRC_PATH = path.join(REPO_ROOT, 'client', 'src', '10c-remote-session-preload.js');
const ROUTES_SRC_PATH = path.join(REPO_ROOT, 'client', 'src', '03-routes.js');
const CLIENT_BUNDLE_PATH = path.join(REPO_ROOT, 'client', 'client.js');

const CLIENT_KNOWN_EVENTS = new Set([
  'select-device', 'select-local', 'iframe-mounted', 'iframe-unmounted', 'iframe-loaded',
  'iframe-ready', 'iframe-ready-unconfirmed', 'iframe-error', 'iframe-timeout', 'iframe-reload', 'iframe-unavailable',
  'iframe-probe-offline', 'iframe-probe-recovered',
  'shell-started', 'shell-disposed', 'page-hidden', 'page-shown', 'initial-session-focus',
  'remote-workspace-open', 'remote-session-create', 'remote-session-open', 'session-preload', 'session-preload-stage', 'session-open',
  'network-wake', 'sse-connected', 'sse-reconnecting', 'route-flap-suppressed', 'preload-catalog-ready',
]);

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { if (raw.length < 256 * 1024) raw += chunk; });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, contentType, body) {
  res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store' });
  res.end(body);
}

function buildRoutesBundleScript() {
  const src = readFileSync(ROUTES_SRC_PATH, 'utf8');
  return `(function(){
    function buildRemoteTargetUrlStub(){ return ''; }
    ${src}
    window.__DSH_SANDBOX_ROUTES__ = {
      sortRoutesByPreference,
      selectRouteForCurrentAccess,
      isRouteReady,
      formatRouteBadge,
      formatStatusLabel,
      buildManualDeviceViews,
    };
  })();`;
}

function buildPreloadBundleScript() {
  const src = readFileSync(PRELOAD_SRC_PATH, 'utf8');
  return `(function(){
    const CONTROLLED_FRAME_NAME_PREFIX = 'dsh-au-controlled:';
    ${src}
    window.__DSH_SANDBOX_PRELOAD__ = remoteSessionPreloadHelpers;
  })();`;
}

function buildControlledFrameHtml() {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>controlled-sandbox-frame</title></head>
<body>
<div id="frame-status">booting</div>
<script src="/assets/preload.js"></script>
<script>
(function () {
  var helpers = window.__DSH_SANDBOX_PRELOAD__;
  var sessionsMap = new Map();
  var catalogRows = [];
  var weakNetworkMs = 0;
  var catalogDelayMs = 0;
  var clockDriftMs = 0;
  var disconnected = false;
  function ensureSession(id) {
    if (sessionsMap.has(id)) return sessionsMap.get(id);
    var sess = {
      sessionId: id,
      openState: 'cold',
      openGeneration: 0,
      openError: null,
      openPromise: null,
      records: [],
      notifier: { markDirty: function () {} },
      installWindow: function (records) {
        this.records = Array.isArray(records) ? records.slice() : [];
      },
      resync: async function () {
        disconnected = false;
        this.openState = 'open';
        return true;
      },
      doOpen: function (gen) {
        var self = this;
        self.openGeneration = gen;
        self.openState = 'loading';
        var scheduleFast = function (fn, ms) {
          if (ms <= 10 && typeof MessageChannel === 'function') {
            var ch = new MessageChannel();
            ch.port1.onmessage = function () { fn(); };
            ch.port2.postMessage(null);
            return;
          }
          setTimeout(fn, ms);
        };
        var p = new Promise(function (resolve, reject) {
          scheduleFast(function () {
            if (disconnected && !self.__dshAuPreloaded) {
              self.openState = 'error';
              self.openError = new Error('network disconnected');
              reject(self.openError);
              return;
            }
            self.openState = 'open';
            self.openError = null;
            resolve(true);
          }, self.__dshAuPreloaded ? 1 : Math.max(20, weakNetworkMs));
        });
        self.openPromise = p;
        return p;
      }
    };
    sessionsMap.set(id, sess);
    return sess;
  }
  var manager = {
    sessions: sessionsMap,
    get: function (id) { return ensureSession(id); },
    remote: {
      session: {
        page: async function (req) {
          var res = await fetch('/mock-api/page', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: req.address && req.address.sessionId, throughSeq: req.throughSeq })
          });
          if (!res.ok) return { ok: false };
          return res.json();
        }
      }
    }
  };
  var ctx = {
    get: function (name) {
      if (name === 'sessions') {
        return {
          list: { getSnapshot: function () { return { items: catalogRows }; } },
          manager: manager,
          refreshProjections: async function () {}
        };
      }
      return null;
    }
  };
  helpers.installControlledSessionPreload(ctx);
  window.addEventListener('message', function (ev) {
    if (!ev.data || ev.data.source !== 'dsh-au') return;
    if (ev.data.type === 'sandbox:open-session') {
      var sess = manager.get(ev.data.sessionId);
      var gen = (sess.openGeneration || 0) + 1;
      Promise.resolve(sess.doOpen(gen)).catch(function () {});
    } else if (ev.data.type === 'sandbox:set-faults') {
      weakNetworkMs = Number(ev.data.weakNetworkMs || 0);
      catalogDelayMs = Number(ev.data.catalogDelayMs || 0);
      clockDriftMs = Number(ev.data.clockDriftMs || 0);
      disconnected = Boolean(ev.data.disconnected);
    }
  });
  fetch('/mock-api/state').then(function (r) { return r.json(); }).then(function (state) {
    weakNetworkMs = Number(state.faults && state.faults.weakNetworkMs || 0);
    catalogDelayMs = Number(state.faults && state.faults.catalogDelayMs || 0);
    setTimeout(function () {
      catalogRows = (state.sessions || []).filter(function (s) { return s.deviceId === 'demo-remote-1'; });
      document.getElementById('frame-status').textContent = 'ready';
      window.parent.postMessage({ source: 'dsh-au', type: 'dsh-au:frame-ready' }, '*');
    }, catalogDelayMs);
  });
})();
</script>
</body></html>`;
}

function buildSandboxPageHtml() {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>dsh-au 沙盒交互验收页</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 16px; background: #0f172a; color: #e2e8f0; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; align-items: center; }
  button { padding: 6px 12px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; cursor: pointer; }
  button.primary { background: #2563eb; border-color: #3b82f6; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .cards { display: flex; flex-direction: column; gap: 6px; max-height: 440px; overflow: auto; }
  .card { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; text-align: left; }
  .card.active { border-color: #38bdf8; background: #0c4a6e; }
  .panel { border: 1px solid #334155; border-radius: 8px; padding: 12px; background: #111827; }
  pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; background: #020617; padding: 10px; border-radius: 6px; }
  iframe { width: 100%; height: 80px; border: 1px solid #334155; border-radius: 6px; background: #020617; }
</style></head>
<body>
  <h2>dsh-au 沙盒交互验收（隔离本地端口）</h2>
  <div class="toolbar">
    <button id="btn-run-script" class="primary" type="button">自动跑完验收剧本</button>
    <button id="btn-toggle-latency" type="button">弱网延迟: 关</button>
    <button id="btn-toggle-catalog-delay" type="button">目录延迟: 关</button>
    <button id="btn-toggle-clock-drift" type="button">时钟漂移: 关</button>
    <button id="btn-simulate-disconnect" type="button">模拟断连与恢复</button>
    <span id="sandbox-status" data-sandbox-status="ready">READY</span>
  </div>
  <div class="grid">
    <div class="panel">
      <div>最近分组（20 条跨设备对话）</div>
      <div id="recent-cards" class="cards"></div>
    </div>
    <div class="panel">
      <div>受控模拟 iframe & 量化指标</div>
      <iframe id="controlled-frame" name="dsh-au-controlled:demo-remote-1" src="/controlled-frame"></iframe>
      <pre id="sandbox-metrics-json">{}</pre>
      <div id="sandbox-log"></div>
    </div>
  </div>
  <script src="/assets/routes.js"></script>
  <script src="/assets/preload.js"></script>
  <script src="/assets/sandbox-app.js"></script>
</body></html>`;
}

function buildSandboxAppScript() {
  return `(function () {
  var routesApi = window.__DSH_SANDBOX_ROUTES__;
  var preloadApi = window.__DSH_SANDBOX_PRELOAD__;
  var state = { sessions: [], devices: [], faults: { weakNetworkMs: 0, catalogDelayMs: 0, clockDriftMs: 0, disconnected: false } };
  var metrics = {
    switchP50Ms: 0,
    switchP95Ms: 0,
    preloadHits: 0,
    preloadTotal: 0,
    unknownReports: 0,
    recoveredAfterDisconnect: false,
    passed: false
  };
  var switchLatencies = [];
  var pendingSwitchResolve = null;
  var preloadReadySessions = new Set();
  var preloadSeenSessions = new Set();

  function percentile(arr, p) {
    if (!arr.length) return 0;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Math.round(sorted[idx] * 100) / 100;
  }

  function renderMetrics() {
    metrics.switchP50Ms = percentile(switchLatencies, 50);
    metrics.switchP95Ms = percentile(switchLatencies, 95);
    metrics.passed = switchLatencies.length >= 10
      && metrics.preloadHits > 0
      && metrics.unknownReports === 0
      && metrics.recoveredAfterDisconnect === true;
    window.__SANDBOX_METRICS__ = Object.assign({}, metrics);
    document.getElementById('sandbox-metrics-json').textContent = JSON.stringify(metrics, null, 2);
  }

  function reportEvent(eventName, deviceId, extra) {
    return fetch('/dsh-au/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({ action: 'reportClientEvent', event: eventName, deviceId: deviceId || '' }, extra || {}))
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (typeof res.unknownReports === 'number') metrics.unknownReports = res.unknownReports;
    }).catch(function () {});
  }

  var coordinator = preloadApi.createRemoteSessionPreloadCoordinator({
    findFrame: function (deviceId) {
      var frame = document.getElementById('controlled-frame');
      return deviceId === 'demo-remote-1' ? frame : null;
    },
    onDiagnostic: function (diag) {
      if (!diag || !diag.sessionId) return;
      preloadSeenSessions.add(diag.sessionId);
      if (diag.result === 'ready') preloadReadySessions.add(diag.sessionId);
      metrics.preloadTotal = preloadSeenSessions.size;
      metrics.preloadHits = preloadReadySessions.size;
      renderMetrics();
      void reportEvent('session-preload', diag.deviceId, {
        sessionId: diag.sessionId, requestId: diag.requestId, stage: diag.stage, result: diag.result, elapsedMs: diag.elapsedMs
      });
    },
    onPerformance: function (diag) {
      if (!diag) return;
      if (diag.event === 'session-open' && (diag.stage === 'window-ready' || diag.stage === 'follow-settled')) {
        if (diag.stage === 'follow-settled' && pendingSwitchResolve && pendingSwitchResolve.sessionId === diag.sessionId) {
          var elapsed = Math.max(0.1, Math.round((performance.now() - pendingSwitchResolve.startedAt) * 100) / 100);
          switchLatencies.push(elapsed);
          var done = pendingSwitchResolve.resolve;
          pendingSwitchResolve = null;
          renderMetrics();
          done();
        }
      }
      void reportEvent(diag.event, diag.deviceId, {
        sessionId: diag.sessionId, stage: diag.stage, result: diag.result, cacheHit: diag.cacheHit, elapsedMs: diag.elapsedMs
      });
    }
  });

  window.addEventListener('message', function (event) {
    coordinator.handleMessage(event);
  });

  function renderCards(activeId) {
    var box = document.getElementById('recent-cards');
    box.innerHTML = '';
    state.sessions.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card' + (item.sessionId === activeId ? ' active' : '');
      btn.dataset.sessionId = item.sessionId;
      btn.textContent = item.title + ' (' + item.deviceName + ' · ' + (item.routeBadge || 'Lan') + ')';
      btn.onclick = function () { void switchSession(item); };
      box.appendChild(btn);
    });
  }

  function switchSession(item) {
    renderCards(item.sessionId);
    coordinator.notifyForeground(item.deviceId, item.sessionId);
    var frame = document.getElementById('controlled-frame');
    return new Promise(function (resolve) {
      var startedAt = performance.now();
      var timer = setTimeout(function () {
        if (pendingSwitchResolve && pendingSwitchResolve.sessionId === item.sessionId) {
          switchLatencies.push(Math.round((performance.now() - startedAt) * 100) / 100);
          pendingSwitchResolve = null;
          renderMetrics();
        }
        resolve();
      }, 1500);
      pendingSwitchResolve = {
        sessionId: item.sessionId,
        startedAt: startedAt,
        resolve: function () { clearTimeout(timer); resolve(); }
      };
      frame.contentWindow.postMessage({ source: 'dsh-au', type: 'sandbox:open-session', sessionId: item.sessionId }, '*');
    });
  }

  async function simulateDisconnectAndRecover() {
    var res = await fetch('/mock-api/disconnect', { method: 'POST' }).then(function (r) { return r.json(); });
    var frame = document.getElementById('controlled-frame');
    frame.contentWindow.postMessage({ source: 'dsh-au', type: 'sandbox:set-faults', disconnected: true }, '*');
    await new Promise(function (r) { setTimeout(r, 40); });
    frame.contentWindow.postMessage({ source: 'dsh-au', type: 'sandbox:set-faults', disconnected: false }, '*');
    var check = await fetch('/mock-api/state').then(function (r) { return r.json(); });
    metrics.recoveredAfterDisconnect = Boolean(res.ok && check.ok && check.faults && check.faults.disconnected === false);
    renderMetrics();
  }

  async function runVerificationScript() {
    var statusEl = document.getElementById('sandbox-status');
    statusEl.dataset.sandboxStatus = 'running';
    statusEl.textContent = 'RUNNING';
    var deadline = Date.now() + 4000;
    while (metrics.preloadHits < 5 && Date.now() < deadline) {
      await new Promise(function (r) { setTimeout(r, 40); });
    }
    var targets = state.sessions.filter(function (s) { return s.deviceId === 'demo-remote-1'; }).slice(0, 10);
    for (var i = 0; i < targets.length; i += 1) {
      await switchSession(targets[i]);
    }
    await simulateDisconnectAndRecover();
    renderMetrics();
    statusEl.dataset.sandboxStatus = 'done';
    statusEl.textContent = metrics.passed ? 'DONE' : 'FAILED';
  }

  document.getElementById('btn-run-script').onclick = function () { void runVerificationScript(); };
  document.getElementById('btn-simulate-disconnect').onclick = function () { void simulateDisconnectAndRecover(); };
  document.getElementById('btn-toggle-latency').onclick = function () {
    state.faults.weakNetworkMs = state.faults.weakNetworkMs ? 0 : 120;
    this.textContent = '弱网延迟: ' + (state.faults.weakNetworkMs ? state.faults.weakNetworkMs + 'ms' : '关');
    void fetch('/mock-api/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weakNetworkMs: state.faults.weakNetworkMs }) });
  };
  document.getElementById('btn-toggle-catalog-delay').onclick = function () {
    state.faults.catalogDelayMs = state.faults.catalogDelayMs ? 0 : 150;
    this.textContent = '目录延迟: ' + (state.faults.catalogDelayMs ? state.faults.catalogDelayMs + 'ms' : '关');
    void fetch('/mock-api/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ catalogDelayMs: state.faults.catalogDelayMs }) });
  };
  document.getElementById('btn-toggle-clock-drift').onclick = function () {
    state.faults.clockDriftMs = state.faults.clockDriftMs ? 0 : 5000;
    this.textContent = '时钟漂移: ' + (state.faults.clockDriftMs ? '+5000ms' : '关');
  };

  fetch('/mock-api/state').then(function (r) { return r.json(); }).then(function (data) {
    state = data;
    var sortedDevices = (state.devices || []).map(function (dev) {
      var selected = routesApi.selectRouteForCurrentAccess(dev.routes || [], 'local');
      return Object.assign({}, dev, { selectedRoute: selected, badge: selected ? routesApi.formatRouteBadge(selected) : '离线' });
    });
    var badgeByDev = new Map(sortedDevices.map(function (d) { return [d.deviceId, d.badge]; }));
    state.sessions.forEach(function (s) { s.routeBadge = badgeByDev.get(s.deviceId) || 'Lan'; });
    renderCards('');
    var workspaces = [{
      deviceId: 'demo-remote-1',
      online: true,
      sessions: state.sessions.filter(function (s) { return s.deviceId === 'demo-remote-1'; })
    }];
    var plan = preloadApi.collectRecentRemoteSessions(workspaces, { now: Date.now(), localDeviceId: 'demo-local' });
    coordinator.updatePlan(plan);
    renderMetrics();
    if (window.location.search.indexOf('autorun=1') >= 0) {
      void runVerificationScript();
    }
  });
})();`;
}

export function createSandboxServer() {
  const now = Date.now();
  const faults = { weakNetworkMs: 0, catalogDelayMs: 0, clockDriftMs: 0, disconnected: false };
  let unknownReports = 0;
  let disconnectCount = 0;

  const devices = [
    {
      id: 'demo-remote-1',
      deviceId: 'demo-remote-1',
      name: '示例远端设备 A',
      routes: [
        { id: 'r-lan', type: 'lan', transport: 'lan', url: 'http://192.0.2.10:11347/', originUrl: 'http://192.0.2.10:11347/', status: 'idle', online: true },
        { id: 'r-v6', type: 'ipv6', transport: 'ipv6', url: 'http://[2001:db8::10]:11347/', originUrl: 'http://[2001:db8::10]:11347/', status: 'idle', online: true },
      ],
    },
    {
      id: 'demo-remote-2',
      deviceId: 'demo-remote-2',
      name: '示例远端设备 B',
      routes: [
        { id: 'r-tun', type: 'tunnel', transport: 'tunnel', url: 'https://demo-b.example.test/', originUrl: 'https://demo-b.example.test/', status: 'idle', online: true },
      ],
    },
  ];

  const sessions = Array.from({ length: 20 }, (_, i) => {
    const idx = i + 1;
    const isFirst = idx <= 14;
    const deviceId = isFirst ? 'demo-remote-1' : 'demo-remote-2';
    const deviceName = isFirst ? '示例远端设备 A' : '示例远端设备 B';
    return {
      sessionId: `demo-s-${String(idx).padStart(2, '0')}`,
      deviceId,
      deviceName,
      title: `示例最近对话 #${idx}`,
      updatedAt: now - idx * 60_000,
      status: idx === 1 ? 'done' : 'idle',
      formatStatus: 'current',
    };
  });

  const routesBundle = buildRoutesBundleScript();
  const preloadBundle = buildPreloadBundleScript();
  const sandboxHtml = buildSandboxPageHtml();
  const controlledHtml = buildControlledFrameHtml();
  const sandboxAppJs = buildSandboxAppScript();

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && (urlPath === '/' || urlPath === '/sandbox')) {
      sendText(res, 200, 'text/html; charset=utf-8', sandboxHtml);
      return;
    }
    if (req.method === 'GET' && urlPath === '/controlled-frame') {
      sendText(res, 200, 'text/html; charset=utf-8', controlledHtml);
      return;
    }
    if (req.method === 'GET' && urlPath === '/assets/routes.js') {
      sendText(res, 200, 'application/javascript; charset=utf-8', routesBundle);
      return;
    }
    if (req.method === 'GET' && urlPath === '/assets/preload.js') {
      sendText(res, 200, 'application/javascript; charset=utf-8', preloadBundle);
      return;
    }
    if (req.method === 'GET' && urlPath === '/assets/sandbox-app.js') {
      sendText(res, 200, 'application/javascript; charset=utf-8', sandboxAppJs);
      return;
    }
    if (req.method === 'GET' && urlPath === '/mock-api/state') {
      sendJson(res, 200, {
        ok: true,
        clientBundlePresent: existsSync(CLIENT_BUNDLE_PATH),
        devices,
        sessions,
        faults,
        unknownReports,
        disconnectCount,
      });
      return;
    }
    if (req.method === 'POST' && urlPath === '/mock-api/config') {
      const body = await readJsonBody(req);
      if (typeof body.weakNetworkMs === 'number') faults.weakNetworkMs = Math.max(0, Math.min(2000, body.weakNetworkMs));
      if (typeof body.catalogDelayMs === 'number') faults.catalogDelayMs = Math.max(0, Math.min(2000, body.catalogDelayMs));
      if (typeof body.clockDriftMs === 'number') faults.clockDriftMs = body.clockDriftMs;
      sendJson(res, 200, { ok: true, faults });
      return;
    }
    if (req.method === 'POST' && urlPath === '/mock-api/page') {
      const body = await readJsonBody(req);
      if (faults.weakNetworkMs > 0) await new Promise((r) => setTimeout(r, faults.weakNetworkMs));
      if (faults.disconnected) {
        sendJson(res, 503, { ok: false, error: 'simulated disconnect' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        value: {
          hasMore: false,
          records: [
            { seq: 1, type: 'user/message', time: now - 5000, text: `示例消息 ${body.sessionId || ''}` },
            { seq: 2, type: 'assistant/message', time: now - 2000, text: '示例回复' },
          ],
        },
      });
      return;
    }
    if (req.method === 'POST' && urlPath === '/mock-api/disconnect') {
      disconnectCount += 1;
      faults.disconnected = true;
      setTimeout(() => { faults.disconnected = false; }, 30);
      sendJson(res, 200, { ok: true, disconnected: true, recoveredScheduled: true, disconnectCount });
      return;
    }
    if (req.method === 'POST' && urlPath === '/dsh-au/api') {
      const body = await readJsonBody(req);
      const action = body.action || '';
      if (action === 'preloadSession') {
        if (faults.weakNetworkMs > 0) await new Promise((r) => setTimeout(r, Math.min(200, faults.weakNetworkMs)));
        sendJson(res, 200, {
          ok: true,
          result: 'ready',
          sessionId: body.sessionId || '',
          updatedAt: body.updatedAt || now,
          cursor: 2,
        });
        return;
      }
      if (action === 'cancelSessionPreload' || action === 'releaseSessionPreloads') {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (action === 'reportClientEvent') {
        if (!CLIENT_KNOWN_EVENTS.has(body.event)) unknownReports += 1;
        sendJson(res, 200, { ok: true, known: CLIENT_KNOWN_EVENTS.has(body.event), unknownReports });
        return;
      }
      sendJson(res, 400, { ok: false, error: `unsupported action: ${action}` });
      return;
    }
    sendJson(res, 404, { ok: false, error: 'not found' });
  });

  return {
    server,
    async start() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
      const port = server.address().port;
      return { port, baseUrl: `http://127.0.0.1:${port}` };
    },
    async close() {
      try { server.closeAllConnections?.(); } catch {}
      await new Promise((resolve) => {
        try { server.close(() => resolve()); } catch { resolve(); }
      });
    },
    getUnknownReports: () => unknownReports,
  };
}

export async function runDryRun() {
  const sandbox = createSandboxServer();
  try {
    const { port, baseUrl } = await sandbox.start();
    if (port === 11347) throw new Error('sandbox port collided with 11347');
    const checks = [];
    for (const ep of ['/sandbox', '/controlled-frame', '/assets/routes.js', '/assets/preload.js', '/assets/sandbox-app.js', '/mock-api/state']) {
      const res = await fetch(`${baseUrl}${ep}`);
      const body = await res.text();
      checks.push({ endpoint: ep, status: res.status, bytes: body.length });
      if (res.status !== 200) throw new Error(`${ep} returned HTTP ${res.status}`);
    }
    const stateRes = await fetch(`${baseUrl}/mock-api/state`).then((r) => r.json());
    if (!Array.isArray(stateRes.sessions) || stateRes.sessions.length !== 20) {
      throw new Error(`expected 20 mock sessions, got ${stateRes.sessions?.length}`);
    }
    const preloadRes = await fetch(`${baseUrl}/dsh-au/api`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'preloadSession', sessionId: 'demo-s-01', updatedAt: stateRes.sessions[0].updatedAt }),
    }).then((r) => r.json());
    const discRes = await fetch(`${baseUrl}/mock-api/disconnect`, { method: 'POST' }).then((r) => r.json());
    return {
      ok: true,
      dryRun: true,
      port,
      sessionCount: stateRes.sessions.length,
      clientBundlePresent: stateRes.clientBundlePresent,
      preloadResult: preloadRes.result,
      disconnectScheduled: discRes.recoveredScheduled === true,
      checks,
    };
  } finally {
    await sandbox.close();
  }
}

async function runBskCommand(args, timeoutMs = 20_000) {
  if (args.includes('--focus')) {
    throw new Error('安全红线拦截：严禁传递 --focus 参数');
  }
  const { stdout, stderr } = await execFileAsync('bsk', args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 });
  const text = String(stdout || '').trim();
  let json = null;
  if (text) {
    try { json = JSON.parse(text); } catch {}
  }
  return { ok: true, stdout: text, stderr: String(stderr || '').trim(), json };
}

async function checkBskAvailability() {
  try {
    const res = await execFileAsync('bsk', ['browsers', '--json'], { timeout: 10_000 });
    const parsed = JSON.parse(String(res.stdout || '{}'));
    const browsers = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.browsers) ? parsed.browsers : []);
    if (browsers.length === 0) {
      return { available: false, reason: 'bsk 浏览器扩展未连接（0 online browsers）' };
    }
    return { available: true, browserCount: browsers.length };
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { available: false, reason: '本机未安装 bsk CLI' };
    }
    return { available: false, reason: `bsk 检查失败: ${err?.message || String(err)}` };
  }
}

export async function runBskVerify({ screenshotPath = '' } = {}) {
  const availability = await checkBskAvailability();
  if (!availability.available) {
    return { ok: false, skipped: true, reason: availability.reason };
  }

  const sandbox = createSandboxServer();
  let opened = false;
  try {
    const { port, baseUrl } = await sandbox.start();
    const targetUrl = `${baseUrl}/sandbox`;
    const openRes = await runBskCommand([
      '--scope', BSK_SCOPE,
      'open', targetUrl,
      '--no-focus',
      '--wait-for', 'dsh-au 沙盒交互验收',
      '--timeout-ms', '10000',
      '--json',
    ], 25_000);
    opened = true;

    const obsId = openRes.json?.observation_id || openRes.json?.observationId || openRes.json?.observation || '';
    const clickArgs = [
      '--scope', BSK_SCOPE,
      'click',
      '--selector', '#btn-run-script',
      '--expect', JSON.stringify([{ target: '#btn-run-script', field: 'exists', equals: true }]),
      '--json',
    ];
    if (obsId) clickArgs.splice(clickArgs.length - 1, 0, '--observation', String(obsId));
    await runBskCommand(clickArgs, 20_000);

    await runBskCommand([
      '--scope', BSK_SCOPE,
      'wait-for-element',
      '--selector', '#sandbox-status[data-sandbox-status="done"]',
      '--state', 'visible',
      '--timeout', '20s',
      '--json',
    ], 25_000);

    const readRes = await runBskCommand([
      '--scope', BSK_SCOPE,
      'read',
      '--selector', '#sandbox-metrics-json',
      '--json',
    ], 15_000);

    let metricsText = '';
    if (Array.isArray(readRes.json?.items) && readRes.json.items[0]) {
      const item = readRes.json.items[0];
      metricsText = item.values?.text ?? item.text ?? '';
    } else if (Array.isArray(readRes.json?.nodes) && readRes.json.nodes[0]) {
      metricsText = readRes.json.nodes[0].text || readRes.json.nodes[0].fields?.text || '';
    } else if (Array.isArray(readRes.json?.results) && readRes.json.results[0]) {
      metricsText = readRes.json.results[0].text || '';
    } else if (typeof readRes.json?.text === 'string') {
      metricsText = readRes.json.text;
    } else {
      metricsText = readRes.stdout;
    }
    let metrics = null;
    try { metrics = JSON.parse(metricsText); } catch {}

    const sessionId = openRes.json?.session_id || openRes.json?.sessionId || '';
    let savedScreenshot = '';
    if (screenshotPath) {
      const resolvedShot = screenshotPath === 'auto'
        ? path.join(os.tmpdir(), `dsh-au-sandbox-bsk-${Date.now()}.png`)
        : path.resolve(screenshotPath);
      const shotArgs = ['screenshot', '--out', resolvedShot, '--json'];
      if (sessionId) shotArgs.push('--session', String(sessionId));
      if (obsId) shotArgs.push('--observation', String(obsId));
      await runBskCommand(shotArgs, 15_000);
      savedScreenshot = resolvedShot;
    }

    return {
      ok: Boolean(metrics?.passed),
      skipped: false,
      port,
      metrics,
      ...(savedScreenshot ? { screenshotPath: savedScreenshot } : {}),
    };
  } finally {
    if (opened) {
      try {
        await execFileAsync('bsk', ['--scope', BSK_SCOPE, 'close', '--json'], { timeout: 10_000 });
      } catch {}
    }
    await sandbox.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const json = args.includes('--json');
  let screenshotPath = '';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--screenshot') {
      screenshotPath = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'auto';
    } else if (args[i] === '--help' || args[i] === '-h') {
      console.log('用法: node scripts/sandbox-bsk-verify.mjs [--dry-run] [--screenshot [png路径]] [--json]');
      return;
    }
  }

  const result = dryRun ? await runDryRun() : await runBskVerify({ screenshotPath });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (result.dryRun) {
    console.log(`[沙盒 BSK 自检 dry-run] OK | 端口=127.0.0.1:${result.port} | 会话数=${result.sessionCount} | 预加载=${result.preloadResult} | 断连恢复=${result.disconnectScheduled}`);
  } else if (result.skipped) {
    console.log(`[沙盒 BSK 验收] 已跳过（非破坏退出）：${result.reason}`);
  } else {
    const m = result.metrics || {};
    console.log(`[沙盒 BSK 验收] ${result.ok ? 'PASS' : 'FAIL'} | switchP50=${m.switchP50Ms}ms | switchP95=${m.switchP95Ms}ms | preload=${m.preloadHits}/${m.preloadTotal} | unknown=${m.unknownReports} | recovered=${m.recoveredAfterDisconnect}`);
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  main().catch((err) => {
    console.error(`[sandbox-bsk-verify] 执行失败: ${err?.message || String(err)}`);
    process.exitCode = 1;
  });
}

export { BSK_SCOPE, CLIENT_KNOWN_EVENTS };
