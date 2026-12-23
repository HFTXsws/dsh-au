import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AU_ICON_IDS, build, outFile } from '../scripts/build-client.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RETURN_ANCHOR = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";

function createThemeDomFixture({ hostDark = false, controlled = false, initialStorage = {} } = {}) {
  const styles = new Map();
  const rootAttrs = new Map();
  const bodyAttrs = new Set(hostDark ? ['data-ds-dark-theme'] : []);
  const storageMap = new Map(Object.entries(initialStorage));
  const observers = [];
  const winListeners = new Map();

  const localStorage = {
    getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
    setItem: (key, value) => { storageMap.set(key, String(value)); },
    removeItem: (key) => { storageMap.delete(key); },
  };

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  }

  const doc = {
    getElementById: (id) => styles.get(id) || null,
    createElement: (tag) => ({ tagName: String(tag || 'div').toUpperCase(), id: '', textContent: '' }),
    head: { appendChild: (node) => { if (node?.id) styles.set(node.id, node); return node; } },
    documentElement: {
      setAttribute: (k, v) => rootAttrs.set(k, String(v)),
      getAttribute: (k) => (rootAttrs.has(k) ? rootAttrs.get(k) : null),
      hasAttribute: (k) => rootAttrs.has(k),
      appendChild: (node) => { if (node?.id) styles.set(node.id, node); return node; },
    },
    body: {
      hasAttribute: (k) => bodyAttrs.has(k),
      setAttribute: (k) => { bodyAttrs.add(k); },
      removeAttribute: (k) => { bodyAttrs.delete(k); },
    },
  };

  const parentWin = { postMessage() {} };
  const win = {
    name: controlled ? 'dsh-au-controlled:remote-1' : '',
    innerWidth: 1280,
    innerHeight: 900,
    localStorage,
    MutationObserver: FakeMutationObserver,
    parent: parentWin,
    top: parentWin,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent() {},
    __ModuleLoader__: { load: (def) => { win.__def = def; } },
  };

  const setHostDark = (nextDark) => {
    if (nextDark) bodyAttrs.add('data-ds-dark-theme');
    else bodyAttrs.delete('data-ds-dark-theme');
    for (const obs of observers) {
      if (!obs.disconnected && obs.target === doc.body) obs.cb([]);
    }
  };

  const emitWindowEvent = (type, payload) => {
    for (const fn of [...(winListeners.get(type) || [])]) fn(payload);
  };

  const code = build().replace(
    RETURN_ANCHOR,
    "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers, ensureStyles, ensureAuIconSprite, AuManagedIcon, AU_DESIGN_ICONS_SVG, AuThemeSettingsGroup, useAuTheme };",
  );
  new Function('window', 'document', 'localStorage', 'MutationObserver', code)(win, doc, localStorage, FakeMutationObserver);
  const reactStates = [];
  let cursor = 0;
  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({
      type,
      props: { ...(props || {}) },
      children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
    }),
    useState: (init) => {
      const idx = cursor++;
      if (!(idx in reactStates)) reactStates[idx] = typeof init === 'function' ? init() : init;
      return [reactStates[idx], (v) => { reactStates[idx] = typeof v === 'function' ? v(reactStates[idx]) : v; }];
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
  };
  const mod = win.__def.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`Unexpected require: ${id}`);
  });
  return {
    mod,
    doc,
    win,
    styles,
    rootAttrs,
    storageMap,
    setHostDark,
    emitWindowEvent,
    resetReact() { cursor = 0; reactStates.length = 0; },
  };
}

test('au-tokens.css 已内联进 client/client.js，并完整包含 2 套保留主题的浅色/深色配色与核心语义变量', () => {
  const bundle = readFileSync(outFile, 'utf8');
  assert.match(bundle, /const AU_DESIGN_TOKENS_CSS = /);
  for (const theme of ['journal-light', 'journal-dark', 'dsh-light', 'dsh-dark']) {
    assert.ok(bundle.includes(`html[data-au-theme=\\"${theme}\\"]`), `bundle 必须包含 ${theme} 主题块`);
  }
  for (const token of ['--au-surface-canvas', '--au-text-primary', '--au-border-subtle', '--au-accent', '--au-ok', '--au-warn', '--au-danger', '--au-info']) {
    assert.ok(bundle.includes(token), `bundle 必须包含受管语义变量 ${token}`);
  }
});

