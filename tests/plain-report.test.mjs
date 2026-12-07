import './isolate-sync.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_FEATURES, normalizeFeatures } from '../lib/features.js';
import {
  DEFAULT_PLAIN_REPORT_PROFILE,
  getPlainReportClientProfile,
  installPlainReportPolicy,
  loadPlainReportProfile,
  PLAIN_REPORT_GUIDANCE,
} from '../lib/plain-report-policy.js';
import {
  computeLocalOfficialSettingsHash,
  pushLocalOfficialSettingsToRepo,
  syncOfficialDshAuPreferences,
} from '../lib/official-settings-sync.js';
import { build } from '../scripts/build-client.js';

const plainReportSourcePath = fileURLToPath(new URL('../client/src/14c-plain-report.js', import.meta.url));

function createStatefulReactHarness() {
  const states = [];
  const memos = [];
  const refs = [];
  let stateCursor = 0;
  let memoCursor = 0;
  let refCursor = 0;
  const Fragment = Symbol('Fragment');

  const h = (type, props, ...children) => ({
    type,
    props: props || {},
    children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
  });

  const api = {
    Fragment,
    createElement: h,
    useState: (init) => {
      const idx = stateCursor++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? init() : init;
      }
      const setState = (updater) => {
        states[idx] = typeof updater === 'function' ? updater(states[idx]) : updater;
      };
      return [states[idx], setState];
    },
    useEffect: (fn) => {
      if (typeof fn === 'function') fn();
    },
    useMemo: (fn, deps) => {
      const idx = memoCursor++;
      const prev = memos[idx];
      const changed = !prev || !deps || deps.length !== prev.deps.length
        || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      if (changed) {
        memos[idx] = { value: fn(), deps: deps ? [...deps] : [] };
      }
      return memos[idx].value;
    },
    useRef: (init) => {
      const idx = refCursor++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    render: (Component, props) => {
      stateCursor = 0;
      memoCursor = 0;
      refCursor = 0;
      return Component(props);
    },
  };
  return api;
}

function loadPlainReportClient({
  plainReportCard = false,
  copiedTexts = [],
  reactHarness = createStatefulReactHarness(),
} = {}) {
  const source = readFileSync(plainReportSourcePath, 'utf8');
  let featureFlag = plainReportCard;
  const styles = [];
  const fakeDoc = {
    getElementById: (id) => styles.find((s) => s.id === id) || null,
    createElement: () => ({ id: '', textContent: '' }),
    head: { appendChild: (el) => { styles.push(el); } },
  };
  const fakeNav = {
    clipboard: {
      writeText: async (text) => { copiedTexts.push(text); },
    },
  };
  const fn = new Function(
    'React',
    'h',
    'useState',
    'useEffect',
    'useMemo',
    'useRef',
    'useFeatures',
    'fallbackCopyText',
    'document',
    'navigator',
    `${source}\nreturn plainReportClient;`,
  );
  const client = fn(
    reactHarness,
    reactHarness.createElement,
    reactHarness.useState,
    reactHarness.useEffect,
    reactHarness.useMemo,
    reactHarness.useRef,
    () => ({ plainReportCard: featureFlag }),
    (text) => { copiedTexts.push(text); return true; },
    fakeDoc,
    fakeNav,
  );
  return {
    client,
    react: reactHarness,
    styles,
    setPlainReportCard: (next) => { featureFlag = next; },
  };
}

function findNodes(tree, predicate, out = []) {
  if (!tree || typeof tree !== 'object') return out;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, out);
    return out;
  }
  if (predicate(tree)) out.push(tree);
  if (Array.isArray(tree.children)) findNodes(tree.children, predicate, out);
  return out;
}

function collectText(tree) {
  if (tree === null || tree === undefined || typeof tree === 'boolean') return '';
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(collectText).join('');
  return collectText(tree.children || []);
}

