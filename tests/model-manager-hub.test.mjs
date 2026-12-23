import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from '../scripts/build-client.js';
import {
  inspectPrivateExtensions,
  listPrivateExtensionsForClient,
  normalizeProviderMeta,
  normalizeWorkbenchGroup,
} from '../lib/private-extensions.js';

const RETURN_ANCHOR = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";

function loadModelManagerUi() {
  const code = build().replace(
    RETURN_ANCHOR,
    "    return { name: 'dsh-au', ModelManagerProviderBar, ModelManagerCenter, ModelManagerInspector, MODEL_MANAGER_STATUS_META };",
  );
  const win = {
    name: '',
    addEventListener() {},
    removeEventListener() {},
    __ModuleLoader__: { load: (def) => { win.__def = def; } },
  };
  const doc = {
    getElementById: () => null,
    createElement: () => ({ id: '', textContent: '' }),
    head: { appendChild() {} },
    documentElement: { setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, appendChild() {} },
    body: { hasAttribute: () => false },
  };
  const states = [];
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
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      return [states[idx], (v) => { states[idx] = typeof v === 'function' ? v(states[idx]) : v; }];
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
  };
  new Function('window', 'document', 'localStorage', code)(win, doc, { getItem: () => null, setItem() {}, removeItem() {} });
  const mod = win.__def.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`Unexpected require: ${id}`);
  });
  return { mod, resetCursor: () => { cursor = 0; } };
}

function findAll(node, predicate, out = []) {
  if (Array.isArray(node)) node.forEach((child) => findAll(child, predicate, out));
  else if (node && typeof node === 'object') {
    if (predicate(node)) out.push(node);
    findAll(node.children, predicate, out);
  }
  return out;
}

function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node == null || typeof node === 'boolean') return '';
  return typeof node === 'object' ? textOf(node.children) : String(node);
}

test('private-extensions 清单透传 workbenchGroup 与 providerMeta，且 doctor 放行声明式 modelManager', async (t) => {
  assert.equal(normalizeWorkbenchGroup({ workbenchGroup: 'models' }), 'models');
  assert.equal(normalizeWorkbenchGroup({ workbenchGroup: 'unknown' }), '');
  assert.deepEqual(normalizeProviderMeta({ providerMeta: { shortTitle: 'Demo Hub', subtitle: 'Sample Gateway' } }), {
    shortTitle: 'Demo Hub',
    subtitle: 'Sample Gateway',
  });

  const tempRoot = mkdtempSync(path.join(tmpdir(), 'dsh-mm-ext-'));
  t.after(() => rmSync(tempRoot, { recursive: true, force: true }));
  const extDir = path.join(tempRoot, 'dsh-sync', 'extensions', 'demo-models');
  mkdirSync(extDir, { recursive: true });
  writeFileSync(path.join(extDir, 'extension.json'), JSON.stringify({
    id: 'demo-models',
    title: 'Demo Models',
    order: 30,
    workbenchGroup: 'models',
    providerMeta: { shortTitle: 'Demo', subtitle: 'Demo Provider' },
  }));
  writeFileSync(path.join(extDir, 'client.js'), `
    return function useExtension() {
      return {
        badge: '3',
        modelManager: {
          providerStatus: 'online',
          models: [],
          inspector: { hasSelection: false },
        },
      };
    };
  `);

  const list = listPrivateExtensionsForClient({ syncRepoRoot: tempRoot });
  assert.equal(list.length, 1);
  assert.equal(list[0].workbenchGroup, 'models');
  assert.deepEqual(list[0].providerMeta, { shortTitle: 'Demo', subtitle: 'Demo Provider' });

  const report = await inspectPrivateExtensions({ syncRepoRoot: tempRoot });
  assert.equal(report.ok, true);
  assert.equal(report.extensions[0].status, 'ok');
  assert.deepEqual(report.extensions[0].issues, []);
});

