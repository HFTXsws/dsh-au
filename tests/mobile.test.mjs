import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function loadClientModule() {
  const clientCode = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  let captured = null;
  const fakeWindow = {
    __ModuleLoader__: {
      load(def) {
        captured = def;
      },
    },
  };
  const fn = new Function('window', clientCode);
  fn(fakeWindow);
  assert.ok(captured, 'ModuleLoader.load should be called');
  assert.equal(captured.id, 'dsh-au');

  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (cb) => cb,
    useRef: (val) => ({ current: val }),
  };
  const fakeReactDOM = {
    createPortal: (node, container) => ({ portal: true, node, container }),
  };
  const mod = captured.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return fakeReactDOM;
    throw new Error(`Unexpected require: ${id}`);
  });
  return { mod: mod.mobile, root: mod, clientCode };
}

test('merged client exposes mobile helpers and gates the drawer on a per-browser flag defaulting to on', () => {
  const { mod, root, clientCode } = loadClientModule();
  assert.equal(typeof root.apply, 'function');
  assert.ok(root.inject.includes('layout'));
  assert.match(clientCode, /if \(!readMobileFeatureEnabled\(\)\) return;/);

  const store = new Map();
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => { store.set(key, String(value)); } };
  try {
    // 没有记录时默认关闭移动端优化。
    assert.equal(mod.readMobileFeatureEnabled(), false);
    mod.writeMobileFeatureEnabled(false);
    assert.equal(store.get('dsh-au.mobile-enabled'), 'false');
    assert.equal(mod.readMobileFeatureEnabled(), false);
    mod.writeMobileFeatureEnabled(true);
    assert.equal(mod.readMobileFeatureEnabled(), true);
  } finally {
    if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous;
  }
});

test('mobile viewport and drawer width helpers follow DeepSeek-App compact bounds', () => {
  const { mod } = loadClientModule();
  assert.equal(mod.isMobileViewport(375), true);
  assert.equal(mod.isMobileViewport(768), true);
  assert.equal(mod.isMobileViewport(769), false);
  assert.equal(mod.isMobileViewport(1440), false);
  assert.equal(mod.isMobileViewport(844, {
    matchMedia: () => ({ matches: true }),
    navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile' },
  }), true);

  // 平板横屏：iPadOS 桌面模式伪装 UA（Macintosh + maxTouchPoints > 1，如 1366px iPad Pro 横屏）
  assert.equal(mod.isMobileViewport(1366, {
    matchMedia: (q) => ({ matches: q.includes('coarse') || q.includes('none') }),
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', maxTouchPoints: 5 },
  }), true);

  // 平板横屏：Android / 鸿蒙平板横屏（1280px）
  assert.equal(mod.isMobileViewport(1280, {
    matchMedia: (q) => ({ matches: q.includes('coarse') || q.includes('none') }),
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36', maxTouchPoints: 5 },
  }), true);

  // 桌面电脑（1440px，无触点、精细鼠标指针）：保持桌面模式不启用移动端抽屉
  assert.equal(mod.isMobileViewport(1440, {
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
  }), false);

  // 竖屏窄屏与竖屏平板启用侧边栏抽屉与悬浮按钮；横屏（width > height）关闭抽屉与悬浮按钮以保持原生侧边栏
  assert.equal(mod.isPortraitDrawerMode(390, 844), true);
  assert.equal(mod.isPortraitDrawerMode(820, 1180, {
    matchMedia: (q) => ({ matches: q.includes('coarse') }),
    navigator: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', maxTouchPoints: 5 },
  }), true);
  assert.equal(mod.isPortraitDrawerMode(740, 360), false);
  assert.equal(mod.isPortraitDrawerMode(1180, 820, {
    matchMedia: (q) => ({ matches: q.includes('coarse') }),
    navigator: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', maxTouchPoints: 5 },
  }), false);

  assert.equal(mod.getDrawerWidth(320), 262);
  assert.equal(mod.getDrawerWidth(390), 300);

  // 悬浮按钮边界钳制：保证任意拖拽均不会超出手机可视区域
  assert.deepEqual(mod.clampTriggerPosition({ top: -20, left: -10 }, 375, 812), { top: 8, left: 8 });
  assert.deepEqual(mod.clampTriggerPosition({ top: 900, left: 500 }, 375, 812), { top: 768, left: 331 });

  // 默认初始位置：位于输入框正上方一点，左对齐 8px
  assert.deepEqual(
    mod.getDefaultTriggerPosition(390, 844, {
      querySelector: () => ({ getBoundingClientRect: () => ({ top: 680 }) }),
    }),
    { top: 638, left: 8 }
  );

  // 长按触发新建对话：优先调用宿主服务，不可用时回退点击原生新建按钮
  let serviceCalled = 0;
  assert.equal(mod.triggerNewSession(() => { serviceCalled += 1; }), true);
  assert.equal(serviceCalled, 1);

  let domClicked = 0;
  assert.equal(mod.triggerNewSession(
    () => { throw new Error('fallback'); },
    { querySelector: () => ({ click: () => { domClicked += 1; } }) }
  ), true);
  assert.equal(domClicked, 1);
});

