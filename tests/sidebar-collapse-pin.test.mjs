import './isolate-net-log.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/build-client.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    dump() { return Object.fromEntries(map.entries()); },
  };
}

function loadClientRuntime({ storage = createMemoryStorage(), fetchImpl } = {}) {
  const listeners = new Map();
  const dispatchedEvents = [];
  const win = {
    name: '',
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { userAgent: 'Desktop', platform: 'Win32', maxTouchPoints: 0 },
    location: { href: 'http://127.0.0.1:6534/' },
    dispatchedEvents,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
    },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
  };
  class FakeCustomEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.detail = opts.detail;
    }
  }
  const doc = {
    visibilityState: 'visible',
    hasFocus: () => true,
    activeElement: null,
    documentElement: { setAttribute() {}, getAttribute: () => null },
    head: { appendChild() {} },
    body: null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  let descriptor = null;
  win.__ModuleLoader__ = { load(def) { descriptor = def; } };
  const footer = "return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";
  const source = build().replace(footer, 'return { apply: remoteWorkspacesClient.apply, remoteWorkspaces: remoteWorkspacesClient.helpers };');
  new Function('window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'fetch', 'CustomEvent', source)(
    win,
    doc,
    win.navigator,
    storage,
    storage,
    fetchImpl || (async () => ({ json: async () => ({ ok: true, remoteWorkspaces: [] }) })),
    FakeCustomEvent,
  );
  const react = {
    createElement: (type, props, children) => ({ type, props: { ...(props || {}), children } }),
    Fragment: Symbol('Fragment'),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (val) => ({ current: val }),
  };
  const reactDom = {
    createPortal: (child, container) => ({ portal: child, container }),
    render: () => {},
    unmountComponentAtNode: () => {},
  };
  const client = descriptor.factory((id) => {
    if (id === 'react') return react;
    if (id === 'react-dom') return reactDom;
    throw new Error(`unexpected require: ${id}`);
  });
  return {
    win,
    doc,
    storage,
    apply: client.apply,
    helpers: client.remoteWorkspaces,
  };
}

function makeFakeElement(tag = 'div', attrs = {}, className = '') {
  const classes = new Set(className ? className.split(/\s+/).filter(Boolean) : []);
  const el = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    children: [],
    parentElement: null,
    style: {},
    textContent: '',
    innerHTML: '',
    listeners: new Map(),
    classList: {
      add: (...list) => list.forEach((c) => classes.add(c)),
      remove: (...list) => list.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : ''; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
    },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    click() {
      for (const fn of [...(this.listeners.get('click') || [])]) fn({ stopPropagation() {} });
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const directOnly = sel.startsWith(':scope > ');
      const cleanSel = directOnly ? sel.slice(':scope > '.length) : sel;
      const pool = directOnly
        ? this.children
        : (function walk(node) {
            return node.children.flatMap((c) => [c, ...walk(c)]);
          })(this);
      return pool.filter((node) => {
        if (cleanSel.includes('[data-dsh-au-device-group-header="1"]')) {
          return node.getAttribute('data-dsh-au-device-group-header') === '1';
        }
        if (cleanSel.includes('[class*="_groupSection"]')) {
          return node.classList.contains('_groupSection');
        }
        if (cleanSel.includes('[data-row-key^="workspace:"]')) {
          return node.getAttribute('data-row-key').startsWith('workspace:');
        }
        if (cleanSel.includes('[data-dsh-au-ext-sidebar="1"]')) {
          return node.getAttribute('data-dsh-au-ext-sidebar') === '1';
        }
        if (cleanSel.includes(`.${cleanSel.split('.')[1]}`)) {
          return node.classList.contains(cleanSel.split('.')[1]?.split('[')[0] || '');
        }
        return false;
      });
    },
  };
  return el;
}