test('S1：plainReportCard 默认关闭，仅显式 true 开启并参与云偏好同步与哈希计算', (t) => {
  assert.equal(DEFAULT_FEATURES.plainReportCard, false);
  assert.equal(normalizeFeatures(undefined).plainReportCard, false);
  assert.equal(normalizeFeatures({}).plainReportCard, false);
  assert.equal(normalizeFeatures({ plainReportCard: 'true' }).plainReportCard, false);
  assert.equal(normalizeFeatures({ plainReportCard: 1 }).plainReportCard, false);
  assert.equal(normalizeFeatures({ plainReportCard: true }).plainReportCard, true);

  const root = mkdtempSync(join(tmpdir(), 'dsh-au-pr-sync-'));
  const prevConfig = process.env.DSH_AU_CONFIG_PATH;
  t.after(() => {
    if (prevConfig === undefined) delete process.env.DSH_AU_CONFIG_PATH;
    else process.env.DSH_AU_CONFIG_PATH = prevConfig;
    rmSync(root, { recursive: true, force: true });
  });

  const repoRoot = join(root, 'repo');
  const dshHome = join(root, 'home');
  const syncCloudDir = join(repoRoot, 'dsh-sync', 'cloud');
  mkdirSync(syncCloudDir, { recursive: true });
  mkdirSync(dshHome, { recursive: true });
  writeFileSync(join(syncCloudDir, 'dsh-profiles.json'), JSON.stringify({
    schemaVersion: 2,
    defaultProfile: 'general',
    profiles: [{ id: 'general', label: '通用', file: '' }],
  }));

  const localCfgPath = join(dshHome, 'dsh-au.config.json');
  process.env.DSH_AU_CONFIG_PATH = localCfgPath;

  writeFileSync(localCfgPath, JSON.stringify({ features: { plainReportCard: false } }));
  const hashOff = computeLocalOfficialSettingsHash({ dshHome, repoRoot, selectedItems: [] });
  writeFileSync(localCfgPath, JSON.stringify({ features: { plainReportCard: true } }));
  const hashOn = computeLocalOfficialSettingsHash({ dshHome, repoRoot, selectedItems: [] });
  assert.notEqual(hashOn, hashOff);

  const pushed = pushLocalOfficialSettingsToRepo({
    repoRoot,
    dshHome,
    selectedItems: [],
    selectedPlugins: ['dsh-au'],
  });
  assert.equal(pushed.dshAuPrefsUpdated, true);
  const cloudPrefs = JSON.parse(readFileSync(join(syncCloudDir, 'dsh-au-preferences.json'), 'utf8'));
  assert.equal(cloudPrefs.plainReportCard, true);

  writeFileSync(localCfgPath, JSON.stringify({ features: { plainReportCard: false } }));
  assert.equal(syncOfficialDshAuPreferences({ repoRoot, dshHome }).updated, true);
  const pulled = JSON.parse(readFileSync(localCfgPath, 'utf8'));
  assert.equal(pulled.features.plainReportCard, true);
});

test('S2：parsePlainReport 正常、流式半截、无细节、URL 冒号与畸形降级测试', () => {
  const { client } = loadPlainReportClient();
  const { parsePlainReport } = client;

  // 1. 完整结构 + 中文别名 + 多种细节格式
  const full = parsePlainReport([
    '',
    '标题：已完成设置开关接入',
    '模式：只读',
    '- **已完成**：在设置页增加开关并默认关闭',
    '  > 依据：保持旧配置零变化，详见 [features](lib/features.js#L24)',
    '  - 影响：`13-settings.js` 与云偏好同步',
    '- 验证：已跑通单元测试',
    '- 查看 https://example.com/docs/guide',
    '',
  ].join('\n'));
  assert.equal(full.valid, true);
  assert.equal(full.title, '已完成设置开关接入');
  assert.equal(full.mode, 'readonly');
  assert.equal(full.hasAnyDetails, true);
  assert.equal(full.items.length, 3);
  assert.deepEqual(full.items[0], {
    id: 'item-0',
    label: '已完成',
    summary: '在设置页增加开关并默认关闭',
    details: [
      '依据：保持旧配置零变化，详见 [features](lib/features.js#L24)',
      '影响：`13-settings.js` 与云偏好同步',
    ],
  });
  assert.deepEqual(full.items[1], {
    id: 'item-1',
    label: '验证',
    summary: '已跑通单元测试',
    details: [],
  });
  assert.deepEqual(full.items[2], {
    id: 'item-2',
    label: '',
    summary: '查看 https://example.com/docs/guide',
    details: [],
  });

  // 2. 流式半截输入
  assert.equal(parsePlainReport('标题：流式输出中').valid, false);
  const streamingHalf = parsePlainReport('标题: 正在排查\n- **定位**：检查配置\n  > \n- **下一步**');
  assert.equal(streamingHalf.valid, true);
  assert.equal(streamingHalf.mode, 'done');
  assert.equal(streamingHalf.hasAnyDetails, false);
  assert.equal(streamingHalf.items[0].details.length, 0);
  assert.equal(streamingHalf.items[1].label, '下一步');
  assert.equal(streamingHalf.items[1].summary, '');

  // 3. 空块与畸形文本回退 valid: false
  for (const bad of ['', '   \n\t\n', '这是普通说明文字，没有条目', '{"a": 1}']) {
    assert.equal(parsePlainReport(bad).valid, false);
  }
});