test('incident: switching to a second DSH on mobile keeps the main DSH unified sidebar drawer & trigger active while hiding the controlled iframe sidebar, and keyboard resize preserves trigger position', () => {
  const { mod, clientCode } = loadClientModule();

  // 检测当前页面是否正处于远端 DSH 舞台激活态（供边缘触控区与远端长按新建对话使用）。
  assert.equal(mod.isRemoteDshActive({
    documentElement: { getAttribute: (name) => (name === 'data-dsh-au-remote-active' ? 'true' : null) },
    querySelector: () => null,
  }), true);
  assert.equal(mod.isRemoteDshActive({
    documentElement: { getAttribute: () => null },
    querySelector: (sel) => (sel === '.dsh-au-stage' ? { style: { display: 'block' } } : null),
  }), true);
  assert.equal(mod.isRemoteDshActive({
    documentElement: { getAttribute: () => null },
    querySelector: (sel) => (sel.includes(':not(:first-child).active') ? {} : null),
  }), true);
  assert.equal(mod.isRemoteDshActive({
    documentElement: { getAttribute: () => null },
    querySelector: () => null,
  }), false);

  // iOS: 仅 visualViewport 变矮；Android 某些浏览器：layout viewport 同时变矮。
  assert.equal(mod.isSoftKeyboardViewport({
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { height: 510, offsetTop: 0 },
  }, { width: 390, height: 844 }), true);
  assert.equal(mod.isSoftKeyboardViewport({
    innerWidth: 390,
    innerHeight: 510,
  }, { width: 390, height: 844 }), true);
  assert.equal(mod.isSoftKeyboardViewport({
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { height: 844, offsetTop: 0 },
  }, { width: 390, height: 844 }), false);

  assert.match(clientCode, /if \(isSoftKeyboardViewport\(window, stableViewportRef\.current\)\) return;/);
  assert.match(clientCode, /visualViewport\?\.addEventListener\('resize', refreshPositions\)/);
  // 主 DSH 在远端激活态下继续保留悬浮按钮与统一侧边栏，仅受控 iframe 内部不重复挂载悬浮按钮
  assert.match(clientCode, /if \(!isDrawerMode \|\| controlledFrame \|\| typeof document === 'undefined'\) return null/);
  assert.match(clientCode, /dsh-au:mobile-drawer-swipe/);
  assert.match(clientCode, /dsh-au-mobile-edge-zone/);
  assert.doesNotMatch(clientCode, /html\[data-dsh-au-remote-active="true"\] \.dsh-au-mobile-trigger/);
  assert.doesNotMatch(clientCode, /html\[data-dsh-au-controlled-frame="true"\]:not\(\[data-dsh-au-mobile="true"\]\)/);
});

test('shouldCloseDrawerOnSidebarClick closes on session selection and new session, but keeps workspace folder toggle open', () => {
  const { mod } = loadClientModule();
  const makeTarget = (matchesMap, attrs = {}) => ({
    closest: (selector) => {
      for (const [pattern, val] of Object.entries(matchesMap)) {
        if (selector.includes(pattern)) return val;
      }
      return null;
    },
    getAttribute: (name) => attrs[name] || null,
    hasAttribute: (name) => Boolean(attrs[name]),
  });

  // 点击会话行主体 -> 自动收起抽屉
  const sessionRowTarget = makeTarget({
    sidebarCol: {},
    'data-row-key^="session:"': {},
  });
  assert.equal(mod.shouldCloseDrawerOnSidebarClick(sessionRowTarget), true);

  // 点击会话行右侧「...」菜单按钮 -> 不收起抽屉
  const sessionMenuBtn = makeTarget({
    sidebarCol: {},
    'data-row-key^="session:"': {},
    _rowActions: {},
  });
  assert.equal(mod.shouldCloseDrawerOnSidebarClick(sessionMenuBtn), false);

  // 点击工作区文件夹标题展开/折叠 -> 不收起抽屉
  const workspaceFolderHeader = makeTarget({
    sidebarCol: {},
    'data-row-key^="workspace:"': {},
  });
  assert.equal(mod.shouldCloseDrawerOnSidebarClick(workspaceFolderHeader), false);

  // 点击侧边栏顶部「新建对话」按钮 -> 自动收起抽屉
  const newSessionBtn = makeTarget({
    sidebarCol: {},
    _newSession: {},
  });
  assert.equal(mod.shouldCloseDrawerOnSidebarClick(newSessionBtn), true);

  // 点击统一侧边栏中的远端会话行 -> 自动收起抽屉
  const remoteSessionRow = makeTarget({
    sidebarCol: {},
    'dsh-au-remote-session-row': {},
  });
  assert.equal(mod.shouldCloseDrawerOnSidebarClick(remoteSessionRow), true);

  // 点击统一侧边栏中的远端工作区「+ 新建对话」按钮 -> 自动收起抽屉
  const remoteWsNewBtn = makeTarget({
    sidebarCol: {},
    'dsh-au-remote-ws-row': {},
    'dsh-au-remote-ws-action-btn': {
      getAttribute: (name) => (name === 'title' ? '在此远端工作区新建对话' : null),
      hasAttribute: () => false,
    },
  });
  assert.equal(mod.shouldCloseDrawerOnSidebarClick(remoteWsNewBtn), true);
});

test('mobile drawer gesture guard leaves the Todo dock pointer drag and Todo scrolling untouched', () => {
  const { clientCode } = loadClientModule();
  assert.match(clientCode, /target\?\.closest\('\.dsh-au-mobile-trigger, \.dsh-au-todo-dock, \.dsh-au-todo-capsule'\)/);
  assert.match(clientCode, /Todo 面板自身需要接收 Pointer 拖拽和列表滚动/);
});

test('installComposerFocusGuard blocks programmatic composer focus on session switch until user taps composer', () => {
  const { mod } = loadClientModule();
  const listeners = {};
  let focusedCount = 0;
  function FakeElement() {}
  FakeElement.prototype.focus = function () {
    focusedCount += 1;
  };
  const fakeWin = {
    HTMLElement: FakeElement,
    document: {
      documentElement: {
        getAttribute: (name) => (name === 'data-dsh-au-mobile' ? 'true' : null),
        hasAttribute: (name) => name === 'data-dsh-au-mobile',
      },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      removeEventListener: (type) => { delete listeners[type]; },
    },
  };

  const dispose = mod.installComposerFocusGuard(fakeWin);
  const composerEditor = Object.create(FakeElement.prototype);
  composerEditor.closest = (sel) => (sel === '[data-composer-seat]' ? {} : null);

  // 1. 切换会话时触发的自动 focus() 被拦截，不弹出软键盘
  composerEditor.focus({ preventScroll: true });
  assert.equal(focusedCount, 0);

  // 2. 用户主动点击输入框区域后，放行 focus() 以正常弹出软键盘
  listeners.pointerdown({ target: composerEditor });
  composerEditor.focus({ preventScroll: true });
  assert.equal(focusedCount, 1);

  dispose();
});

