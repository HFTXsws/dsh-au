import './isolate-net-log.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/build-client.js';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '../client/src');
const CLIENT_FOOTER = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";

function scheduler(initial = 1_000_000) {
  let now = initial;
  let id = 0;
  const timers = new Map();
  const setTimer = (fn, delay) => {
    const key = ++id;
    timers.set(key, { fn, at: now + delay, interval: 0, delay });
    return key;
  };
  const setIntervalFn = (fn, delay) => {
    const key = ++id;
    timers.set(key, { fn, at: now + delay, interval: delay, delay });
    return key;
  };
  const clearTimer = (key) => timers.delete(key);
  const advance = async (ms) => {
    const target = now + ms;
    let guard = 0;
    while (true) {
      const next = [...timers.entries()]
        .filter(([, task]) => task.at <= target)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      assert.ok(++guard < 1000, 'scheduler did not settle');
      const [key, task] = next;
      now = task.at;
      if (task.interval > 0) task.at += task.interval;
      else timers.delete(key);
      task.fn();
      await Promise.resolve();
    }
    now = target;
    await Promise.resolve();
  };
  return { now: () => now, setTimer, setIntervalFn, clearTimer, advance, timers };
}

function loadRoutesHelpers() {
  const routesSource = readFileSync(join(srcDir, '03-routes.js'), 'utf8');
  return new Function(
    'window',
    'buildRemoteTargetUrl',
    'formatRouteBadge',
    `${routesSource}\nreturn { selectRouteForCurrentAccess, sortRoutesByPreference, isRouteReady, isConfirmedPreloadRoute, buildManualDeviceViews };`,
  )({}, (r) => r?.proxyUrl || '', (r) => r?.transport || '连接');
}

function loadPreloadHelpers({ window = {}, fetch = async () => ({ ok: true, text: async () => '{}' }), now = 1_000_000 } = {}) {
  const source = readFileSync(join(srcDir, '10c-remote-session-preload.js'), 'utf8');
  class ClockDate extends Date { static now() { return now; } }
  return new Function(
    'window',
    'fetch',
    'Date',
    'CONTROLLED_FRAME_NAME_PREFIX',
    `${source}\nreturn { collectRecentRemoteSessions, createRemoteSessionPreloadCoordinator, installControlledSessionPreload, remoteSessionPreloadIsOffline };`,
  )(window, fetch, ClockDate, 'dsh-au-controlled:');
}

function loadShellSseFactory() {
  const shellSource = readFileSync(join(srcDir, '11-shell.js'), 'utf8');
  const start = shellSource.indexOf('const SHELL_POLL_INTERVAL_MS');
  const end = shellSource.indexOf('// END createShellSseAndWakeController');
  assert.ok(start >= 0 && end > start, '11-shell.js must expose createShellSseAndWakeController');
  return new Function('CustomEvent', `${shellSource.slice(start, end)}\nreturn { createShellSseAndWakeController };`)(
    class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
  );
}