test('styles.size 契约不受破坏：受管 tokens 与局部扩展槽合并进 dsh-au-style，不追加第 3 个 style 节点', () => {
  const fx = createThemeDomFixture();
  fx.mod.ensureStyles();
  assert.equal(fx.styles.size, 1, 'ensureStyles 只能创建 1 个 dsh-au-style 节点');
  const sharedCss = fx.styles.get('dsh-au-style')?.textContent || '';
  assert.ok(sharedCss.includes('html[data-au-theme="journal-light"]'), 'dsh-au-style 必须包含受管 au-tokens.css');
  assert.ok(sharedCss.includes('html[data-au-theme="dsh-light"]'), 'dsh-au-style 必须包含 dsh-light 主题块');
  assert.ok(sharedCss.includes('html[data-au-theme="dsh-dark"]'), 'dsh-au-style 必须包含 dsh-dark 主题块');
  assert.ok(sharedCss.includes('html[data-au-theme-family="dsh"]'), 'dsh-au-style 必须包含 dsh 风格契约');
  assert.ok(sharedCss.includes('--dsh-au-log-bg'), 'dsh-au-style 必须包含局部扩展槽变量');
  assert.ok(sharedCss.includes('--dsh-au-sp-bg-1:var(--au-panel)'), 'dsh-au-style 必须将 --dsh-au-sp-* 映射到 --au-*');

  fx.mod.apply.remoteWorkspaces.ensureControlledFrameStyle(fx.doc);
  assert.equal(fx.styles.size, 2, '配合受控帧样式后 styles.size 必须严格为 2');
});

test('双维偏好编码仅保留 dsh / journal 两套风格，兼容 4 组独立预设与 :auto 格式，非法值安全回落 auto', () => {
  const fx = createThemeDomFixture({ hostDark: false });
  const api = fx.mod.apply.auTheme;
  const dispose = api.initAuThemeStore(fx.doc, fx.win);
  try {
    assert.deepEqual(
      api.AU_THEME_FAMILIES.map((f) => f.id),
      ['dsh', 'journal'],
    );
    assert.deepEqual(
      api.AU_THEME_SCHEME_MODES.map((m) => m.id),
      ['auto', 'light', 'dark'],
    );
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'light');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme-mode'), 'auto');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'auto');
    assert.equal(api.auThemeStore.snapshot.isAuto, true);
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
    assert.equal(fx.storageMap.size, 0, '初始化不应主动写入 localStorage');

    // 'dsh:auto' 与 'auto' 等价
    assert.equal(api.normalizeAuThemePreference('dsh:auto'), 'auto');
    assert.equal(api.normalizeAuThemePreference('journal:auto'), 'journal:auto');
    assert.deepEqual(api.resolveAuThemeState('dsh:auto', true), api.resolveAuThemeState('auto', true));

    // 保留的 4 组独立预设字符串
    const presetCases = [
      ['journal-light', 'journal', 'light'],
      ['journal-dark', 'journal', 'dark'],
      ['dsh-light', 'dsh', 'light'],
      ['dsh-dark', 'dsh', 'dark'],
    ];
    for (const [id, family, scheme] of presetCases) {
      api.setAuThemePreference(id, { doc: fx.doc, storage: fx.win.localStorage });
      assert.equal(fx.storageMap.get('dsh-au.theme'), id);
      assert.equal(fx.rootAttrs.get('data-au-theme'), id);
      assert.equal(fx.rootAttrs.get('data-au-theme-family'), family);
      assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), scheme);
      assert.equal(fx.rootAttrs.get('data-au-theme-scheme-mode'), scheme);
      assert.equal(fx.rootAttrs.get('data-au-theme-pref'), id);
      assert.equal(api.auThemeStore.snapshot.isAuto, false);
    }

    assert.equal(api.normalizeAuThemePreference('unknown-theme'), 'auto');
    assert.equal(api.normalizeAuThemePreference('unknown:auto'), 'auto');
    assert.equal(api.normalizeAuThemePreference(null), 'auto');
  } finally {
    dispose();
  }
});