test('installComposerFocusGuard keeps user activation beyond 1.2s for voice IME and resets only on outside tap, blurActiveComposer, or route/session change', () => {
  const { mod } = loadClientModule();
  const docListeners = {};
  const winListeners = {};
  let focusedCount = 0;
  let blurredCount = 0;
  let nowMs = 1000;
  let activeSessionId = 'session-1';
  const fakeLocation = { pathname: '/s/1', search: '', hash: '' };
  const origDateNow = Date.now;

  function FakeElement() {}
  FakeElement.prototype.focus = function () {
    focusedCount += 1;
  };
  FakeElement.prototype.blur = function () {
    blurredCount += 1;
  };

  const fakeDoc = {
    activeElement: null,
    documentElement: {
      getAttribute: (name) => (name === 'data-dsh-au-mobile' ? 'true' : null),
      hasAttribute: (name) => name === 'data-dsh-au-mobile',
    },
    addEventListener: (type, fn) => { docListeners[type] = fn; },
    removeEventListener: (type) => { delete docListeners[type]; },
  };
  const fakeWin = {
    HTMLElement: FakeElement,
    location: fakeLocation,
    history: {
      pushState: (_s, _t, url) => { fakeLocation.pathname = url; },
      replaceState: (_s, _t, url) => { fakeLocation.pathname = url; },
    },
    document: fakeDoc,
    addEventListener: (type, fn) => { winListeners[type] = fn; },
    removeEventListener: (type) => { delete winListeners[type]; },
  };

  Date.now = () => nowMs;
  const dispose = mod.installComposerFocusGuard(fakeWin, {
    getSessionId: () => activeSessionId,
  });
  try {
    const composerEditor = Object.create(FakeElement.prototype);
    composerEditor.closest = (sel) => (sel === '[data-composer-seat]' ? {} : null);
    const outsideNode = Object.create(FakeElement.prototype);
    outsideNode.closest = () => null;

    // 1. 用户主动点击输入区激活
    docListeners.pointerdown({ target: composerEditor });
    fakeDoc.activeElement = composerEditor;
    composerEditor.focus();
    assert.equal(focusedCount, 1);

    // 2. 模拟语音输入法切浮层停顿 5000ms（远超原 1200ms 窗口），并伴随输入/组合事件
    nowMs += 5000;
    docListeners.compositionstart({ target: composerEditor });
    docListeners.input({ target: composerEditor });
    docListeners.compositionend({ target: composerEditor });
    composerEditor.focus();
    docListeners.focusin({ target: composerEditor });
    assert.equal(focusedCount, 2, 'focus() after 5000ms pause must still be allowed');
    assert.equal(blurredCount, 0, 'focusin after 5000ms pause must not force blur()');

    // 3. 点击输入区外部区域后，恢复拦截（focus() 被拦截且 focusin 触发 blur()）
    docListeners.pointerdown({ target: outsideNode });
    composerEditor.focus();
    docListeners.focusin({ target: composerEditor });
    assert.equal(focusedCount, 2, 'focus() must be blocked after tapping outside composer');
    assert.equal(blurredCount, 1, 'focusin must blur after tapping outside composer');

    // 4. 再次点击输入区激活后，调用 blurActiveComposer(fakeDoc) 重置激活态并失焦
    docListeners.touchstart({ target: composerEditor });
    composerEditor.focus();
    assert.equal(focusedCount, 3);
    mod.blurActiveComposer(fakeDoc);
    assert.equal(blurredCount, 2);
    composerEditor.focus();
    assert.equal(focusedCount, 3, 'blurActiveComposer must reset composer activation');

    // 5. 路由或会话切换时自动重置激活态
    docListeners.pointerdown({ target: composerEditor });
    composerEditor.focus();
    assert.equal(focusedCount, 4);
    activeSessionId = 'session-2';
    composerEditor.focus();
    assert.equal(focusedCount, 4, 'session change must reset composer activation');

    docListeners.pointerdown({ target: composerEditor });
    composerEditor.focus();
    assert.equal(focusedCount, 5);
    fakeWin.history.pushState({}, '', '/s/3');
    composerEditor.focus();
    assert.equal(focusedCount, 5, 'route pushState must reset composer activation');
  } finally {
    Date.now = origDateNow;
    dispose();
  }
});

test('installMobileComposerEnterKeyHandler blocks Enter submission on mobile composer and rewrites to shift-enter for line breaks', () => {
  const { mod } = loadClientModule();
  assert.equal(typeof mod.installMobileComposerEnterKeyHandler, 'function');

  const listeners = {};
  function FakeElement(isComposer = false) {
    this._isComposer = isComposer;
  }
  FakeElement.prototype.closest = function (sel) {
    return sel === '[data-composer-seat]' && this._isComposer ? {} : null;
  };

  let isMobile = true;
  const fakeWin = {
    innerWidth: 375,
    document: {
      documentElement: {
        getAttribute: (name) => (name === 'data-dsh-au-mobile' && isMobile ? 'true' : null),
        hasAttribute: (name) => name === 'data-dsh-au-mobile' && isMobile,
      },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      removeEventListener: (type) => { delete listeners[type]; },
    },
  };

  const dispose = mod.installMobileComposerEnterKeyHandler(fakeWin);
  assert.equal(typeof listeners.keydown, 'function');

  const composerEditor = new FakeElement(true);
  const outsideElement = new FakeElement(false);

  // 1. 移动端输入框内按 Enter：改写 shiftKey=true（阻断 DSH 发送，交给 Lexical 换行），清除 ctrl/meta
  const mobileEnterEvent = {
    key: 'Enter',
    keyCode: 13,
    shiftKey: false,
    ctrlKey: true,
    metaKey: true,
    target: composerEditor,
    getModifierState: (k) => k === 'Control',
  };
  listeners.keydown(mobileEnterEvent);
  assert.equal(mobileEnterEvent.shiftKey, true, 'shiftKey should be rewritten to true');
  assert.equal(mobileEnterEvent.ctrlKey, false, 'ctrlKey should be cleared to false');
  assert.equal(mobileEnterEvent.metaKey, false, 'metaKey should be cleared to false');
  assert.equal(mobileEnterEvent.getModifierState('Shift'), true);
  assert.equal(mobileEnterEvent.getModifierState('Control'), false);

  // 2. 移动端输入框内按其它字符（如 A）：不改写修饰键
  const normalCharEvent = {
    key: 'a',
    keyCode: 65,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    target: composerEditor,
  };
  listeners.keydown(normalCharEvent);
  assert.equal(normalCharEvent.shiftKey, false);

  // 3. 移动端在非 composer 节点按 Enter：不改写修饰键
  const outsideEnterEvent = {
    key: 'Enter',
    keyCode: 13,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    target: outsideElement,
  };
  listeners.keydown(outsideEnterEvent);
  assert.equal(outsideEnterEvent.shiftKey, false);

  // 4. 桌面模式（非移动端）：输入框内按 Enter 不改写，保留桌面回车发送原生行为
  isMobile = false;
  fakeWin.innerWidth = 1440;
  const desktopEnterEvent = {
    key: 'Enter',
    keyCode: 13,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    target: composerEditor,
  };
  listeners.keydown(desktopEnterEvent);
  assert.equal(desktopEnterEvent.shiftKey, false);

  dispose();
  assert.equal(listeners.keydown, undefined, 'listener should be removed on dispose');
});