function createFullClientHarness({
  fetchImpl = async () => ({ ok: true, status: 200, text: async () => '{}', json: async () => ({ ok: true, cards: [], remoteWorkspaces: [] }) }),
  clock = scheduler(),
} = {}) {
  const listeners = new Map();
  const docListeners = new Map();
  const dispatchedEvents = [];
  const domQueries = [];
  const scrollCalls = [];
  const win = {
    name: '',
    innerWidth: 1280,
    innerHeight: 800,
    location: { href: 'http://127.0.0.1:7984/', assign() {} },
    navigator: { userAgent: 'Desktop', platform: 'Win32', maxTouchPoints: 0 },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
      for (const fn of [...(listeners.get(event.type) || [])]) fn(event);
    },
    setTimeout: clock.setTimer,
    clearTimeout: clock.clearTimer,
    setInterval: clock.setIntervalFn,
    clearInterval: clock.clearTimer,
    requestAnimationFrame: (fn) => clock.setTimer(() => fn(clock.now()), 16),
    cancelAnimationFrame: clock.clearTimer,
  };
  win.top = win;
  win.parent = win;
  const doc = {
    visibilityState: 'visible',
    hasFocus: () => true,
    documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute: () => null, hasAttribute: () => false },
    head: { appendChild() {} },
    body: { appendChild() {} },
    getElementById: () => null,
    querySelector(sel) {
      domQueries.push({ op: 'querySelector', sel });
      if (String(sel).includes('data-dsh-au-recent-group')) {
        return {
          hasAttribute: () => false,
          querySelectorAll: (s) => {
            domQueries.push({ op: 'querySelectorAll', sel: s });
            return [{ getAttribute: () => 'sess-1', scrollIntoView: () => scrollCalls.push('sess-1') }];
          },
        };
      }
      return null;
    },
    querySelectorAll(sel) { domQueries.push({ op: 'querySelectorAll', sel }); return []; },
    createElement: () => ({ style: {}, setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {}, dataset: {} }),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
  };
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  class ClockDate extends Date { static now() { return clock.now(); } }
  class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } }
  let descriptor = null;
  win.__ModuleLoader__ = { load(def) { descriptor = def; } };
  const source = build().replace(
    CLIENT_FOOTER,
    `return { apply, todo: todoClient.helpers, remoteWorkspaces: remoteWorkspacesClient.helpers, AuFleetShell, RemoteDshFrame, selectRouteForCurrentAccess };`,
  );
  new Function(
    'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'fetch', 'Date', 'CustomEvent',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    source,
  )(
    win, doc, win.navigator, storage, storage, fetchImpl, ClockDate, CustomEvent,
    clock.setTimer, clock.clearTimer, clock.setIntervalFn, clock.clearTimer,
  );
  const slots = [];
  const effects = [];
  let cursor = 0;
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: { ...(props || {}), children } }),
    memo: (fn, compare) => ({ $$typeof: Symbol('memo'), type: fn, compare }),
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, (next) => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!sameDeps(slots[i]?.deps, deps)) slots[i] = { value: fn, deps };
      return slots[i].value;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!sameDeps(slots[i]?.deps, deps)) {
        const prev = slots[i];
        slots[i] = { deps };
        effects.push(() => { prev?.dispose?.(); slots[i].dispose = fn(); });
      }
    },
    useMemo: (fn) => fn(),
  };
  const exports = descriptor.factory((id) => {
    if (id === 'react') return react;
    if (id === 'react-dom') return { createPortal: (node) => node, render() {}, unmountComponentAtNode() {} };
    return {};
  });
  return {
    exports, win, doc, dispatchedEvents, domQueries, scrollCalls,
    resetCursor() { cursor = 0; },
    flushEffects() { for (const fn of effects.splice(0)) fn(); },
    disposeEffects() { for (const s of slots) s?.dispose?.(); },
  };
}

test('areRecentCardsEqual compares field-level attributes and minute buckets while skipping redundant broadcasts', async (t) => {
  const calls = [];
  const baseTime = 1_200_000; // exact minute boundary
  let currentCards = [
    {
      deviceId: 'local', sessionId: 'sess-1', title: '任务一', status: 'idle',
      pinned: false, reviewing: false, priority: 'P4', note: '', stale: false,
      workspace: 'demo-workspace', updatedAt: baseTime + 1000, todos: [],
    },
  ];
  const harness = createFullClientHarness({
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : { action: 'getState' };
      calls.push({ url, body });
      return {
        ok: true, status: 200,
        text: async () => JSON.stringify({ ok: true, localDeviceId: 'local', cards: currentCards }),
        json: async () => ({ ok: true, localDeviceId: 'local', cards: currentCards }),
      };
    },
  });
  t.after(harness.disposeEffects);

  const { areRecentCardsEqual, syncGlobalCards, getGlobalCachedCards } = harness.exports.todo;
  assert.equal(typeof areRecentCardsEqual, 'function');

  // Same minute bucket -> equal
  assert.equal(areRecentCardsEqual(
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', status: 'idle', pinned: false, reviewing: false, priority: 'P4', note: '', stale: false, workspace: 'demo', updatedAt: 60_000 + 500, todos: [] }],
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', status: 'idle', pinned: false, reviewing: false, priority: 'P4', note: '', stale: false, workspace: 'demo', updatedAt: 60_000 + 45_000, todos: [] }],
  ), true);

  // Different minute bucket or field -> not equal
  assert.equal(areRecentCardsEqual(
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', status: 'idle', updatedAt: 60_000 }],
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', status: 'idle', updatedAt: 120_000 }],
  ), false);
  assert.equal(areRecentCardsEqual(
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', status: 'idle', stale: false, updatedAt: 60_000 }],
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', status: 'idle', stale: true, updatedAt: 60_000 }],
  ), false);
  assert.equal(areRecentCardsEqual(
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', todos: [{ id: '1' }], updatedAt: 60_000 }],
    [{ deviceId: 'd1', sessionId: 's1', title: 'A', todos: [], updatedAt: 60_000 }],
  ), false);

  await syncGlobalCards();
  const firstRef = getGlobalCachedCards();
  // Return a cloned array with same semantic fields in same minute bucket
  currentCards = currentCards.map((c) => ({ ...c, updatedAt: baseTime + 20_000 }));
  await syncGlobalCards();
  assert.equal(getGlobalCachedCards(), firstRef, 'identical fields must retain previous array reference');

  // Mount global service and verify dsh-au:todo-state-data skips notify when unchanged
  harness.exports.apply({
    get: () => null,
    effect(fn) { const d = fn(); if (typeof d === 'function') return d; },
    slots: { inject() {}, register() { return () => {}; } },
    layout: { selectPanel() {}, toggleSidebar() {} },
    shortcuts: { register() { return () => {}; } },
  });
  const beforeEvents = harness.dispatchedEvents.filter((e) => e.type === 'dsh-au:recent-state-changed').length;
  harness.win.dispatchEvent({ type: 'dsh-au:todo-state-data', detail: { ok: true, localDeviceId: 'local', cards: currentCards } });
  const afterEvents = harness.dispatchedEvents.filter((e) => e.type === 'dsh-au:recent-state-changed').length;
  assert.equal(afterEvents, beforeEvents, 'unchanged cards must skip recent-state-changed broadcast');
});

