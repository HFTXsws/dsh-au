import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/build-client.js';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '../client/src');
const shellFragments = [
  '01-runtime.js',
  '01a-shortcuts.js',
  '01b-model-shortcuts.js',
  '02-styles.js',
  '03-routes.js',
  '04-actions.js',
  '05-icons.js',
  '05b-au-select.js',
  '06-cards.js',
  '07-menu-model.js',
  '08-workbench-logic.js',
  '09-workbench-views.js',
  '10-workbench.js',
  '10a-remote-frame.js',
  '10b-initial-session-focus.js',
  '10c-remote-session-preload.js',
  '10d-git-watch-modal.js',
  '11-shell.js',
  '13a-shortcut-settings.js',
];

function createHookHost(browser) {
  const instances = new Map();
  let current;
  let dirty = true;
  let root;
  let rootProps;
  let exported;
  let tree;
  let seen;
  const dependenciesEqual = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  function slot(create) {
    const i = current.cursor++;
    if (!(i in current.hooks)) current.hooks[i] = create();
    return current.hooks[i];
  }
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const owner = current;
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      state.set ||= (value) => {
        if (!owner.alive) return;
        const next = typeof value === 'function' ? value(state.value) : value;
        if (!Object.is(next, state.value)) { state.value = next; dirty = true; }
      };
      return [state.value, state.set];
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useCallback(callback, deps) {
      const memo = slot(() => ({}));
      if (!dependenciesEqual(memo.deps, deps)) { memo.deps = deps; memo.value = callback; }
      return memo.value;
    },
    useMemo(fn, deps) {
      const memo = slot(() => ({}));
      if (!dependenciesEqual(memo.deps, deps)) { memo.deps = deps; memo.value = fn(); }
      return memo.value;
    },
    useEffect(effect, deps) {
      const state = slot(() => ({}));
      if (!dependenciesEqual(state.deps, deps)) {
        state.deps = deps;
        current.effects.push(() => { state.cleanup?.(); state.cleanup = effect(); });
      }
    },
  };
  const portal = Symbol('Portal');
  const reactDom = { createPortal: (children, container) => ({ type: portal, props: { children, container } }) };
  function renderComponent(component, props, identity) {
    let instance = instances.get(identity);
    if (!instance) {
      instance = { hooks: [], alive: true, element: null };
      instances.set(identity, instance);
    }
    seen.add(identity);
    instance.cursor = 0;
    instance.effects = [];
    const previous = current;
    current = instance;
    const result = component(props);
    current = previous;
    const expanded = expand(result, identity, instance);
    return expanded;
  }
  function expand(node, path, owner) {
    if (node === null || node === undefined || typeof node === 'boolean') return null;
    if (Array.isArray(node)) return node.map((child, i) => expand(child, `${path}/${i}`, owner));
    if (typeof node !== 'object') return node;
    if (node.type === exported.RemoteDshFrame) {
      return renderComponent(node.type, node.props, `frame:${node.props.key ?? path}`);
    }
    if (typeof node.type === 'function') return node;
    const result = { ...node, props: { ...node.props } };
    if (node.type === 'iframe') {
      owner.element ||= browser.document.createElement('iframe');
      const element = owner.element;
      if (element.src !== node.props.src) {
        element.src = node.props.src;
        element.contentWindow.location.href = node.props.src;
      }
      element.name = node.props.name;
      element.props = result.props;
      if (node.props.ref) node.props.ref.current = element;
      result.element = element;
    }
    result.props.children = expand(node.props.children, `${path}/children`, owner);
    return result;
  }
  function dispose(instance) {
    instance.alive = false;
    for (const hook of instance.hooks) hook.cleanup?.();
    if (instance.element) instance.element.removed = true;
  }
  function render() {
    let rounds = 0;
    while (dirty) {
      assert.ok(++rounds < 60, 'hook host did not settle');
      dirty = false;
      seen = new Set();
      tree = renderComponent(root, rootProps, 'root');
      for (const [id, instance] of instances) {
        if (!seen.has(id)) { dispose(instance); instances.delete(id); }
      }
      browser.frames = [...instances.values()].map((instance) => instance.element).filter(Boolean);
      for (const instance of instances.values()) {
        for (const effect of instance.effects) effect();
        instance.effects = [];
      }
    }
  }
  const requireBoundary = (name) => {
    if (name === 'react') return react;
    if (name === 'react-dom') return reactDom;
    throw new Error(`Unexpected third-party dependency: ${name}`);
  };
  const bindings = { require: requireBoundary, ...browser.globals };
  exported = new Function(
    ...Object.keys(bindings),
    shellFragments.map((file) => readFileSync(join(srcDir, file), 'utf8')).join('\n')
      + '\nreturn { AuFleetShell, RemoteDshFrame, GitWatchModal, stripUrlCredentials, buildDeviceCandidateUrls, appendSessionHashToUrl, parseSessionFromHash };'
  )(...Object.values(bindings));
  return {
    exported,
    mount(component, props) { root = component; rootProps = props; dirty = true; render(); },
    render,
    nodes(predicate) {
      const found = [];
      function walk(node) {
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (!node || typeof node !== 'object') return;
        if (predicate(node)) found.push(node);
        walk(node.props?.children);
      }
      walk(tree);
      return found;
    },
    unmount() { for (const instance of instances.values()) dispose(instance); instances.clear(); tree = null; },
  };
}