test('collapsing device group collapses all member workspaces and expanding only expands in-progress workspaces', () => {
  const storage = createMemoryStorage();
  const { win, helpers } = loadClientRuntime({ storage });

  const localWsIdle = 'ws-local-idle';
  const localWsBusy = 'ws-local-busy';
  const remoteWsBusyId = helpers.toNativeRemoteWorkspaceId('dev-remote', 'ws-r-busy');
  const remoteWsIdleId = helpers.toNativeRemoteWorkspaceId('dev-remote', 'ws-r-idle');

  helpers.store.devices = [{ id: 'dev-remote', name: 'example-laptop', online: true }];
  helpers.store.serverWorkspaces = [
    {
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-r-busy',
      title: 'remote-busy',
      updatedAt: 3000,
      sessions: [{ sessionId: 'r-s-1', title: '等待审批', status: 'waiting', pendingInteractionKind: 'approval', updatedAt: 3000 }],
    },
    {
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-r-idle',
      title: 'remote-idle',
      updatedAt: 2000,
      sessions: [{ sessionId: 'r-s-2', title: '闲置对话', status: 'idle', updatedAt: 2000 }],
    },
  ];
  helpers.store.expandedKeys.add('dev-remote:ws-r-busy');
  helpers.store.expandedKeys.add('dev-remote:ws-r-idle');

  const expansionCalls = [];
  const wsList = {
    listeners: new Set(),
    getSnapshot: () => ({
      phase: 'ready',
      pinnedSessionIds: [],
      archivedSessionIds: [],
      items: [
        { workspaceId: localWsIdle, title: 'demo-idle', sessionIds: ['l-idle'] },
        { workspaceId: localWsBusy, title: 'demo-busy', sessionIds: ['l-busy'] },
      ],
    }),
    subscribe: () => () => {},
  };
  const sessList = {
    listeners: new Set(),
    getSnapshot: () => ({
      ids: ['l-idle', 'l-busy'],
      byId: {
        'l-idle': { id: 'l-idle', running: false, updatedAt: 1000 },
        'l-busy': { id: 'l-busy', running: true, updatedAt: 2000 },
      },
    }),
    subscribe: () => () => {},
  };
  const uiWorkspace = {
    workspaces: wsList,
    sessions: sessList,
    view: {
      setGroupExpanded(wsId, expanded) {
        expansionCalls.push([wsId, expanded]);
      },
      retainAccountKeys() {},
    },
  };
  const uiSession = {
    sessionStatus: {
      getSnapshot: () => new Map([['l-idle', { running: false }], ['l-busy', { running: true }]]),
      subscribe: () => () => {},
    },
  };

  helpers.store.hostCtx = { uiWorkspace, workspaces: { list: wsList }, sessions: { list: sessList }, uiSession };
  const dispose = helpers.installNativeWorkspaceBridge(helpers.store.hostCtx);

  try {
    // 验证 isWorkspaceActiveInProgress 纯函数判定（含 __dshAuLastStateSnap 兜底）
    assert.equal(helpers.isWorkspaceActiveInProgress(localWsBusy, helpers.store.hostCtx), true);
    assert.equal(helpers.isWorkspaceActiveInProgress(localWsIdle, helpers.store.hostCtx), false);
    assert.equal(helpers.isWorkspaceActiveInProgress(remoteWsBusyId, helpers.store.hostCtx), true);
    assert.equal(helpers.isWorkspaceActiveInProgress(remoteWsIdleId, helpers.store.hostCtx), false);

    win.__dshAuLastStateSnap = { self: { sessionStatesV2: { 'l-idle': 'waiting' } } };
    assert.equal(helpers.isWorkspaceActiveInProgress(localWsIdle, helpers.store.hostCtx), true);
    win.__dshAuLastStateSnap = null;

    // 构造侧栏树 DOM
    const tree = makeFakeElement('div');
    for (const wsId of [localWsIdle, localWsBusy, remoteWsBusyId, remoteWsIdleId]) {
      const sec = makeFakeElement('div', {}, '_groupSection');
      sec.appendChild(makeFakeElement('div', { 'data-row-key': `workspace:${wsId}` }));
      tree.appendChild(sec);
    }
    const fakeDoc = {
      querySelector: (sel) => (sel.includes('role="tree"') ? tree : null),
      createElement: (tag) => makeFakeElement(tag),
    };

    helpers.decorateSidebarDeviceGroups(fakeDoc);
    const headers = tree.querySelectorAll(':scope > [data-dsh-au-device-group-header="1"]');
    assert.equal(headers.length, 2);
    const localHeader = headers.find((h) => h.getAttribute('data-dsh-au-group-key') === 'local');
    const remoteHeader = headers.find((h) => h.getAttribute('data-dsh-au-group-key') === 'remote:dev-remote');

    // 1. 点击折叠本机分组与远端分组 -> 组内工作区全部折叠并写入持久化
    expansionCalls.length = 0;
    localHeader.click();
    assert.deepEqual(
      expansionCalls.filter(([id]) => id === localWsIdle || id === localWsBusy),
      [[localWsIdle, false], [localWsBusy, false]],
    );
    const savedAfterCollapseLocal = helpers.readSavedWorkspaceExpansion(storage);
    assert.equal(savedAfterCollapseLocal[localWsIdle], false);
    assert.equal(savedAfterCollapseLocal[localWsBusy], false);

    expansionCalls.length = 0;
    remoteHeader.click();
    assert.deepEqual(
      expansionCalls.filter(([id]) => id === remoteWsBusyId || id === remoteWsIdleId),
      [[remoteWsBusyId, false], [remoteWsIdleId, false]],
    );
    assert.equal(helpers.store.expandedKeys.has('dev-remote:ws-r-busy'), false);
    assert.equal(helpers.store.expandedKeys.has('dev-remote:ws-r-idle'), false);

    // 2. 再次点击展开 -> 仅进行中的工作区自动展开，闲置工作区保持 false
    expansionCalls.length = 0;
    localHeader.click();
    assert.deepEqual(
      expansionCalls.filter(([id]) => id === localWsIdle || id === localWsBusy),
      [[localWsIdle, false], [localWsBusy, true]],
    );

    expansionCalls.length = 0;
    remoteHeader.click();
    assert.deepEqual(
      expansionCalls.filter(([id]) => id === remoteWsBusyId || id === remoteWsIdleId),
      [[remoteWsBusyId, true], [remoteWsIdleId, false]],
    );
    assert.equal(helpers.store.expandedKeys.has('dev-remote:ws-r-busy'), true);
    assert.equal(helpers.store.expandedKeys.has('dev-remote:ws-r-idle'), false);
  } finally {
    dispose();
  }
});