test('旧蓝科技偏好（tech / tech:auto / tech-light / tech-dark）平滑回退到 dsh 且完整保留明暗倾向', () => {
  // 1) localStorage 初始化读取老存档：tech-light（暗色宿主下仍锁定浅色 dsh-light）
  {
    const fx = createThemeDomFixture({ hostDark: true, initialStorage: { 'dsh-au.theme': 'tech-light' } });
    const api = fx.mod.apply.auTheme;
    const dispose = api.initAuThemeStore(fx.doc, fx.win);
    try {
      assert.equal(api.auThemeStore.snapshot.preference, 'dsh-light');
      assert.equal(api.auThemeStore.snapshot.family, 'dsh');
      assert.equal(api.auThemeStore.snapshot.schemeMode, 'light');
      assert.equal(api.auThemeStore.snapshot.scheme, 'light');
      assert.equal(api.auThemeStore.snapshot.theme, 'dsh-light');
      assert.equal(api.auThemeStore.snapshot.isAuto, false);
      assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
      assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
      assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'dsh-light');
    } finally {
      dispose();
    }
  }

  // 2) localStorage 初始化读取老存档：tech-dark（浅色宿主下仍锁定深色 dsh-dark）
  {
    const fx = createThemeDomFixture({ hostDark: false, initialStorage: { 'dsh-au.theme': 'tech-dark' } });
    const api = fx.mod.apply.auTheme;
    const dispose = api.initAuThemeStore(fx.doc, fx.win);
    try {
      assert.equal(api.auThemeStore.snapshot.preference, 'dsh-dark');
      assert.equal(api.auThemeStore.snapshot.family, 'dsh');
      assert.equal(api.auThemeStore.snapshot.schemeMode, 'dark');
      assert.equal(api.auThemeStore.snapshot.scheme, 'dark');
      assert.equal(api.auThemeStore.snapshot.theme, 'dsh-dark');
      assert.equal(api.auThemeStore.snapshot.isAuto, false);
      assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    } finally {
      dispose();
    }
  }

  // 3) localStorage 初始化读取老存档：tech / tech:auto -> 回退为跟随宿主明暗的 dsh（auto）
  for (const legacyAuto of ['tech', 'tech:auto']) {
    const fx = createThemeDomFixture({ hostDark: false, initialStorage: { 'dsh-au.theme': legacyAuto } });
    const api = fx.mod.apply.auTheme;
    const dispose = api.initAuThemeStore(fx.doc, fx.win);
    try {
      assert.equal(api.auThemeStore.snapshot.preference, 'auto');
      assert.equal(api.auThemeStore.snapshot.family, 'dsh');
      assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
      assert.equal(api.auThemeStore.snapshot.theme, 'dsh-light');
      fx.setHostDark(true);
      assert.equal(api.auThemeStore.snapshot.theme, 'dsh-dark');
    } finally {
      dispose();
    }
  }

  // 4) normalize / setAuThemePreference / setAuThemeFamily / storage / postMessage 全路径平滑回退
  const fx = createThemeDomFixture({ hostDark: false });
  const api = fx.mod.apply.auTheme;
  const dispose = api.initAuThemeStore(fx.doc, fx.win);
  try {
    assert.equal(api.normalizeAuThemePreference('tech'), 'auto');
    assert.equal(api.normalizeAuThemePreference('tech:auto'), 'auto');
    assert.equal(api.normalizeAuThemePreference('tech-light'), 'dsh-light');
    assert.equal(api.normalizeAuThemePreference('tech-dark'), 'dsh-dark');

    api.setAuThemePreference('tech-light', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.storageMap.get('dsh-au.theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');

    api.setAuThemePreference('tech-dark', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.storageMap.get('dsh-au.theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');

    // 先处于 journal-dark，调用 setAuThemeFamily('tech') 时回退到 dsh 并保留当前深色模式
    api.setAuThemePreference('journal-dark', { doc: fx.doc, storage: fx.win.localStorage });
    api.setAuThemeFamily('tech', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(api.auThemeStore.snapshot.preference, 'dsh-dark');
    assert.equal(api.auThemeStore.snapshot.theme, 'dsh-dark');

    api.setAuThemePreference('tech', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.storageMap.get('dsh-au.theme'), 'auto');
    assert.equal(api.auThemeStore.snapshot.family, 'dsh');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
    assert.equal(api.auThemeStore.snapshot.theme, 'dsh-light');

    // 跨标签 storage 事件遇到旧值
    fx.emitWindowEvent('storage', { key: 'dsh-au.theme', newValue: 'tech-dark' });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'dsh-dark');
    fx.emitWindowEvent('storage', { key: 'dsh-au.theme', newValue: 'tech-light' });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'dsh-light');
    fx.emitWindowEvent('storage', { key: 'dsh-au.theme', newValue: 'tech' });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'auto');
  } finally {
    dispose();
  }
});