function createBrowser({ href = 'https://bridge.example.com/', mobile = true, snapshot } = {}) {
  let time = 1000;
  let nextId = 0;
  const tasks = new Map();
  const listeners = new Map();
  const storage = new Map();
  const historyReplaceCalls = [];
  const browser = { frames: [], requests: [], navigations: [], formSubmits: [], historyReplaceCalls, snapshot };
  const setTimer = (callback, delay, interval = 0) => {
    const id = ++nextId;
    tasks.set(id, { callback, due: time + delay, interval });
    return id;
  };
  const addEventListener = (type, callback) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(callback);
  };
  const removeEventListener = (type, callback) => listeners.get(type)?.delete(callback);
  const emit = (type, event) => { for (const callback of [...(listeners.get(type) || [])]) callback(event); };
  class ElementBoundary {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.dataset = {};
      this.style = {};
      this.attributes = new Map();
      if (tag === 'iframe') {
        this.contentWindow = { location: { href: 'about:blank' }, messages: [], postMessage(data) { this.messages.push(data); } };
      }
    }
    appendChild(child) { this.children.push(child); child.parentElement = this; return child; }
    insertBefore(child) { return this.appendChild(child); }
    remove() { this.removed = true; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    getBoundingClientRect() { return { left: 0, top: 0, bottom: this.id === 'dsh-au-top-host' ? 42 : 800, width: 390, height: 800 }; }
    querySelectorAll(selector) { return selector === 'iframe' ? browser.frames : []; }
    closest() { return null; }
    submit() { browser.formSubmits.push({ action: this.action, target: this.target }); }
  }
  const body = new ElementBoundary('body');
  const head = new ElementBoundary('head');
  const center = new ElementBoundary('div');
  const main = center.appendChild(new ElementBoundary('main'));
  const overlay = new ElementBoundary('div');
  const document = {
    body,
    head,
    documentElement: new ElementBoundary('html'),
    createElement: (tag) => new ElementBoundary(tag),
    querySelector(selector) {
      if (selector === '[data-slot="main"]') return main;
      if (selector === '[data-shell-overlay]') return overlay;
      return null;
    },
    getElementById(id) { return [...head.children, ...center.children, ...overlay.children].find((node) => node.id === id); },
  };
  const parsedInitial = new URL(href);
  const location = {
    href,
    pathname: parsedInitial.pathname,
    search: parsedInitial.search,
    hash: parsedInitial.hash,
    assign: (url) => { browser.navigations.push(url); },
  };
  const window = {
    name: '',
    innerWidth: mobile ? 390 : 1280,
    navigator: { platform: 'Linux', userAgent: mobile ? 'Android Mobile' : 'Desktop', maxTouchPoints: mobile ? 5 : 0 },
    matchMedia: () => ({ matches: mobile }),
    location,
    history: {
      state: null,
      replaceState(_state, _title, nextUrl) {
        historyReplaceCalls.push(nextUrl);
        if (typeof nextUrl === 'string') {
          const updated = new URL(nextUrl, location.href);
          location.href = updated.href;
          location.pathname = updated.pathname;
          location.search = updated.search;
          location.hash = updated.hash;
        }
      },
    },
    addEventListener,
    removeEventListener,
    dispatchEvent: (event) => emit(event.type, event),
    setTimeout: (callback, delay) => setTimer(callback, delay),
    clearTimeout: (id) => tasks.delete(id),
  };
  window.top = window;
  window.parent = window;
  const localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) };
  class ClockDate extends Date { static now() { return time; } }
  class ObserverBoundary { observe() {} disconnect() {} }
  const fetch = async (url, options) => {
    const payload = options?.body ? JSON.parse(options.body) : { action: 'getState' };
    browser.requests.push(payload);
    const data = payload.action === 'getState'
      ? browser.snapshot
      : payload.action === 'getInitialSessionFocus'
        ? (browser.focusTargets?.[payload.deviceId] || { ok: true, sessionId: '', reason: 'keep-current' })
        : { ok: true };
    return { ok: true, status: 200, text: async () => JSON.stringify(data) };
  };
  Object.assign(browser, {
    window,
    document,
    emit,
    listeners,
    tasks,
    globals: {
      window,
      document,
      navigator: window.navigator,
      localStorage,
      sessionStorage: localStorage,
      fetch,
      URL,
      Date: ClockDate,
      Element: ElementBoundary,
      MutationObserver: ObserverBoundary,
      ResizeObserver: ObserverBoundary,
      setInterval: (callback, delay) => setTimer(callback, delay, delay),
      clearInterval: (id) => tasks.delete(id),
      requestAnimationFrame: (callback) => setTimer(callback, 16),
      cancelAnimationFrame: (id) => tasks.delete(id),
      CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    },
    async settle(host) {
      for (let i = 0; i < 8; i++) { await Promise.resolve(); host.render(); }
    },
    async advance(milliseconds, host) {
      const target = time + milliseconds;
      let ticks = 0;
      while (true) {
        const next = [...tasks.entries()].filter(([, task]) => task.due <= target).sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0];
        if (!next) break;
        assert.ok(++ticks < 500, 'clock did not settle');
        const [id, task] = next;
        time = task.due;
        if (task.interval) task.due += task.interval; else tasks.delete(id);
        task.callback();
        await browser.settle(host);
      }
      time = target;
      await browser.settle(host);
    },
  });
  return browser;
}