test('openCard / navigateToCardGlobal skips probeRemote and scrollSidebar:false avoids forced recent-group DOM scroll', async (t) => {
  const apiCalls = [];
  const clock = scheduler(2_000_000);
  const harness = createFullClientHarness({
    clock,
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      apiCalls.push({ url, action: body.action, deviceId: body.deviceId });
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, confirmed: true }),
        json: async () => ({ ok: true, confirmed: true }),
      };
    },
  });
  t.after(harness.disposeEffects);

  // Use source fragment directly to test SidebarRecentSection + navigateToCardGlobal
  const { todo } = harness.exports;
  assert.equal(typeof todo.areRecentCardsEqual, 'function');
  // Verify no probeRemote or unconditional refresh in openCard path
  const todoSrc = readFileSync(join(srcDir, '14-todo.js'), 'utf8');
  const openCardSlice = todoSrc.slice(todoSrc.indexOf('const openCard = useCallback'), todoSrc.indexOf('const updatePriority = async'));
  assert.doesNotMatch(openCardSlice, /refresh\(\)/, 'openCard must not unconditionally trigger full getState refresh');
  const navSlice = todoSrc.slice(todoSrc.indexOf('async function navigateToCardGlobal'), todoSrc.indexOf('async function syncGlobalCards'));
  assert.doesNotMatch(navSlice, /probeRemote/, 'navigateToCardGlobal must not serially call probeRemote');

  // Verify scrollSidebar: false does not querySelectorAll or scrollIntoView in revealSessionInRecentGroup
  const effectDisposers = [];
  harness.exports.apply({
    get: () => null,
    effect(fn) { const d = fn(); if (typeof d === 'function') effectDisposers.push(d); },
    slots: { inject() {}, register() { return () => {}; } },
    layout: { selectPanel() {}, toggleSidebar() {} },
    shortcuts: { register() { return () => {}; } },
  });
  t.after(() => { for (const d of effectDisposers) try { d(); } catch {} });
  harness.win.dispatchEvent({
    type: 'dsh-au:todo-state-data',
    detail: {
      ok: true,
      localDeviceId: 'local',
      cards: [{ deviceId: 'example-remote', sessionId: 'sess-1', title: '远端对话', status: 'done', updatedAt: Date.now() - 5000 }],
    },
  });
  // Calling revealSessionInRecentGroup directly with expand:true WOULD scroll; navigateToCardGlobal with scrollSidebar:false must NOT.
  harness.domQueries.length = 0;
  harness.scrollCalls.length = 0;
  // Verify skipScroll: !scrollSidebar bypasses forced DOM queries and scrollIntoView while preserving revealSessionInRecentGroup
  assert.match(todoSrc, /const revealedInRecent = revealSessionInRecentGroup\(/);
  assert.match(todoSrc, /skipScroll:\s*!scrollSidebar/);
  const revealSkipped = todo.revealSessionInRecentGroup('sess-1', { deviceId: 'example-remote', expand: false, skipScroll: true, doc: harness.doc });
  assert.equal(revealSkipped, true);
  assert.equal(harness.domQueries.length, 0);
  assert.equal(harness.scrollCalls.length, 0);
  // Also check that stale cards render gentle tooltip without clearing
  assert.match(todoSrc, /弱网缓存 · 同步中/);
});