test('swipe gesture engine supports right-swipe open, left-swipe close, and scrollable guard', () => {
  const { mod } = loadClientModule();

  // 左边缘向右滑动超过阈值：激活跟手并判定展开
  const edgeOpen = mod.evaluateSwipeGesture({
    drawerOpen: false,
    startX: 18,
    startY: 200,
    currentX: 96,
    currentY: 205,
    drawerWidth: 280,
    inScrollable: true,
  });
  assert.equal(edgeOpen.active, true);
  assert.equal(edgeOpen.shouldOpen, true);
  assert.equal(edgeOpen.translateXPx, -202);

  // 在代码块等横向滚动容器内部（非左边缘）右滑：不误触抽屉
  const blockedInCode = mod.evaluateSwipeGesture({
    drawerOpen: false,
    startX: 120,
    startY: 200,
    currentX: 210,
    currentY: 202,
    drawerWidth: 280,
    inScrollable: true,
  });
  assert.equal(blockedInCode.active, false);
  assert.equal(blockedInCode.shouldOpen, false);

  // 抽屉展开态向左滑动：跟手收回并判定关闭
  const swipeClose = mod.evaluateSwipeGesture({
    drawerOpen: true,
    startX: 240,
    startY: 220,
    currentX: 150,
    currentY: 226,
    drawerWidth: 280,
    inScrollable: false,
  });
  assert.equal(swipeClose.active, true);
  assert.equal(swipeClose.shouldOpen, false);
  assert.equal(swipeClose.translateXPx, -90);

  // 已进入跟手锁定时：即使手指轻微纵向抖动或速度归零，也不回跳至起点
  const lockedJitter = mod.evaluateSwipeGesture({
    drawerOpen: false,
    startX: 20,
    startY: 200,
    currentX: 52,
    currentY: 260,
    drawerWidth: 280,
    inScrollable: false,
    locked: true,
  });
  assert.equal(lockedJitter.active, true);
  assert.equal(lockedJitter.translateXPx, -248);

  // 快速轻滑（位移较小但向右速度足够）：直接触发展开
  const flickOpen = mod.evaluateSwipeGesture({
    drawerOpen: false,
    startX: 16,
    startY: 220,
    currentX: 48,
    currentY: 224,
    drawerWidth: 280,
    inScrollable: false,
    locked: true,
    velocityX: 0.45,
  });
  assert.equal(flickOpen.active, true);
  assert.equal(flickOpen.shouldOpen, true);

  // 展开态快速向左轻滑：即使位移未满 52px 也触发关闭
  const flickClose = mod.evaluateSwipeGesture({
    drawerOpen: true,
    startX: 220,
    startY: 220,
    currentX: 190,
    currentY: 222,
    drawerWidth: 280,
    inScrollable: false,
    locked: true,
    velocityX: -0.45,
  });
  assert.equal(flickClose.active, true);
  assert.equal(flickClose.shouldOpen, false);
});

test('vertical swipe engine collapses header on swipe-up and expands header on swipe-down', () => {
  const { mod } = loadClientModule();

  // 手指从下往上滑（dy < 0）：收起顶部区域
  const swipeUp = mod.evaluateVerticalHeaderSwipe({
    headerCollapsed: false,
    startX: 180,
    startY: 320,
    currentX: 184,
    currentY: 260,
  });
  assert.equal(swipeUp.triggered, true);
  assert.equal(swipeUp.nextCollapsed, true);

  // 手指从上往下滑（dy > 0）：拉出顶部区域
  const swipeDown = mod.evaluateVerticalHeaderSwipe({
    headerCollapsed: true,
    startX: 180,
    startY: 200,
    currentX: 176,
    currentY: 256,
  });
  assert.equal(swipeDown.triggered, true);
  assert.equal(swipeDown.nextCollapsed, false);

  // 水平滑动为主时不误触发顶部区域折叠
  const horizontalSwipe = mod.evaluateVerticalHeaderSwipe({
    headerCollapsed: false,
    startX: 100,
    startY: 200,
    currentX: 190,
    currentY: 165,
  });
  assert.equal(horizontalSwipe.triggered, false);
  assert.equal(horizontalSwipe.nextCollapsed, false);

  // 对话容器向下滚动（scrollTop 增大）：自动收起顶栏
  const scrollDown = mod.evaluateScrollHeaderState({
    headerCollapsed: false,
    prevScrollTop: 20,
    nextScrollTop: 55,
  });
  assert.equal(scrollDown.triggered, true);
  assert.equal(scrollDown.nextCollapsed, true);

  // 对话容器向上滚动（scrollTop 减小）：自动拉出顶栏
  const scrollUp = mod.evaluateScrollHeaderState({
    headerCollapsed: true,
    prevScrollTop: 120,
    nextScrollTop: 80,
  });
  assert.equal(scrollUp.triggered, true);
  assert.equal(scrollUp.nextCollapsed, false);
});