function makeNonLocalSnapshot() {
  return {
    ok: true,
    self: { deviceId: 'example-mac', status: 'idle', localUrl: 'http://127.0.0.1:7984/', ips: ['192.0.2.10'] },
    devices: [
      {
        id: 'example-mac',
        name: '示例 Mac',
        routes: [
          { id: 'mac-tunnel', type: 'tunnel', url: 'https://bridge.example.com/' },
        ],
      },
      {
        id: 'example-win',
        name: '示例 Win',
        routes: [
          { id: 'win-local', type: 'local' },
          { id: 'win-lan', type: 'lan', url: 'http://user:secret-lan@192.0.2.20:31990/', username: 'user' },
          { id: 'win-tunnel', type: 'tunnel', url: 'https://admin:secret-pass@win.example.com/dsh/', username: 'admin' },
          { id: 'win-ipv6', type: 'ipv6', url: 'https://ipv6-user:secret-v6@[2001:db8::20]:31990/' },
        ],
      },
    ],
    remotes: [
      { id: 'mac-tunnel', originUrl: 'https://bridge.example.com/', online: true, status: 'idle', transport: 'tunnel' },
      { id: 'win-lan', originUrl: 'http://192.0.2.20:31990/', url: 'http://user:secret-lan@192.0.2.20:31990/', online: false, status: 'offline', transport: 'lan' },
      { id: 'win-tunnel', originUrl: 'https://admin:secret-pass@win.example.com/dsh/', proxyUrl: 'http://127.0.0.1:9100/', online: true, status: 'idle', transport: 'tunnel' },
      { id: 'win-ipv6', originUrl: 'https://ipv6-user:secret-v6@[2001:db8::20]:31990/', online: true, status: 'idle', transport: 'ipv6' },
    ],
  };
}

function text(node) {
  if (Array.isArray(node)) return node.map(text).join('');
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  return typeof node === 'object' ? text(node.props?.children) : String(node);
}