test('2 套风格 × 3 档明暗正交切换：DSH / 手账 + 跟随宿主随宿主明暗实时昼夜切换', () => {
  const fx = createThemeDomFixture({ hostDark: false });
  const api = fx.mod.apply.auTheme;
  const dispose = api.initAuThemeStore(fx.doc, fx.win);
  try {
    // 默认 dsh + auto，浅色宿主 -> dsh-light
    assert.equal(api.auThemeStore.snapshot.theme, 'dsh-light');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
    assert.equal(api.auThemeStore.snapshot.isAuto, true);

    // 只切风格到 journal -> 保留 schemeMode='auto'，编码为 'journal:auto'
    api.setAuThemeFamily('journal', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(api.auThemeStore.snapshot.preference, 'journal:auto');
    assert.equal(api.auThemeStore.snapshot.family, 'journal');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
    assert.equal(api.auThemeStore.snapshot.isAuto, true);
    assert.equal(api.auThemeStore.snapshot.scheme, 'light');
    assert.equal(api.auThemeStore.snapshot.theme, 'journal-light');
    assert.equal(fx.storageMap.get('dsh-au.theme'), 'journal:auto');

    // 宿主切暗色 -> 白天手账浅自动变晚上手账深（journal-dark）！
    fx.setHostDark(true);
    assert.equal(api.auThemeStore.snapshot.theme, 'journal-dark');
    assert.equal(api.auThemeStore.snapshot.scheme, 'dark');
    assert.equal(api.auThemeStore.snapshot.family, 'journal');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
    assert.equal(api.auThemeStore.snapshot.preference, 'journal:auto');
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-dark');

    // 宿主切回浅色 -> 自动回到 journal-light
    fx.setHostDark(false);
    assert.equal(api.auThemeStore.snapshot.theme, 'journal-light');
    assert.equal(api.auThemeStore.snapshot.scheme, 'light');

    // 只切明暗模式为浅色 -> 保留 journal 风格，锁定 journal-light
    api.setAuThemeSchemeMode('light', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(api.auThemeStore.snapshot.preference, 'journal-light');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'light');
    assert.equal(api.auThemeStore.snapshot.isAuto, false);
    assert.equal(api.auThemeStore.snapshot.theme, 'journal-light');

    // 锁定浅色后再切风格到 dsh -> 保留浅色锁定，变为 dsh-light
    api.setAuThemeFamily('dsh', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(api.auThemeStore.snapshot.preference, 'dsh-light');
    assert.equal(api.auThemeStore.snapshot.theme, 'dsh-light');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'light');

    // 切明暗模式回 auto -> 保持 dsh，编码回到 'auto'，因当前宿主暗色 -> dsh-dark
    fx.setHostDark(true);
    api.setAuThemeSchemeMode('auto', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(api.auThemeStore.snapshot.preference, 'auto');
    assert.equal(api.auThemeStore.snapshot.theme, 'dsh-dark');
    assert.equal(api.auThemeStore.snapshot.isAuto, true);
  } finally {
    dispose();
  }
});

test('显式独立主题优先级严格高于宿主 body[data-ds-dark-theme]，且不受宿主明暗切换干扰', () => {
  const fx = createThemeDomFixture({ hostDark: true });
  const api = fx.mod.apply.auTheme;
  const dispose = api.initAuThemeStore(fx.doc, fx.win);
  try {
    // 暗色宿主下锁定浅色独立主题（含 dsh-light 与 journal-light）：必须保持浅色独立主题
    api.setAuThemePreference('dsh-light', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'light');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');

    api.setAuThemePreference('journal-light', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'light');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'journal');

    // 宿主切换为浅色，已锁定的 journal-light 不受影响
    fx.setHostDark(false);
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-light');

    // 浅色宿主下锁定深色独立主题（含 dsh-dark 与 journal-dark）：必须保持深色独立主题
    api.setAuThemePreference('dsh-dark', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');

    api.setAuThemePreference('journal-dark', { doc: fx.doc, storage: fx.win.localStorage });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'journal');

    fx.setHostDark(true);
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-dark');
  } finally {
    dispose();
  }
});

test('auto 模式默认映射 DSH 浅/深色并实时响应宿主 body[data-ds-dark-theme] 变化，支持跨标签 storage 同步', () => {
  const fx = createThemeDomFixture({ hostDark: false });
  const api = fx.mod.apply.auTheme;
  const seen = [];
  const onChange = (next) => seen.push(next.theme);
  api.auThemeStore.listeners.add(onChange);
  const dispose = api.initAuThemeStore(fx.doc, fx.win);
  try {
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
    fx.setHostDark(true);
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'auto');
    fx.setHostDark(false);
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'light');

    // 跨标签页 storage 事件同步支持 journal:auto / dsh:auto、保留预设与旧 tech* 平滑回退
    fx.emitWindowEvent('storage', { key: 'dsh-au.theme', newValue: 'journal:auto' });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'journal:auto');
    assert.equal(api.auThemeStore.snapshot.isAuto, true);
    fx.setHostDark(true);
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-dark');
    fx.emitWindowEvent('storage', { key: 'dsh-au.theme', newValue: 'tech-dark' });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'dsh-dark');
    fx.emitWindowEvent('storage', { key: 'dsh-au.theme', newValue: 'dsh:auto' });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'auto');
    assert.deepEqual(seen.slice(-4), ['journal-light', 'journal-dark', 'dsh-dark', 'dsh-dark']);
  } finally {
    api.auThemeStore.listeners.delete(onChange);
    dispose();
  }
});