test('client styles and overlay mount off-canvas drawer, top-left trigger, and remote iframe support', () => {
  const { clientCode } = loadClientModule();
  assert.match(clientCode, /data-dsh-au-mobile/);
  assert.match(clientCode, /data-dsh-au-mobile-drawer/);
  assert.match(clientCode, /data-dsh-au-mobile-header/);
  assert.match(clientCode, /\[data-slot="conversation\.header"\] > header/);
  assert.match(clientCode, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/);
  assert.match(clientCode, /grid-column:\s*1\s*\/\s*-1\s*!important/);
  assert.match(clientCode, /--dsh-chat-user-width:\s*100%\s*!important/);
  assert.match(clientCode, /--dsh-chat-content-width:\s*100%\s*!important/);
  assert.match(clientCode, /--dsh-composer-side-clearance:\s*10px\s*!important/);
  assert.match(clientCode, /\[data-conversation-scroll\] \[class\*="_scroll"\]:not\(\[data-input-scroll\]\)/);
  assert.match(clientCode, /padding-left:\s*14px\s*!important/);
  assert.match(clientCode, /padding-right:\s*14px\s*!important/);
  assert.match(clientCode, /\[class\*="_markdown"\] ol:not\(:where\(ul, ol\) ol\)/);
  assert.match(clientCode, /padding-left:\s*26px\s*!important/);
  assert.match(clientCode, /\[data-conversation-scroll\]::-webkit-scrollbar/);
  assert.match(clientCode, /data-dsh-au-mobile-settling/);
  assert.match(clientCode, /--dsh-content-font-size:\s*15px\s*!important/);
  assert.match(clientCode, /translate3d\(-104%, 0, 0\)/);
  assert.match(clientCode, /\.dsh-au-mobile-trigger/);
  assert.match(clientCode, /TRIGGER_POSITION_STORAGE_KEY = 'dsh-au-mobile\.trigger-pos-v2'/);
  assert.match(clientCode, /onPointerDown: startTriggerDrag/);
  assert.doesNotMatch(clientCode, /\[\$\{HEADER_ATTR\}="collapsed"\] \.dsh-au-mobile-trigger/);
  assert.doesNotMatch(clientCode, /padding-left:\s*46px/);
  assert.match(clientCode, /\.dsh-au-mobile-backdrop/);
  assert.match(clientCode, /button\[class\*="_toggle"\]/);
  assert.doesNotMatch(clientCode, /if \(isControlledFrame\(\)\) return/);
});

test('inspector launcher button is hidden only on mobile/tablet and keyboard/scroll perf optimizations are active', () => {
  const { clientCode } = loadClientModule();

  // 1. 右下角卡顿检测浮钮仅在 html[data-dsh-au-mobile="true"] 与 html[data-dsh-au-mobile-header] 下隐藏（桌面端不受影响）
  assert.match(clientCode, /html\[\$\{MOBILE_ATTR\}="true"\] \[data-shell-overlay\] button\[aria-haspopup="menu"\]\[class\*="_launcher"\]/);
  assert.match(clientCode, /html\[\$\{MOBILE_ATTR\}="true"\] \[data-slot="shell\.overlay"\] button\[aria-haspopup="menu"\]\[class\*="_launcher"\]/);
  assert.match(clientCode, /html\[\$\{MOBILE_ATTR\}="true"\] button\[aria-haspopup="menu"\]\[aria-label\*="Host CPU"\]/);
  assert.match(clientCode, /html\[\$\{MOBILE_ATTR\}="true"\] button\[aria-haspopup="menu"\]\[aria-label\*="NodeJS"\]/);
  assert.match(clientCode, /html\[\$\{HEADER_ATTR\}\] \[data-shell-overlay\] button\[aria-haspopup="menu"\]\[class\*="_launcher"\]/);
  assert.match(clientCode, /html\[\$\{HEADER_ATTR\}\] \[data-slot="shell\.overlay"\] button\[aria-haspopup="menu"\]\[class\*="_launcher"\]/);
  assert.match(clientCode, /html\[\$\{HEADER_ATTR\}\] button\[aria-haspopup="menu"\]\[aria-label\*="Host CPU"\]/);
  assert.match(clientCode, /html\[\$\{HEADER_ATTR\}\] button\[aria-haspopup="menu"\]\[aria-label\*="NodeJS"\]/);
  assert.match(clientCode, /display:\s*none\s*!important;\s*visibility:\s*hidden\s*!important;\s*pointer-events:\s*none\s*!important;/);

  // 2. MutationObserver 不再泛监听 document.body 的 style/class，且通过 rAF 合并批处理
  assert.match(clientCode, /attributeFilter:\s*\['data-sidebar-drawer',\s*'data-sidebar-collapsed'\]/);
  assert.doesNotMatch(clientCode, /attributeFilter:\s*\['data-sidebar-drawer',\s*'data-sidebar-collapsed',\s*'style',\s*'class'\]/);
  assert.match(clientCode, /const observer = new MutationObserver\(scheduleSync\)/);

  // 3. 顶部栏 header CSS transition 精简为 max-height, opacity, transform
  assert.match(clientCode, /transition:\s*max-height 220ms cubic-bezier\(0\.22, 1, 0\.36, 1\),\s*opacity 180ms ease,\s*transform 220ms cubic-bezier\(0\.22, 1, 0\.36, 1\)\s*!important/);
  assert.doesNotMatch(clientCode, /min-height 220ms/);
  assert.doesNotMatch(clientCode, /padding 220ms/);
  assert.doesNotMatch(clientCode, /border-color 220ms/);

  // 4. 11-shell refreshMobileTopbar 使用宽度缓存与 rAF 节流
  assert.match(clientCode, /if \(width === lastWidth && mobile === lastMobile\) return;/);
});