async function mountShell(t, options = {}) {
  const browser = createBrowser({ snapshot: options.snapshot || makeNonLocalSnapshot(), ...options });
  const host = createHookHost(browser);
  const collapseCalls = [];
  const expandCalls = [];
  const openedLocalSessions = [];
  host.mount(host.exported.AuFleetShell, {
    selectPanel: options.selectPanel || (() => {}),
    collapseSidebar: () => { collapseCalls.push(true); },
    expandSidebar: () => { expandCalls.push(true); },
    toggleSidebar: () => {},
    usePanelInfo: options.usePanelInfo || ((selector) => selector({ activePanelId: options.activePanelId || null })),
    openLocalSession: options.openLocalSession || ((sid) => { openedLocalSessions.push(sid); return true; }),
    readLocalSessionId: options.readLocalSessionId || (() => 'local-init'),
  });
  t.after(() => host.unmount());
  await browser.settle(host);
  await browser.advance(20, host);
  return { browser, host, collapseCalls, expandCalls, openedLocalSessions };
}

test('URL credential stripping, candidateUrls sorting/dedup, and dsh_au_session hash helpers work cleanly', async (t) => {
  const { host } = await mountShell(t);
  const { stripUrlCredentials, buildDeviceCandidateUrls, appendSessionHashToUrl, parseSessionFromHash } = host.exported;

  assert.equal(stripUrlCredentials('https://alice:s3cr3t@win.example.com/dsh/?q=1#frag'), 'https://win.example.com/dsh/?q=1#frag');
  assert.equal(stripUrlCredentials('http://bob@192.0.2.20:31990/'), 'http://192.0.2.20:31990/');
  assert.equal(stripUrlCredentials('javascript:alert(1)'), '');
  assert.equal(stripUrlCredentials('ftp://example.com/file'), '');
  assert.equal(stripUrlCredentials('not a url'), '');

  const urls = buildDeviceCandidateUrls({
    routes: [
      { id: 'r-local', type: 'local', transport: 'local', url: 'http://127.0.0.1:7984/' },
      { id: 'r-lan', type: 'lan', transport: 'lan', url: 'http://u:p@192.0.2.20:31990/', online: false, status: 'offline' },
      { id: 'r-tunnel', type: 'tunnel', transport: 'tunnel', originUrl: 'https://u:p@win.example.com/', online: true, status: 'idle', rttMs: 50 },
      { id: 'r-tunnel-dup', type: 'tunnel', transport: 'tunnel', originUrl: 'https://win.example.com/', online: true, status: 'idle', rttMs: 80 },
      { id: 'r-v6', type: 'ipv6', transport: 'ipv6', originUrl: 'https://u:p@[2001:db8::20]:31990/', online: true, status: 'idle', rttMs: 30 },
    ],
  }, 'https://u:p@win.example.com/');
  assert.deepEqual(urls, [
    'https://win.example.com/',
    'https://[2001:db8::20]:31990/',
    'http://192.0.2.20:31990/',
  ]);

  assert.equal(appendSessionHashToUrl('https://win.example.com/dsh/', 'sess/1 2'), 'https://win.example.com/dsh/#dsh_au_session=sess%2F1%202');
  assert.equal(appendSessionHashToUrl('https://win.example.com/#tab=a&dsh_au_session=old', 'sess-new'), 'https://win.example.com/#tab=a&dsh_au_session=sess-new');

  assert.deepEqual(parseSessionFromHash('#dsh_au_session=sess-1'), { sessionId: 'sess-1', cleanedHash: '' });
  assert.deepEqual(parseSessionFromHash('#tab=a&dsh_au_session=sess%2F2&k=v'), { sessionId: 'sess/2', cleanedHash: '#tab=a&k=v' });
});