test('retainAccountKeys preserves remote keys without viewStore.getSnapshot and restores persisted collapsed state on reload', () => {
  const remoteWs1 = 'dsh-au-remote-ws:dev-remote:ws-1';
  const remoteWs2 = 'dsh-au-remote-ws:dev-remote:ws-2';
  const storage = createMemoryStorage({
    'dsh.workspace.view.v5': JSON.stringify({
      state: {
        orderBy: 'updated',
        groupExpansion: {
          [remoteWs1]: false,
          'ws-local-1': false,
        },
      },
    }),
    'dsh-au.workspace-expansion-v1': JSON.stringify({
      [remoteWs2]: false,
      'ws-local-1': false,
    }),
  });

  const { helpers } = loadClientRuntime({ storage });
  const wsList = {
    listeners: new Set(),
    getSnapshot: () => ({ phase: 'ready', items: [{ workspaceId: 'ws-local-1', sessionIds: [] }], pinnedSessionIds: [], archivedSessionIds: [] }),
    subscribe: () => () => {},
  };
  const sessList = {
    listeners: new Set(),
    getSnapshot: () => ({ ids: [], byId: {} }),
    subscribe: () => () => {},
  };
  let retainedKeys = [];
  const replayedCalls = [];
  // 真实宿主 viewStore 没有 getSnapshot 方法
  const uiWorkspace = {
    workspaces: wsList,
    sessions: sessList,
    view: {
      setGroupExpanded(wsId, expanded) {
        replayedCalls.push([wsId, expanded]);
      },
      retainAccountKeys(keys) {
        retainedKeys = keys;
      },
    },
  };

  const dispose = helpers.installNativeWorkspaceBridge({
    uiWorkspace,
    workspaces: { list: wsList },
    sessions: { list: sessList },
  });

  try {
    // 1. 初始化时立即把已保存的 false 折叠态回放到宿主 store，防止 currentGroup 自动展开
    assert.equal(replayedCalls.some(([id, exp]) => id === remoteWs2 && exp === false), true);
    assert.equal(replayedCalls.some(([id, exp]) => id === 'ws-local-1' && exp === false), true);

    // 2. 远端工作区尚未拉回且 viewStore 无 getSnapshot 时，retainAccountKeys 仍保留 dsh.workspace.view.v5 和独立映射表中的远端键
    assert.equal(helpers.store.nativeWorkspaceById.size, 0);
    uiWorkspace.view.retainAccountKeys(['ws-local-1']);
    assert.equal(retainedKeys.includes('ws-local-1'), true);
    assert.equal(retainedKeys.includes(remoteWs1), true);
    assert.equal(retainedKeys.includes(remoteWs2), true);

    // 3. 若用户初始化后手动展开了 remoteWs2，后续远端异步加载触发通知时不得覆盖用户新操作
    replayedCalls.length = 0;
    uiWorkspace.view.setGroupExpanded(remoteWs2, true);
    assert.equal(helpers.readSavedWorkspaceExpansion(storage)[remoteWs2], true);

    replayedCalls.length = 0;
    helpers.store.serverWorkspaces = [{
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-2',
      title: 'demo-workspace',
      updatedAt: 5000,
      sessions: [{ sessionId: 's-2', title: '对话2', status: 'idle', updatedAt: 5000 }],
    }];
    helpers.notifyStoreListeners();
    assert.equal(replayedCalls.some(([id, exp]) => id === remoteWs2 && exp === false), false);
  } finally {
    dispose();
  }
});