test('S2：FenceLayer 开关控制、两层减负、展开收起与行内富文本链接安全处理', async () => {
  const copiedTexts = [];
  const harness = createStatefulReactHarness();
  const { client, setPlainReportCard } = loadPlainReportClient({
    plainReportCard: false,
    copiedTexts,
    reactHarness: harness,
  });
  const nativeChildren = { type: 'pre', props: { className: 'native-code' }, children: ['native'] };
  const reportCode = [
    '标题：完成功能交付',
    '- **改动**：更新了开关逻辑',
    '  > 依据：查看 [features](<lib/features.js#L20>) 与 [文档](https://example.com/spec)',
    '  > 危险链接 [勿点](javascript:alert(1)) 与 **加粗**、`inlineCode`',
    '- **检查**：单测全部通过',
  ].join('\n');

  // 1. 开关关闭时原样透传 children
  const offTree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, children: nativeChildren });
  assert.equal(offTree, nativeChildren);

  // 2. 开启开关但内容畸形时也回退 children
  setPlainReportCard(true);
  const badTree = harness.render(client.FenceLayer, { lang: 'au-report', code: '纯文本无条目', children: nativeChildren });
  assert.equal(badTree, nativeChildren);

  // 3. 开启开关 + 整卡均无细节：不渲染「全部展开细节」与单条折叠按钮，条目为静态 div
  const noDetailCode = '标题：简单汇报\n- 第一条结论\n- 第二条结论';
  const noDetailTree = harness.render(client.FenceLayer, { lang: 'au-report', code: noDetailCode, children: nativeChildren });
  assert.equal(findNodes(noDetailTree, (n) => n.props?.className === 'dsh-au-pr-toggle-all').length, 0);
  assert.equal(findNodes(noDetailTree, (n) => n.props?.className?.includes('dsh-au-pr-toggle-btn')).length, 0);
  assert.equal(findNodes(noDetailTree, (n) => n.props?.className?.includes('is-static')).length, 2);

  // 4. 开启开关 + 部分条目有细节：加粗标题单独成行、右侧放独立折叠按钮，文字行非 button 保证可划词
  let tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, children: nativeChildren });
  const toggleAllBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-all');
  assert.equal(toggleAllBtns.length, 1);
  assert.equal(collectText(toggleAllBtns[0]), '全部展开细节');
  const rowBtns = findNodes(tree, (n) => n.props?.className?.includes('dsh-au-pr-toggle-btn'));
  assert.equal(rowBtns.length, 1);
  assert.equal(rowBtns[0].props['aria-expanded'], false);
  const rowHeads = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-row-head');
  assert.equal(rowHeads.length, 2);
  assert.equal(rowHeads[0].children[0]?.props?.className, 'dsh-au-pr-label');
  assert.equal(rowHeads[0].children[1]?.props?.className, 'dsh-au-pr-toggle-btn');
  assert.equal(findNodes(tree, (n) => n.type === 'button' && n.props?.className?.includes('dsh-au-pr-row')).length, 0);
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);

  // 点击单条展开
  rowBtns[0].props.onClick();
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, children: nativeChildren });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 1);
  assert.equal(collectText(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-all')[0]), '全部收起');

  // 校验行内链接与危险协议过滤
  const extLinks = findNodes(tree, (n) => n.type === 'a' && n.props?.href === 'https://example.com/spec');
  assert.equal(extLinks.length, 1);
  assert.equal(extLinks[0].props.target, '_blank');
  assert.equal(extLinks[0].props.rel, 'noopener noreferrer');
  assert.equal(findNodes(tree, (n) => n.type === 'a' && String(n.props?.href || '').includes('javascript:')).length, 0);

  // 点击文件链接复制路径
  const fileBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-file-link');
  assert.equal(fileBtns.length, 1);
  fileBtns[0].props.onClick({ stopPropagation: () => {} });
  await Promise.resolve();
  assert.deepEqual(copiedTexts, ['lib/features.js#L20']);

  // 点击全部收起
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-all')[0].props.onClick();
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, children: nativeChildren });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);
});

