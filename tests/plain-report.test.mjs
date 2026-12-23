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
  const fibers = new Map();
  let activeFiber = { states: [], memos: [], refs: [] };
  let stateCursor = 0;
  let memoCursor = 0;
  let refCursor = 0;
  const Fragment = Symbol('Fragment');

  const h = (type, props, ...children) => ({
    type,
    props: props || {},
    children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
  });

  const getFiber = (path) => {
    let f = fibers.get(path);
    if (!f) {
      f = { states: [], memos: [], refs: [] };
      fibers.set(path, f);
    }
    return f;
  };

  const runComponent = (path, Component, props) => {
    const prevFiber = activeFiber;
    const prevState = stateCursor;
    const prevMemo = memoCursor;
    const prevRef = refCursor;
    activeFiber = getFiber(path);
    stateCursor = 0;
    memoCursor = 0;
    refCursor = 0;
    try {
      return Component(props);
    } finally {
      activeFiber = prevFiber;
      stateCursor = prevState;
      memoCursor = prevMemo;
      refCursor = prevRef;
    }
  };

  const expandNode = (node, path) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      let changed = false;
      const next = node.map((child, idx) => {
        const expanded = expandNode(child, `${path}.${idx}`);
        if (expanded !== child) changed = true;
        return expanded;
      });
      return changed ? next : node;
    }
    if (typeof node.type === 'function') {
      const fnName = node.type.name || 'Fn';
      const keyPart = node.props?.key !== undefined ? node.props.key : '';
      const childPath = `${path}/${fnName}:${keyPart}`;
      const rendered = runComponent(childPath, node.type, node.props);
      return expandNode(rendered, childPath);
    }
    if (Array.isArray(node.children)) {
      let changed = false;
      const seenSlots = new Map();
      const nextChildren = node.children.map((child) => {
        const slotBase = child && typeof child === 'object'
          ? (child.props?.key !== undefined
              ? `k=${child.props.key}`
              : (child.props?.className
                  ? `c=${String(child.props.className).split(' ')[0]}`
                  : `t=${typeof child.type === 'function' ? (child.type.name || 'Fn') : String(child.type)}`))
          : 'prim';
        const seq = seenSlots.get(slotBase) || 0;
        seenSlots.set(slotBase, seq + 1);
        const expanded = expandNode(child, `${path}/${slotBase}#${seq}`);
        if (expanded !== child) changed = true;
        return expanded;
      });
      return changed ? { ...node, children: nextChildren } : node;
    }
    return node;
  };

  const api = {
    Fragment,
    createElement: h,
    useState: (init) => {
      const fiber = activeFiber;
      const idx = stateCursor++;
      if (!(idx in fiber.states)) {
        fiber.states[idx] = typeof init === 'function' ? init() : init;
      }
      const setState = (updater) => {
        fiber.states[idx] = typeof updater === 'function' ? updater(fiber.states[idx]) : updater;
      };
      return [fiber.states[idx], setState];
    },
    useEffect: (fn) => {
      if (typeof fn === 'function') fn();
    },
    useMemo: (fn, deps) => {
      const fiber = activeFiber;
      const idx = memoCursor++;
      const prev = fiber.memos[idx];
      const changed = !prev || !deps || deps.length !== prev.deps.length
        || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      if (changed) {
        fiber.memos[idx] = { value: fn(), deps: deps ? [...deps] : [] };
      }
      return fiber.memos[idx].value;
    },
    useRef: (init) => {
      const fiber = activeFiber;
      const idx = refCursor++;
      if (!(idx in fiber.refs)) fiber.refs[idx] = { current: init };
      return fiber.refs[idx];
    },
    render: (Component, props) => {
      const rootName = Component?.name || 'Root';
      const tree = runComponent(rootName, Component, props);
      return expandNode(tree, rootName);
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
  assert.equal(full.questionCount, 0);
  assert.equal(full.hasAnyQuestions, false);
  assert.equal(full.items.length, 3);
  assert.deepEqual(full.items[0], {
    id: 'item-0',
    label: '已完成',
    summary: '在设置页增加开关并默认关闭',
    details: [
      '依据：保持旧配置零变化，详见 [features](lib/features.js#L24)',
      '影响：`13-settings.js` 与云偏好同步',
    ],
    questions: [],
  });
  assert.deepEqual(full.items[1], {
    id: 'item-1',
    label: '验证',
    summary: '已跑通单元测试',
    details: [],
    questions: [],
  });
  assert.deepEqual(full.items[2], {
    id: 'item-2',
    label: '',
    summary: '查看 https://example.com/docs/guide',
    details: [],
    questions: [],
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

  // 2.5 加粗后紧跟逗号/续句属于同一句，不硬拆成两行并在第二行留逗号；冒号与破折号才拆为 label + summary
  const inlineBold = parsePlainReport([
    '标题：自然续句不误换行',
    '- **展开热区与细节区视觉升级已完成**，核心改动见 [14c-plain-report.js](client/src/14c-plain-report.js)。',
    '- **规则同步** — 全量更新 5 端规则产物',
  ].join('\n'));
  assert.equal(inlineBold.items[0].label, '');
  assert.equal(inlineBold.items[0].summary, '**展开热区与细节区视觉升级已完成**，核心改动见 [14c-plain-report.js](client/src/14c-plain-report.js)。');
  assert.equal(inlineBold.items[1].label, '规则同步');
  assert.equal(inlineBold.items[1].summary, '全量更新 5 端规则产物');

  // 3. 空块与畸形文本回退 valid: false
  for (const bad of ['', '   \n\t\n', '这是普通说明文字，没有条目', '{"a": 1}']) {
    assert.equal(parsePlainReport(bad).valid, false);
  }
});

test('parsePlainReport：支持纯数字 1/2/3 与历史 Q1 兼容、两种细节/问题顺序、自动补号及流式半截容错', () => {
  const { client } = loadPlainReportClient();
  const { parsePlainReport } = client;

  // 1. 先 ? 后 > 与先 > 后 ? 两种顺序 + 纯数字与历史 Q\d+ 规范化 + 省略编号自动递增去重
  const parsed = parsePlainReport([
    '标题：架构方案确认',
    '模式：readonly',
    '- **导出方案**：待定默认格式与表头策略',
    '  ? **1. 导出格式用哪种？**',
    '    - **A（推荐）**：CSV（轻量通用，详见 [policy](lib/plain-report-policy.js#L10)）',
    '    - **B**：Excel（保留列宽与样式）',
    '  ? 是否默认包含表头？',
    '    * **A（推荐）**：包含表头',
    '    * **B**：仅数据行',
    '  > **依据与取舍**：CSV 在大文件场景内存更低',
    '  - 普通细节行：问题块已由 > 结束，本行必须归入 details',
    '- **权限策略**：需确认默认边界（先写细节再写问题）',
    '  > **依据与取舍**：默认收紧匿名访问更安全',
    '  - **3. 是否允许匿名只读访问？**',
    '    - **A**：关闭匿名访问',
    '    - **B（推荐）**：仅本机回环允许',
    '- **历史格式兼容**：仍可识别 Q4 与无标点 5、/ 5：',
    '  ? **Q4. 历史 Q 前缀？**',
    '    - A：兼容',
    '  ? 5、中文顿号题号？',
    '    - A：支持',
    '- **纯细节条目**：没有问题，普通缩进列表照旧归入 details',
    '  - 兼容旧语法细节 1',
    '  * 兼容旧语法细节 2',
  ].join('\n'));

  assert.equal(parsed.valid, true);
  assert.equal(parsed.questionCount, 5);
  assert.equal(parsed.hasAnyQuestions, true);
  assert.equal(parsed.hasAnyDetails, true);

  assert.deepEqual(parsed.items[0].questions, [
    {
      id: 'q-0',
      tag: '1',
      prompt: '**1. 导出格式用哪种？**',
      options: [
        '**A（推荐）**：CSV（轻量通用，详见 [policy](lib/plain-report-policy.js#L10)）',
        '**B**：Excel（保留列宽与样式）',
      ],
    },
    {
      id: 'q-1',
      tag: '2',
      prompt: '是否默认包含表头？',
      options: [
        '**A（推荐）**：包含表头',
        '**B**：仅数据行',
      ],
    },
  ]);
  assert.deepEqual(parsed.items[0].details, [
    '**依据与取舍**：CSV 在大文件场景内存更低',
    '普通细节行：问题块已由 > 结束，本行必须归入 details',
  ]);

  assert.deepEqual(parsed.items[1].questions, [
    {
      id: 'q-2',
      tag: '3',
      prompt: '**3. 是否允许匿名只读访问？**',
      options: [
        '**A**：关闭匿名访问',
        '**B（推荐）**：仅本机回环允许',
      ],
    },
  ]);
  assert.deepEqual(parsed.items[1].details, ['**依据与取舍**：默认收紧匿名访问更安全']);

  assert.deepEqual(parsed.items[2].questions.map((q) => q.tag), ['4', '5']);

  assert.deepEqual(parsed.items[3].questions, []);
  assert.deepEqual(parsed.items[3].details, [
    '兼容旧语法细节 1',
    '兼容旧语法细节 2',
  ]);

  // 2. 流式半截问题行容错（仅写出 ? 或 ? ** 不应闪烁出空问题）
  const halfEmptyQ = parsePlainReport('标题：流式输出\n- **方案**：分析中\n  ? \n  ? **');
  assert.equal(halfEmptyQ.valid, true);
  assert.equal(halfEmptyQ.questionCount, 0);
  assert.equal(halfEmptyQ.hasAnyQuestions, false);

  const halfPrompt = parsePlainReport('标题：流式输出\n- **方案**：分析中\n  - Q1：正在输入问题\n    - **A（推荐）**：');
  assert.equal(halfPrompt.valid, true);
  assert.equal(halfPrompt.questionCount, 1);
  assert.equal(halfPrompt.items[0].questions[0].tag, '1');
  assert.equal(halfPrompt.items[0].questions[0].prompt, 'Q1：正在输入问题');
  assert.deepEqual(halfPrompt.items[0].questions[0].options, ['**A（推荐）**：']);
});

test('FenceLayer：细节区严格渲染在待拍板问题盒正上方、纯数字徽章、推荐高亮与折叠独立性', async () => {
  const copiedTexts = [];
  const harness = createStatefulReactHarness();
  const { client, styles } = loadPlainReportClient({
    plainReportCard: true,
    copiedTexts,
    reactHarness: harness,
  });

  client.ensureStyles();
  const css = styles[0]?.textContent || '';
  assert.match(css, /\.dsh-au-pr-qbox[\s\S]*user-select:\s*text/);
  assert.match(css, /body\[data-ds-dark-theme\]\s*\.dsh-au-pr-qbox/);
  assert.match(css, /\.dsh-au-pr-details\s*\+\s*\.dsh-au-pr-qbox/);
  assert.match(css, /\.dsh-au-pr-q-summary/);
  assert.match(css, /\.dsh-au-pr-q-badge/);
  assert.match(css, /\.dsh-au-pr-opt-code/);

  // 同时覆盖「先 ? 后 >」与「先 > 后 ?」两种输入顺序
  const code = [
    '标题：待拍板与细节共存验证',
    '- **导出格式**：需要确认默认输出（先问题后细节）',
    '  ? **1. 默认导出哪种格式？**',
    '    - **A（推荐）**：CSV（轻量，见 `csv-writer` 与 [策略](lib/plain-report-policy.js#L11)）',
    '    - **B**：JSON',
    '  ? 不带显式题号的第二题？',
    '    - **A**：方案一',
    '  > **依据与取舍**：CSV 体积小且流式友好',
    '- **兼容细节在前**：先写细节再写历史 Q3 问题',
    '  > **影响边界**：只修改导出格式层',
    '  - Q3：是否保留兼容字段？',
    '    - **A（推荐）**：保留',
    '- **仅完成项**：无问题也无细节',
  ].join('\n');

  let tree = harness.render(client.FenceLayer, { lang: 'au-report', code });

  // 顶栏「含 3 项待拍板」徽章
  const headSummaries = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-q-summary');
  assert.equal(headSummaries.length, 1);
  assert.equal(collectText(headSummaries[0]), '含 3 项待拍板');

  // 条目「待拍板 1/2」与「待拍板 3」徽章（无 Q 前缀）
  const itemBadges = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-q-badge');
  assert.deepEqual(itemBadges.map(collectText), ['待拍板 1/2', '待拍板 3']);

  // 第 1、2 条都有 details，整卡有 2 个折叠按钮；第 3 条无 details 不渲染折叠按钮
  const toggleBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-btn');
  assert.equal(toggleBtns.length, 2);
  assert.equal(toggleBtns[0].props['aria-expanded'], false);

  // 未展开细节时，两个常显问题盒已直接渲染，且 details 仍折叠
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);
  const qboxesBefore = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-qbox');
  assert.equal(qboxesBefore.length, 2);
  // 第 1 条第二题未写题号应补出 .dsh-au-pr-q-tag 显示 "2"；历史 Q3 视觉前缀 Q 已剥离
  const qTags = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-q-tag');
  assert.deepEqual(qTags.map(collectText), ['2']);
  assert.doesNotMatch(collectText(qboxesBefore[1]), /\bQ3\b/);
  assert.match(collectText(qboxesBefore[1]), /^3：是否保留兼容字段？/);

  // 推荐选项带 is-recommended 类名，代号胶囊为 1A/1B/2A/3A，且支持行内 code 与文件链接点击
  const recOpts = findNodes(tree, (n) => String(n.props?.className || '').includes('dsh-au-pr-q-option') && String(n.props?.className || '').includes('is-recommended'));
  assert.equal(recOpts.length, 2);
  const codeBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code');
  assert.deepEqual(codeBtns.map(collectText), ['1A', '1B', '2A', '3A']);

  const qFileBtns = findNodes(qboxesBefore[0], (n) => n.props?.className === 'dsh-au-pr-file-link');
  assert.equal(qFileBtns.length, 1);
  qFileBtns[0].props.onClick({ stopPropagation: () => {} });
  await Promise.resolve();
  assert.deepEqual(copiedTexts, ['lib/plain-report-policy.js#L11']);

  // 全部展开细节：验证两项 item 内的渲染顺序均为 [.dsh-au-pr-row.is-clickable, .dsh-au-pr-details, .dsh-au-pr-qbox]
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-all')[0].props.onClick();
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code });
  const itemNodes = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-item');
  assert.equal(itemNodes.length, 3);
  for (const idx of [0, 1]) {
    const childClasses = itemNodes[idx].children.map((c) => c?.props?.className);
    assert.deepEqual(childClasses, ['dsh-au-pr-row is-clickable', 'dsh-au-pr-details', 'dsh-au-pr-qbox']);
  }

  // 收起第 1 条细节：details 仅剩 1 个，两个常显问题盒依然稳稳存在
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-btn')[0].props.onClick();
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 1);
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-qbox').length, 2);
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