test('backs down custom mobile drawer when DSH native sidebar drawer is present', () => {
  const { mod, clientCode } = loadClientModule();
  assert.equal(typeof mod.hasNativeSidebarDrawer, 'function');
  assert.equal(mod.hasNativeSidebarDrawer({ querySelector: () => null }), false);
  assert.equal(mod.hasNativeSidebarDrawer({
    querySelector: (sel) => (sel.includes('[data-sidebar-drawer]') ? {} : null),
  }), true);

  // 原生抽屉存在时跳过强行展开与抽屉渲染，并给顶部栏预留宿主左上角按钮间距
  assert.match(clientCode, /if \(controlledFrame \|\| nextNativeDrawer\) return;/);
  assert.match(clientCode, /if \(nativeDrawer\) return null;/);
  assert.match(clientCode, /\[data-sidebar-drawer\] #\$\{TOP_HOST_ID\}/);
  assert.match(clientCode, /html\[\$\{MOBILE_ATTR\}="true"\]\[\$\{DRAWER_ATTR\}\] \[class\*="_frame"\]/);
});

test('large tablets (>1440px) and HarmonyOS/OpenHarmony tablets are recognized as mobile while touch Windows laptops with fine pointer stay desktop', () => {
  const { mod, clientCode } = loadClientModule();

  // iPad Pro 13" 更多空间模式（1600px，伪装 Macintosh + maxTouchPoints > 1）
  assert.equal(mod.isMobileViewport(1600, {
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', maxTouchPoints: 5 },
  }), true);

  // 高分鸿蒙/安卓平板横屏（1520px）
  assert.equal(mod.isMobileViewport(1520, {
    matchMedia: (q) => ({ matches: q.includes('coarse') }),
    navigator: { userAgent: 'Mozilla/5.0 (OpenHarmony; Tablet) AppleWebKit/537.36', maxTouchPoints: 10 },
  }), true);

  // Windows 触屏笔记本（精细鼠标主指针 + 非平板 UA）必须维持桌面模式
  assert.equal(mod.isMobileViewport(1440, {
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', maxTouchPoints: 10 },
  }), false);

  // 平板横屏仅挂载 data-dsh-au-mobile-header 时也必须通过 CSS 隐藏侧边栏远端工作区
  assert.match(clientCode, /html\[\$\{HEADER_ATTR\}\] \[class\*="_groupSection"\]:has\(\[data-row-key\^="workspace:dsh-au-remote-ws:"\]\)/);
  assert.match(clientCode, /html\[\$\{HEADER_ATTR\}\] \[data-dsh-au-device-group-header="1"\]\[data-dsh-au-group-key\^="remote:"\]/);
});

test('native sidebar drawer and collapsible tablet sidebar support swipe-to-open and swipe-to-close gestures', () => {
  const { mod, clientCode } = loadClientModule();

  assert.equal(mod.resolveSwipeDrawerMode({ isMobile: false, customDrawerActive: false, nativeDrawer: false }), 'none');
  assert.equal(mod.resolveSwipeDrawerMode({ isMobile: true, customDrawerActive: true, nativeDrawer: false }), 'custom');
  assert.equal(mod.resolveSwipeDrawerMode({ isMobile: true, customDrawerActive: false, nativeDrawer: true }), 'native-drawer');
  assert.equal(mod.resolveSwipeDrawerMode({ isMobile: true, customDrawerActive: false, nativeDrawer: false }), 'native-collapsible');

  // 原生侧栏状态判定：存在 [data-sidebar-collapsed] 为收起，否则为展开
  assert.equal(mod.isNativeSidebarExpanded({
    querySelector: (sel) => (sel === '[data-sidebar-collapsed]' ? {} : {}),
  }), false);
  assert.equal(mod.isNativeSidebarExpanded({
    querySelector: (sel) => (sel === '[data-sidebar-collapsed]' ? null : {}),
  }), true);

  // 宽度测量：读取真实侧栏宽度，过小或缺失时回退 getDrawerWidth
  assert.equal(mod.getNativeSidebarWidth({
    querySelector: () => ({ getBoundingClientRect: () => ({ width: 280 }) }),
  }, 390), 280);
  assert.equal(mod.getNativeSidebarWidth({ querySelector: () => null }, 320), 262);

  // 原生抽屉跟手位移样式与收起回调均已注入
  assert.match(clientCode, /html\[\$\{DRAGGING_ATTR\}="true"\]:not\(\[data-dsh-au-controlled-frame="true"\]\) \[data-sidebar-drawer\] \[class\*="sidebarCol"\]/);
  assert.match(clientCode, /ensureHostSidebarCollapsed:\s*\(\)\s*=>/);

  // 端到端挂载 MobileDrawerShell，验证新版原生抽屉下右滑拉出、左滑收起与纵向滚动防误触
  const listeners = new Map();
  const docListeners = new Map();
  const rootAttrs = new Map();
  const rootStyles = new Map();
  let collapsed = true;
  let expandCalls = 0;
  let collapseCalls = 0;

  class FakeEl {
    constructor(matches = {}) { this._matches = matches; }
    closest(sel) {
      for (const [k, v] of Object.entries(this._matches)) {
        if (sel.includes(k)) return v;
      }
      return null;
    }
    matches() { return false; }
  }

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevElement = globalThis.Element;
  const prevLocalStorage = globalThis.localStorage;
  const store = new Map([['dsh-au.mobile-enabled', 'true']]);
  const cleanups = [];
  let MobileDrawerShellComp = null;

  try {
    globalThis.Element = FakeEl;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
    };
    globalThis.document = {
      documentElement: {
        setAttribute: (k, v) => rootAttrs.set(k, String(v)),
        removeAttribute: (k) => rootAttrs.delete(k),
        getAttribute: (k) => (rootAttrs.has(k) ? rootAttrs.get(k) : null),
        hasAttribute: (k) => rootAttrs.has(k),
        style: {
          setProperty: (k, v) => rootStyles.set(k, String(v)),
          removeProperty: (k) => rootStyles.delete(k),
        },
      },
      head: { appendChild() {} },
      body: {},
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      querySelector: (sel) => {
        if (sel === '[data-sidebar-collapsed]') return collapsed ? {} : null;
        if (sel.includes('[data-sidebar-drawer]')) return { getBoundingClientRect: () => ({ width: 280 }) };
        return null;
      },
      addEventListener: (type, fn) => { docListeners.set(type, fn); },
      removeEventListener: (type) => { docListeners.delete(type); },
    };
    globalThis.window = {
      name: '',
      innerWidth: 390,
      innerHeight: 844,
      navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile', maxTouchPoints: 5 },
      matchMedia: (q) => ({ matches: q.includes('coarse') || q.includes('none') }),
      document: globalThis.document,
      addEventListener: (type, fn) => { listeners.set(type, fn); },
      removeEventListener: (type) => { listeners.delete(type); },
    };

    const clientCodeRaw = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
    let captured = null;
    new Function('window', clientCodeRaw)({ ...globalThis.window, __ModuleLoader__: { load(def) { captured = def; } } });
    const fakeReact = {
      createElement: (type, props, ...children) => ({ type, props, children }),
      Fragment: Symbol('Fragment'),
      useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
      useEffect: (fn) => { const c = fn(); if (typeof c === 'function') cleanups.push(c); },
      useCallback: (cb) => cb,
      useRef: (val) => ({ current: val }),
    };
    const fakeReactDOM = { createPortal: (node) => node };
    const plugin = captured.factory((id) => (id === 'react' ? fakeReact : fakeReactDOM));

    let injectedProps = null;
    const ctx = {
      effect: () => {},
      layout: {
        toggleSidebar: () => {
          if (collapsed) { collapsed = false; expandCalls += 1; }
          else { collapsed = true; collapseCalls += 1; }
        },
      },
      slots: {
        inject: (_slot, factory) => factory(),
        register: (meta, Comp) => {
          if (meta.id === 'dsh-au-mobile-shell') {
            MobileDrawerShellComp = Comp;
            injectedProps = meta.inject();
          }
          return () => {};
        },
      },
    };
    plugin.apply(ctx);
    assert.ok(MobileDrawerShellComp, 'MobileDrawerShell should be registered');
    // 渲染组件并挂载手势监听（原生抽屉存在时返回 null，但保留侧滑手势）
    const rendered = MobileDrawerShellComp(injectedProps);
    assert.equal(rendered, null);

    const onTouchStart = listeners.get('touchstart');
    const onTouchMove = listeners.get('touchmove');
    const onTouchEnd = listeners.get('touchend');
    assert.equal(typeof onTouchStart, 'function');
    assert.equal(typeof onTouchMove, 'function');
    assert.equal(typeof onTouchEnd, 'function');

    const bodyTarget = new FakeEl({});

    // 1) 收起态从正文右滑超过阈值：拖动中实时更新偏移量，松手后调用宿主展开原生抽屉
    onTouchStart({ touches: [{ clientX: 24, clientY: 240 }], target: bodyTarget });
    onTouchMove({ touches: [{ clientX: 112, clientY: 244 }] });
    assert.equal(rootAttrs.get('data-dsh-au-mobile-dragging'), 'true');
    assert.equal(rootStyles.get('--dsh-au-mobile-drawer-tx'), '-192px');
    onTouchEnd();
    assert.equal(rootAttrs.has('data-dsh-au-mobile-dragging'), false);
    assert.equal(expandCalls, 1);
    assert.equal(collapsed, false);

    // 2) 展开态任意位置左滑超过阈值：拖动中跟手收回，松手后调用宿主收起原生抽屉
    onTouchStart({ touches: [{ clientX: 220, clientY: 240 }], target: bodyTarget });
    onTouchMove({ touches: [{ clientX: 140, clientY: 245 }] });
    assert.equal(rootAttrs.get('data-dsh-au-mobile-dragging'), 'true');
    assert.equal(rootStyles.get('--dsh-au-mobile-drawer-tx'), '-80px');
    onTouchEnd();
    assert.equal(collapseCalls, 1);
    assert.equal(collapsed, true);

    // 3) 纵向滚动后再斜向右滑：垂直方向锁阻止误拉出侧边栏
    onTouchStart({ touches: [{ clientX: 80, clientY: 300 }], target: bodyTarget });
    onTouchMove({ touches: [{ clientX: 82, clientY: 260 }] });
    onTouchMove({ touches: [{ clientX: 180, clientY: 255 }] });
    onTouchEnd();
    assert.equal(expandCalls, 1, 'vertical scroll must lock out accidental horizontal drawer open');
    assert.equal(collapsed, true);

    // 4) 在弹窗或输入框内部右滑（非最左边缘）：不误拉出侧边栏
    const composerTarget = new FakeEl({ '[data-composer-seat]': {} });
    onTouchStart({ touches: [{ clientX: 90, clientY: 700 }], target: composerTarget });
    onTouchMove({ touches: [{ clientX: 210, clientY: 702 }] });
    onTouchEnd();
    assert.equal(expandCalls, 1, 'composer horizontal drag should not open sidebar');
    assert.equal(collapsed, true);
  } finally {
    for (const c of cleanups) { try { c(); } catch {} }
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevElement === undefined) delete globalThis.Element; else globalThis.Element = prevElement;
    if (prevLocalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLocalStorage;
  }
});