function loadBuiltPlugin({
  windowName = '',
  getFeaturesResult = { ok: true, features: { plainReportCard: false } },
  services = {},
  copiedTexts = [],
  throwOnUninjectedProp = false,
} = {}) {
  const bundle = build();
  let loadedDef = null;
  const listeners = new Map();
  const store = new Map();
  const styles = [];
  const fakeWindow = {
    name: windowName,
    location: { href: 'http://127.0.0.1:6940/', origin: 'http://127.0.0.1:6940' },
    navigator: {
      userAgent: 'Mozilla/5.0',
      platform: 'Win32',
      clipboard: { writeText: async (text) => { copiedTexts.push(text); } },
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent: () => true,
    fetch: async (url) => {
      const payload = String(url).includes('/dsh-au/api') ? getFeaturesResult : { ok: true };
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify(payload),
        json: async () => payload,
      };
    },
    __ModuleLoader__: { load: (def) => { loadedDef = def; } },
  };
  fakeWindow.top = windowName ? { postMessage: () => {} } : fakeWindow;
  fakeWindow.parent = fakeWindow.top;

  const fakeDocument = {
    documentElement: { setAttribute: () => {}, appendChild: (el) => styles.push(el) },
    head: { appendChild: (el) => styles.push(el) },
    body: { appendChild: () => {} },
    getElementById: (id) => styles.find((s) => s.id === id) || null,
    createElement: () => ({ id: '', textContent: '', style: {}, setAttribute: () => {} }),
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const react = createStatefulReactHarness();
  const fakeRequire = (id) => {
    if (id === 'react') return react;
    if (id === 'react-dom') return { createPortal: (node) => node };
    return {};
  };

  const runner = new Function(
    'window',
    'document',
    'navigator',
    'localStorage',
    'sessionStorage',
    'fetch',
    'location',
    'CustomEvent',
    bundle,
  );
  runner(
    fakeWindow,
    fakeDocument,
    fakeWindow.navigator,
    fakeWindow.localStorage,
    fakeWindow.sessionStorage,
    fakeWindow.fetch,
    fakeWindow.location,
    class CustomEvent { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } },
  );

  const exported = loadedDef.factory(fakeRequire);
  const effects = [];
  const injectedSlots = [];
  const registeredSlots = [];
  const declaredInject = new Set(Array.isArray(exported.inject) ? exported.inject : []);
  const rawCtx = {
    effect: (fn, label) => {
      effects.push({ label, fn });
      try { fn(); } catch {}
    },
    slots: {
      inject: (name, factory) => {
        injectedSlots.push(name);
        return factory();
      },
      register: (meta, component) => {
        registeredSlots.push({ meta, component });
        return () => {};
      },
    },
    layout: { selectPanel: () => {}, toggleSidebar: () => {} },
    shortcuts: { register: () => () => {} },
    get: (name) => (Object.prototype.hasOwnProperty.call(services, name) ? services[name] : null),
  };
  const ctx = throwOnUninjectedProp
    ? new Proxy(rawCtx, {
        get(target, prop) {
          if (typeof prop === 'string' && !Object.prototype.hasOwnProperty.call(target, prop) && !declaredInject.has(prop)) {
            throw new Error(`property ${prop} is accessed without inject`);
          }
          return target[prop];
        },
      })
    : rawCtx;
  exported.apply(ctx);
  return {
    exported,
    effects,
    injectedSlots,
    registeredSlots,
    styles,
    react,
    parentWin: fakeWindow.parent,
    emitMessage: (event) => {
      for (const fn of [...(listeners.get('message') || [])]) fn(event);
    },
  };
}

test('S2：主控制端与受控远端 iframe 均注册 au-report 与 au-steps 插槽，受控端支持开关广播与 loadFeatures', async () => {
  const host = loadBuiltPlugin({ windowName: '' });
  assert.equal(typeof host.exported.apply.plainReport?.parsePlainReport, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.parsePlainSteps, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.parseFileLinkTarget, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.buildSessionFileResourceUrl, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.FenceLayer, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.StepsFenceLayer, 'function');
  assert.ok(host.effects.some((e) => e.label === 'dsh-au: plain report styles'));

  const hostReport = host.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-report');
  const hostSteps = host.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-steps');
  assert.equal(hostReport?.meta?.id, 'dsh-au/fence/au-report');
  assert.equal(typeof hostReport?.meta?.inject, 'function');
  assert.equal(hostReport?.component, host.exported.apply.plainReport.FenceLayer);
  assert.equal(hostSteps?.meta?.id, 'dsh-au/fence/au-steps');
  assert.equal(typeof hostSteps?.meta?.inject, 'function');
  assert.equal(hostSteps?.component, host.exported.apply.plainReport.StepsFenceLayer);

  const controlled = loadBuiltPlugin({
    windowName: 'dsh-au-controlled:example-device',
    getFeaturesResult: { ok: true, features: { plainReportCard: false } },
  });
  assert.ok(controlled.effects.some((e) => e.label === 'dsh-au: controlled features'));
  assert.ok(controlled.effects.some((e) => e.label === 'dsh-au: plain report styles'));
  const controlledReport = controlled.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-report');
  const controlledSteps = controlled.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-steps');
  assert.equal(controlledReport?.meta?.id, 'dsh-au/fence/au-report');
  assert.equal(typeof controlledReport?.meta?.inject, 'function');
  assert.equal(controlledSteps?.meta?.id, 'dsh-au/fence/au-steps');
  assert.equal(typeof controlledSteps?.meta?.inject, 'function');

  // 等待 loadFeatures 异步完成（默认 false，回退 children）
  await new Promise((r) => setTimeout(r, 20));
  const nativeEl = { type: 'pre', props: {}, children: ['raw'] };
  const sampleCode = '标题：远端汇报\n- **状态**：已就绪\n  > 细节：来自远端会话';
  const sampleSteps = '标题：预计 2 步 · 进行中\n1. [x] 读取远端状态\n2. [~] 等待执行';
  assert.equal(
    controlled.react.render(controlledReport.component, { lang: 'au-report', code: sampleCode, children: nativeEl }),
    nativeEl,
  );
  assert.equal(
    controlled.react.render(controlledSteps.component, { lang: 'au-steps', code: sampleSteps, children: nativeEl }),
    nativeEl,
  );

  // 外层宿主通过 shortcut-config 广播开启 plainReportCard: true，受控端两个 fence 应立即生效
  controlled.emitMessage({
    source: controlled.parentWin,
    data: {
      source: 'dsh-au',
      type: 'shortcut-config',
      overrides: {},
      shortcutsEnabled: true,
      plainReportCard: true,
    },
  });
  const cardTree = controlled.react.render(controlledReport.component, {
    lang: 'au-report',
    code: sampleCode,
    children: nativeEl,
  });
  assert.equal(cardTree.props?.className, 'dsh-au-pr-card');
  const stepsTree = controlled.react.render(controlledSteps.component, {
    lang: 'au-steps',
    code: sampleSteps,
    children: nativeEl,
  });
  assert.equal(stepsTree.props?.className, 'dsh-au-ps-block');

  // 受控端若自身 getFeatures 已开启 plainReportCard: true，loadFeatures() 也能独立生效
  const controlledSelfOn = loadBuiltPlugin({
    windowName: 'dsh-au-controlled:example-device-2',
    getFeaturesResult: { ok: true, features: { plainReportCard: true } },
  });
  await new Promise((r) => setTimeout(r, 20));
  const selfOnReport = controlledSelfOn.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-report');
  const selfCardTree = controlledSelfOn.react.render(selfOnReport.component, {
    lang: 'au-report',
    code: sampleCode,
    children: nativeEl,
  });
  assert.equal(selfCardTree.props?.className, 'dsh-au-pr-card');
});