test('mergeRemoteWorkspaces drops session-sort-diag spam and memoizes repeated rebuildNativeRemoteRegistry calls', async (t) => {
  const apiCalls = [];
  const harness = createFullClientHarness({
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      apiCalls.push({ url, body });
      return { ok: true, status: 200, text: async () => '{}', json: async () => ({ ok: true }) };
    },
  });
  t.after(harness.disposeEffects);

  const rw = harness.exports.remoteWorkspaces;
  const serverWs = [{
    deviceId: 'example-remote',
    deviceName: 'example-remote',
    workspaceId: 'demo-workspace',
    title: 'demo-workspace',
    path: '/workspace/demo',
    sessions: [
      { sessionId: 's-1', title: '会话 1', status: 'idle', updatedAt: 1_000_000 },
      { sessionId: 's-2', title: '会话 2', status: 'idle', updatedAt: 500_000 },
    ],
  }];
  const snapMap = new Map([[
    'example-remote',
    {
      workspaces: [{
        deviceId: 'example-remote',
        workspaceId: 'demo-workspace',
        title: 'demo-workspace',
        path: '/workspace/demo',
        sessions: [
          { sessionId: 's-1', title: '会话 1', status: 'idle', updatedAt: 100_000 },
          { sessionId: 's-2', title: '会话 2', status: 'idle', updatedAt: 800_000 },
        ],
      }],
      updatedAt: 1_100_000,
      fromControlledFrame: true,
    },
  ]]);

  rw.store.serverWorkspaces = serverWs;
  rw.store.controlledSnapshots = snapMap;
  rw.store.devices = [{ id: 'example-remote', name: 'example-remote' }];

  const first = rw.mergeRemoteWorkspaces(rw.store.serverWorkspaces, rw.store.controlledSnapshots, rw.store.devices, rw.store.hiddenKeys);
  const second = rw.mergeRemoteWorkspaces(rw.store.serverWorkspaces, rw.store.controlledSnapshots, rw.store.devices, rw.store.hiddenKeys);
  assert.equal(first, second, 'identical inputs must return memoized mergeRemoteWorkspaces result');

  // Verify zero session-sort-diag calls even with >60_000ms inversion between server and snapshot
  assert.equal(
    apiCalls.some((c) => c.body?.event === 'session-sort-diag'),
    false,
    'session-sort-diag must never be emitted over /dsh-au/api',
  );

  // Mutating controlledSnapshots invalidates the memoized result
  snapMap.set('example-remote', {
    workspaces: [{
      deviceId: 'example-remote',
      workspaceId: 'demo-workspace',
      title: 'demo-workspace',
      path: '/workspace/demo',
      sessions: [{ sessionId: 's-1', title: '会话 1 新', status: 'idle', updatedAt: 1_200_000 }],
    }],
    updatedAt: 1_200_000,
    fromControlledFrame: true,
  });
  const third = rw.mergeRemoteWorkspaces(rw.store.serverWorkspaces, rw.store.controlledSnapshots, rw.store.devices, rw.store.hiddenKeys);
  assert.notEqual(third, first, 'mutating controlledSnapshots must invalidate memoized result');
});