test('isHorizontalScrollTarget ignores main conversation vertical scroller even with slight horizontal overflow', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevElement = globalThis.Element;

  class MockEl {
    constructor({ tagName = 'DIV', id = '', attrs = [], scrollWidth = 0, clientWidth = 0, overflowX = 'visible', parentElement = null } = {}) {
      this.tagName = tagName;
      this.id = id;
      this._attrs = attrs;
      this.scrollWidth = scrollWidth;
      this.clientWidth = clientWidth;
      this._overflowX = overflowX;
      this.parentElement = parentElement;
      this.classList = { contains: () => false };
    }
    hasAttribute(name) { return this._attrs.includes(name); }
    matches(sel) {
      return this._attrs.some((a) => sel.includes(a));
    }
  }

  try {
    globalThis.Element = MockEl;
    globalThis.document = { body: {}, documentElement: {} };
    globalThis.window = {
      getComputedStyle: (el) => ({ overflowX: el._overflowX || 'visible' }),
    };
    const { mod } = loadClientModule();
    const convScroller = new MockEl({
      attrs: ['data-conversation-scroll'],
      scrollWidth: 420,
      clientWidth: 390,
      overflowX: 'auto',
      parentElement: globalThis.document.body,
    });
    const msgText = new MockEl({ tagName: 'P', parentElement: convScroller });
    assert.equal(mod.isHorizontalScrollTarget(msgText), false);

    const codeBlock = new MockEl({
      tagName: 'PRE',
      scrollWidth: 600,
      clientWidth: 360,
      overflowX: 'auto',
      parentElement: convScroller,
    });
    assert.equal(mod.isHorizontalScrollTarget(codeBlock), true);
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevElement === undefined) delete globalThis.Element; else globalThis.Element = prevElement;
  }
});