test('host bridge handoff accepts truthy results, emits sanitized v1 JSON payload, and avoids /dsh-au/connect or iframe', async (t) => {
  for (const returnValue of [true, 'true', 'handled', 'pending']) {
    await t.test(`bridge returns ${JSON.stringify(returnValue)}`, async (subtest) => {
      const { browser, host, collapseCalls } = await mountShell(subtest);
      const calls = [];
      browser.window.__dshAuHostBridge = {
        switchRemoteDevice(rawJson) {
          calls.push(rawJson);
          return returnValue;
        },
      };

      const detail = {
        deviceId: 'example-win',
        sessionId: 'sess-win-1',
        workspaceId: 'ws-win-1',
        sessionTitle: '远程排查任务',
        reason: 'recent-session',
      };
      browser.emit('dsh-au:select-device', { detail });
      await browser.settle(host);

      assert.equal(calls.length, 1);
      assert.equal(typeof calls[0], 'string');
      const payload = JSON.parse(calls[0]);
      assert.deepEqual(payload, {
        version: 1,
        deviceId: 'example-win',
        deviceName: '示例 Win',
        routeId: 'win-tunnel',
        targetUrl: 'https://win.example.com/dsh/',
        candidateUrls: [
          'https://win.example.com/dsh/',
          'https://[2001:db8::20]:31990/',
          'http://192.0.2.20:31990/',
        ],
        sessionId: 'sess-win-1',
        workspaceId: 'ws-win-1',
        sessionTitle: '远程排查任务',
        reason: 'recent-session',
      });
      assert.doesNotMatch(calls[0], /secret-pass|secret-lan|secret-v6|username|password/i);
      assert.equal(detail.handledExternally, true);
      assert.equal(detail.hostBridgeHandled, true);
      assert.deepEqual(browser.formSubmits, []);
      assert.deepEqual(browser.navigations, []);
      assert.equal(host.nodes((n) => n.type === 'iframe').length, 0);
      assert.ok(collapseCalls.length >= 1);
      const handoffEvents = browser.requests.filter((r) => r.action === 'reportClientEvent' && r.event === 'select-device');
      assert.equal(handoffEvents.at(-1)?.reason, 'host-bridge-handoff');
    });
  }
});

test('host bridge rejection or exception gracefully degrades to clean top-level navigation with #dsh_au_session', async (t) => {
  for (const mode of ['false', 'throw']) {
    await t.test(mode, async (subtest) => {
      const { browser, host } = await mountShell(subtest);
      browser.window.__dshAuHostBridge = {
        switchRemoteDevice() {
          if (mode === 'throw') throw new Error('bridge unavailable');
          return false;
        },
      };
      const detail = {
        deviceId: 'example-win',
        sessionId: 'sess-win-99',
        workspaceId: 'ws-win-1',
        sessionTitle: '降级测试',
        reason: 'remote-workspace',
      };
      browser.emit('dsh-au:select-device', { detail });
      await browser.settle(host);

      assert.equal(detail.handledExternally, true);
      assert.deepEqual(browser.formSubmits, []);
      assert.equal(host.nodes((n) => n.type === 'iframe').length, 0);
      assert.deepEqual(browser.navigations, ['https://win.example.com/dsh/#dsh_au_session=sess-win-99']);
      assert.doesNotMatch(browser.navigations[0], /secret-pass|admin@/);
    });
  }
});

test('non-local browser (both mobile and desktop) never calls /dsh-au/connect and shows gentle notice on invalid targetUrl', async (t) => {
  for (const mobile of [true, false]) {
    await t.test(`mobile=${mobile} valid URL`, async (subtest) => {
      const { browser, host } = await mountShell(subtest, { mobile, href: 'http://192.0.2.10:31990/' });
      const tabBtn = host.nodes((n) => n.type === 'button' && n.props.className?.includes('dsh-au-tab') && text(n).includes('示例 Win'))[0];
      if (!tabBtn) {
        // 移动端初始折叠顶栏，先点击悬浮胶囊展开
        const capsule = host.nodes((n) => n.type === 'button' && n.props.className?.includes('dsh-au-floating-capsule'))[0];
        capsule.props.onClick();
        await browser.settle(host);
      }
      const winTab = host.nodes((n) => n.type === 'button' && n.props.className?.includes('dsh-au-tab') && text(n).includes('示例 Win'))[0];
      assert.ok(winTab);
      winTab.props.onClick();
      await browser.settle(host);

      assert.deepEqual(browser.formSubmits, []);
      assert.equal(host.nodes((n) => n.type === 'iframe').length, 0);
      assert.deepEqual(browser.navigations, ['https://[2001:db8::20]:31990/']);
    });
  }

  await t.test('invalid/empty URL does not navigate or mount iframe and displays toast notice', async (subtest) => {
    const snap = makeNonLocalSnapshot();
    snap.devices[1].routes = [{ id: 'win-bad', type: 'tunnel', url: 'javascript:alert(1)' }];
    snap.remotes = [
      { id: 'mac-tunnel', originUrl: 'https://bridge.example.com/', online: true, status: 'idle', transport: 'tunnel' },
      { id: 'win-bad', originUrl: 'javascript:alert(1)', online: true, status: 'idle', transport: 'tunnel' },
    ];
    const { browser, host } = await mountShell(subtest, { mobile: true, snapshot: snap });
    browser.emit('dsh-au:select-device', { detail: { deviceId: 'example-win', reason: 'recent-session', sessionId: 's-1' } });
    await browser.settle(host);

    assert.deepEqual(browser.formSubmits, []);
    assert.deepEqual(browser.navigations, []);
    assert.equal(host.nodes((n) => n.type === 'iframe').length, 0);
    const toastNodes = host.nodes((n) => n.type === 'div' && typeof n.props?.className === 'string' && n.props.className.split(/\s+/).includes('dsh-au-global-toast'));
    assert.equal(toastNodes.length, 1);
    assert.match(text(toastNodes[0]), /无法直达远程设备/);
  });
});