test('preload retries catalog-not-ready when catalog-ready arrives and immediately dismisses transition mask on window-ready', async () => {
  const now = 1_000_000;
  const clock = scheduler(now);
  const listeners = new Set();
  const catalogSubscribers = new Set();
  let catalogById = {};
  const parent = { messages: [], postMessage(msg) { this.messages.push(msg); } };
  const receiverWin = {
    name: 'dsh-au-controlled:example-remote',
    parent,
    addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
  };
  const remoteFrame = {
    contentWindow: {
      messages: [],
      postMessage(msg) {
        this.messages.push(msg);
        for (const fn of [...listeners]) fn({ source: parent, data: msg });
      },
    },
  };
  const ctx = {
    get(name) {
      if (name !== 'sessions') return undefined;
      return {
        list: {
          getSnapshot: () => ({ byId: catalogById }),
          subscribe: (fn) => { catalogSubscribers.add(fn); return () => catalogSubscribers.delete(fn); },
        },
      };
    },
  };
  const preloadRequests = [];
  const fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    preloadRequests.push(body);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(body.action === 'preloadSession'
        ? { ok: true, result: 'ready', sessionId: body.sessionId, updatedAt: body.updatedAt }
        : { ok: true }),
    };
  };

  const client = loadPreloadHelpers({ window: receiverWin, fetch, now });
  const coordinator = client.createRemoteSessionPreloadCoordinator({
    findFrame: () => remoteFrame,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const disposeReceiver = client.installControlledSessionPreload(ctx);

  // Wire parent.postMessage back into coordinator.handleMessage
  const origPost = parent.postMessage.bind(parent);
  parent.postMessage = (msg) => {
    origPost(msg);
    coordinator.handleMessage({ source: remoteFrame.contentWindow, data: msg });
  };

  coordinator.updatePlan([{ deviceId: 'example-remote', sessionId: 'sess-ready', updatedAt: now - 100 }]);
  coordinator.handleMessage({ source: remoteFrame.contentWindow, data: { source: 'dsh-au', type: 'frame-ready' } });
  await Promise.resolve();

  // First attempt hits empty catalog -> skipped with reason 'catalog-not-ready' (NOT permanently blacklisted)
  assert.ok(parent.messages.some((m) => m.type === 'dsh-au:session-preload-skipped' && m.reason === 'catalog-not-ready'));
  assert.equal(preloadRequests.length, 0);

  // Catalog hydrates from 0 -> 1 row -> emits catalog-ready -> coordinator clears backoff and immediately pumps
  catalogById = { 'sess-ready': { id: 'sess-ready', updatedAt: now - 100 } };
  for (const fn of [...catalogSubscribers]) fn();
  for (let i = 0; i < 8; i++) await Promise.resolve();

  assert.equal(preloadRequests.filter((r) => r.action === 'preloadSession').length, 1);
  assert.ok(parent.messages.some((m) => m.type === 'dsh-au:session-preload-ready' && m.sessionId === 'sess-ready'));

  // Re-running updatePlan must NOT re-preload already ready session
  coordinator.updatePlan([{ deviceId: 'example-remote', sessionId: 'sess-ready', updatedAt: now - 100 }]);
  await clock.advance(10_000);
  assert.equal(preloadRequests.filter((r) => r.action === 'preloadSession').length, 1);

  coordinator.dispose();
  disposeReceiver();

  // Verify 14a dismisses stage-transition when foreground-state reports window-ready or already-open
  const harness = createFullClientHarness();
  harness.exports.remoteWorkspaces.store.hostCtx = {
    get: () => null,
    effect: () => {},
  };
  let cleanupCtrl;
  harness.exports.apply({
    get: () => null,
    effect(fn) { const d = fn(); if (typeof d === 'function') cleanupCtrl = d; },
    slots: { inject() {}, register() { return () => {}; } },
    layout: { selectPanel() {}, toggleSidebar() {} },
    shortcuts: { register() { return () => {}; } },
  });
  const stageBefore = harness.dispatchedEvents.filter((e) => e.type === 'dsh-au:stage-transition' && e.detail?.active === false).length;
  harness.win.dispatchEvent({
    type: 'message',
    source: {},
    data: {
      source: 'dsh-au',
      type: 'dsh-au:session-preload-foreground-state',
      deviceId: 'example-remote',
      sessionId: 'sess-ready',
      stage: 'window-ready',
      generation: 1,
    },
  });
  const stageAfter = harness.dispatchedEvents.filter((e) => e.type === 'dsh-au:stage-transition' && e.detail?.active === false).length;
  assert.ok(stageAfter > stageBefore, 'window-ready foreground-state must immediately clear stage transition mask');
  cleanupCtrl?.();
});