test('受控 iframe 收到父窗口推送的主题（含 journal:auto / dsh:auto 与旧 tech* 平滑回退）后立即切换，且绝不污染自身 localStorage', () => {
  const fx = createThemeDomFixture({ hostDark: true, controlled: true });
  const api = fx.mod.apply.auTheme;
  const disposeTheme = api.initAuThemeStore(fx.doc, fx.win);
  const disposeBridge = fx.mod.shortcuts.installControlledFrameShortcutBridge();
  try {
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    fx.emitWindowEvent('message', {
      source: fx.win.parent,
      data: {
        source: 'dsh-au',
        type: 'shortcut-config',
        overrides: {},
        shortcutsEnabled: false,
        auThemePreference: 'journal:auto',
      },
    });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'journal');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'journal:auto');
    assert.equal(fx.storageMap.size, 0, '受控 iframe 不得写自身 localStorage');

    fx.emitWindowEvent('message', {
      source: fx.win.parent,
      data: { source: 'dsh-au', type: api.AU_THEME_MESSAGE, preference: 'tech-light' },
    });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-light');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
    assert.equal(fx.rootAttrs.get('data-au-theme-scheme'), 'light');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'dsh-light');

    fx.emitWindowEvent('message', {
      source: fx.win.parent,
      data: { source: 'dsh-au', type: api.AU_THEME_MESSAGE, preference: 'tech' },
    });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-family'), 'dsh');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'auto');

    fx.emitWindowEvent('message', {
      source: fx.win.parent,
      data: { source: 'dsh-au', type: api.AU_THEME_MESSAGE, preference: 'dsh:auto' },
    });
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme-pref'), 'auto');
    assert.equal(fx.storageMap.size, 0, '受控 iframe 收到回退主题后仍不得写自身 localStorage');
  } finally {
    disposeBridge();
    disposeTheme();
  }
});