test('卡片与步骤清单样式使用宿主字号变量 --dsh-content-font-size，且步骤清单无外框仅保留左竖线', () => {
  const { client, styles } = loadPlainReportClient();
  client.ensureStyles();
  const css = styles[0]?.textContent || '';
  assert.match(css, /\.dsh-au-pr-card[\s\S]*font-size:\s*var\(--dsh-content-font-size,/);
  assert.match(css, /\.dsh-au-pr-details[\s\S]*font-size:\s*var\(--dsh-content-font-size-secondary,/);
  assert.match(css, /\.dsh-au-ps-block[\s\S]*border-left:\s*2px solid/);
  assert.match(css, /\.dsh-au-ps-block[\s\S]*background:\s*transparent/);
  assert.match(css, /\.dsh-au-ps-block[\s\S]*box-shadow:\s*none/);
  assert.match(css, /\.dsh-au-ps-block[\s\S]*font-size:\s*var\(--dsh-content-font-size,/);
});

test('S5：parsePlainSteps 支持多态状态、行尾自动识别去重、流式半截与无步骤降级', () => {
  const { client } = loadPlainReportClient();
  const { parsePlainSteps } = client;

  const full = parsePlainSteps([
    '标题：预计 5 步 · 进行中',
    '状态：running',
    '1. [x] 读取配置 [settings](client/src/13-settings.js) ✓',
    '2. [~] 正在构建样式',
    '3. [!] 验证脚本异常',
    '4. [ ] 等待最终确认',
    '- [✓] 额外检查已完成',
  ].join('\n'));
  assert.equal(full.valid, true);
  assert.equal(full.title, '预计 5 步 · 进行中');
  assert.equal(full.status, 'running');
  assert.deepEqual(full.steps, [
    { id: 'step-0', index: 1, text: '读取配置 [settings](client/src/13-settings.js)', status: 'done' },
    { id: 'step-1', index: 2, text: '正在构建样式', status: 'running' },
    { id: 'step-2', index: 3, text: '验证脚本异常', status: 'error' },
    { id: 'step-3', index: 4, text: '等待最终确认', status: 'pending' },
    { id: 'step-4', index: 5, text: '额外检查已完成', status: 'done' },
  ]);

  // 无方括号时默认 done，且支持行尾标记自动识别并剥离（避免双勾/双标记）
  const natural = parsePlainSteps([
    'title: 自然语言步骤',
    '1. 读取设置 ✅',
    '2. 正在编译...',
    '3. 检查格式 ✗',
    '4. [S5] 保留非状态方括号标签',
    '5. 普通无标记步骤',
  ].join('\n'));
  assert.equal(natural.valid, true);
  assert.equal(natural.status, 'error');
  assert.deepEqual(natural.steps.map((s) => [s.text, s.status]), [
    ['读取设置', 'done'],
    ['正在编译', 'running'],
    ['检查格式', 'error'],
    ['[S5] 保留非状态方括号标签', 'done'],
    ['普通无标记步骤', 'done'],
  ]);

  // 流式半截输入容错
  assert.equal(parsePlainSteps('标题：流式输出中').valid, false);
  const half = parsePlainSteps('标题：流式输出\n1. [x] 第一步已完成\n2. [');
  assert.equal(half.valid, true);
  assert.equal(half.steps.length, 1);
  assert.equal(half.steps[0].text, '第一步已完成');

  // 无有效步骤行返回 valid: false
  for (const bad of ['', '  \n\t', '标题：空步骤\n状态：done', '这里是一段普通文本，没有步骤']) {
    assert.equal(parsePlainSteps(bad).valid, false);
  }
});

test('S5：StepsFenceLayer 开关控制、标题括号去重、状态色标与行内富文本渲染', () => {
  const harness = createStatefulReactHarness();
  const { client, setPlainReportCard } = loadPlainReportClient({
    plainReportCard: false,
    reactHarness: harness,
  });
  const nativeChildren = { type: 'pre', props: { className: 'native-steps' }, children: ['raw-steps'] };
  const code = [
    '标题：预计 3 步 · 全部完成',
    '1. [x] 更新 **设置面板** 与 [入口](client/src/16-entry.js#L180)',
    '2. [~] 运行 `npm test` 进行中',
    '3. [ ] 准备收尾',
  ].join('\n');

  assert.equal(harness.render(client.StepsFenceLayer, { lang: 'au-steps', code, children: nativeChildren }), nativeChildren);

  setPlainReportCard(true);
  assert.equal(harness.render(client.StepsFenceLayer, { lang: 'au-steps', code: '仅有普通说明', children: nativeChildren }), nativeChildren);

  const tree = harness.render(client.StepsFenceLayer, { lang: 'au-steps', code, children: nativeChildren });
  assert.equal(tree.props?.className, 'dsh-au-ps-block');
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-ps-title').map(collectText)[0], '「预计 3 步 · 全部完成」');
  assert.equal(findNodes(tree, (n) => n.type === 'ol' && n.props?.className === 'dsh-au-ps-list').length, 1);
  assert.equal(findNodes(tree, (n) => n.type === 'li' && n.props?.className === 'dsh-au-ps-item').length, 3);
  assert.deepEqual(
    findNodes(tree, (n) => String(n.props?.className || '').includes('dsh-au-ps-status')).map((n) => [n.props.className, collectText(n)]),
    [
      ['dsh-au-ps-status is-done', '✓'],
      ['dsh-au-ps-status is-running', '…'],
      ['dsh-au-ps-status is-pending', '○'],
    ],
  );

  // 标题自带「...」时不重复套括号
  const wrappedTitleTree = harness.render(client.StepsFenceLayer, {
    lang: 'au-steps',
    code: '标题：「已有括号」\n1. 完成一步',
    children: nativeChildren,
  });
  assert.equal(findNodes(wrappedTitleTree, (n) => n.props?.className === 'dsh-au-ps-title').map(collectText)[0], '「已有括号」');
});

test('S5：parseFileLinkTarget 与 buildSessionFileResourceUrl 正确处理行号锚点、Windows 盘符与 cwd 内外路径', () => {
  const { client } = loadPlainReportClient();
  const { parseFileLinkTarget, buildSessionFileResourceUrl } = client;

  assert.deepEqual(parseFileLinkTarget('<docs/my file.md#L24>'), { filePath: 'docs/my file.md', line: 24 });
  assert.deepEqual(parseFileLinkTarget('client/src/14c-plain-report.js#L24-L30'), { filePath: 'client/src/14c-plain-report.js', line: 24 });
  assert.deepEqual(parseFileLinkTarget('client/src/16-entry.js:42'), { filePath: 'client/src/16-entry.js', line: 42 });
  assert.deepEqual(parseFileLinkTarget('D:\\demo\\foo.js:18-25'), { filePath: 'D:\\demo\\foo.js', line: 18 });
  // Windows 盘符冒号不能被误认为行号分隔符
  assert.deepEqual(parseFileLinkTarget('D:\\demo\\foo.js'), { filePath: 'D:\\demo\\foo.js', line: undefined });
  assert.deepEqual(parseFileLinkTarget('/tmp/demo/bar.ts:9'), { filePath: '/tmp/demo/bar.ts', line: 9 });

  // 相对路径、cwd 内绝对路径、cwd 外绝对路径、Windows 反斜杠与特殊字符编码
  assert.equal(
    buildSessionFileResourceUrl('sess-1', 'D:\\demo\\workspace', './client/src/14c-plain-report.js'),
    'dsh-resource://file/session/sess-1/client/src/14c-plain-report.js',
  );
  assert.equal(
    buildSessionFileResourceUrl('sess-1', 'D:\\demo\\workspace', 'D:\\demo\\workspace\\docs\\a b.md'),
    'dsh-resource://file/session/sess-1/docs/a%20b.md',
  );
  assert.equal(
    buildSessionFileResourceUrl('sess-1', 'D:\\demo\\workspace', 'D:\\other\\foo.js'),
    'dsh-resource://file/session/sess-1/D:/other/foo.js',
  );
  assert.equal(
    buildSessionFileResourceUrl('sess:alpha', '/demo/workspace', '/demo/workspace/src/app.ts'),
    'dsh-resource://file/session/sess:alpha/src/app.ts',
  );
  assert.equal(
    buildSessionFileResourceUrl('sess-1', '/demo/workspace', '/etc/hosts'),
    'dsh-resource://file/session/sess-1//etc/hosts',
  );
});

test('S5：点击文件链接优先调用注入的 openFile → sidebarRight.openResource，不可用时才降级复制路径', async () => {
  const openedCalls = [];
  const copiedTexts = [];
  const host = loadBuiltPlugin({
    windowName: '',
    copiedTexts,
    throwOnUninjectedProp: true,
    services: {
      sidebarRight: {
        openResource: (url, opts) => {
          openedCalls.push({ url, opts });
        },
      },
      sessions: {
        binding: (sid) => (sid === 'sess-live'
          ? { session: { projections: { faceOf: (k) => (k === 'workingDirectory' ? { getSnapshot: () => 'D:\\demo\\workspace' } : null) } } }
          : null),
        list: {
          getSnapshot: () => ({
            byId: {
              'sess-fallback': { id: 'sess-fallback', cwd: '/demo/posix-ws' },
            },
          }),
        },
      },
    },
  });

  const reportSlot = host.registeredSlots.find((s) => s.meta?.key === 'au-report');
  const stepsSlot = host.registeredSlots.find((s) => s.meta?.key === 'au-steps');
  const injectedForLive = reportSlot.meta.inject('sess-live');
  const injectedForFallback = stepsSlot.meta.inject('sess-fallback');

  // 使用组件层渲染测试：开启 plainReportCard 后传入注入的 openFile
  const harness = createStatefulReactHarness();
  const { client } = loadPlainReportClient({
    plainReportCard: true,
    copiedTexts,
    reactHarness: harness,
  });

  const reportCode = [
    '标题：侧栏打开文件测试',
    '- **改动**：查看 [报告实现](<D:\\demo\\workspace\\client\\src\\14c-plain-report.js#L24-L30>) 与 [外置文件](D:\\other\\foo.js)',
  ].join('\n');
  let reportTree = harness.render(client.FenceLayer, {
    lang: 'au-report',
    code: reportCode,
    openFile: injectedForLive.openFile,
  });
  const reportFileBtns = findNodes(reportTree, (n) => n.props?.className === 'dsh-au-pr-file-link');
  assert.equal(reportFileBtns.length, 2);
  assert.equal(reportFileBtns[0].props.title, '在侧边栏打开：D:\\demo\\workspace\\client\\src\\14c-plain-report.js#L24-L30');

  reportFileBtns[0].props.onClick({ stopPropagation: () => {} });
  reportFileBtns[1].props.onClick({ stopPropagation: () => {} });
  await Promise.resolve();

  assert.deepEqual(openedCalls, [
    {
      url: 'dsh-resource://file/session/sess-live/client/src/14c-plain-report.js',
      opts: { params: { line: 24 } },
    },
    {
      url: 'dsh-resource://file/session/sess-live/D:/other/foo.js',
      opts: undefined,
    },
  ]);
  assert.deepEqual(copiedTexts, []);
  reportTree = harness.render(client.FenceLayer, {
    lang: 'au-report',
    code: reportCode,
    openFile: injectedForLive.openFile,
  });
  assert.equal(findNodes(reportTree, (n) => n.props?.className === 'dsh-au-pr-toast').length, 0);

  // au-steps 中点击带 :line 的相对路径
  const stepsCode = '标题：测试步骤\n1. [x] 核对 [入口文件](client/src/16-entry.js:88)';
  const stepsTree = harness.render(client.StepsFenceLayer, {
    lang: 'au-steps',
    code: stepsCode,
    openFile: injectedForFallback.openFile,
  });
  const stepBtns = findNodes(stepsTree, (n) => n.props?.className === 'dsh-au-pr-file-link');
  assert.equal(stepBtns.length, 1);
  stepBtns[0].props.onClick({ stopPropagation: () => {} });
  assert.deepEqual(openedCalls[2], {
    url: 'dsh-resource://file/session/sess-fallback/client/src/16-entry.js',
    opts: { params: { line: 88 } },
  });
  assert.deepEqual(copiedTexts, []);

  // 当宿主无 sidebarRight 服务时，优雅降级为复制路径并提示
  const noSidebarCopied = [];
  const noSidebarHost = loadBuiltPlugin({
    windowName: '',
    copiedTexts: noSidebarCopied,
    throwOnUninjectedProp: true,
    services: {},
  });
  const noSidebarSlot = noSidebarHost.registeredSlots.find((s) => s.meta?.key === 'au-steps');
  const noSidebarInjected = noSidebarSlot.meta.inject('sess-none');
  const fallbackHarness = createStatefulReactHarness();
  const fallbackLoaded = loadPlainReportClient({
    plainReportCard: true,
    copiedTexts: noSidebarCopied,
    reactHarness: fallbackHarness,
  });
  let fallbackTree = fallbackHarness.render(fallbackLoaded.client.StepsFenceLayer, {
    lang: 'au-steps',
    code: '标题：降级测试\n1. [x] 点击 [目标](client/src/13-settings.js#L12)',
    openFile: noSidebarInjected.openFile,
  });
  findNodes(fallbackTree, (n) => n.props?.className === 'dsh-au-pr-file-link')[0].props.onClick({ stopPropagation: () => {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(noSidebarCopied, ['client/src/13-settings.js#L12']);
  fallbackTree = fallbackHarness.render(fallbackLoaded.client.StepsFenceLayer, {
    lang: 'au-steps',
    code: '标题：降级测试\n1. [x] 点击 [目标](client/src/13-settings.js#L12)',
    openFile: noSidebarInjected.openFile,
  });
  assert.equal(
    collectText(findNodes(fallbackTree, (n) => n.props?.className === 'dsh-au-ps-toast')[0]),
    '已复制路径：client/src/13-settings.js#L12',
  );
});

test('installPlainReportPolicy 仅在 plainReportCard 开启时动态注入卡片协议，关闭与缺服务时无副作用', () => {
  let enabled = false;
  let registered = null;
  let disposed = false;
  const hostCtx = {
    systemPrompt: {
      context(def) {
        registered = def;
        return () => { disposed = true; };
      },
    },
    effect(fn) { return fn(); },
  };
  const fakeCtx = {
    inject(deps, cb) {
      assert.deepEqual(deps, ['systemPrompt']);
      cb(hostCtx);
    },
  };

  installPlainReportPolicy(fakeCtx, () => ({ features: { plainReportCard: enabled } }));
  assert.ok(registered);
  assert.equal(registered.name, 'dsh-au:plain-report-card');
  assert.equal(registered.text(), '');

  enabled = true;
  const text = registered.text();
  assert.equal(text, PLAIN_REPORT_GUIDANCE);
  assert.match(text, /```au-steps/);
  assert.match(text, /```au-report/);

  enabled = false;
  assert.equal(registered.text(), '');
  assert.equal(disposed, false);

  // 宿主未提供 systemPrompt.context 时静默降级不抛错
  assert.doesNotThrow(() => {
    installPlainReportPolicy({ inject: (_deps, cb) => cb({}) }, () => ({ features: { plainReportCard: true } }));
  });
});

test('plain-report 声明式配置：出厂默认中性零个人口癖，支持同步仓 base/overlay 分层覆写标题与提示词', (t) => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'dsh-au-plain-report-profile-'));
  t.after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  // 1. 默认中性开源输出，不含个人口癖
  assert.equal(DEFAULT_PLAIN_REPORT_PROFILE.doneTitle, '任务完成汇报');
  assert.equal(DEFAULT_PLAIN_REPORT_PROFILE.readonlyTitle, '只读结论');
  assert.doesNotMatch(PLAIN_REPORT_GUIDANCE, /小白都能听懂|说人话/);

  const clientCode = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  assert.doesNotMatch(clientCode, /小白都能听懂|说人话汇报/);

  // 2. base + overlay 叠加覆写标题与提示词
  const baseRepo = join(tempRoot, 'base-sync');
  const overlayRepo = join(tempRoot, 'overlay-sync');
  mkdirSync(join(baseRepo, 'dsh-sync'), { recursive: true });
  mkdirSync(join(overlayRepo, 'dsh-sync'), { recursive: true });

  writeFileSync(
    join(baseRepo, 'dsh-sync', 'plain-report.json'),
    JSON.stringify({ doneTitle: '团队完成汇报', readonlyTitle: '团队只读结论' }),
    'utf8',
  );
  const baseProfile = loadPlainReportProfile({ syncRepoRoot: baseRepo, overlayRepoRoot: '' });
  assert.equal(baseProfile.doneTitle, '团队完成汇报');
  assert.equal(baseProfile.readonlyTitle, '团队只读结论');
  assert.match(baseProfile.guidance, /团队完成汇报/);

  writeFileSync(
    join(overlayRepo, 'dsh-sync', 'plain-report.json'),
    JSON.stringify({
      doneTitle: '自定义完成标题',
      guidance: ['第一行自定义提示', '第二行自定义提示'],
    }),
    'utf8',
  );
  const merged = loadPlainReportProfile({ syncRepoRoot: baseRepo, overlayRepoRoot: overlayRepo });
  assert.equal(merged.doneTitle, '自定义完成标题');
  assert.equal(merged.readonlyTitle, '团队只读结论');
  assert.equal(merged.guidance, '第一行自定义提示\n第二行自定义提示');

  const clientView = getPlainReportClientProfile({ syncRepoRoot: baseRepo, overlayRepoRoot: overlayRepo });
  assert.deepEqual(clientView, { doneTitle: '自定义完成标题', readonlyTitle: '团队只读结论' });
  assert.equal('guidance' in clientView, false);

  // 3. installPlainReportPolicy 动态读取声明式提示词
  let registered = null;
  installPlainReportPolicy(
    {
      inject: (_deps, cb) => cb({
        systemPrompt: { context: (def) => { registered = def; return () => {}; } },
        effect: (fn) => fn(),
      }),
    },
    () => ({ features: { plainReportCard: true } }),
    { syncRepoRoot: baseRepo, overlayRepoRoot: overlayRepo },
  );
  assert.equal(registered.text(), '第一行自定义提示\n第二行自定义提示');

  // 4. 本机设置页直改的标题优先于同步层，未覆写的字段与提示词仍取同步层
  const localWins = loadPlainReportProfile({
    syncRepoRoot: baseRepo,
    overlayRepoRoot: overlayRepo,
    localProfile: { doneTitle: '本机完成标题' },
  });
  assert.equal(localWins.doneTitle, '本机完成标题');
  assert.equal(localWins.readonlyTitle, '团队只读结论');
  assert.equal(localWins.guidance, '第一行自定义提示\n第二行自定义提示');
});