test('GitWatchModal.onOpenSession and shortcut pass sessionId and reason through selectDevice', async (t) => {
  const { browser, host } = await mountShell(t);
  const bridgeCalls = [];
  browser.window.__dshAuHostBridge = {
    switchRemoteDevice(rawJson) {
      bridgeCalls.push(JSON.parse(rawJson));
      return true;
    },
  };

  // 1) shortcut switch
  browser.emit('dsh-au:switch-device', { detail: { direction: 1, preserveTopbar: true } });
  await browser.settle(host);
  assert.equal(bridgeCalls.length, 1);
  assert.equal(bridgeCalls[0].reason, 'shortcut');
  assert.equal(bridgeCalls[0].deviceId, 'example-win');

  // 2) GitWatchModal.onOpenSession
  const gitBtn = host.nodes((n) => n.type === 'button' && n.props['aria-label'] === '查看 Git 状态');
  assert.equal(gitBtn.length, 0);
  // Open gitStatus via workbench shortcut event
  browser.emit('dsh-au:open-workbench', { detail: { tab: 'gitStatus' } });
  await browser.settle(host);
  const gitModal = host.nodes((n) => n.type === host.exported.GitWatchModal)[0];
  assert.ok(gitModal, 'GitWatchModal must mount');
  gitModal.props.onOpenSession('sess-git-42', {
    deviceId: 'example-win',
    isLocal: false,
    workspaceId: 'ws-git',
    sessionTitle: 'Git 修复对话',
  });
  await browser.settle(host);
  assert.equal(bridgeCalls.length, 2);
  assert.equal(bridgeCalls[1].reason, 'git-watch');
  assert.equal(bridgeCalls[1].sessionId, 'sess-git-42');
  assert.equal(bridgeCalls[1].workspaceId, 'ws-git');
  assert.equal(bridgeCalls[1].sessionTitle, 'Git 修复对话');
});