test('route.status === unknown with verified DSH identity is eligible for preload while unverified unknown page stays blocked', () => {
  const now = 1_000_000;
  const { collectRecentRemoteSessions, remoteSessionPreloadIsOffline } = loadPreloadHelpers({ now });
  const { isConfirmedPreloadRoute } = loadRoutesHelpers();
  assert.equal(remoteSessionPreloadIsOffline({ status: 'unknown' }), true);
  assert.equal(remoteSessionPreloadIsOffline({ status: 'unknown', online: true }), false);

  // Unverified unknown page (no instanceId/hostname) must stay blocked; verified DSH peer with temporary status_miss is eligible
  assert.equal(isConfirmedPreloadRoute({ id: 'r1', probeCompleted: true, online: true, status: 'unknown' }), false);
  assert.equal(isConfirmedPreloadRoute({ id: 'r2', probeCompleted: true, online: true, status: 'unknown', instanceId: 'au_verified' }), true);
  assert.equal(isConfirmedPreloadRoute({ id: 'r3', probeCompleted: true, online: true, status: 'unknown', hostname: 'example-peer' }), true);
  assert.equal(isConfirmedPreloadRoute({ id: 'r4', probeCompleted: false, online: true, status: 'idle', instanceId: 'au_verified' }), false);

  const workspaces = [
    {
      deviceId: 'example-remote',
      online: true,
      deviceStatus: 'unknown',
      sessions: [{ id: 's-unknown-route', updatedAt: now - 500 }],
    },
  ];
  assert.deepEqual(
    collectRecentRemoteSessions(workspaces, { now, localDeviceId: 'local' }),
    [{ deviceId: 'example-remote', sessionId: 's-unknown-route', updatedAt: now - 500 }],
  );

  // Verify 11-shell.js and 14a-remote-workspaces.js use unified isConfirmedPreloadRoute guard
  const shellSrc = readFileSync(join(srcDir, '11-shell.js'), 'utf8');
  const rwSrc = readFileSync(join(srcDir, '14a-remote-workspaces.js'), 'utf8');
  const shellGate = shellSrc.slice(shellSrc.indexOf('const isEligiblePreloadDevice'), shellSrc.indexOf('const preloadQueueSignature'));
  assert.doesNotMatch(shellGate, /route\.status\s*!==\s*'unknown'/);
  assert.match(shellGate, /isConfirmedPreloadRoute\(route\)/);

  const rwPlan = rwSrc.slice(rwSrc.indexOf('const routeReady = Boolean('), rwSrc.indexOf('const online = routeReady'));
  assert.doesNotMatch(rwPlan, /route\.status\s*!==\s*'unknown'/);
  assert.match(rwPlan, /isConfirmedPreloadRoute\(route\)/);
});

test('selectRouteForCurrentAccess prevents same-tier flapping with preferredRouteId and prefers lower rttMs', () => {
  const { selectRouteForCurrentAccess, sortRoutesByPreference } = loadRoutesHelpers();

  // Same-tier tunnel routes: lowest rttMs wins initially
  const routes = [
    { id: 'tunnel-slow', transport: 'tunnel', kind: 'remote', status: 'idle', online: true, rttMs: 240 },
    { id: 'tunnel-fast', transport: 'tunnel', kind: 'remote', status: 'idle', online: true, rttMs: 65 },
  ];
  assert.equal(selectRouteForCurrentAccess(routes, 'local').id, 'tunnel-fast');
  assert.equal(sortRoutesByPreference(routes)[0].id, 'tunnel-fast');

  // Hysteresis: when preferredRouteId 'tunnel-slow' is still ready and same-tier, keep 'tunnel-slow' instead of flapping
  assert.equal(
    selectRouteForCurrentAccess(routes, 'local', { preferredRouteId: 'tunnel-slow' }).id,
    'tunnel-slow',
  );

  // Cross-tier upgrade: if LAN becomes ready while preferredRouteId is tunnel, upgrade to LAN
  const withLan = [
    ...routes,
    { id: 'lan-1', transport: 'lan', kind: 'lan', status: 'idle', online: true, rttMs: 12 },
  ];
  assert.equal(
    selectRouteForCurrentAccess(withLan, 'local', { preferredRouteId: 'tunnel-slow' }).id,
    'lan-1',
  );

  // If preferredRouteId goes offline, switch to fastest ready route
  const preferredOffline = [
    { id: 'tunnel-slow', transport: 'tunnel', kind: 'remote', status: 'offline', online: false, rttMs: 240 },
    { id: 'tunnel-fast', transport: 'tunnel', kind: 'remote', status: 'idle', online: true, rttMs: 65 },
  ];
  assert.equal(
    selectRouteForCurrentAccess(preferredOffline, 'local', { preferredRouteId: 'tunnel-slow' }).id,
    'tunnel-fast',
  );
});

