import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../scripts/build-client.js';

const RETURN_ANCHOR = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";

function loadWorkbenchViews() {
  const code = build().replace(
    RETURN_ANCHOR,
    "    return { name: 'dsh-au', filterServicesByRunningState, renderCenterContent };",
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
  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({
      type,
      props: { ...(props || {}) },
      children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
    }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
  };
  new Function('window', 'document', 'localStorage', code)(win, doc, { getItem: () => null, setItem() {}, removeItem() {} });
  return win.__def.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`Unexpected require: ${id}`);
  });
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

test('filterServicesByRunningState 严格区分运行中、未运行与冷启动检测中三态', () => {
  const { filterServicesByRunningState } = loadWorkbenchViews();
  const list = [
    { id: 'svc-up', running: true },
    { id: 'svc-down', running: false },
    { id: 'svc-probing', running: null },
    { id: 'svc-undef' },
  ];
  assert.deepEqual(filterServicesByRunningState(list, 'all').map((s) => s.id), ['svc-up', 'svc-down', 'svc-probing', 'svc-undef']);
  assert.deepEqual(filterServicesByRunningState(list, 'running').map((s) => s.id), ['svc-up']);
  assert.deepEqual(filterServicesByRunningState(list, 'stopped').map((s) => s.id), ['svc-down']);
});

test('后台服务视图在本机与云服务展示运行状态筛选胶囊、云备份页隐藏、空态可一键重置', () => {
  const { renderCenterContent } = loadWorkbenchViews();
  const services = [
    { id: 'svc-a', name: 'Demo Gateway', running: true, localState: { enabled: true } },
    { id: 'svc-b', name: 'Demo Worker', running: false, localState: { enabled: true } },
    { id: 'svc-c', name: 'Demo Probe', running: null, localState: { enabled: true } },
  ];
  const makeScope = (overrides = {}) => ({
    wb: { platformOs: 'win32', menuSpec: { configured: true } },
    activeTab: 'services',
    renderActiveExtensionCenter: () => null,
    setPluginView: () => {},
    setServiceView: () => {},
    serviceRunningFilter: 'all',
    setServiceRunningFilter: () => {},
    serviceNotice: null,
    groups: [],
    services,
    favorites: [],
    dshPlugins: [],
    localDshPlugins: [],
    isCloudPluginTab: false,
    isCloudServiceTab: false,
    isBackupServiceTab: false,
    localBinding: { exists: true, file: 'sync/machines/demo-host.json' },
    machineBackups: [],
    localBindingServiceIds: ['svc-a', 'svc-b', 'svc-c'],
    serviceView: 'local',
    currentHostKey: 'demo-host',
    currentMachinePluginIds: [],
    activePluginList: [],
    localServices: services,
    cloudServices: services,
    visibleServices: services,
    runningCount: 1,
    selectedAiServiceIds: [],
    aiSyncPromptVisible: false,
    aiSyncPrompt: '',
    aiSyncPromptCopied: false,
    showAiSyncPrompt: () => {},
    copyAiSyncPrompt: () => {},
    setAiSyncPromptVisible: () => {},
    pluginSaving: false,
    pluginNotice: '',
    pluginNoticeOwner: '',
    selectedPlugin: null,
    pluginRestorePreview: null,
    setPluginRestorePreview: () => {},
    previewRestorePlugins: () => {},
    confirmRestorePlugins: () => {},
    runPluginDoctor: () => {},
    q: '',
    matchMenu: () => true,
    matchService: () => true,
    selectedServiceId: 'svc-a',
    setSelectedServiceId: () => {},
    busySvcId: '',
    savingServiceFlag: null,
    cloudServiceIds: ['svc-a', 'svc-b', 'svc-c'],
    toggleAiServiceSelection: () => {},
    toggleServiceFlag: () => {},
    toggleCloudServiceOnCurrentMachine: () => {},
    promoteServiceToCloud: () => {},
    ...overrides,
  });

  // 1. 本机服务：3 枚筛选胶囊准确计数，筛选 stopped 时仅显示 svc-b 且提示 1 项检测中
  const stoppedTree = renderCenterContent(makeScope({ serviceRunningFilter: 'stopped' }));
  const filterBtns = findAll(stoppedTree, (n) => n.type === 'button' && typeof n.props?.['data-service-filter'] === 'string');
  assert.deepEqual(
    filterBtns.map((b) => [b.props['data-service-filter'], textOf(b), b.props['aria-pressed']]),
    [
      ['all', '全部 3', false],
      ['running', '运行中 1', false],
      ['stopped', '未运行 1', true],
    ]
  );
  const cards = findAll(stoppedTree, (n) => typeof n.props?.className === 'string' && n.props.className.includes('dsh-au-wb-card'));
  assert.equal(cards.length, 1);
  assert.ok(textOf(cards[0]).includes('Demo Worker'));
  assert.ok(textOf(stoppedTree).includes('另有 1 项检测中'));

  // 2. 云备份页签：不渲染运行状态筛选栏
  const backupTree = renderCenterContent(makeScope({ serviceView: 'backup', isBackupServiceTab: true }));
  const backupFilters = findAll(backupTree, (n) => n.props?.className === 'dsh-au-svc-filter-bar');
  assert.equal(backupFilters.length, 0);

  // 3. 筛选结果为空时展示「查看全部」重置按钮
  let resetTo = '';
  const emptyRunningTree = renderCenterContent(makeScope({
    visibleServices: [{ id: 'svc-b', name: 'Demo Worker', running: false, localState: { enabled: true } }],
    serviceRunningFilter: 'running',
    setServiceRunningFilter: (v) => { resetTo = v; },
  }));
  const resetBtn = findAll(emptyRunningTree, (n) => n.type === 'button' && textOf(n) === '查看全部')[0];
  assert.ok(resetBtn, '空态必须提供查看全部一键重置按钮');
  resetBtn.props.onClick();
  assert.equal(resetTo, 'all');
});