test('S2：主控制端与受控远端 iframe 均注册 au-report、au-steps 与 au-options 插槽，受控端支持开关广播与 loadFeatures', async () => {
  const host = loadBuiltPlugin({ windowName: '' });
  assert.equal(typeof host.exported.apply.plainReport?.parsePlainReport, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.parsePlainSteps, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.parsePlainOptions, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.parseQuestionOption, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.parseFileLinkTarget, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.buildSessionFileResourceUrl, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.OptionChoiceGroup, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.FenceLayer, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.StepsFenceLayer, 'function');
  assert.equal(typeof host.exported.apply.plainReport?.OptionsFenceLayer, 'function');
  assert.ok(host.effects.some((e) => e.label === 'dsh-au: plain report styles'));

  const hostReport = host.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-report');
  const hostSteps = host.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-steps');
  const hostOptions = host.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-options');
  assert.equal(hostReport?.meta?.id, 'dsh-au/fence/au-report');
  assert.equal(typeof hostReport?.meta?.inject, 'function');
  assert.equal(hostReport?.component, host.exported.apply.plainReport.FenceLayer);
  assert.equal(hostSteps?.meta?.id, 'dsh-au/fence/au-steps');
  assert.equal(typeof hostSteps?.meta?.inject, 'function');
  assert.equal(hostSteps?.component, host.exported.apply.plainReport.StepsFenceLayer);
  assert.equal(hostOptions?.meta?.id, 'dsh-au/fence/au-options');
  assert.equal(typeof hostOptions?.meta?.inject, 'function');
  assert.equal(hostOptions?.component, host.exported.apply.plainReport.OptionsFenceLayer);

  const controlled = loadBuiltPlugin({
    windowName: 'dsh-au-controlled:example-device',
    getFeaturesResult: { ok: true, features: { plainReportCard: false } },
  });
  assert.ok(controlled.effects.some((e) => e.label === 'dsh-au: controlled style'));
  assert.ok(controlled.effects.some((e) => e.label === 'dsh-au: controlled features'));
  assert.ok(controlled.effects.some((e) => e.label === 'dsh-au: plain report styles'));
  const controlledMainStyle = controlled.styles.find((s) => s.id === 'dsh-au-style')?.textContent || '';
  assert.ok(controlledMainStyle.includes('--au-panel:'), '受控远端 iframe 必须注入包含 --au-* 设计系统变量的 dsh-au-style');
  assert.ok(controlledMainStyle.includes('--au-ui-card-border:'), '受控远端 iframe 必须注入包含 --au-ui-* 造型变量的 dsh-au-style');
  const controlledReport = controlled.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-report');
  const controlledSteps = controlled.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-steps');
  const controlledOptions = controlled.registeredSlots.find((s) => s.meta?.name === 'conversation.chat.markdown.fence' && s.meta?.key === 'au-options');
  assert.equal(controlledReport?.meta?.id, 'dsh-au/fence/au-report');
  assert.equal(typeof controlledReport?.meta?.inject, 'function');
  assert.equal(controlledSteps?.meta?.id, 'dsh-au/fence/au-steps');
  assert.equal(typeof controlledSteps?.meta?.inject, 'function');
  assert.equal(controlledOptions?.meta?.id, 'dsh-au/fence/au-options');
  assert.equal(typeof controlledOptions?.meta?.inject, 'function');

  // 等待 loadFeatures 异步完成（默认 false，回退 children）
  await new Promise((r) => setTimeout(r, 20));
  const nativeEl = { type: 'pre', props: {}, children: ['raw'] };
  const sampleCode = '标题：远端汇报\n- **状态**：已就绪\n  > 细节：来自远端会话';
  const sampleSteps = '标题：预计 2 步 · 进行中\n1. [x] 读取远端状态\n2. [~] 等待执行';
  const sampleOptions = '标题：下一步\n\n3. 下一步怎么走？\n- **A（推荐）**：直接执行\n- **B**：先看示例';
  assert.equal(
    controlled.react.render(controlledReport.component, { lang: 'au-report', code: sampleCode, children: nativeEl }),
    nativeEl,
  );
  assert.equal(
    controlled.react.render(controlledSteps.component, { lang: 'au-steps', code: sampleSteps, children: nativeEl }),
    nativeEl,
  );
  assert.equal(
    controlled.react.render(controlledOptions.component, { lang: 'au-options', code: sampleOptions, children: nativeEl }),
    nativeEl,
  );

  // 外层宿主通过 shortcut-config 广播开启 plainReportCard: true，受控端三个 fence 应立即生效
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
  const optionsTree = controlled.react.render(controlledOptions.component, {
    lang: 'au-options',
    code: sampleOptions,
    children: nativeEl,
  });
  assert.equal(optionsTree.props?.className, 'dsh-au-po-card');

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
  assert.match(text, /```au-options/);
  assert.match(text, /\[~\]/);
  assert.match(text, /\? \*\*1\./);
  assert.match(text, /3\. 下一步怎么走/);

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

test('parseQuestionOption：提取选项字母代号生成 1A/3B，无字母回退纯文本且不误伤英文单词', () => {
  const { client } = loadPlainReportClient();
  const { parseQuestionOption } = client;

  assert.deepEqual(
    (() => {
      const r = parseQuestionOption('**A（推荐）**：CSV（轻量通用）', '1');
      return { letter: r.letter, code: r.code, token: r.token, body: r.body, isRecommended: r.isRecommended, strippedRecommend: r.strippedRecommend };
    })(),
    { letter: 'A', code: '1A', token: '1A', body: 'CSV（轻量通用）', isRecommended: true, strippedRecommend: true },
  );
  assert.deepEqual(
    (() => {
      const r = parseQuestionOption('**B**：JSON 格式', '3');
      return { letter: r.letter, code: r.code, token: r.token, body: r.body, isRecommended: r.isRecommended };
    })(),
    { letter: 'B', code: '3B', token: '3B', body: 'JSON 格式', isRecommended: false },
  );
  assert.equal(parseQuestionOption('A：仅导出选中列', '2').token, '2A');
  assert.equal(parseQuestionOption('b. 保留旧格式', '2').token, '2B');
  assert.equal(parseQuestionOption('A（推荐） 直接开始执行', '3').token, '3A');

  // 无字母选项回退整段纯文本摘要，且普通英文词首（如 API）不误判为选项字母 A
  const plainOpt = parseQuestionOption('**保持现状**（详见 [配置](lib/features.js)）', '1');
  assert.equal(plainOpt.letter, '');
  assert.equal(plainOpt.code, '');
  assert.equal(plainOpt.token, '保持现状（详见 配置）');

  const wordStart = parseQuestionOption('API 接口暂不兼容', '1');
  assert.equal(wordStart.letter, '');
  assert.equal(wordStart.token, 'API 接口暂不兼容');
});

test('点击选项上屏：优先 inputActions.insertText + 智能防重复空格，支持 SessionInput 降级、剪贴板兜底与防划词误触', (t) => {
  let currentDraft = '';
  let setDraftCalls = 0;
  let focusCalls = 0;
  const insertedCalls = [];
  const copiedTexts = [];

  const mockInput = {
    state: { getSnapshot: () => ({ draft: currentDraft }) },
    actions: {
      captureInsertion: () => ({ start: currentDraft.length, end: currentDraft.length, draftRev: 7 }),
      insertText: (payload, span) => {
        insertedCalls.push({ source: 'session-actions', payload, span });
        currentDraft += payload;
        return true;
      },
      setDraft: () => { setDraftCalls += 1; },
    },
    setDraft: () => { setDraftCalls += 1; },
    focus: () => { focusCalls += 1; },
  };

  const host = loadBuiltPlugin({
    windowName: '',
    copiedTexts,
    throwOnUninjectedProp: true,
    services: {
      sessions: {
        scope: (sid) => (sid === 'sess-opt'
          ? { get: (k) => (k === 'conversation' ? { input: { for: () => mockInput } } : null) }
          : null),
      },
    },
  });

  const reportSlot = host.registeredSlots.find((s) => s.meta?.key === 'au-report');
  const injected = reportSlot.meta.inject('sess-opt');
  assert.equal(typeof injected.insertOptionText, 'function');

  const propInputActions = {
    captureInsertion: () => ({ start: currentDraft.length, end: currentDraft.length, draftRev: 9 }),
    insertText: (payload, span) => {
      insertedCalls.push({ source: 'props.inputActions', payload, span });
      currentDraft += payload;
      return true;
    },
    setDraft: () => { setDraftCalls += 1; },
  };

  const harness = createStatefulReactHarness();
  const { client } = loadPlainReportClient({
    plainReportCard: true,
    copiedTexts,
    reactHarness: harness,
  });

  const reportCode = [
    '标题：选项上屏测试',
    '- **导出格式**：选择格式与表头',
    '  ? **1. 格式？**',
    '    - **A（推荐）**：CSV',
    '    - **B**：JSON',
    '  ? **2. 表头？**',
    '    - **A**：包含',
    '    - **B（推荐）**：不包含',
  ].join('\n');

  let tree = harness.render(client.FenceLayer, {
    lang: 'au-report',
    code: reportCode,
    insertOptionText: injected.insertOptionText,
    inputActions: propInputActions,
  });

  const codeBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code');
  assert.deepEqual(codeBtns.map(collectText), ['1A', '1B', '2A', '2B']);

  // 1. 空草稿点击 1A -> 上屏 "1A"，绝不调用 setDraft，右侧显示「已上屏 ✓」
  codeBtns[0].props.onClick({ stopPropagation: () => {} });
  assert.equal(currentDraft, '1A');
  assert.equal(setDraftCalls, 0);
  assert.equal(focusCalls, 1);
  assert.equal(insertedCalls[0].source, 'props.inputActions');
  assert.equal(insertedCalls[0].payload, '1A');

  tree = harness.render(client.FenceLayer, {
    lang: 'au-report',
    code: reportCode,
    insertOptionText: injected.insertOptionText,
    inputActions: propInputActions,
  });
  const feedbacks1 = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-feedback');
  assert.deepEqual(feedbacks1.map(collectText), ['已上屏 ✓']);

  // 2. 草稿已有 "1A"（末尾无空白）-> 点击 2B 智能前补空格上屏 " 2B"
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[3].props.onClick({ stopPropagation: () => {} });
  assert.equal(currentDraft, '1A 2B');
  assert.equal(insertedCalls[1].payload, ' 2B');
  assert.equal(setDraftCalls, 0);

  // 3. 草稿末尾已有空格时，不再重复补空格
  currentDraft = '1A ';
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[1].props.onClick({ stopPropagation: () => {} });
  assert.equal(currentDraft, '1A 1B');
  assert.equal(insertedCalls[2].payload, '1B');

  // 4. 防划词误触：window.getSelection() 返回非空选中文字时不触发上屏
  const prevWindow = globalThis.window;
  t.after(() => {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  });
  globalThis.window = { getSelection: () => ({ toString: () => 'CSV' }) };
  const beforeLen = insertedCalls.length;
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[0].props.onClick({ stopPropagation: () => {} });
  assert.equal(insertedCalls.length, beforeLen);
  assert.equal(currentDraft, '1A 1B');
  globalThis.window = { getSelection: () => ({ toString: () => '' }) };

  // 5. 优先级 2：props.inputActions 不可用时，走 SessionInput 的 paste/insertText + focus
  let pastePayload = '';
  let pasteFocus = 0;
  const pasteHost = loadBuiltPlugin({
    windowName: '',
    throwOnUninjectedProp: true,
    services: {
      sessions: {
        scope: () => ({
          get: (k) => (k === 'conversation'
            ? {
                input: {
                  for: () => ({
                    state: { getSnapshot: () => ({ draft: '1A' }) },
                    paste: (text) => { pastePayload = text; },
                    focus: () => { pasteFocus += 1; },
                  }),
                },
              }
            : null),
        }),
      },
    },
  });
  const pasteInjected = pasteHost.registeredSlots.find((s) => s.meta?.key === 'au-options').meta.inject('sess-paste');
  const pasteRes = pasteInjected.insertOptionText('3A', null);
  assert.equal(pasteRes.ok, true);
  assert.equal(pasteRes.mode, 'pasted');
  assert.equal(pastePayload, ' 3A');
  assert.equal(pasteFocus, 1);

  // 6. 优先级 3：无可用输入接口时降级复制到剪贴板并提示「已复制 1A」
  const fallbackHarness = createStatefulReactHarness();
  const fallbackCopied = [];
  const fallbackClient = loadPlainReportClient({
    plainReportCard: true,
    copiedTexts: fallbackCopied,
    reactHarness: fallbackHarness,
  });
  let fbTree = fallbackHarness.render(fallbackClient.client.FenceLayer, {
    lang: 'au-report',
    code: reportCode,
  });
  findNodes(fbTree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[0].props.onClick({ stopPropagation: () => {} });
  assert.deepEqual(fallbackCopied, ['1A']);
  fbTree = fallbackHarness.render(fallbackClient.client.FenceLayer, {
    lang: 'au-report',
    code: reportCode,
  });
  assert.deepEqual(
    findNodes(fbTree, (n) => n.props?.className === 'dsh-au-pr-opt-feedback').map(collectText),
    ['已复制 1A'],
  );
});

test('parsePlainOptions 与 OptionsFenceLayer：解析下一步卡片、点击 3A 上屏、开关控制与流式半截容错', () => {
  const { client, setPlainReportCard } = loadPlainReportClient({ plainReportCard: false });
  const { parsePlainOptions, OptionsFenceLayer } = client;

  const sample = [
    '标题：下一步',
    '',
    '3. 下一步怎么走？（确认前不会改任何文件）',
    '- **A（推荐）**：开干 / 确认执行 — 按上述步骤直接开始做',
    '- **B**：举例看看效果 — 用 5 句话内演练实际效果（仍只读）',
    '- **C**：先回答前面用户提出的问题后调整再输出',
    '',
    '> 点击选项直接上屏输入框，也可手动补充想法。',
  ].join('\n');

  const parsed = parsePlainOptions(sample);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.title, '下一步');
  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].tag, '3');
  assert.equal(parsed.questions[0].prompt, '3. 下一步怎么走？（确认前不会改任何文件）');
  assert.equal(parsed.questions[0].options.length, 3);
  assert.deepEqual(parsed.hints, ['点击选项直接上屏输入框，也可手动补充想法。']);

  // 流式半截与畸形文本容错
  assert.equal(parsePlainOptions('').valid, false);
  assert.equal(parsePlainOptions('标题：下一步').valid, false);
  assert.equal(parsePlainOptions('标题：下一步\n3. ').valid, false);
  assert.equal(parsePlainOptions('普通纯文本说明').valid, false);
  const streamingHalf = parsePlainOptions('标题：下一步\n\n3. 下一步怎么走？\n- **');
  assert.equal(streamingHalf.valid, true);
  assert.equal(streamingHalf.questions[0].options.length, 0);

  // 开关关闭时透传原生 children
  const harness = createStatefulReactHarness();
  const { client: renderClient, setPlainReportCard: toggleCard } = loadPlainReportClient({
    plainReportCard: false,
    reactHarness: harness,
  });
  const nativeEl = { type: 'pre', props: { className: 'native-options' }, children: ['raw'] };
  assert.equal(harness.render(renderClient.OptionsFenceLayer, { lang: 'au-options', code: sample, children: nativeEl }), nativeEl);

  // 开启开关：渲染 .dsh-au-po-card，点击 3A 上屏 "3A"
  toggleCard(true);
  const inserted = [];
  const tree = harness.render(renderClient.OptionsFenceLayer, {
    lang: 'au-options',
    code: sample,
    children: nativeEl,
    inputActions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText: (payload) => { inserted.push(payload); return true; },
    },
  });
  assert.equal(tree.props?.className, 'dsh-au-po-card');
  const pillBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code');
  assert.deepEqual(pillBtns.map(collectText), ['3A', '3B', '3C']);
  assert.equal(collectText(findNodes(tree, (n) => n.props?.className === 'dsh-au-po-hint')[0]), '点击选项直接上屏输入框，也可手动补充想法。');

  pillBtns[0].props.onClick({ stopPropagation: () => {} });
  assert.deepEqual(inserted, ['3A']);
});

test('1A：整行单击展开/收起、防划词与链接冒泡误触、以及 item.label 与 item.summary 外显文件链接直开', (t) => {
  const openedCalls = [];
  const harness = createStatefulReactHarness();
  const { client, styles } = loadPlainReportClient({
    plainReportCard: true,
    reactHarness: harness,
  });

  client.ensureStyles();
  const css = styles[0]?.textContent || '';
  assert.match(css, /\.dsh-au-pr-row\.is-clickable[\s\S]*cursor:\s*pointer/);
  assert.match(css, /\.dsh-au-pr-row\.is-clickable:hover\s+\.dsh-au-pr-toggle-btn/);
  assert.match(css, /body\[data-ds-dark-theme\]\s*\.dsh-au-pr-row\.is-clickable:hover/);

  const reportCode = [
    '标题：整行点击与主条文件链接测试',
    '- **修改 [policy](<lib/plain-report-policy.js#L18>)**：同时更新了 [client](<client/src/14c-plain-report.js#L42>)',
    '  > **具体改了哪**：主条直接挂了两个链接',
    '- **无细节静态条目**：仅验证不可点击态',
  ].join('\n');

  const openFile = (target) => {
    openedCalls.push(target);
    return true;
  };

  let tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });

  const rows = findNodes(tree, (n) => String(n.props?.className || '').includes('dsh-au-pr-row') && !String(n.props?.className || '').includes('dsh-au-pr-row-head'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].props.className, 'dsh-au-pr-row is-clickable');
  assert.equal(typeof rows[0].props.onClick, 'function');
  assert.equal(rows[1].props.className, 'dsh-au-pr-row is-static');
  assert.equal(rows[1].props.onClick, undefined);

  // item.label 与 item.summary 外显文件链接均可触发 openFile
  const fileBtns = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-file-link');
  assert.equal(fileBtns.length, 2);
  fileBtns[0].props.onClick({ stopPropagation: () => {} });
  fileBtns[1].props.onClick({ stopPropagation: () => {} });
  assert.deepEqual(openedCalls, [
    'lib/plain-report-policy.js#L18',
    'client/src/14c-plain-report.js#L42',
  ]);
  // 点击文件链接后细节区仍未展开
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);

  // 点击内部 a / button / span.dsh-au-pr-file-link 事件命中 isInteractiveLinkEvent 时不触发展开
  const makeTargetEvent = (matchedSelector) => ({
    target: {
      closest: (sel) => (sel.split(',').map((s) => s.trim()).includes(matchedSelector) ? {} : null),
    },
  });
  rows[0].props.onClick(makeTargetEvent('.dsh-au-pr-file-link'));
  rows[0].props.onClick(makeTargetEvent('a'));
  rows[0].props.onClick(makeTargetEvent('button'));
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);

  // 划词选区非空时不触发整行展开
  const prevWindow = globalThis.window;
  t.after(() => {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  });
  globalThis.window = { getSelection: () => ({ toString: () => '选中文字' }) };
  rows[0].props.onClick({ target: { closest: () => null } });
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);
  globalThis.window = { getSelection: () => ({ toString: () => '' }) };

  // 单击整行非链接区域可展开，再次单击收起
  rows[0].props.onClick({ target: { closest: () => null } });
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 1);
  findNodes(tree, (n) => String(n.props?.className || '').includes('dsh-au-pr-row is-clickable'))[0].props.onClick({ target: { closest: () => null } });
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 0);

  // 点击右侧图标按钮调用 stopPropagation，防止冒泡到整行导致双击抵消
  let stopped = false;
  const toggleBtn = findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-toggle-btn')[0];
  toggleBtn.props.onClick({ stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true);
  tree = harness.render(client.FenceLayer, { lang: 'au-report', code: reportCode, openFile });
  assert.equal(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-details').length, 1);
});

test('2A：细节区小标题微胶囊化、语义高亮与二级子列表分行，以及开源提示词更新校验', () => {
  const harness = createStatefulReactHarness();
  const { client, styles } = loadPlainReportClient({
    plainReportCard: true,
    reactHarness: harness,
  });

  client.ensureStyles();
  const css = styles[0]?.textContent || '';
  assert.match(css, /\.dsh-au-pr-detail-tag\.is-neutral/);
  assert.match(css, /\.dsh-au-pr-detail-tag\.is-warn/);
  assert.match(css, /\.dsh-au-pr-detail-tag\.is-danger/);
  assert.match(css, /\.dsh-au-pr-detail-tag\.is-ok/);
  assert.match(css, /\.dsh-au-pr-detail-item\.is-warn/);
  assert.match(css, /\.dsh-au-pr-detail-item\.is-danger/);
  assert.match(css, /\.dsh-au-pr-sublist/);
  assert.match(css, /\.dsh-au-pr-subitem/);
  assert.match(css, /body\[data-ds-dark-theme\]\s*\.dsh-au-pr-detail-tag\.is-warn/);
  assert.match(css, /body\[data-ds-dark-theme\]\s*\.dsh-au-pr-detail-tag\.is-danger/);
  assert.match(css, /body\[data-ds-dark-theme\]\s*\.dsh-au-pr-detail-tag\.is-ok/);

  const code = [
    '标题：细节区微胶囊与二级子列表验证',
    '- **方案对比**：需要权衡两个方向',
    '  > **现状与依据**：当前只支持单层列表',
    '  > **选项利弊**：',
    '  > - 选 A：改动范围小',
    '  >   - 选 B：扩展性更强',
    '  > **实测结果**：单测全量通过',
    '  > **未覆盖盲区**：未覆盖真实浏览器滚动条',
    '  > **风险提醒**：回退需同步重编产物',
    '  > 普通无小标题细节行保持原样平铺',
  ].join('\n');

  // 1. parsePlainReport 保留 > 后的 "- " 前缀
  const parsed = client.parsePlainReport(code);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.items[0].details, [
    '**现状与依据**：当前只支持单层列表',
    '**选项利弊**：',
    '- 选 A：改动范围小',
    '- 选 B：扩展性更强',
    '**实测结果**：单测全量通过',
    '**未覆盖盲区**：未覆盖真实浏览器滚动条',
    '**风险提醒**：回退需同步重编产物',
    '普通无小标题细节行保持原样平铺',
  ]);

  // 2. renderDetailLines 直接渲染检查
  const detailTree = client.renderDetailLines(parsed.items[0].details, {});
  const tags = findNodes(detailTree, (n) => String(n.props?.className || '').includes('dsh-au-pr-detail-tag'));
  assert.deepEqual(
    tags.map((t) => [t.props.className, collectText(t)]),
    [
      ['dsh-au-pr-detail-tag is-neutral', '现状与依据'],
      ['dsh-au-pr-detail-tag is-neutral', '选项利弊'],
      ['dsh-au-pr-detail-tag is-ok', '实测结果'],
      ['dsh-au-pr-detail-tag is-warn', '未覆盖盲区'],
      ['dsh-au-pr-detail-tag is-danger', '风险提醒'],
    ],
  );
  const sublists = findNodes(detailTree, (n) => n.type === 'ul' && n.props?.className === 'dsh-au-pr-sublist');
  assert.equal(sublists.length, 1);
  const subitems = findNodes(sublists[0], (n) => n.type === 'li' && n.props?.className === 'dsh-au-pr-subitem');
  assert.deepEqual(subitems.map(collectText), ['选 A：改动范围小', '选 B：扩展性更强']);

  // 未覆盖盲区与风险提醒的整行 li 带语义高亮 class，普通行无标签且保持原样
  const detailItems = findNodes(detailTree, (n) => n.type === 'li' && String(n.props?.className || '').includes('dsh-au-pr-detail-item'));
  assert.equal(detailItems.length, 6);
  assert.equal(detailItems[1].props.className, 'dsh-au-pr-detail-item');
  assert.ok(findNodes(detailItems[1], (n) => n.props?.className === 'dsh-au-pr-sublist').length === 1);
  assert.equal(detailItems[3].props.className, 'dsh-au-pr-detail-item is-warn');
  assert.equal(detailItems[4].props.className, 'dsh-au-pr-detail-item is-danger');
  assert.equal(detailItems[5].props.className, 'dsh-au-pr-detail-item');
  assert.equal(collectText(detailItems[5]), '普通无小标题细节行保持原样平铺');

  // 3. FenceLayer 展开后同样渲染微胶囊、子列表与高亮
  findNodes(harness.render(client.FenceLayer, { lang: 'au-report', code }), (n) => n.props?.className === 'dsh-au-pr-toggle-all')[0].props.onClick();
  const expandedTree = harness.render(client.FenceLayer, { lang: 'au-report', code });
  assert.equal(findNodes(expandedTree, (n) => String(n.props?.className || '').includes('dsh-au-pr-detail-tag')).length, 5);
  assert.equal(findNodes(expandedTree, (n) => n.props?.className === 'dsh-au-pr-subitem').length, 2);

  // 4. 开源默认提示词包含新规范且保持中性
  assert.match(PLAIN_REPORT_GUIDANCE, /现状与依据/);
  assert.match(PLAIN_REPORT_GUIDANCE, /选项利弊/);
  assert.match(PLAIN_REPORT_GUIDANCE, /默认假设/);
  assert.match(PLAIN_REPORT_GUIDANCE, /具体改了哪/);
  assert.match(PLAIN_REPORT_GUIDANCE, /实测结果/);
  assert.match(PLAIN_REPORT_GUIDANCE, /未覆盖盲区/);
  assert.match(PLAIN_REPORT_GUIDANCE, /风险提醒/);
  assert.match(PLAIN_REPORT_GUIDANCE, /直接外显在主条中/);
  assert.match(PLAIN_REPORT_GUIDANCE, /au-step/);
});

test('au-step：单步播报复用汇报同源微胶囊样式、自动区分完成/微调/中性色与开关控制', () => {
  const { client, react, setPlainReportCard } = loadPlainReportClient({ plainReportCard: true });

  const parsed = client.parsePlainStepNote([
    '第 1 步完成：符合预期，无需调整',
    '第 2 步微调：右侧大框裁切 → 先收窄文字重截，继续推进',
    '第 3 步 | 正在同步规则',
    '第 4 步失败：缺少依赖，改走兜底方案',
  ].join('\n'));
  assert.equal(parsed.valid, true);
  assert.equal(parsed.entries.length, 4);
  assert.deepEqual(parsed.entries.map((e) => [e.tag, e.tone]), [
    ['第 1 步完成', 'ok'],
    ['第 2 步微调', 'warn'],
    ['第 3 步', 'neutral'],
    ['第 4 步失败', 'danger'],
  ]);
  assert.equal(parsed.entries[0].body, '符合预期，无需调整');

  const tree = react.render(client.StepNoteFenceLayer, {
    lang: 'au-step',
    code: '第 1 步完成：符合预期，无需调整\n第 2 步微调：右侧轻微裁切 → 收窄文字后继续',
  });
  const tags = findNodes(tree, (n) => String(n.props?.className || '').includes('dsh-au-pr-detail-tag'));
  assert.equal(tags.length, 2);
  assert.equal(tags[0].props.className, 'dsh-au-pr-detail-tag is-ok');
  assert.equal(tags[1].props.className, 'dsh-au-pr-detail-tag is-warn');

  // 关闭开关回退 children
  setPlainReportCard(false);
  const fallback = react.createElement('pre', null, 'raw-step');
  assert.equal(react.render(client.StepNoteFenceLayer, { lang: 'au-step', code: '第 1 步完成：符合预期', children: fallback }), fallback);
});

test('au-options 下一步卡片：点击同一选项 5 秒内再点直接发送、不重复上屏、点异项或超时重置、空草稿兜底', () => {
  const { client, react } = loadPlainReportClient({ plainReportCard: true });
  let clock = 10000;
  let draft = '';
  const inserted = [];
  let submitCount = 0;

  const insertOptionText = (token) => {
    inserted.push(token);
    draft = draft ? `${draft} ${token}` : token;
    return { ok: true, mode: 'inserted', text: token };
  };
  const submitComposer = () => {
    if (!draft.trim()) return { ok: false, mode: 'empty-draft' };
    submitCount += 1;
    draft = '';
    return { ok: true, mode: 'submitted' };
  };

  const sample = '标题：下一步\n\n3. 接下来怎么走？\n- **A（推荐）**：直接开干\n- **B**：先看示例';
  const renderCard = () => react.render(client.OptionsFenceLayer, {
    lang: 'au-options',
    code: sample,
    insertOptionText,
    submitComposer,
    now: () => clock,
  });

  // 1. 首次点 3A：仅上屏，提示「已上屏 · 再点发送」，不发送
  let tree = renderCard();
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[0].props.onClick();
  tree = renderCard();
  assert.deepEqual(inserted, ['3A']);
  assert.equal(submitCount, 0);
  assert.equal(collectText(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-feedback')[0]), '已上屏 · 再点发送');

  // 2. 3 秒后（≤5s）再次点击同一选项 3A：直接发送，绝不重复上屏第二个 3A
  clock += 3000;
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[0].props.onClick();
  tree = renderCard();
  assert.deepEqual(inserted, ['3A']);
  assert.equal(submitCount, 1);
  assert.equal(collectText(findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-feedback')[0]), '已发送 ✓');

  // 3. 首次点 3A，2 秒内改点 3B：不误发，正常上屏 3B 并切换确认目标为 3B
  clock += 100;
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[0].props.onClick();
  tree = renderCard();
  clock += 1500;
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[1].props.onClick();
  tree = renderCard();
  assert.deepEqual(inserted, ['3A', '3A', '3B']);
  assert.equal(submitCount, 1);

  // 4. 超过 5 秒后再点 3B：窗口过期，不直接发送而是重新上屏
  clock += 6000;
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[1].props.onClick();
  tree = renderCard();
  assert.deepEqual(inserted, ['3A', '3A', '3B', '3B']);
  assert.equal(submitCount, 1);

  // 5. 5 秒内草稿被用户手动清空后再点 3B：不发空消息，自动重新上屏
  draft = '';
  clock += 1000;
  findNodes(tree, (n) => n.props?.className === 'dsh-au-pr-opt-code')[1].props.onClick();
  tree = renderCard();
  assert.deepEqual(inserted, ['3A', '3A', '3B', '3B', '3B']);
  assert.equal(submitCount, 1);
  assert.equal(draft, '3B');
});