test('14-todo and 14a-remote-workspaces forward sessionId/workspaceId/sessionTitle/reason and leave no activeDeviceId or stageTransition on external handoff', async (t) => {
  const bundleCode = build();
  const dispatched = [];
  const postedToFrames = [];
  const win = {
    name: '',
    innerWidth: 390,
    navigator: { userAgent: 'Android Mobile', platform: 'Linux', maxTouchPoints: 5 },
    location: { href: 'https://bridge.example.com/', assign() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
    setTimeout: (fn) => 1,
    clearTimeout() {},
    matchMedia: () => ({ matches: true }),
    dispatchEvent(ev) {
      dispatched.push(ev);
      if (ev.type === 'dsh-au:select-device' && ev.detail) {
        ev.detail.handledExternally = true;
        ev.detail.hostBridgeHandled = true;
      }
      return true;
    },
  };
  win.top = win;
  win.parent = win;
  win.__ModuleLoader__ = { load: (def) => { win.__def = def; } };
  const doc = {
    body: { appendChild() {} },
    documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute: () => null },
    querySelector: () => null,
    querySelectorAll: () => [{ contentWindow: { postMessage: (msg) => postedToFrames.push(msg) } }],
  };
  const globals = {
    window: win,
    document: doc,
    navigator: win.navigator,
    localStorage: win.localStorage,
    sessionStorage: win.localStorage,
    fetch: async () => ({ ok: true, status: 200, text: async () => '{}', json: async () => ({ ok: true }) }),
    URL,
    CustomEvent: class { constructor(type, opts) { this.type = type; this.detail = opts?.detail; } },
  };
  new Function(...Object.keys(globals), bundleCode)(...Object.values(globals));
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (cb) => cb,
    useRef: (val) => ({ current: val }),
    useMemo: (fn) => fn(),
  };
  const mod = win.__def.factory((id) => {
    if (id === 'react') return react;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`unexpected ${id}`);
  });

  // 1) 14-todo dispatchDeviceAndSessionGlobal
  mod.apply.todo.dispatchDeviceAndSessionGlobal(
    { deviceId: 'example-win', sessionId: 'sess-todo-1', workspaceId: 'ws-todo', title: '待办会话', status: 'idle' },
    { localDeviceId: 'example-mac', scrollSidebar: false },
  );
  const todoSelect = dispatched.find((e) => e.type === 'dsh-au:select-device' && e.detail?.reason === 'recent-session');
  assert.ok(todoSelect);
  assert.equal(todoSelect.detail.sessionId, 'sess-todo-1');
  assert.equal(todoSelect.detail.workspaceId, 'ws-todo');
  assert.equal(todoSelect.detail.sessionTitle, '待办会话');
  assert.equal(mod.apply.remoteWorkspaces.store.activeDeviceId, null);
  assert.equal(dispatched.some((e) => e.type === 'dsh-au:stage-transition'), false);
  assert.equal(postedToFrames.length, 0);

  // 2) 14a-remote-workspaces activateRemoteSession
  dispatched.length = 0;
  mod.apply.remoteWorkspaces.activateRemoteSession(
    { key: 'example-win:ws-rw', deviceId: 'example-win', deviceName: '示例 Win', workspaceId: 'ws-rw', title: 'Repo' },
    { sessionId: 'sess-rw-1', title: '工作区会话', status: 'idle' },
  );
  const rwSelect = dispatched.find((e) => e.type === 'dsh-au:select-device' && e.detail?.reason === 'remote-workspace');
  assert.ok(rwSelect);
  assert.equal(rwSelect.detail.sessionId, 'sess-rw-1');
  assert.equal(rwSelect.detail.workspaceId, 'ws-rw');
  assert.equal(rwSelect.detail.sessionTitle, '工作区会话');
  assert.equal(mod.apply.remoteWorkspaces.store.activeDeviceId, null);
  assert.equal(dispatched.some((e) => e.type === 'dsh-au:stage-transition'), false);
  assert.equal(postedToFrames.length, 0);
});

test('target device consumes #dsh_au_session hash on boot, cleans via history.replaceState, suppresses initialSessionFocus, and exposes __dshAuOpenLocalSession + event', async (t) => {
  const { browser, host, collapseCalls, openedLocalSessions } = await mountShell(t, {
    href: 'https://win.example.com/dsh/?view=main#keep=1&dsh_au_session=sess-hash-1',
    mobile: true,
  });

  assert.deepEqual(openedLocalSessions, ['sess-hash-1']);
  assert.deepEqual(browser.historyReplaceCalls, ['/dsh/?view=main#keep=1']);
  assert.equal(browser.window.location.hash, '#keep=1');
  assert.ok(collapseCalls.length >= 1);
  assert.equal(browser.window.__dshAuInitialFocusVisits?.has('local'), true);
  assert.equal(
    browser.requests.filter((r) => r.action === 'getInitialSessionFocus' && r.deviceId === 'local').length,
    0,
    'initialSessionFocus must be suppressed when hash opened a target session'
  );

  // Invalid sessionIds return false
  assert.equal(browser.window.__dshAuOpenLocalSession(''), false);
  assert.equal(browser.window.__dshAuOpenLocalSession('   '), false);
  assert.equal(browser.window.__dshAuOpenLocalSession(null), false);

  // Custom event dsh-au:host-open-session opens session
  browser.emit('dsh-au:host-open-session', { detail: { sessionId: 'sess-event-2' } });
  assert.deepEqual(openedLocalSessions, ['sess-hash-1', 'sess-event-2']);
});