test('SSE controller handles state-changed self patch, exponential backoff with 10s reset, 404 stop, dynamic polling, and 2s throttled network-wake', async () => {
  const { createShellSseAndWakeController } = loadShellSseFactory();
  const clock = scheduler(5_000_000);
  const winListeners = new Map();
  const docListeners = new Map();
  const events = [];
  const win = {
    __dshAuSseConnected: false,
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      events.push(ev);
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
  };
  const doc = {
    visibilityState: 'visible',
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
  };

  const createdSources = [];
  class MockEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.listeners = new Map();
      createdSources.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    close() { this.closed = true; }
    emitOpen() { this.onopen?.(); }
    emitEvent(type, data) {
      for (const fn of [...(this.listeners.get(type) || [])]) fn({ data: JSON.stringify(data) });
    }
    emitError(err = {}) { this.onerror?.(err); }
  }

  let refreshes = 0;
  const selfPatches = [];
  const ctrl = createShellSseAndWakeController({
    win,
    doc,
    EventSourceCtor: MockEventSource,
    fetchFn: async () => ({ status: 200 }),
    now: clock.now,
    random: () => 0.5, // jitter factor = 1.0 exactly
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearTimer,
    onRefresh: () => { refreshes += 1; },
    onSelfPatch: (patch) => { selfPatches.push(patch); },
  });

  assert.equal(createdSources.length, 1);
  assert.equal(win.__dshAuSseConnected, false);

  // Initial polling is 4000ms
  await clock.advance(4000);
  assert.equal(refreshes, 1);

  // Open SSE -> dynamic polling relaxes to 15000ms
  createdSources[0].emitOpen();
  assert.equal(win.__dshAuSseConnected, true);
  await clock.advance(4000);
  assert.equal(refreshes, 1, '4s tick must be paused while SSE is connected');

  // state-changed updates self immediately and debounces refresh by 150ms
  createdSources[0].emitEvent('state-changed', { self: { statusV2: 'busy', runningCount: 2 } });
  assert.equal(selfPatches.length, 1);
  assert.equal(selfPatches[0].statusV2, 'busy');
  assert.equal(refreshes, 1);
  await clock.advance(150);
  assert.equal(refreshes, 2);

  // Disconnect -> immediately restores 4s polling & schedules exponential backoff 1s -> 2s -> 4s
  createdSources[0].emitError();
  assert.equal(win.__dshAuSseConnected, false);
  await clock.advance(1000);
  assert.equal(createdSources.length, 2);
  createdSources[1].emitError();
  await clock.advance(1999);
  assert.equal(createdSources.length, 2);
  await clock.advance(1);
  assert.equal(createdSources.length, 3);
  createdSources[2].emitError();
  await clock.advance(4000);
  assert.equal(createdSources.length, 4);

  // Stable connection >10s resets backoff attempt counter to 0
  createdSources[3].emitOpen();
  await clock.advance(10_000);
  assert.equal(ctrl.getReconnectAttempt(), 0);

  // Network wake: focus + visibilitychange within 2s are throttled to 1 wake
  const wakeBefore = events.filter((e) => e.type === 'dsh-au:network-wake').length;
  win.dispatchEvent({ type: 'focus' });
  win.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(events.filter((e) => e.type === 'dsh-au:network-wake').length, wakeBefore + 1);
  await clock.advance(2000);
  win.dispatchEvent({ type: 'online' });
  assert.equal(events.filter((e) => e.type === 'dsh-au:network-wake').length, wakeBefore + 2);

  // 404 unsupported stops reconnection permanently
  createdSources[3].emitError({ status: 404 });
  assert.equal(ctrl.isUnsupported(), true);
  await clock.advance(30_000);
  assert.equal(createdSources.length, 4);

  ctrl.dispose();
});