test('native-drawer swipe uses rAF, preventDefault, scoped sidebar variables, and smooth settling transition on release', () => {
  const listeners = new Map();
  const rootAttrs = new Map();
  const sidebarStyles = new Map();
  const maskStyles = new Map();
  const sidebarListeners = new Map();
  const rafQueue = [];
  let rafSeq = 0;
  let collapsed = true;
  let expandCalls = 0;

  class FakeEl {
    closest() { return null; }
    matches() { return false; }
  }

  const sidebarEl = {
    getBoundingClientRect: () => ({ width: 280 }),
    style: {
      setProperty: (k, v) => sidebarStyles.set(k, String(v)),
      removeProperty: (k) => sidebarStyles.delete(k),
    },
    addEventListener: (t, fn) => sidebarListeners.set(t, fn),
    removeEventListener: (t) => sidebarListeners.delete(t),
  };
  const maskEl = {
    style: {
      setProperty: (k, v) => maskStyles.set(k, String(v)),
      removeProperty: (k) => maskStyles.delete(k),
    },
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevElement = globalThis.Element;
  const prevLocalStorage = globalThis.localStorage;
  const store = new Map([['dsh-au.mobile-enabled', 'true']]);
  const cleanups = [];
  let MobileDrawerShellComp = null;

  try {
    globalThis.Element = FakeEl;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
    };
    globalThis.document = {
      documentElement: {
        setAttribute: (k, v) => rootAttrs.set(k, String(v)),
        removeAttribute: (k) => rootAttrs.delete(k),
        getAttribute: (k) => (rootAttrs.has(k) ? rootAttrs.get(k) : null),
        hasAttribute: (k) => rootAttrs.has(k),
        style: { setProperty() {}, removeProperty() {} },
      },
      head: { appendChild() {} },
      body: {},
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      querySelector: (sel) => {
        if (sel === '[data-sidebar-collapsed]') return collapsed ? {} : null;
        if (sel.includes('[data-sidebar-mask]')) return maskEl;
        if (sel.includes('[data-sidebar-drawer]')) return sidebarEl;
        return null;
      },
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.window = {
      name: '',
      innerWidth: 390,
      innerHeight: 844,
      navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile', maxTouchPoints: 5 },
      matchMedia: (q) => ({ matches: q.includes('coarse') || q.includes('none') }),
      document: globalThis.document,
      requestAnimationFrame: (cb) => {
        const id = ++rafSeq;
        rafQueue.push({ id, cb });
        return id;
      },
      cancelAnimationFrame: (id) => {
        const idx = rafQueue.findIndex((item) => item.id === id);
        if (idx >= 0) rafQueue.splice(idx, 1);
      },
      addEventListener: (type, fn) => { listeners.set(type, fn); },
      removeEventListener: (type) => { listeners.delete(type); },
    };

    const clientCodeRaw = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
    let captured = null;
    new Function('window', clientCodeRaw)({ ...globalThis.window, __ModuleLoader__: { load(def) { captured = def; } } });
    const fakeReact = {
      createElement: (type, props, ...children) => ({ type, props, children }),
      Fragment: Symbol('Fragment'),
      useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
      useEffect: (fn) => { const c = fn(); if (typeof c === 'function') cleanups.push(c); },
      useCallback: (cb) => cb,
      useRef: (val) => ({ current: val }),
    };
    const fakeReactDOM = { createPortal: (node) => node };
    const plugin = captured.factory((id) => (id === 'react' ? fakeReact : fakeReactDOM));
    let injectedProps = null;
    plugin.apply({
      effect: () => {},
      layout: {
        toggleSidebar: () => {
          if (collapsed) { collapsed = false; expandCalls += 1; }
          else { collapsed = true; }
        },
      },
      slots: {
        inject: (_slot, factory) => factory(),
        register: (meta, Comp) => {
          if (meta.id === 'dsh-au-mobile-shell') {
            MobileDrawerShellComp = Comp;
            injectedProps = meta.inject();
          }
          return () => {};
        },
      },
    });
    MobileDrawerShellComp(injectedProps);

    const onTouchStart = listeners.get('touchstart');
    const onTouchMove = listeners.get('touchmove');
    const onTouchEnd = listeners.get('touchend');
    const bodyTarget = new FakeEl();
    let prevented = 0;

    onTouchStart({ touches: [{ clientX: 16, clientY: 240 }], target: bodyTarget });
    onTouchMove({
      touches: [{ clientX: 116, clientY: 244 }],
      cancelable: true,
      preventDefault: () => { prevented += 1; },
    });
    assert.equal(prevented, 1, 'active horizontal drag calls preventDefault to block scroll fight');
    assert.equal(rootAttrs.get('data-dsh-au-mobile-dragging'), 'true');
    assert.equal(sidebarStyles.get('--dsh-au-mobile-drawer-tx'), '-180px');
    assert.equal(maskStyles.get('--dsh-au-mobile-backdrop-opacity'), '0.357');

    // 松手立刻同步进入平滑归位态（settling）且零帧停顿推至 0px，滑行期间不触发 React 重排；transitionend 后再提交状态并在下一帧清理
    onTouchEnd();
    assert.equal(rootAttrs.has('data-dsh-au-mobile-dragging'), false);
    assert.equal(rootAttrs.get('data-dsh-au-mobile-settling'), 'true');
    assert.equal(expandCalls, 0, 'host toggleSidebar waits until settle slide finishes so main thread stays silky');
    assert.equal(sidebarStyles.get('--dsh-au-mobile-drawer-tx'), '0px');
    assert.equal(maskStyles.get('--dsh-au-mobile-backdrop-opacity'), '1.000');
    assert.ok(/^\d+ms$/.test(sidebarStyles.get('--dsh-au-mobile-settle-ms')));

    sidebarListeners.get('transitionend')({ target: sidebarEl, propertyName: 'transform' });
    assert.equal(expandCalls, 1);
    assert.equal(rafQueue.length, 1);
    rafQueue.shift().cb();
    assert.equal(rootAttrs.has('data-dsh-au-mobile-settling'), false);
    assert.equal(sidebarStyles.has('--dsh-au-mobile-drawer-tx'), false);
    assert.equal(maskStyles.has('--dsh-au-mobile-backdrop-opacity'), false);
  } finally {
    for (const c of cleanups) { try { c(); } catch {} }
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevElement === undefined) delete globalThis.Element; else globalThis.Element = prevElement;
    if (prevLocalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLocalStorage;
  }
});