test('ModelManagerProviderBar / Center / Inspector 完整渲染统一状态词、可选额度卡与可折叠长备注', () => {
  const { mod, resetCursor } = loadModelManagerUi();

  // 1. 顶部多厂商切换栏
  let switchedTo = '';
  const barTree = mod.ModelManagerProviderBar({
    providers: [
      { id: 'vendor-a', title: 'Vendor A', providerMeta: { shortTitle: 'Vendor A' } },
      { id: 'vendor-b', title: 'Vendor B', providerMeta: { shortTitle: 'Vendor B' } },
    ],
    activeId: 'vendor-a',
    runtimes: {
      'vendor-a': { badge: '12', modelManager: { providerStatus: 'online' } },
      'vendor-b': { badge: '5', modelManager: { providerStatus: 'offline' } },
    },
    onSelect: (id) => { switchedTo = id; },
  });
  const tabs = findAll(barTree, (n) => n.type === 'button' && typeof n.props?.['data-model-provider'] === 'string');
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].props['aria-selected'], true);
  tabs[1].props.onClick();
  assert.equal(switchedTo, 'vendor-b');

  // 2. 中心列表与统一状态词（已接入 / 待导入 / 仅本地）
  const centerTree = mod.ModelManagerCenter({
    spec: {
      slots: [{ id: 'k1', label: 'Key 1', active: true, configured: true, onClick: () => {} }],
      actions: [{ id: 'add', label: '+ 新增模型', primary: true, onClick: () => {} }],
      quotas: [{ id: 'q1', title: '月度预算', valueText: '$10 / $100', percent: 10, tone: 'ok', subLeft: '今日 $1', subRight: '剩余 $90' }],
      search: '',
      onSearchChange: () => {},
      statusFilter: 'all',
      onStatusFilterChange: () => {},
      statusCounts: { all: 3, synced: 1, remote_only: 1, local_only: 1 },
      models: [
        { id: 'm1', name: 'Model One', subtitle: 'm1', specPrimary: '入 $1 / 出 $2', status: 'synced', selected: true },
        { id: 'm2', name: 'Model Two', subtitle: 'm2', status: 'remote_only', selected: false },
        { id: 'm3', name: 'Model Three', subtitle: 'm3', status: 'local_only', selected: false },
      ],
    },
  });
  const centerText = textOf(centerTree);
  assert.ok(centerText.includes('已接入'));
  assert.ok(centerText.includes('待导入'));
  assert.ok(centerText.includes('仅本地'));
  assert.ok(centerText.includes('月度预算'));

  // 3. 右侧检查器长备注默认折叠、可点击展开
  const longNote = '这是一段超过九十个字符的详细模型能力说明，用来验证右侧检查器默认折叠两行并且展示展开按钮，避免长文字把下方的参数编辑表单挤出可视区域外，确保用户一眼看到保存操作按钮。';
  resetCursor();
  const inspProps = {
    spec: {
      inspector: {
        hasSelection: true,
        title: 'Model One',
        status: 'synced',
        metrics: [{ label: '输入 / 输出', value: '$1 / $2' }],
        note: longNote,
        fields: [{ type: 'text', key: 'id', label: '模型 ID', value: 'm1' }],
        footerActions: [{ id: 'save', label: '保存', primary: true }],
      },
    },
  };
  let inspTree = mod.ModelManagerInspector(inspProps);
  const toggleBtn = findAll(inspTree, (n) => n.type === 'button' && n.props?.className === 'dsh-au-mm-note-toggle')[0];
  assert.ok(toggleBtn, '长备注必须展示展开/收起按钮');
  assert.equal(textOf(toggleBtn), '展开说明');
  toggleBtn.props.onClick();
  resetCursor();
  inspTree = mod.ModelManagerInspector(inspProps);
  const expandedBtn = findAll(inspTree, (n) => n.type === 'button' && n.props?.className === 'dsh-au-mm-note-toggle')[0];
  assert.equal(textOf(expandedBtn), '收起说明');
});

test('通用模型管理底座样式 100% 消费 Au 设计系统变量且零硬编码十六进制色值', () => {
  const styles = readFileSync(path.join(process.cwd(), 'client/src/02-styles.js'), 'utf8');
  const start = styles.indexOf('/* 通用模型管理底座');
  const end = styles.indexOf('@media (prefers-reduced-motion: reduce)', start);
  assert.ok(start > 0 && end > start, '02-styles.js 必须包含通用模型管理底座样式段');
  const block = styles.slice(start, end);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, '通用模型管理底座样式严禁硬编码十六进制色值');
  assert.match(block, /var\(--au-panel\)/);
  assert.match(block, /var\(--au-accent\)/);
  assert.match(block, /var\(--au-ui-card-border\)/);
  assert.match(block, /\.dsh-au-mm-provider-bar\s*\{[^}]*flex:\s*0 0 auto[^}]*flex-wrap:\s*nowrap[^}]*overflow-x:\s*auto/, '顶部厂商栏必须单行可横向滚动且禁止被纵向 Flex 父容器压缩');
});