test('核心视图不再残存原内联硬编码色值热点，且五大样式模块均具备防宿主暗色穿透与双风格换皮层（已彻底移除蓝科技）', () => {
  const workbenchSrc = readFileSync(join(root, 'client/src/09-workbench-views.js'), 'utf8');
  const cardsSrc = readFileSync(join(root, 'client/src/06-cards.js'), 'utf8');
  const settingsSrc = readFileSync(join(root, 'client/src/13-settings.js'), 'utf8');
  const stylesSrc = readFileSync(join(root, 'client/src/02-styles.js'), 'utf8');
  const handoffSrc = readFileSync(join(root, 'client/src/14b-session-handoff.js'), 'utf8');
  const plainReportSrc = readFileSync(join(root, 'client/src/14c-plain-report.js'), 'utf8');
  const mobileSrc = readFileSync(join(root, 'client/src/15-mobile.js'), 'utf8');

  assert.doesNotMatch(workbenchSrc, /style:\s*\{[^}]*(?:color|background|borderColor|borderTop|borderBottom):\s*'(?:#[0-9a-fA-F]{3,8}|rgba?\(|1px solid #)/);
  assert.doesNotMatch(cardsSrc, /style:\s*\{[^}]*color:\s*'#[0-9a-fA-F]{3,8}'/);
  assert.doesNotMatch(settingsSrc, /style:\s*\{[^}]*color:\s*'#ef4444'/);

  assert.match(stylesSrc, /html\[data-au-theme="dsh-light"\]/);
  assert.match(stylesSrc, /html\[data-au-theme="dsh-dark"\]/);
  assert.match(stylesSrc, /html\[data-au-theme-family="dsh"\]/);
  assert.doesNotMatch(stylesSrc, /tech-light|tech-dark|data-au-theme-family="tech"|data-preview-family="tech"/);
  assert.match(stylesSrc, /html\[data-au-theme\]\s+body\[data-ds-dark-theme\]\s+\.dsh-au-global-toast/);
  assert.match(stylesSrc, /html\[data-au-theme\]\s+body\[data-ds-dark-theme\]\s+\.dsh-au-recent-item/);
  assert.match(handoffSrc, /html\[data-au-theme\]\s+\.dsh-au-handoff-btn/);
  assert.match(plainReportSrc, /html\[data-au-theme\]\s+body\[data-ds-dark-theme\]\s+\.dsh-au-pr-card/);
  assert.match(plainReportSrc, /html\[data-au-theme-family="journal"\]/);
  assert.doesNotMatch(plainReportSrc, /html\[data-au-theme-family="tech"\]/);
  assert.match(plainReportSrc, /html\[data-au-theme-family="dsh"\]/);
  assert.match(mobileSrc, /html\[data-au-theme\]\s+\.dsh-au-mobile-trigger/);
});

test('设置页外观与主题分区渲染 2 张风格大卡片 + 3 档明暗分段条，并实时双维联动', () => {
  const fx = createThemeDomFixture({ hostDark: false });
  const api = fx.mod.apply.auTheme;
  const dispose = api.initAuThemeStore(fx.doc, fx.win);
  try {
    const collect = (node, pred, out = []) => {
      if (Array.isArray(node)) { node.forEach((n) => collect(n, pred, out)); return out; }
      if (!node || typeof node !== 'object') return out;
      if (pred(node)) out.push(node);
      collect(node.children, pred, out);
      return out;
    };
    const renderSettings = () => {
      fx.resetReact();
      return fx.mod.AuThemeSettingsGroup();
    };

    const tree1 = renderSettings();
    const modeBtns = collect(tree1, (n) => n.type === 'button' && n.props?.['data-theme-scheme-mode']);
    assert.deepEqual(
      modeBtns.map((b) => b.props['data-theme-scheme-mode']),
      ['auto', 'light', 'dark'],
    );
    assert.equal(modeBtns[0].props['aria-checked'], true);

    const familyCards = collect(tree1, (n) => n.type === 'button' && n.props?.['data-theme-family']);
    assert.deepEqual(
      familyCards.map((c) => c.props['data-theme-family']),
      ['dsh', 'journal'],
    );
    assert.equal(familyCards[0].props['aria-checked'], true);
    // 校验 2 张卡片底部特质词与浅色色板预览
    const traits = collect(tree1, (n) => n.props?.className === 'dsh-au-theme-card-trait').map((n) => n.children[0]);
    assert.deepEqual(traits, ['原生留白', '纸感胶囊']);
    const lightPreviews = collect(tree1, (n) => n.props?.className === 'dsh-au-theme-card-preview');
    assert.equal(lightPreviews.length, 2);
    assert.equal(lightPreviews[1].props.style.backgroundColor, '#FFF9F0');

    // 在「跟随宿主」模式下点「手账」卡片 -> journal:auto（浅宿主生效 journal-light）
    const journalCard = familyCards.find((c) => c.props['data-theme-family'] === 'journal');
    journalCard.props.onClick();
    assert.equal(api.auThemeStore.snapshot.preference, 'journal:auto');
    assert.equal(api.auThemeStore.snapshot.family, 'journal');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'auto');
    assert.equal(api.auThemeStore.snapshot.theme, 'journal-light');
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-light');

    // 点击明暗分段条「深色」 -> 保持手账风格，切换为 journal-dark
    const tree2 = renderSettings();
    const darkBtn = collect(tree2, (n) => n.type === 'button' && n.props?.['data-theme-scheme-mode'] === 'dark')[0];
    darkBtn.props.onClick();
    assert.equal(api.auThemeStore.snapshot.preference, 'journal-dark');
    assert.equal(api.auThemeStore.snapshot.theme, 'journal-dark');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'dark');
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'journal-dark');

    // 深色生效后，2 张大卡片的迷你预览区实时切换为深色色板
    const tree3 = renderSettings();
    const darkPreviews = collect(tree3, (n) => n.props?.className === 'dsh-au-theme-card-preview');
    assert.equal(darkPreviews.length, 2);
    assert.equal(darkPreviews[0].props.style.backgroundColor, '#151517');
    assert.equal(darkPreviews[1].props.style.backgroundColor, '#1A1614');

    // 在深色锁定态点「DSH 风格」卡片 -> 保留深色模式，变为 dsh-dark
    const dshCard = collect(tree3, (n) => n.type === 'button' && n.props?.['data-theme-family'] === 'dsh')[0];
    dshCard.props.onClick();
    assert.equal(api.auThemeStore.snapshot.preference, 'dsh-dark');
    assert.equal(api.auThemeStore.snapshot.family, 'dsh');
    assert.equal(api.auThemeStore.snapshot.schemeMode, 'dark');
    assert.equal(api.auThemeStore.snapshot.theme, 'dsh-dark');
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
  } finally {
    dispose();
  }
});