test('refresh snapshots and passive scrollSidebarToSession(expand: false) never expand collapsed groups; only explicit expand: true opens them', () => {
  const storage = createMemoryStorage({
    'dsh-au.collapsed-device-groups-v1': JSON.stringify(['remote:dev-remote']),
  });
  const { win, helpers } = loadClientRuntime({ storage });
  const remoteWsId = helpers.toNativeRemoteWorkspaceId('dev-remote', 'ws-1');

  const setExpandedCalls = [];
  const wsList = {
    listeners: new Set(),
    getSnapshot: () => ({ phase: 'ready', items: [], pinnedSessionIds: [], archivedSessionIds: [] }),
    subscribe: () => () => {},
  };
  const sessList = {
    listeners: new Set(),
    getSnapshot: () => ({ ids: [], byId: {} }),
    subscribe: () => () => {},
  };
  const uiWorkspace = {
    workspaces: wsList,
    sessions: sessList,
    view: {
      setGroupExpanded(wsId, exp) { setExpandedCalls.push([wsId, exp]); },
      retainAccountKeys() {},
    },
  };
  helpers.store.hostCtx = { uiWorkspace, workspaces: { list: wsList }, sessions: { list: sessList } };
  const dispose = helpers.installNativeWorkspaceBridge(helpers.store.hostCtx);

  try {
    // 1. 远端工作区新消息导致时间戳大幅递增，wsList.getSnapshot() 绝不自动展开
    helpers.store.serverWorkspaces = [{
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-1',
      title: 'demo-workspace',
      updatedAt: 1000,
      sessions: [{ sessionId: 's-r-1', title: '对话1', status: 'waiting', updatedAt: 1000 }],
    }];
    wsList.getSnapshot();
    helpers.store.serverWorkspaces = [{
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-1',
      title: 'demo-workspace',
      updatedAt: 999999,
      sessions: [{ sessionId: 's-r-1', title: '对话1', status: 'done', updatedAt: 999999 }],
    }];
    helpers.notifyStoreListeners();
    wsList.getSnapshot();
    assert.equal(helpers.readCollapsedDeviceGroups(storage).has('remote:dev-remote'), true);
    assert.equal(setExpandedCalls.some(([, exp]) => exp === true), false);

    // 2. scrollSidebarToSession(..., { expand: false }) 不展开已折叠分组/工作区
    let scrollCount = 0;
    const hiddenRow = {
      closest: (sel) => (sel === '.dsh-au-ws-group-hidden' ? {} : null),
      scrollIntoView() { scrollCount += 1; },
    };
    const fakeDoc = {
      querySelector(sel) {
        if (sel === '[data-row-key="session:s-r-1"]') return hiddenRow;
        return null;
      },
    };
    helpers.scrollSidebarToSession('s-r-1', { expand: false }, fakeDoc);
    assert.equal(helpers.readCollapsedDeviceGroups(storage).has('remote:dev-remote'), true);
    assert.equal(setExpandedCalls.some(([, exp]) => exp === true), false);
    assert.equal(scrollCount, 0);

    // 3. 用户主动跳转（expand: true）才会展开设备分组、工作区并滚动定位
    const visibleRow = {
      closest: () => null,
      scrollIntoView() { scrollCount += 1; },
    };
    const visibleDoc = {
      querySelector(sel) {
        if (sel === '[data-row-key="session:s-r-1"]') return visibleRow;
        return null;
      },
    };
    helpers.scrollSidebarToSession('s-r-1', { expand: true }, visibleDoc);
    assert.equal(helpers.readCollapsedDeviceGroups(storage).has('remote:dev-remote'), false);
    assert.equal(setExpandedCalls.some(([id, exp]) => id === remoteWsId && exp === true), true);
    assert.equal(scrollCount, 1);

    // 4. 回退树组件 RemoteWorkspacesTree 首次出现 waiting/done 工作区时不再自动塞入 expandedKeys
    helpers.store.expandedKeys.delete('dev-remote:ws-1');
    helpers.store.initializedExpanded.delete('dev-remote:ws-1');
    helpers.store.nativeBridgeInstalled = false;
    const treeOut = helpers.RemoteWorkspacesTree();
    assert.ok(treeOut);
    assert.equal(helpers.store.expandedKeys.has('dev-remote:ws-1'), false);
    helpers.store.nativeBridgeInstalled = true;

    // 5. 切设备或受控快照事件均传 expand: false，不会展开已折叠分组
    helpers.writeCollapsedDeviceGroups(['remote:dev-remote'], storage);
    setExpandedCalls.length = 0;
    win.dispatchEvent({ type: 'dsh-au:active-device-change', detail: { activeId: 'dev-remote', devices: [] } });
    assert.equal(helpers.readCollapsedDeviceGroups(storage).has('remote:dev-remote'), true);
  } finally {
    dispose();
  }
});

