import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/build-client.js';

const stylesSrc = readFileSync(new URL('../client/src/02-styles.js', import.meta.url), 'utf8');
const shellSrc = readFileSync(new URL('../client/src/11-shell.js', import.meta.url), 'utf8');
const remoteWsSrc = readFileSync(new URL('../client/src/14a-remote-workspaces.js', import.meta.url), 'utf8');
const builtClientSrc = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      for (const fn of [...(listeners.get(event.type) || [])]) {
        fn(event);
      }
      return true;
    },
  };
}

function loadRemoteWorkspacesModule({ mobile = false, callApiImpl = async () => ({ ok: true }) } = {}) {
  const win = Object.assign(createEventTarget(), {
    innerWidth: mobile ? 390 : 1280,
    innerHeight: mobile ? 844 : 800,
    location: { href: 'http://127.0.0.1:4321/' },
    alertCalls: [],
    alert(msg) { this.alertCalls.push(msg); },
    toastCalls: [],
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout,
    clearTimeout,
  });
  const doc = {
    documentElement: {
      getAttribute(name) {
        return name === 'data-dsh-au-remote-active' ? 'true' : null;
      },
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
  const sandbox = {
    window: win,
    document: doc,
    localStorage: {
      _m: new Map(),
      getItem(k) { return this._m.get(k) ?? null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); },
    },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    require(id) {
      if (id === 'react') {
        return {
          createElement() { return null; },
          useState(init) { return [typeof init === 'function' ? init() : init, () => {}]; },
          useEffect() {},
        };
      }
      if (id === 'react-dom') return { createPortal(x) { return x; }, render() {} };
      return null;
    },
    shouldSuppressRemoteWorkspacesOnMobile: () => mobile,
    callApi: callApiImpl,
    sanitizeExtIconSvg: (s) => (typeof s === 'string' && s.includes('<svg') ? s : ''),
    markControlledSessionConfirmed: () => false,
    syncControlledSessionsWithBackendState: () => {},
    sanitizeTextForSync: (s) => String(s || ''),
    extractControlledWorkspacesSnapshot: () => ({ workspaces: [] }),
    postControlledWorkspacesSnapshot: () => {},
    ensureControlledFrameStyle: () => {},
    readNativeSelectedSessionId: () => '',
    showGlobalToast: (payload) => { win.toastCalls.push(payload); },
    Map, Set, Array, Object, String, Number, Boolean, Date, JSON, Math, Promise, Error, RegExp, console,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${remoteWsSrc}\nthis.__exported = remoteWorkspacesClient;`, sandbox);
  return { mod: sandbox.__exported, win, doc };
}

test('虚拟 ID 前缀与含冒号 itemId 解析正确', () => {
  const { mod } = loadRemoteWorkspacesModule();
  const { helpers } = mod;
  assert.equal(helpers.NATIVE_EXT_WS_PREFIX, 'dsh-au-ext-ws:');
  assert.equal(helpers.NATIVE_EXT_SESS_PREFIX, 'dsh-au-ext-sess:');

  const wsId = helpers.toNativeExtWorkspaceId('ext-a', 'ws:sub:1');
  assert.equal(wsId, 'dsh-au-ext-ws:ext-a:ws:sub:1');
  assert.deepEqual({ ...helpers.parseNativeExtWorkspaceId(wsId) }, { extId: 'ext-a', wsId: 'ws:sub:1' });

  const sessId = helpers.toNativeExtSessionId('claude-history', 'slug:uuid-123:456');
  assert.equal(sessId, 'dsh-au-ext-sess:claude-history:slug:uuid-123:456');
  assert.deepEqual({ ...helpers.parseNativeExtSessionId(sessId) }, { extId: 'claude-history', itemId: 'slug:uuid-123:456' });
});

test('移动端不抑制 workspaces 扩展工作区，仅抑制远端设备工作区', () => {
  const { mod } = loadRemoteWorkspacesModule({ mobile: true });
  const { store, rebuildNativeRemoteRegistry, toNativeExtWorkspaceId, toNativeExtSessionId } = mod.helpers;

  store.serverWorkspaces = [
    { deviceId: 'mac-1', deviceName: 'Mac', workspaceId: 'ws-r', title: 'Remote', path: '/r', updatedAt: 1000, sessions: [] },
  ];
  store.extDescriptors = [
    { id: 'ext-ws', title: '扩展工作区', order: 1, iconSvg: '', sidebarMode: 'workspaces' },
  ];
  store.extWorkspacesByExtId.set('ext-ws', {
    canCreateSession: false,
    workspaces: [
      {
        id: 'proj-1',
        title: 'My Project',
        path: '/tmp/proj-1',
        updatedAt: 2000,
        sessions: [{ id: 'slug:uuid-1', title: 'Session 1', updatedAt: 2000 }],
      },
    ],
  });

  const merged = rebuildNativeRemoteRegistry();
  assert.equal(merged.visible.length, 0);
  assert.equal(store.nativeWorkspaceById.size, 0);
  assert.equal(store.nativeExtWorkspaceById.size, 1);
  assert.ok(store.nativeExtWorkspaceById.has(toNativeExtWorkspaceId('ext-ws', 'proj-1')));
  assert.ok(store.nativeExtSessionById.has(toNativeExtSessionId('ext-ws', 'slug:uuid-1')));
});

test('扩展工作区与会话写操作安全拦截，canCreateSession=false 时不建本机会话', async () => {
  const apiCalls = [];
  const { mod, win } = loadRemoteWorkspacesModule({
    callApiImpl: async (action, payload) => {
      apiCalls.push({ action, payload });
      return { ok: true, session: { id: 'created:1', title: 'New' } };
    },
  });
  const { store, installNativeWorkspaceBridge, toNativeExtWorkspaceId, toNativeExtSessionId, shouldSwitchToLocalOnSidebarClick } = mod.helpers;

  store.extDescriptors = [
    { id: 'ext-ro', title: '只读扩展', order: 1, sidebarMode: 'workspaces' },
    { id: 'ext-rw', title: '可写扩展', order: 2, sidebarMode: 'workspaces' },
  ];
  store.extWorkspacesByExtId.set('ext-ro', {
    canCreateSession: false,
    workspaces: [{ id: 'w1', title: 'RO', path: '/ro', updatedAt: 1000, sessions: [{ id: 's:1', title: 'S1', updatedAt: 1000 }] }],
  });
  store.extWorkspacesByExtId.set('ext-rw', {
    canCreateSession: true,
    workspaces: [{ id: 'w2', title: 'RW', path: '/rw', updatedAt: 2000, sessions: [] }],
  });

  const origCalled = [];
  const wsList = { getSnapshot: () => ({ phase: 'ready', items: [], pinnedSessionIds: [], archivedSessionIds: [] }) };
  const sessList = { getSnapshot: () => ({ ids: [], byId: {} }) };
  const uiWorkspace = {
    openSession: (id) => origCalled.push(['openSession', id]),
    openWorkspace: (id) => origCalled.push(['openWorkspace', id]),
    startSession: (id) => origCalled.push(['startSession', id]),
  };
  const workspacesSvc = {
    list: wsList,
    pinSession: async (id) => origCalled.push(['pinSession', id]),
    unpinSession: async (id) => origCalled.push(['unpinSession', id]),
    archiveSession: async (id) => origCalled.push(['archiveSession', id]),
    unarchiveSession: async (id) => origCalled.push(['unarchiveSession', id]),
    rename: async (id) => origCalled.push(['renameWs', id]),
    remove: async (id) => origCalled.push(['removeWs', id]),
  };
  const sessionsSvc = {
    list: sessList,
    rename: async (id) => origCalled.push(['renameSess', id]),
  };
  const remoteAccessSvc = {
    source: { deleteSession: async (id) => origCalled.push(['deleteSess', id]) },
  };
  installNativeWorkspaceBridge({ uiWorkspace, workspaces: workspacesSvc, sessions: sessionsSvc, remoteAccess: remoteAccessSvc });

  const roWsId = toNativeExtWorkspaceId('ext-ro', 'w1');
  const rwWsId = toNativeExtWorkspaceId('ext-rw', 'w2');
  const roSessId = toNativeExtSessionId('ext-ro', 's:1');

  // 1. openSession 命中扩展会话时派发事件，不调 origOpenSession
  const dispatched = [];
  win.addEventListener('dsh-au:open-ext-native-session', (e) => dispatched.push(e.detail));
  uiWorkspace.openSession(roSessId);
  assert.equal(dispatched.length, 1);
  assert.deepEqual({ ...dispatched[0] }, { extId: 'ext-ro', itemId: 's:1', title: 'S1', cwd: '/ro' });

  // 2. startSession / openWorkspace 在 canCreateSession=false 时通过统一全局 Toast 提示并拦截，不调 orig 也不弹 window.alert
  const startBlocked = await uiWorkspace.startSession(roWsId);
  assert.equal(startBlocked, false);
  assert.equal(win.alertCalls.length, 0);
  assert.equal(win.toastCalls.length, 1);
  assert.match(String(win.toastCalls[0]?.message || ''), /不支持直接新建会话/);

  // 3. startSession 在 canCreateSession=true 时调 createSession 并打开新会话
  const startOk = await uiWorkspace.startSession(rwWsId);
  assert.equal(startOk, true);
  assert.ok(apiCalls.some((c) => c.action === 'extAction' && c.payload.subAction === 'createSession' && c.payload.extId === 'ext-rw'));
  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[1].itemId, 'created:1');

  // 4. 写操作全拦截
  await workspacesSvc.pinSession(roSessId);
  await workspacesSvc.unpinSession(roSessId);
  await workspacesSvc.archiveSession(roSessId);
  await workspacesSvc.unarchiveSession(roSessId);
  await workspacesSvc.rename(roWsId, 'X');
  await workspacesSvc.remove(roWsId);
  await sessionsSvc.rename(roSessId, 'Y');
  await remoteAccessSvc.source.deleteSession(roSessId);
  assert.equal(origCalled.length, 0);

  // 5. shouldSwitchToLocalOnSidebarClick 对扩展行放行
  const fakeTarget = (rowKey) => ({
    closest(sel) {
      if (sel.includes('_sidebarCol')) return {};
      if (sel === '[data-row-key^="workspace:"]') return { getAttribute: () => rowKey };
      if (sel === '[data-row-key^="session:"]') return null;
      return null;
    },
  });
  assert.equal(shouldSwitchToLocalOnSidebarClick(fakeTarget(`workspace:${roWsId}`)), false);
});

test('canCreateSession=false 时禁用原生新建会话按钮且不含内联 position fixed', () => {
  const { mod } = loadRemoteWorkspacesModule();
  const { store, decorateNativeRemoteRows, toNativeExtWorkspaceId } = mod.helpers;
  store.extDescriptors = [{ id: 'ext-ro', title: 'RO', order: 1, sidebarMode: 'workspaces' }];
  store.extWorkspacesByExtId.set('ext-ro', {
    canCreateSession: false,
    workspaces: [{ id: 'w1', title: 'RO', path: '/ro', updatedAt: 1000, sessions: [] }],
  });
  const roWsId = toNativeExtWorkspaceId('ext-ro', 'w1');
  const startBtn = {
    disabled: false,
    className: '_startSessionBtn',
    attrs: { 'aria-label': '新建对话' },
    classes: new Set(),
    classList: {
      add(c) { startBtn.classes.add(c); },
      remove(c) { startBtn.classes.delete(c); },
    },
    getAttribute(k) { return this.attrs[k] || null; },
    setAttribute(k, v) { this.attrs[k] = v; },
  };
  const wsRow = {
    attrs: { 'data-row-key': `workspace:${roWsId}` },
    getAttribute(k) { return this.attrs[k] || null; },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelectorAll(sel) { return sel === 'button' ? [startBtn] : []; },
  };
  const fakeDoc = {
    querySelectorAll(sel) {
      if (sel.includes('dsh-au-ext-ws:')) return [wsRow];
      return [];
    },
    querySelector() { return null; },
  };
  decorateNativeRemoteRows(fakeDoc);
  assert.equal(startBtn.disabled, true);
  assert.equal(startBtn.classes.has('dsh-au-ext-ws-create-disabled'), true);
  assert.equal(startBtn.attrs.title, '该扩展暂不支持直接新建会话');

  assert.match(stylesSrc, /\.dsh-au-ext-ws-create-disabled\s*\{/);
  assert.match(shellSrc, /ext\?\.sidebarMode === 'workspaces'/);
  assert.doesNotMatch(shellSrc, /position:\s*'fixed'/);
  assert.doesNotMatch(remoteWsSrc, /position:\s*'fixed'/);
  assert.doesNotMatch(builtClientSrc, /position:\s*'fixed'/);
});

test('扩展原生会话打开后清零 0000e870- 的 mainView 抢占，使虚拟行获得唯一高亮并在切回本机时释放', () => {
  const { mod, win } = loadRemoteWorkspacesModule();
  const { store, installNativeWorkspaceBridge, toNativeExtSessionId, notifyStoreListeners } = mod.helpers;

  store.extDescriptors = [{ id: 'claude-workspace', title: 'Claude', order: 35, sidebarMode: 'workspaces' }];
  store.extWorkspacesByExtId.set('claude-workspace', {
    canCreateSession: true,
    workspaces: [{
      id: 'proj-a',
      title: 'Project A',
      path: '/tmp/proj-a',
      updatedAt: 2000,
      sessions: [{ id: 'proj-a:uuid-1', title: '历史对话 1', updatedAt: 2000 }],
    }],
  });

  const bridgedId = '0000e870-1111-2222-3333-444455556666';
  const localId = 'local-sess-999';
  let rawById = {
    [bridgedId]: { id: bridgedId, title: '历史对话 1', retainedBy: { mainView: 1 } },
    [localId]: { id: localId, title: '本机对话', retainedBy: { mainView: 0 } },
  };
  let rawIds = [bridgedId, localId];
  const wsList = {
    getSnapshot: () => ({ phase: 'ready', items: [{ workspaceId: 'ws-local', title: 'Local', sessionIds: [localId] }], pinnedSessionIds: [], archivedSessionIds: [] }),
  };
  const sessList = {
    getSnapshot: () => ({ ids: rawIds, byId: rawById }),
  };
  const origCalls = [];
  const uiWorkspace = {
    openSession: (id) => origCalls.push(id),
    view: { setGroupExpanded: () => {} },
  };
  installNativeWorkspaceBridge({ uiWorkspace, workspaces: { list: wsList }, sessions: { list: sessList } });

  const virtualSid = toNativeExtSessionId('claude-workspace', 'proj-a:uuid-1');
  store.activeExtNativeSession = { extId: 'claude-workspace', itemId: 'proj-a:uuid-1', dshSessionId: bridgedId };
  notifyStoreListeners();

  // 1. DSH 原生侧边栏通过 Object.values(list.byId).find(s => (s.retainedBy.mainView ?? 0) > 0) 应命中虚拟行
  const snapExt = sessList.getSnapshot();
  assert.equal(snapExt.byId[bridgedId].retainedBy.mainView, 0);
  assert.equal(snapExt.byId[virtualSid].retainedBy.mainView, 1);
  const selectedId = Object.values(snapExt.byId).find((s) => (s.retainedBy?.mainView ?? 0) > 0)?.id;
  assert.equal(selectedId, virtualSid);

  // 2. 切回普通本机对话后，即使 activeExtNativeSession 尚未清空，虚拟行也不再高亮
  rawById = {
    [bridgedId]: { id: bridgedId, title: '历史对话 1', retainedBy: { mainView: 0 } },
    [localId]: { id: localId, title: '本机对话', retainedBy: { mainView: 1 } },
  };
  notifyStoreListeners();
  const snapLocal = sessList.getSnapshot();
  assert.equal(snapLocal.byId[virtualSid].retainedBy.mainView, 0);
  assert.equal(snapLocal.byId[localId].retainedBy.mainView, 1);

  // 2b. 点击扩展历史会话进入 loading 态时，即使主视图仍停在普通本机对话，虚拟行也应立即高亮
  store.activeExtNativeSession = { extId: 'claude-workspace', itemId: 'proj-a:uuid-1', dshSessionId: '', loading: true };
  notifyStoreListeners();
  const snapLoading = sessList.getSnapshot();
  assert.equal(snapLoading.byId[virtualSid].retainedBy.mainView, 1);

  // 3. 物理 0000e870- 会话走 openSession 时不应清空 activeExtNativeSession，只有普通本机会话才清空并派发清理事件
  let clearedCount = 0;
  win.addEventListener('dsh-au:clear-ext-native-session', () => { clearedCount += 1; });
  store.activeExtNativeSession = { extId: 'claude-workspace', itemId: 'proj-a:uuid-1', dshSessionId: bridgedId };
  uiWorkspace.openSession(bridgedId);
  assert.ok(store.activeExtNativeSession);
  assert.equal(clearedCount, 0);

  uiWorkspace.openSession(localId);
  assert.equal(store.activeExtNativeSession, null);
  assert.equal(clearedCount, 1);
  assert.deepEqual(origCalls, [bridgedId, localId]);
});

test('打开扩展历史会话时锁定侧边栏滚动位置，防止异步刷新导致跌回顶部', () => {
  const { mod } = loadRemoteWorkspacesModule();
  const { armExtSidebarScrollGuard, flushExtSidebarScrollGuard, disarmExtSidebarScrollGuard } = mod.helpers;

  const listArea = {
    isConnected: true,
    scrollTop: 420,
    getBoundingClientRect: () => ({ top: 100, bottom: 700 }),
  };
  const scrollPort = {
    isConnected: true,
    scrollTop: 180,
    getBoundingClientRect: () => ({ top: 60, bottom: 700 }),
  };
  let scrollIntoViewCalls = 0;
  const targetRow = {
    getBoundingClientRect: () => ({ top: 320, bottom: 356 }),
    scrollIntoView: () => { scrollIntoViewCalls += 1; },
  };
  const fakeDoc = {
    querySelector(sel) {
      if (sel === '[data-sidebar-list-area]') return listArea;
      if (sel === '[data-sidebar-scrollport]') return scrollPort;
      if (sel === '[data-row-key="session:dsh-au-ext-sess:claude-workspace:proj-a:uuid-1"]') return targetRow;
      return null;
    },
  };

  armExtSidebarScrollGuard('dsh-au-ext-sess:claude-workspace:proj-a:uuid-1', fakeDoc);
  // 模拟列表异步刷新后滚动条意外跌回 0
  listArea.scrollTop = 0;
  scrollPort.scrollTop = 0;

  flushExtSidebarScrollGuard('dsh-au-ext-sess:claude-workspace:proj-a:uuid-1', fakeDoc);
  assert.equal(listArea.scrollTop, 420);
  assert.equal(scrollPort.scrollTop, 180);
  // 目标行已在可见视口内，不触发多余 scrollIntoView
  assert.equal(scrollIntoViewCalls, 0);

  disarmExtSidebarScrollGuard();
});

test('工作区形态私人扩展受本机 sidebarExtensions 开关过滤，禁用时不写入清单也不重复派发', () => {
  const CLIENT_RETURN = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";
  const EXPORT_HOOK = '\n    globalThis.__AU_EXT_SYNC_TEST__ = { buildVisibleWorkspaceExtensionDescriptors, syncWorkspaceExtensionDescriptors };\n' + CLIENT_RETURN;
  const storage = new Map();
  const dispatched = [];
  const win = Object.assign(createEventTarget(), {
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    innerWidth: 1280,
    location: { href: 'http://127.0.0.1:7984/' },
    requestAnimationFrame: (cb) => cb(),
  });
  win.addEventListener('dsh-au:private-extensions-updated', (ev) => dispatched.push(ev.detail));
  const doc = { body: { appendChild: (c) => c }, documentElement: {}, querySelector: () => null };
  const exports = {};
  win.__ModuleLoader__ = { load: (def) => { win.definition = def; } };
  const code = build();
  const CustomEventCtor = class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  };
  new Function('window', 'document', 'localStorage', 'fetch', 'globalThis', 'CustomEvent', code.replace(CLIENT_RETURN, EXPORT_HOOK))(
    win, doc, win.localStorage, async () => ({ ok: true, status: 200, text: async () => '{}' }), exports, CustomEventCtor
  );
  win.definition.factory((id) => {
    if (id === 'react') return { Fragment: Symbol('Fragment'), createElement() { return null; }, useState(v) { return [v, () => {}]; }, useRef(v) { return { current: v }; }, useCallback: (fn) => fn, useEffect() {} };
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`未预期依赖: ${id}`);
  });
  const { buildVisibleWorkspaceExtensionDescriptors, syncWorkspaceExtensionDescriptors } = exports.__AU_EXT_SYNC_TEST__;
  const catalog = [
    { id: 'demo-ws-a', title: 'Demo A', order: 20, surfaces: ['sidebar'], sidebarMode: 'workspaces', iconSvg: '<svg></svg>' },
    { id: 'demo-ws-b', title: 'Demo B', order: 30, surfaces: ['sidebar'], sidebarMode: 'workspaces', iconSvg: '' },
    { id: 'demo-tree', title: 'Tree', order: 40, surfaces: ['sidebar'] },
  ];

  // 1. demo-ws-a 被关闭时，过滤结果只保留 demo-ws-b
  const filtered = buildVisibleWorkspaceExtensionDescriptors(catalog, { 'demo-ws-a': false, 'demo-ws-b': true });
  assert.deepEqual(filtered.map((x) => x.id), ['demo-ws-b']);

  // 2. 首次同步会更新 window.__dshAuWorkspaceExtensions 并派发事件；同签名非 force 不重复派发
  syncWorkspaceExtensionDescriptors(catalog, { 'demo-ws-a': false });
  assert.deepEqual(win.__dshAuWorkspaceExtensions.map((x) => x.id), ['demo-ws-b']);
  assert.equal(dispatched.length, 1);

  syncWorkspaceExtensionDescriptors(catalog, { 'demo-ws-a': false });
  assert.equal(dispatched.length, 1);

  // 3. 当两个扩展全部关闭时，立即同步为空数组并派发一次事件通知 14a 卸载
  syncWorkspaceExtensionDescriptors(catalog, { 'demo-ws-a': false, 'demo-ws-b': false });
  assert.deepEqual(win.__dshAuWorkspaceExtensions, []);
  assert.equal(dispatched.length, 2);
  assert.deepEqual(dispatched[1], []);

  // 4. 壳层源码中 applySnap 必须走 syncWorkspaceExtensionDescriptors，且存在 visibleWorkspaceExtSig 的同步效应
  assert.match(shellSrc, /syncWorkspaceExtensionDescriptors\(sbExts,\s*liveFlags,\s*\{\s*forceDispatch:\s*true\s*\}\)/);
  assert.match(shellSrc, /syncWorkspaceExtensionDescriptors\(sidebarExtensions,\s*sidebarExtFlags\)/);
});

test('14a 在扩展被移除后立刻卸载缓存并停止轮询，异步飞行响应不回写已关闭扩展', async () => {
  const apiCalls = [];
  let pendingPromiseResolve = null;
  const { mod } = loadRemoteWorkspacesModule({
    callApiImpl: (action, payload) => {
      apiCalls.push({ action, extId: payload?.extId, subAction: payload?.subAction });
      if (payload?.extId === 'demo-ws-b' && payload?.subAction === 'listWorkspaces') {
        return new Promise((resolve) => { pendingPromiseResolve = resolve; });
      }
      return Promise.resolve({ ok: true, workspaces: [] });
    },
  });
  const { store, fetchAllExtWorkspaces, rebuildNativeRemoteRegistry, toNativeExtWorkspaceId } = mod.helpers;

  store.extDescriptors = [
    { id: 'demo-ws-b', title: 'Demo B', order: 20, sidebarMode: 'workspaces' },
  ];
  store.extWorkspacesByExtId.set('demo-ws-a', {
    canCreateSession: true,
    workspaces: [{ id: 'wa', title: 'WA', path: '/a', updatedAt: 1, sessions: [] }],
  });
  rebuildNativeRemoteRegistry();
  assert.equal(store.nativeExtWorkspaceById.size, 0);

  // 加回 demo-ws-a 建起初始缓存后再关闭它，验证立刻移除且停止轮询 demo-ws-a
  store.extDescriptors = [
    { id: 'demo-ws-a', title: 'Demo A', order: 10, sidebarMode: 'workspaces' },
    { id: 'demo-ws-b', title: 'Demo B', order: 20, sidebarMode: 'workspaces' },
  ];
  rebuildNativeRemoteRegistry();
  assert.equal(store.nativeExtWorkspaceById.has(toNativeExtWorkspaceId('demo-ws-a', 'wa')), true);

  store.extDescriptors = [
    { id: 'demo-ws-b', title: 'Demo B', order: 20, sidebarMode: 'workspaces' },
  ];
  let notified = 0;
  store.listeners.add(() => { notified += 1; });

  const pendingAll = fetchAllExtWorkspaces();
  // 即使 demo-ws-b 还在请求中，demo-ws-a 已被立即清理并通知界面刷新
  assert.equal(store.extWorkspacesByExtId.has('demo-ws-a'), false);
  assert.equal(notified, 1);
  assert.deepEqual(apiCalls.map((c) => c.extId), ['demo-ws-b']);

  // 在 demo-ws-b 异步返回前关闭 demo-ws-b：请求返回后不得把 demo-ws-b 再写回缓存
  store.extDescriptors = [];
  pendingPromiseResolve({ ok: true, canCreateSession: true, workspaces: [{ id: 'wb', title: 'WB', path: '/b', updatedAt: 2, sessions: [] }] });
  await pendingAll;
  assert.equal(store.extWorkspacesByExtId.has('demo-ws-b'), false);

  // 全量清空后 rebuildNativeRemoteRegistry 不再产出任何扩展工作区
  rebuildNativeRemoteRegistry();
  assert.equal(store.nativeExtWorkspaceById.size, 0);
});