test('au-components.css 与全量受管 au-icons-sprite.svg 已内联进 client/client.js 且按序注入样式', () => {
  const bundle = readFileSync(outFile, 'utf8');
  assert.match(bundle, /const AU_DESIGN_COMPONENTS_CSS = /);
  assert.match(bundle, /const AU_DESIGN_ICONS_SVG = /);

  const fx = createThemeDomFixture();
  fx.mod.ensureStyles();
  const sharedCss = fx.styles.get('dsh-au-style')?.textContent || '';
  const tokensIdx = sharedCss.indexOf('html[data-au-theme="journal-light"]');
  const componentsIdx = sharedCss.indexOf('--au-ui-surface-texture:');
  const localIdx = sharedCss.indexOf('#dsh-au-top-host');
  assert.ok(tokensIdx >= 0, 'dsh-au-style 必须包含受管 AU_DESIGN_TOKENS_CSS');
  assert.ok(componentsIdx > tokensIdx, 'AU_DESIGN_COMPONENTS_CSS 必须在 AU_DESIGN_TOKENS_CSS 之后注入');
  assert.ok(localIdx > componentsIdx, 'dsh-au 局部样式必须在 AU_DESIGN_COMPONENTS_CSS 之后注入');

  const sprite = fx.mod.AU_DESIGN_ICONS_SVG;
  assert.ok(sprite.includes('id="dsh-au-icon-sprite"'), '内联 sprite 必须包含 dsh-au-icon-sprite id');
  for (const id of AU_ICON_IDS) {
    assert.ok(sprite.includes(`id="au-icon-${id}"`), `内联 sprite 必须包含受管图标 symbol：au-icon-${id}`);
  }
  const symbolCount = (sprite.match(/<symbol\b[^>]*id="au-icon-/g) || []).length;
  assert.ok(symbolCount >= 160, `内联 sprite 应包含全量受管 L1 图标供私人扩展直用，实际=${symbolCount}`);
  assert.ok(sprite.includes('id="au-icon-settingCloudSync"'), '全量 sprite 应包含扩展常用受管图标 settingCloudSync');
  assert.ok(sprite.includes('id="au-icon-actionUpload"'), '全量 sprite 应包含扩展常用受管图标 actionUpload');
});

test('05-icons.js 与 14-todo.js 消费受管 #au-icon-* 语义 ID，且使用 fill=currentColor 无描边误套', () => {
  const iconsSrc = readFileSync(join(root, 'client/src/05-icons.js'), 'utf8');
  const todoSrc = readFileSync(join(root, 'client/src/14-todo.js'), 'utf8');
  assert.match(iconsSrc, /function AuManagedIcon\(/);
  assert.match(iconsSrc, /#au-icon-\$\{id\}/);
  assert.doesNotMatch(iconsSrc, /stroke:\s*'currentColor'/);
  assert.match(todoSrc, /id:\s*'auTimer'/);
  assert.match(todoSrc, /id:\s*'navChevronRight'/);
  assert.match(todoSrc, /id:\s*'actionPin'/);

  const fx = createThemeDomFixture();
  const rendered = fx.mod.AuManagedIcon({ id: 'settingTheme', size: 16 });
  assert.equal(rendered.type, 'svg');
  assert.equal(rendered.props.viewBox, '0 0 256 256');
  assert.equal(rendered.props.fill, 'currentColor');
  assert.equal(rendered.props.stroke, undefined);
  assert.equal(rendered.children[0]?.type, 'use');
  assert.equal(rendered.children[0]?.props?.href, '#au-icon-settingTheme');
});

test('02-styles.js 与 14c-plain-report.js 深度消费 --au-ui-* 双风格组件契约变量', () => {
  const stylesSrc = readFileSync(join(root, 'client/src/02-styles.js'), 'utf8');
  const plainReportSrc = readFileSync(join(root, 'client/src/14c-plain-report.js'), 'utf8');

  const requiredStyleTokens = [
    '--au-ui-surface-texture',
    '--au-ui-radius-card',
    '--au-ui-radius-btn',
    '--au-ui-divider-style',
    '--au-ui-press-scale',
    '--au-ui-focus-ring',
    '--au-switch-width',
  ];
  for (const token of requiredStyleTokens) {
    assert.ok(stylesSrc.includes(token), `02-styles.js 必须消费 ${token}`);
  }

  const requiredReportTokens = [
    '--au-ui-radius-card',
    '--au-ui-radius-btn',
    '--au-ui-divider-style',
    '--au-ui-press-scale',
    '--au-ui-focus-ring',
  ];
  for (const token of requiredReportTokens) {
    assert.ok(plainReportSrc.includes(token), `14c-plain-report.js 必须消费 ${token}`);
  }
});

test('dsh 风格契约校验：零底纹、dsh 局部扩展槽与克制选中边框均完整生效', () => {
  const fx = createThemeDomFixture({ hostDark: false });
  fx.mod.ensureStyles();
  const sharedCss = fx.styles.get('dsh-au-style')?.textContent || '';
  assert.ok(sharedCss.includes('--au-ui-surface-texture: none;'), 'dsh 风格契约必须声明零底纹 --au-ui-surface-texture: none');
  assert.ok(sharedCss.includes('--dsh-au-log-bg:#F5F6F7;'), '02-styles.js 必须包含 dsh-light 局部日志槽色值');
  assert.ok(sharedCss.includes('--dsh-au-log-bg:#111113;'), '02-styles.js 必须包含 dsh-dark 局部日志槽色值');
  assert.ok(sharedCss.includes('html[data-au-theme-family="dsh"] .dsh-au-switch[aria-checked="true"] .dsh-au-switch-knob'), 'dsh 风格开关开启态圆钮必须使用高对比前景色');
  assert.ok(sharedCss.includes('color-mix(in srgb,var(--au-accent) 42%,var(--au-line-strong))'), 'dsh 风格选中与悬停边框必须柔和克制不过曝');
  assert.ok(
    sharedCss.includes('html[data-au-theme] .dsh-au-settings-page { background-color:transparent; background-image:none; color:var(--au-ink); font-family:var(--au-font-sans); border:none; border-radius:0; padding:2px 0 28px; box-sizing:border-box; }'),
    '全主题设置页默认透明融入原生弹窗底色，消除双色补丁割裂感'
  );
  assert.ok(
    sharedCss.includes('html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-settings-page'),
    '跨明暗反色时设置页必须保留纯色底板防文字撞色'
  );
  assert.ok(
    sharedCss.includes('html[data-au-theme] .dsh-au-switch-knob,\n          html[data-au-theme] .dsh-au-cs-switch::after { transition:none !important; }'),
    'prefers-reduced-motion 下开关圆钮只能取消过渡，严禁清除 translateX 位移'
  );
  assert.ok(
    sharedCss.includes('.dsh-au-sp-btn.is-primary:hover:not(:disabled)') && sharedCss.includes('.dsh-au-recent-note-btn.is-primary:hover:not(:disabled)'),
    '主按钮悬停态必须显式绑定 var(--au-on-accent) 防止 dsh-dark 白底白字'
  );
});

test('受控远端 iframe 调用 apply(ctx) 时同步注入 dsh-au-style（tokens + components），避免卡片变量未定义退化为无样式白框', () => {
  const fx = createThemeDomFixture({ hostDark: true, controlled: true });
  fx.win.setInterval = () => 0;
  fx.win.clearInterval = () => {};
  fx.win.setTimeout = () => 0;
  fx.win.clearTimeout = () => {};
  fx.doc.querySelector = () => null;
  fx.doc.querySelectorAll = () => [];
  const effects = [];
  const disposers = [];
  const ctx = {
    effect: (fn, label) => {
      effects.push({ label, fn });
      const res = fn();
      if (typeof res === 'function') disposers.push(res);
    },
    slots: {
      inject: (_name, factory) => factory(),
      register: () => () => {},
    },
    layout: { selectPanel: () => {}, toggleSidebar: () => {} },
    shortcuts: { register: () => () => {} },
  };
  try {
    fx.mod.apply(ctx);
    assert.ok(effects.some((e) => e.label === 'dsh-au: controlled style'));
    assert.equal(fx.rootAttrs.get('data-au-theme'), 'dsh-dark');
    const sharedCss = fx.styles.get('dsh-au-style')?.textContent || '';
    assert.ok(sharedCss.includes('html[data-au-theme="dsh-dark"]'), '受控远端必须注入 dsh-dark token 块');
    assert.ok(sharedCss.includes('--au-ui-radius-card:'), '受控远端必须注入 --au-ui-* 组件造型契约');
    const reportCss = fx.styles.get('dsh-au-plain-report-style')?.textContent || '';
    assert.ok(reportCss.includes('html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-card'), '受控远端必须同时挂载汇报卡片样式');
  } finally {
    for (const d of disposers) {
      try { d(); } catch {}
    }
  }
});