test('remote pinning syncs bidirectional pin/unpin without || bug, releases TTL overrides on reconciliation, honors authoritative remotes.pinnedSessionIds, and blocks local pollution', async () => {
  const storage = createMemoryStorage();
  const { win, helpers, apply } = loadClientRuntime({ storage });

  // 1. 双通道时间竞争：受控端取消置顶（pinned: false）覆盖服务端旧缓存（pinned: true）
  helpers.store.serverWorkspacesUpdatedAt = 1000;
  const serverWs = helpers.normalizeServerRemoteWorkspaces({
    ok: true,
    localDeviceId: 'dev-local',
    remoteWorkspaces: [{
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-1',
      title: 'demo-workspace',
      updatedAt: 5000,
      sessions: [
        { sessionId: 's-1', title: '置顶测试', pinned: true, status: 'idle', updatedAt: 5000 },
      ],
    }],
  });
  const snapNewerUnpinned = new Map([['dev-remote', {
    updatedAt: 2000,
    workspaces: [{
      workspaceId: 'ws-1',
      title: 'demo-workspace',
      sessions: [{ sessionId: 's-1', title: '置顶测试', pinned: false, status: 'idle', updatedAt: 5000 }],
    }],
  }]]);
  let merged = helpers.mergeRemoteWorkspaces(serverWs, snapNewerUnpinned, [{ id: 'dev-remote', name: 'example-laptop' }], new Set());
  assert.equal(merged.visible[0].sessions[0].pinned, false, '受控端更新的 unpin 必须覆盖服务端旧 pinned: true');

  // 反向：服务端较新且取消置顶（pinned: false）应覆盖受控端旧缓存（pinned: true）
  helpers.store.serverWorkspacesUpdatedAt = 5000;
  const serverUnpinned = helpers.normalizeServerRemoteWorkspaces({
    ok: true,
    localDeviceId: 'dev-local',
    remoteWorkspaces: [{
      deviceId: 'dev-remote',
      deviceName: 'example-laptop',
      workspaceId: 'ws-1',
      title: 'demo-workspace',
      updatedAt: 5000,
      sessions: [{ sessionId: 's-1', title: '置顶测试', pinned: false, status: 'idle', updatedAt: 5000 }],
    }],
  });
  const snapStalePinned = new Map([['dev-remote', {
    updatedAt: 2000,
    workspaces: [{
      workspaceId: 'ws-1',
      title: 'demo-workspace',
      sessions: [{ sessionId: 's-1', title: '置顶测试', pinned: true, status: 'idle', updatedAt: 5000 }],
    }],
  }]]);
  merged = helpers.mergeRemoteWorkspaces(serverUnpinned, snapStalePinned, [{ id: 'dev-remote', name: 'example-laptop' }], new Set());
  assert.equal(merged.visible[0].sessions[0].pinned, false, '服务端较新的 unpin 必须覆盖受控端旧 pinned: true');

  // 2. remotes[].pinnedSessionIds 权威置顶集合覆盖旧缓存
  win.__dshAuLastStateSnap = {
    updatedAt: 6000,
    remotes: [{ deviceId: 'dev-remote', online: true, pinnedSessionIds: ['s-1'] }],
  };
  merged = helpers.mergeRemoteWorkspaces(serverUnpinned, snapStalePinned, [{ id: 'dev-remote', name: 'example-laptop' }], new Set());
  assert.equal(merged.visible[0].sessions[0].pinned, true);

  win.__dshAuLastStateSnap = {
    updatedAt: 7000,
    remotes: [{ deviceId: 'dev-remote', online: true, pinnedSessionIds: [] }],
  };
  merged = helpers.mergeRemoteWorkspaces(serverWs, snapStalePinned, [{ id: 'dev-remote', name: 'example-laptop' }], new Set());
  assert.equal(merged.visible[0].sessions[0].pinned, false, '权威 pinnedSessionIds 清空后必须立即取消置顶');
  win.__dshAuLastStateSnap = null;

  // 3. 乐观覆盖带 TTL + 自动对账释放，且本机 rawWs.pinnedSessionIds 残留远端 sid 不污染远程会话
  const wsList = {
    listeners: new Set(),
    getSnapshot: () => ({
      phase: 'ready',
      items: [{ workspaceId: 'ws-local', sessionIds: ['l-1'] }],
      pinnedSessionIds: ['s-1'], // 模拟本机旧列表残留的远端 sessionId
      archivedSessionIds: [],
    }),
    subscribe: () => () => {},
  };
  const sessList = {
    listeners: new Set(),
    getSnapshot: () => ({ ids: ['l-1'], byId: { 'l-1': { id: 'l-1', updatedAt: 1000 } } }),
    subscribe: () => () => {},
  };
  const workspacesSvc = { list: wsList, pinSession: async () => {}, unpinSession: async () => {} };
  const sessionsSvc = { list: sessList };

  const effects = [];
  const fakeCtx = {
    get(name) {
      if (name === 'uiWorkspace') return { workspaces: wsList, sessions: sessList };
      if (name === 'workspaces') return workspacesSvc;
      if (name === 'sessions') return sessionsSvc;
      return null;
    },
    effect(fn) { effects.push(fn); },
  };
  apply(fakeCtx);
  const cleanups = effects.map((fn) => fn()).filter((fn) => typeof fn === 'function');

  try {
    helpers.store.serverWorkspaces = serverUnpinned;
    helpers.store.controlledSnapshots.clear();
    helpers.notifyStoreListeners();
    assert.equal(wsList.getSnapshot().pinnedSessionIds.includes('s-1'), false, '本机 rawWs.pinnedSessionIds 残留的远端 sid 不得污染远端置顶');

    // 本地触发 pinSession -> 写入 TTL 乐观保护
    await workspacesSvc.pinSession('s-1');
    const overrideObj = helpers.store.pinnedSessionOverrides.get('s-1');
    assert.equal(typeof overrideObj, 'object');
    assert.equal(overrideObj.pinned, true);
    assert.ok(overrideObj.expiresAt > Date.now());
    assert.equal(wsList.getSnapshot().pinnedSessionIds.includes('s-1'), true);

    // 收到远端对账一致的 snapshot -> 立即释放乐观覆盖
    win.dispatchEvent({
      type: 'message',
      source: null,
      data: {
        source: 'dsh-au',
        type: 'dsh-au:controlled-workspaces-snapshot',
        deviceId: 'dev-remote',
        pinnedSessionIds: ['s-1'],
        workspaces: [{
          workspaceId: 'ws-1',
          title: 'demo-workspace',
          sessions: [{ sessionId: 's-1', title: '置顶测试', pinned: true, status: 'idle', updatedAt: 5000 }],
        }],
      },
    });
    assert.equal(helpers.store.pinnedSessionOverrides.has('s-1'), false, '远端确认一致后必须自动释放乐观覆盖');

    // 随后远程反向取消置顶 -> 立即跟随变为 false
    win.dispatchEvent({
      type: 'message',
      source: null,
      data: {
        source: 'dsh-au',
        type: 'dsh-au:controlled-workspaces-snapshot',
        deviceId: 'dev-remote',
        pinnedSessionIds: [],
        workspaces: [{
          workspaceId: 'ws-1',
          title: 'demo-workspace',
          sessions: [{ sessionId: 's-1', title: '置顶测试', pinned: false, status: 'idle', updatedAt: 6000 }],
        }],
      },
    });
    assert.equal(wsList.getSnapshot().pinnedSessionIds.includes('s-1'), false, '后续远程取消置顶应立即同步');

    // TTL 过期自动释放验证
    helpers.store.pinnedSessionOverrides.set('s-1', { pinned: true, expiresAt: Date.now() - 10 });
    assert.equal(helpers.readPinnedSessionOverride('s-1'), undefined);
    assert.equal(helpers.store.pinnedSessionOverrides.has('s-1'), false);
  } finally {
    cleanups.forEach((fn) => fn());
  }
});