test('recent optimistic override layer shields pinned cards from stale todo-state-data until confirmed and rolls back on failure', async () => {
  const clock = scheduler(1_000_000);
  let pinShouldFail = false;
  let serverPinnedB = false;
  const jsonResp = (payload, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  });
  const harness = createFullClientHarness({
    clock,
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      if (url === '/dsh-au-todo/api' && body.action === 'setPinned') {
        if (pinShouldFail) return jsonResp({ ok: false, error: '远端写入失败' }, 500);
        serverPinnedB = body.pinned === true;
        return jsonResp({ ok: true });
      }
      if (url === '/dsh-au-todo/api' && body.action === 'getState') {
        return jsonResp({
          ok: true,
          localDeviceId: 'local-host',
          cards: [
            { deviceId: 'example-peer', sessionId: 'sess-a', title: '既有置顶', pinned: true, status: 'idle', updatedAt: 999_000 },
            { deviceId: 'example-peer', sessionId: 'sess-b', title: '待置顶对话', pinned: serverPinnedB, status: 'idle', updatedAt: 999_500 },
          ],
        });
      }
      return jsonResp({ ok: true });
    },
  });
  harness.win.__dshAuSseConnected = true;
  const todo = harness.exports.todo;
  todo.clearRecentOptimisticOverrides();

  // 1. 建立初始卡片，并挂载全局监听器（含 onTodoStateData）
  const cleanups = [];
  harness.exports.apply({
    get: () => null,
    inject: () => {},
    on: () => () => {},
    effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); },
    slots: { inject() {}, register() { return () => {}; } },
    layout: { selectPanel() {}, toggleSidebar() {} },
    shortcuts: { register() { return () => {}; } },
  });
  await todo.syncGlobalCards();
  assert.equal(todo.isSessionPinnedToRecent('example-peer', 'sess-b'), false);

  // 2. 点击固定 sess-b -> 立即乐观生效
  const pinPromise = todo.togglePinSessionToRecent({ deviceId: 'example-peer', sessionId: 'sess-b', title: '待置顶对话', isLocal: false });
  assert.equal(todo.isSessionPinnedToRecent('example-peer', 'sess-b'), true);

  // 3. 模拟在途旧快照经 dsh-au:todo-state-data 抵达（sess-b 仍是 pinned:false，甚至缺失历史卡片）-> 不得闪回或消失
  harness.win.dispatchEvent({
    type: 'dsh-au:todo-state-data',
    detail: {
      ok: true,
      localDeviceId: 'local-host',
      cards: [
        { deviceId: 'example-peer', sessionId: 'sess-a', title: '既有置顶', pinned: true, status: 'idle', updatedAt: 999_000 },
        { deviceId: 'example-peer', sessionId: 'sess-b', title: '待置顶对话', pinned: false, status: 'idle', updatedAt: 999_500 },
      ],
    },
  });
  assert.equal(todo.isSessionPinnedToRecent('example-peer', 'sess-a'), true);
  assert.equal(todo.isSessionPinnedToRecent('example-peer', 'sess-b'), true);

  const pinRes = await pinPromise;
  assert.equal(pinRes.ok, true);

  // 4. 服务端确认快照返回 pinned:true -> 正常释放覆写且保持置顶
  harness.win.dispatchEvent({
    type: 'dsh-au:todo-state-data',
    detail: {
      ok: true,
      localDeviceId: 'local-host',
      cards: [
        { deviceId: 'example-peer', sessionId: 'sess-a', title: '既有置顶', pinned: true, status: 'idle', updatedAt: 999_000 },
        { deviceId: 'example-peer', sessionId: 'sess-b', title: '待置顶对话', pinned: true, status: 'idle', updatedAt: 999_500 },
      ],
    },
  });
  assert.equal(todo.isSessionPinnedToRecent('example-peer', 'sess-b'), true);

  // 5. 写入失败时覆写立刻撤销并回滚到服务端真实状态
  pinShouldFail = true;
  const failRes = await todo.togglePinSessionToRecent({ deviceId: 'example-peer', sessionId: 'sess-b', title: '待置顶对话', isLocal: false });
  assert.equal(failRes.ok, false);
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  // 取消固定失败后，应立刻回滚恢复为服务端真实的 pinned:true
  assert.equal(todo.isSessionPinnedToRecent('example-peer', 'sess-b'), true);

  todo.clearRecentOptimisticOverrides();
  for (const fn of cleanups.splice(0).reverse()) fn();
});