test('__dshAuOpenLocalSession switches back from remote stage, retries while uiWorkspace is not ready, opens once, and expires after 15s', async (t) => {
  let ready = false;
  const opened = [];
  // Local shell where remote device can be embedded as iframe
  const localSnap = makeNonLocalSnapshot();
  localSnap.remotes = localSnap.remotes.map((r) => (r.id === 'win-ipv6' ? { ...r, proxyUrl: 'http://127.0.0.1:9101/' } : r));
  const { browser, host, collapseCalls } = await mountShell(t, {
    href: 'http://127.0.0.1:7984/',
    mobile: true,
    snapshot: localSnap,
    openLocalSession: (sid) => {
      if (!ready) return false;
      opened.push(sid);
      return true;
    },
  });

  // Switch onto remote iframe first
  browser.emit('dsh-au:select-device', { detail: { deviceId: 'example-win' } });
  await browser.settle(host);
  assert.equal(host.nodes((n) => n.type === 'iframe').length, 1);
  assert.equal(host.nodes((n) => n.type === 'iframe')[0].props.style.display, 'block');

  const queued = browser.window.__dshAuOpenLocalSession('sess-delayed-1');
  assert.equal(queued, true);
  assert.deepEqual(opened, []);
  await browser.settle(host);
  // Switched back to local immediately
  assert.equal(host.nodes((n) => n.type === 'iframe')[0].props.style.display, 'none');

  ready = true;
  await browser.advance(200, host);
  assert.deepEqual(opened, ['sess-delayed-1']);
  // Polling must not trigger duplicate open after slot cleared
  await browser.advance(500, host);
  assert.deepEqual(opened, ['sess-delayed-1']);
  assert.ok(collapseCalls.length >= 1);

  // Expiry after 15s when never ready
  ready = false;
  assert.equal(browser.window.__dshAuOpenLocalSession('sess-expired'), true);
  await browser.advance(16000, host);
  ready = true;
  await browser.advance(300, host);
  assert.deepEqual(opened, ['sess-delayed-1'], 'expired pending slot must not open after 15s TTL');
});

test('apply(ctx) registers __dshAuOpenLocalSession, consumes hash, and retries via sessions.list subscribe', async () => {
  const bundleCode = build();
  const opened = [];
  let workspaceReady = false;
  const subscribers = new Set();
  const replaceCalls = [];
  const listeners = new Map();
  const win = {
    name: '',
    innerWidth: 390,
    navigator: { userAgent: 'Android Mobile', platform: 'Linux', maxTouchPoints: 5 },
    location: { href: 'https://win.example.com/#dsh_au_session=sess-apply-1', pathname: '/', search: '', hash: '#dsh_au_session=sess-apply-1' },
    history: {
      state: null,
      replaceState(_s, _t, u) { replaceCalls.push(u); win.location.hash = ''; },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    matchMedia: () => ({ matches: true }),
    dispatchEvent: () => true,
  };
  win.top = win;
  win.parent = win;
  win.__ModuleLoader__ = { load: (def) => { win.__def = def; } };
  const doc = {
    body: { appendChild() {} },
    head: { appendChild() {} },
    documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute: () => null },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  const globals = {
    window: win,
    document: doc,
    navigator: win.navigator,
    localStorage: win.localStorage,
    sessionStorage: win.localStorage,
    fetch: async () => ({ ok: true, status: 200, text: async () => '{}', json: async () => ({ ok: true }) }),
    URL,
    CustomEvent: class { constructor(type, opts) { this.type = type; this.detail = opts?.detail; } },
  };
  new Function(...Object.keys(globals), bundleCode)(...Object.values(globals));
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (cb) => cb,
    useRef: (val) => ({ current: val }),
    useMemo: (fn) => fn(),
  };
  const mod = win.__def.factory((id) => {
    if (id === 'react') return react;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`unexpected ${id}`);
  });

  const cleanups = [];
  const ctx = {
    get: (name) => {
      if (name === 'uiWorkspace') return workspaceReady ? { openSession: (id) => opened.push(id) } : {};
      if (name === 'sessions') return { list: { subscribe: (fn) => { subscribers.add(fn); return () => subscribers.delete(fn); } } };
      return null;
    },
    layout: { toggleSidebar() {}, selectPanel() {} },
    effect(fn) { const d = fn(); if (typeof d === 'function') cleanups.push(d); },
    slots: { inject() {}, register() { return () => {}; } },
    shortcuts: { register() { return () => {}; } },
  };

  mod.apply(ctx);
  assert.equal(typeof win.__dshAuOpenLocalSession, 'function');
  assert.deepEqual(replaceCalls, ['/']);
  assert.deepEqual(opened, []);

  workspaceReady = true;
  for (const fn of subscribers) fn();
  assert.deepEqual(opened, ['sess-apply-1']);
  for (const d of cleanups) d();
});