test('11-shell NativeExtensionSidebarTree links top-level collapse/expand with sub-groups and ignores initial mount auto-expand', () => {
  const shellSrc = readFileSync(new URL('../client/src/11-shell.js', import.meta.url), 'utf8');
  const start = shellSrc.indexOf('function sanitizeExtIconSvg(');
  const end = shellSrc.indexOf('function PrivateSidebarExtensionRunner(');
  assert.ok(start >= 0 && end > start, '11-shell.js 必须包含 NativeExtensionSidebarTree 定义');
  const snippet = shellSrc.slice(start, end);

  const storage = createMemoryStorage({
    'dsh-au.ext-sidebar.demo-ext.expanded': '0',
    'dsh-au.ext-sidebar.demo-ext.groups': JSON.stringify({ gActive: false, gIdle: false }),
  });

  // 最小有状态 React 钩子驱动器
  let states = [];
  let refs = [];
  let effects = [];
  let stateCursor = 0;
  let refCursor = 0;
  let effectCursor = 0;
  let latestTreeVdom = null;

  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, children) => ({ type, props: { ...(props || {}), children } }),
    useState(init) {
      const idx = stateCursor++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? init() : init;
      }
      const setState = (updater) => {
        states[idx] = typeof updater === 'function' ? updater(states[idx]) : updater;
      };
      return [states[idx], setState];
    },
    useRef(init) {
      const idx = refCursor++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect(fn, deps) {
      const idx = effectCursor++;
      const prev = effects[idx];
      const changed = !prev || !deps || deps.length !== prev.deps.length || deps.some((d, i) => d !== prev.deps[i]);
      effects[idx] = { fn, deps, changed };
    },
  };

  const { NativeExtensionSidebarTree } = new Function('React', 'h', 'localStorage', `
    const { useState, useEffect, useCallback, useRef, useMemo } = React;
    ${snippet}
    return { NativeExtensionSidebarTree };
  `)(fakeReact, fakeReact.createElement, storage);

  const makeProps = (selectedItemId) => ({
    ext: { id: 'demo-ext', title: '示例扩展' },
    active: Boolean(selectedItemId),
    activeStageItem: selectedItemId,
    activeNativeSession: null,
    openNativeSession: () => {},
    tree: {
      title: '示例扩展',
      groups: [
        {
          id: 'gActive',
          title: '进行中分组',
          items: [{ id: 'item-1', title: '运行项', status: 'busy', updatedAt: 5000 }],
        },
        {
          id: 'gIdle',
          title: '闲置分组',
          items: [{ id: 'item-2', title: '闲置项', status: 'idle', updatedAt: 4000 }],
        },
      ],
    },
  });

  const render = (props) => {
    stateCursor = 0;
    refCursor = 0;
    effectCursor = 0;
    latestTreeVdom = NativeExtensionSidebarTree(props);
    for (const eff of effects) {
      if (eff.changed) eff.fn();
    }
    return latestTreeVdom;
  };

  // 1. 首次挂载时即使选中了 item-2，也绝不强制展开用户已折叠的顶级/二级分组
  render(makeProps('item-2'));
  assert.equal(states[0], false, '首次挂载不得覆盖用户已折叠的 topExpanded');
  assert.deepEqual(states[1], { gActive: false, gIdle: false }, '首次挂载不得覆盖用户已折叠的 groupExpandedMap');

  // 2. 点击展开顶级分组 -> 仅展开含 busy/running/waiting 的 gActive，gIdle 保持 false 并持久化
  const findTopButton = (vdom) => vdom.props.children[0].props.children[0];
  findTopButton(latestTreeVdom).props.onClick();
  render(makeProps('item-2'));
  assert.equal(states[0], true);
  assert.deepEqual(states[1], { gActive: true, gIdle: false });
  assert.deepEqual(JSON.parse(storage.getItem('dsh-au.ext-sidebar.demo-ext.groups')), { gActive: true, gIdle: false });

  // 3. 点击折叠顶级分组 -> 所有二级分组同步置为 false 并持久化
  findTopButton(latestTreeVdom).props.onClick();
  render(makeProps('item-2'));
  assert.equal(states[0], false);
  assert.deepEqual(states[1], { gActive: false, gIdle: false });
  assert.deepEqual(JSON.parse(storage.getItem('dsh-au.ext-sidebar.demo-ext.groups')), { gActive: false, gIdle: false });

  // 4. 挂载后用户主动切换选中项（item-2 -> item-1）导致 selectedSignature 变更 -> 自动展开定位
  render(makeProps('item-1'));
  render(makeProps('item-1'));
  assert.equal(states[0], true, '挂载后选中项变更应自动展开顶级分组');
  assert.equal(states[1].gActive, true, '挂载后选中项变更应自动展开所属二级分组');
});
