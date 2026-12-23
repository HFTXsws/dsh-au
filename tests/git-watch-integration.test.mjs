import './isolate-sync.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, saveConfig } from '../lib/config-store.js';
import { loadMachineSettingsBackup, saveMachineSettingsBackup, saveMenuFavorites } from '../lib/local-bindings.js';

function loadClientModule(fakeWindow = {}) {
  const code = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  const patched = code.replace(
    'shortcuts: shortcutHelpers };',
    'shortcuts: shortcutHelpers, gitWatch: gitWatchHelpers, dispatchWorkbenchShortcut };',
  );
  let definition = null;
  const win = {
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    ...fakeWindow,
    __ModuleLoader__: { load: (def) => { definition = def; } },
  };
  new Function('window', 'navigator', patched)(win, win.navigator);
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
  };
  const mod = definition.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`未预期的 require：${id}`);
  });
  return { mod, code };
}

test('config-store 持久化并归一化本机 gitWatchDirs，重启重读不丢失', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-au-git-watch-cfg-'));
  const prevConfigPath = process.env.DSH_AU_CONFIG_PATH;
  try {
    process.env.DSH_AU_CONFIG_PATH = join(tempDir, 'dsh-au.config.json');

    const initial = loadConfig();
    assert.deepEqual(initial.gitWatchDirs, []);

    initial.gitWatchDirs = [' "demo-workspace/alpha" ', 'demo-workspace/alpha', 'demo-workspace/beta', ''];
    saveConfig(initial);

    const reloaded = loadConfig();
    assert.deepEqual(reloaded.gitWatchDirs, ['demo-workspace/alpha', 'demo-workspace/beta']);
  } finally {
    if (prevConfigPath === undefined) delete process.env.DSH_AU_CONFIG_PATH;
    else process.env.DSH_AU_CONFIG_PATH = prevConfigPath;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Alt+4（macOS 为 Ctrl+4）默认绑定到 gitStatus.open 且在受控 iframe 中可转发', () => {
  const { mod: winMod } = loadClientModule({ navigator: { platform: 'Win32', userAgent: 'Windows' } });
  winMod.shortcuts.setShortcutOverrides({}, { persist: false });
  winMod.shortcuts.setShortcutsEnabled(true, { persist: false });
  assert.equal(
    winMod.shortcuts.findShortcutAction({ code: 'Digit4', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false }),
    'gitStatus.open',
  );
  const actionDef = winMod.shortcuts.SHORTCUT_ACTIONS.find((item) => item.id === 'gitStatus.open');
  assert.equal(actionDef?.forward, true);

  const { mod: macMod } = loadClientModule({ navigator: { platform: 'MacIntel', userAgent: 'Macintosh' } });
  macMod.shortcuts.setShortcutOverrides({}, { persist: false });
  macMod.shortcuts.setShortcutsEnabled(true, { persist: false });
  assert.equal(
    macMod.shortcuts.findShortcutAction({ code: 'Digit4', altKey: false, ctrlKey: true, shiftKey: false, metaKey: false }),
    'gitStatus.open',
  );
});

test('client.js 暴露 gitWatch 辅助函数与弹窗组件并正确过滤未推送和动态注册按钮', () => {
  const { mod, code } = loadClientModule();
  const {
    normalizeGitWatchInputDirs,
    normalizeGitWatchActions,
    isGitRepoUnpushed,
    filterGitWatchGroups,
    formatGitWatchChangeSummary,
    GitWatchModal,
  } = mod.gitWatch;

  assert.deepEqual(
    normalizeGitWatchInputDirs(' "demo/a" \n\'demo/b\'\n\ndemo/a\n'),
    ['demo/a', 'demo/b'],
  );

  const groups = [
    {
      dir: 'demo-workspace',
      exists: true,
      error: '',
      repos: [
        { path: 'demo-workspace/clean-a', relPath: 'clean-a', name: 'clean-a', ok: true, branch: 'main', clean: true, ahead: 0, behind: 0, unpushed: false, staged: 0, modified: 0, untracked: 0, totalChanges: 0 },
        { path: 'demo-workspace/dirty-b', relPath: 'dirty-b', name: 'dirty-b', ok: true, branch: 'feat/demo', clean: false, ahead: 0, behind: 0, unpushed: false, staged: 1, modified: 2, untracked: 1, totalChanges: 4 },
        { path: 'demo-workspace/ahead-c', relPath: 'ahead-c', name: 'ahead-c', ok: true, branch: 'main', upstream: 'origin/main', clean: true, ahead: 2, behind: 1, unpushed: true, staged: 0, modified: 0, untracked: 0, totalChanges: 0 },
      ],
    },
    {
      dir: 'demo-empty',
      exists: true,
      error: '',
      repos: [
        { path: 'demo-empty/no-up-d', relPath: 'no-up-d', name: 'no-up-d', ok: true, branch: 'feat/new', noUpstream: true, hasRemote: true, unpushed: true, clean: true, ahead: 0, behind: 0, staged: 0, modified: 0, untracked: 0, totalChanges: 0 },
      ],
    },
  ];

  const onlyDirtyGroups = filterGitWatchGroups(groups, { onlyDirty: true });
  assert.equal(onlyDirtyGroups.length, 1);
  assert.equal(onlyDirtyGroups[0].repos.length, 1);
  assert.equal(onlyDirtyGroups[0].repos[0].name, 'dirty-b');

  const unpushedGroups = filterGitWatchGroups(groups, { mode: 'unpushed' });
  assert.equal(unpushedGroups.length, 2);
  assert.equal(unpushedGroups[0].repos.map((r) => r.name).join(','), 'ahead-c');
  assert.equal(unpushedGroups[1].repos.map((r) => r.name).join(','), 'no-up-d');
  assert.equal(isGitRepoUnpushed(groups[0].repos[0]), false);
  assert.equal(isGitRepoUnpushed(groups[0].repos[2]), true);
  assert.equal(isGitRepoUnpushed(groups[1].repos[0]), true);

  const branchSearch = filterGitWatchGroups(groups, { query: 'feat/demo' });
  assert.equal(branchSearch.length, 1);
  assert.equal(branchSearch[0].repos[0].branch, 'feat/demo');

  assert.equal(formatGitWatchChangeSummary(groups[0].repos[0]), '工作区干净');
  assert.equal(formatGitWatchChangeSummary(groups[0].repos[1]), '暂存 1 · 修改 2 · 未跟踪 1');

  // 出厂默认未注册任何私人按钮
  const defaultTree = GitWatchModal({ onClose: () => {} });
  assert.equal(defaultTree?.props?.className, 'dsh-au-modal-mask');
  const defaultJson = JSON.stringify(defaultTree);
  assert.match(defaultJson, /未推送/);
  assert.doesNotMatch(defaultJson, /Au全总结|Au全拉取|Git 批量操作/);
  assert.doesNotMatch(code, /Au全总结|Au全拉取|Git 批量操作/);

  // 动态传入注册按钮与未推送仓库数据时，完整渲染按钮与待推送/落后状态
  const registered = normalizeGitWatchActions([
    { id: 'demo-session', label: '示例总结', type: 'session', command: 'demo-summary' },
    { id: 'demo-terminal', label: '示例批处理', type: 'terminal', available: true },
  ]);
  assert.equal(registered.length, 2);
  const customTree = GitWatchModal({
    onClose: () => {},
    actions: registered,
    initialData: {
      dirs: ['demo-workspace', 'demo-empty'],
      groups,
      scannedAt: '2026-12-03T12:00:00.000Z',
    },
  });
  const customJson = JSON.stringify(customTree);
  assert.match(customJson, /示例总结/);
  assert.match(customJson, /示例批处理/);
  assert.match(customJson, /未推送/);

  assert.match(code, /dsh-au\.git-status\.open/);
  assert.match(code, /getGitWatchStatus/);
  assert.match(code, /saveGitWatchDirs/);
  assert.match(code, /runGitWatchAction/);
  assert.match(code, /listHandoffTargets/);
  assert.match(code, /getHandoffModelCatalog/);
  assert.match(code, /createAndSendNewSession/);

  const payload = mod.gitWatch.buildGitWatchLaunchPayload({
    command: 'demo-summary',
    deviceId: 'local-dev',
    workspaceId: 'ws-demo',
    modelSelection: { provider: 'anthropic', model: 'claude-sonnet-4-5', reasoningEffort: 'medium' },
  });
  assert.deepEqual(payload, {
    text: 'demo-summary',
    autoOpen: true,
    deviceId: 'local-dev',
    workspaceId: 'ws-demo',
    selection: { provider: 'anthropic', model: 'claude-sonnet-4-5', reasoningEffort: 'medium' },
  });

  const defaultPayload = mod.gitWatch.buildGitWatchLaunchPayload({
    command: 'demo-pull',
    deviceId: 'local-dev',
    workspaceId: '__default__',
    modelSelection: null,
  });
  assert.deepEqual(defaultPayload, {
    text: 'demo-pull',
    autoOpen: true,
    deviceId: 'local-dev',
  });
});

test('GitWatchModal 默认开启仅看有改动且可读写默认工作区与模型偏好', () => {
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  try {
    const code = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
    const patched = code.replace(
      'shortcuts: shortcutHelpers };',
      'shortcuts: shortcutHelpers, gitWatch: gitWatchHelpers };',
    );
    let definition = null;
    const win = {
      navigator: { platform: 'Win32', userAgent: 'Windows' },
      __ModuleLoader__: { load: (def) => { definition = def; } },
    };
    new Function('window', 'navigator', patched)(win, win.navigator);

    const stateInits = [];
    const fakeReact = {
      createElement: (type, props, ...children) => ({ type, props, children }),
      Fragment: Symbol('Fragment'),
      useState: (init) => {
        const val = typeof init === 'function' ? init() : init;
        stateInits.push(val);
        return [val, () => {}];
      },
      useEffect: () => {},
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useRef: (value) => ({ current: value }),
    };
    const mod = definition.factory((id) => {
      if (id === 'react') return fakeReact;
      if (id === 'react-dom') return { createPortal: (el) => el };
      throw new Error(`未预期的 require：${id}`);
    });
    mod.gitWatch.GitWatchModal({ onClose: () => {} });
    // GitWatchModal 第 7 个 useState 为 onlyDirty，必须默认 true
    assert.equal(stateInits[6], true);

    store.set(mod.gitWatch.GIT_WATCH_DEFAULT_WS_KEY, JSON.stringify({ workspaceId: 'ws-demo', title: 'DemoWorkspace', path: '/demo/workspace' }));
    store.set(mod.gitWatch.GIT_WATCH_DEFAULT_MODEL_KEY, JSON.stringify({ provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' }));
    assert.deepEqual(mod.gitWatch.readGitWatchLaunchPrefs(), {
      defaultWorkspace: { workspaceId: 'ws-demo', title: 'DemoWorkspace', path: '/demo/workspace' },
      defaultModel: { provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' },
    });
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('dispatchWorkbenchShortcut("gitStatus") 会真正派发工作台快捷键事件而非被白名单丢弃', () => {
  const dispatched = [];
  const prevCustomEvent = globalThis.CustomEvent;
  if (typeof globalThis.CustomEvent !== 'function') {
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    };
  }
  try {
    const { mod } = loadClientModule({
      dispatchEvent: (event) => {
        dispatched.push(event);
        return true;
      },
    });
    mod.dispatchWorkbenchShortcut('gitStatus');
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0]?.type, 'dsh-au:open-workbench');
    assert.deepEqual(dispatched[0]?.detail, { tab: 'gitStatus' });

    mod.dispatchWorkbenchShortcut('extModal');
    assert.equal(dispatched.length, 2);
    assert.equal(dispatched[1]?.type, 'dsh-au:open-workbench');
    assert.deepEqual(dispatched[1]?.detail, { tab: 'extModal' });

    mod.dispatchWorkbenchShortcut('unknown-tab');
    assert.equal(dispatched.length, 2);
  } finally {
    if (prevCustomEvent === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = prevCustomEvent;
  }
});

test('gitWatchDirs 接入单机备份：保存不抹掉其他字段、重装缺省自动恢复且不混入云共享', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-au-git-watch-backup-'));
  const prevConfigPath = process.env.DSH_AU_CONFIG_PATH;
  const prevBindingsPath = process.env.DSH_AU_LOCAL_BINDINGS_PATH;
  try {
    const cfgPath = join(tempDir, 'dsh-au.config.json');
    const machinePath = join(tempDir, 'machine-demo.json');
    process.env.DSH_AU_CONFIG_PATH = cfgPath;
    process.env.DSH_AU_LOCAL_BINDINGS_PATH = machinePath;

    const saved = saveMachineSettingsBackup({
      gitWatchDirs: [' "demo-workspace/alpha" ', 'demo-workspace/alpha', 'demo-workspace/beta'],
    });
    assert.equal(saved.ok, true);
    assert.deepEqual(saved.payload.gitWatchDirs, ['demo-workspace/alpha', 'demo-workspace/beta']);

    // 其它写路径（例如保存菜单收藏）不得抹掉已备份的 gitWatchDirs
    saveMenuFavorites(['11'], 'demo-host');
    const backup = loadMachineSettingsBackup();
    assert.deepEqual(backup.gitWatchDirs, ['demo-workspace/alpha', 'demo-workspace/beta']);

    // 模拟重装后本机配置缺少 gitWatchDirs：loadConfig 自动从单机备份恢复
    writeFileSync(cfgPath, JSON.stringify({ instanceId: 'au_demo', remotes: [] }), 'utf8');
    const restored = loadConfig();
    assert.deepEqual(restored.gitWatchDirs, ['demo-workspace/alpha', 'demo-workspace/beta']);

    // 显式清空后应同步删除单机备份里的 gitWatchDirs
    const cleared = saveMachineSettingsBackup({ gitWatchDirs: [] });
    assert.equal(cleared.ok, true);
    assert.equal(loadMachineSettingsBackup().gitWatchDirs, undefined);
  } finally {
    if (prevConfigPath === undefined) delete process.env.DSH_AU_CONFIG_PATH;
    else process.env.DSH_AU_CONFIG_PATH = prevConfigPath;
    if (prevBindingsPath === undefined) delete process.env.DSH_AU_LOCAL_BINDINGS_PATH;
    else process.env.DSH_AU_LOCAL_BINDINGS_PATH = prevBindingsPath;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('共享选择器 06b-session-picker 被 GitWatchModal 与 SessionHandoffModal 共同复用且具备双模样式', () => {
  const code = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  const patched = code.replace(
    'shortcuts: shortcutHelpers };',
    'shortcuts: shortcutHelpers, gitWatch: gitWatchHelpers, sessionPickerUi, sessionHandoffClient };',
  );
  let definition = null;
  const win = {
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    __ModuleLoader__: { load: (def) => { definition = def; } },
  };
  new Function('window', 'navigator', patched)(win, win.navigator);

  const renderTree = (node) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(renderTree);
    if (typeof node.type === 'function') {
      return renderTree(node.type(node.props || {}));
    }
    return {
      ...node,
      children: Array.isArray(node.children) ? node.children.map(renderTree) : node.children,
    };
  };

  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: Symbol('Fragment'),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
  };
  const mod = definition.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`未预期的 require：${id}`);
  });

  // 1. 共享组件契约完整
  assert.equal(typeof mod.sessionPickerUi?.SessionDevicePicker, 'function');
  assert.equal(typeof mod.sessionPickerUi?.SessionWorkspacePicker, 'function');
  assert.equal(typeof mod.sessionPickerUi?.SessionModelPicker, 'function');
  assert.equal(typeof mod.sessionPickerUi?.SessionRouteSummary, 'function');
  assert.equal(typeof mod.sessionPickerUi?.inferModelVendor, 'function');
  assert.equal(mod.sessionPickerUi.inferModelVendor('anthropic', 'claude-sonnet-4'), 'anthropic');

  // 2. 共享组件直接渲染输出统一的 .dsh-au-sp-* 结构与厂商色标
  const wsTree = renderTree(mod.sessionPickerUi.SessionWorkspacePicker({
    workspaces: [{ workspaceId: 'ws-a', title: 'demo-app', path: '~/demo/app' }],
    selectedWorkspaceId: 'ws-a',
    compact: true,
    wsItemClassName: 'dsh-au-handoff-ws-item',
    rememberChecked: true,
    onRememberChange: () => {},
  }));
  const wsJson = JSON.stringify(wsTree);
  assert.match(wsJson, /dsh-au-sp-ws-card is-compact/);
  assert.match(wsJson, /dsh-au-sp-ws-item dsh-au-handoff-ws-item is-selected/);

  const modelTree = renderTree(mod.sessionPickerUi.SessionModelPicker({
    catalog: {
      defaultModel: { provider: 'deepseek', model: 'deepseek-reasoner', label: 'DeepSeek R1' },
      models: [{ provider: 'anthropic', model: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: [{ id: 'low', name: 'low' }, { id: 'high', name: 'high' }], defaultEffort: 'low' }],
      groups: [{ provider: 'anthropic', providerLabel: 'Anthropic', models: [{ model: 'claude-sonnet-4', label: 'Claude Sonnet 4' }] }],
      shortcuts: [{ number: 1, provider: 'anthropic', providerLabel: 'Anthropic', model: 'claude-sonnet-4', label: 'Claude Sonnet 4', reasoningEffort: 'high', effortLabel: 'high', vendor: 'anthropic' }],
    },
    useDefaultModel: false,
    selectedProvider: 'anthropic',
    selectedModel: 'claude-sonnet-4',
    selectedEffort: 'high',
    catalogOpen: false,
  }));
  const modelJson = JSON.stringify(modelTree);
  assert.match(modelJson, /dsh-au-sp-model-grid/);
  assert.match(modelJson, /dsh-au-sp-catalog-drawer/);
  assert.match(modelJson, /dsh-au-sp-effort-bar/);
  assert.match(modelJson, /"data-vendor":"anthropic"/);

  // 2b. 切换至全部模型列表视图：整页替换为带搜索的分组列表且不含原生 <select>
  const fullCatalogTree = renderTree(mod.sessionPickerUi.SessionModelPicker({
    catalog: {
      defaultModel: { provider: 'deepseek', model: 'deepseek-reasoner', label: 'DeepSeek R1' },
      models: [{ provider: 'anthropic', model: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: [{ id: 'low', name: 'low' }, { id: 'high', name: 'high' }], defaultEffort: 'low' }],
      groups: [{ provider: 'anthropic', providerLabel: 'Anthropic', models: [{ model: 'claude-sonnet-4', label: 'Claude Sonnet 4' }] }],
      shortcuts: [{ number: 1, provider: 'anthropic', providerLabel: 'Anthropic', model: 'claude-sonnet-4', label: 'Claude Sonnet 4', reasoningEffort: 'high', effortLabel: 'high', vendor: 'anthropic' }],
    },
    useDefaultModel: false,
    selectedProvider: 'anthropic',
    selectedModel: 'claude-sonnet-4',
    selectedEffort: 'high',
    catalogOpen: true,
  }));
  const fullCatalogJson = JSON.stringify(fullCatalogTree);
  assert.match(fullCatalogJson, /dsh-au-sp-catalog-list/);
  assert.match(fullCatalogJson, /搜索模型名称、ID 或厂商/);
  assert.match(fullCatalogJson, /dsh-au-sp-effort-bar/);
  assert.doesNotMatch(fullCatalogJson, /"type":"select"/);

  // 3. GitWatchModal 具备中部滚动容器 .dsh-au-git-content；样式表包含双模滚动条与窄屏单流规则
  const gitJson = JSON.stringify(renderTree(mod.gitWatch.GitWatchModal({ onClose: () => {} })));
  assert.match(gitJson, /dsh-au-git-content/);
  assert.match(code, /--dsh-au-sp-sb-thumb/);
  assert.match(code, /@media \(max-width:720px\)[\s\S]*\.dsh-au-git-content\s*\{\s*display:block;/);
});

test('GitWatchModal 在远程设备视图下展示远程徽章、禁用终端动作并按设备隔离默认偏好', () => {
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  try {
    const { mod, code } = loadClientModule();

    store.set(mod.gitWatch.GIT_WATCH_DEFAULT_WS_KEY, JSON.stringify({ workspaceId: 'local-ws', title: '本机区', path: '~/local' }));
    store.set(
      mod.gitWatch.resolveGitWatchPrefKey(mod.gitWatch.GIT_WATCH_DEFAULT_WS_KEY, 'example-laptop'),
      JSON.stringify({ workspaceId: 'remote-ws', title: '远程区', path: '~/remote' }),
    );
    assert.equal(mod.gitWatch.readGitWatchLaunchPrefs().defaultWorkspace.workspaceId, 'local-ws');
    assert.equal(mod.gitWatch.readGitWatchLaunchPrefs('example-laptop').defaultWorkspace.workspaceId, 'remote-ws');

    const registered = mod.gitWatch.normalizeGitWatchActions([
      { id: 'demo-session', label: '示例总结', type: 'session', command: 'demo-summary' },
      { id: 'demo-terminal', label: '示例批处理', type: 'terminal', available: true },
    ]);
    const remoteTree = mod.gitWatch.GitWatchModal({
      onClose: () => {},
      actions: registered,
      targetDevice: { deviceId: 'example-laptop', deviceName: '示例笔记本', routeId: 'route-1' },
      initialData: {
        dirs: ['demo-workspace'],
        groups: [],
        scannedAt: '2026-12-07T01:00:00.000Z',
      },
    });
    const remoteJson = JSON.stringify(remoteTree);
    assert.match(remoteJson, /远程 · 示例笔记本/);
    assert.match(remoteJson, /独立终端动作仅本机可用/);
    assert.match(remoteJson, /dsh-au-git-device-badge/);
    assert.match(code, /gitWatchTarget/);
    assert.match(code, /dsh-au:open-remote-session/);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('共享工作区/模型选择器与 Loading 重构：选中工作区自动置顶、Au Loading 原语及新对话左右双栏', () => {
  const code = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  const patched = code.replace(
    'shortcuts: shortcutHelpers };',
    'shortcuts: shortcutHelpers, sessionPickerUi };',
  );
  let definition = null;
  const win = {
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    __ModuleLoader__: { load: (def) => { definition = def; } },
  };
  new Function('window', 'navigator', patched)(win, win.navigator);
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: Symbol('Fragment'),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
  };
  const mod = definition.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`未预期的 require：${id}`);
  });
  const sp = mod.sessionPickerUi;
  assert.equal(typeof sp?.SessionLoadingBox, 'function');
  assert.equal(typeof sp?.SessionWorkspacePicker, 'function');
  assert.equal(typeof sp?.SessionModelPicker, 'function');

  // 1. SessionLoadingBox 使用 Au 设计系统受管 Loading 原语（纯净居中无骨架）
  const loadTree = JSON.stringify(sp.SessionLoadingBox({ text: '正在加载…' }));
  assert.match(loadTree, /au-loading/);
  assert.match(loadTree, /au-spinner/);
  assert.doesNotMatch(loadTree, /au-skeleton/);

  // 2. SessionWorkspacePicker 自动将当前选中的工作区置顶并标记「当前」
  const wsTree = sp.SessionWorkspacePicker({
    workspaces: [
      { workspaceId: 'ws-a', title: 'Alpha', path: '/a' },
      { workspaceId: 'ws-b', title: 'Beta', path: '/b' },
      { workspaceId: 'ws-c', title: 'Gamma', path: '/c' },
    ],
    selectedWorkspaceId: 'ws-c',
  });
  const wsJson = JSON.stringify(wsTree);
  const idxGamma = wsJson.indexOf('"Gamma"');
  const idxDefault = wsJson.indexOf('"默认工作区"');
  assert.ok(idxGamma > 0 && idxDefault > 0 && idxGamma < idxDefault, '当前选中的工作区 Gamma 必须置顶排在默认工作区之前');
  assert.match(wsJson, /"当前"/);

  // 3. SessionModelPicker 包裹等高对称卡片壳并复用 Au 加载行
  const expandFn = (node) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(expandFn);
    if (typeof node.type === 'function') return expandFn(node.type(node.props || {}));
    return { ...node, children: Array.isArray(node.children) ? node.children.map(expandFn) : node.children };
  };
  const modelJson = JSON.stringify(expandFn(sp.SessionModelPicker({
    catalog: { groups: [], models: [], defaultModel: null, shortcuts: [] },
    loading: true,
  })));
  assert.match(modelJson, /dsh-au-sp-model-card/);
  assert.match(modelJson, /dsh-au-sp-inner-loading/);
  assert.match(modelJson, /au-spinner/);

  // 4. 发到新对话弹窗采用左右双栏结构（右栏独立放 Prompt）
  assert.match(code, /dsh-au-handoff-left/);
  assert.match(code, /dsh-au-handoff-right/);
  assert.match(code, /dsh-au-handoff-prompt-section/);
  assert.match(code, /dsh-au-sp-launch-scroll/);
  assert.match(code, /dsh-au-handoff-md-preview/);
  assert.match(code, /hasMarkdownSyntax/);

  // 5. 共享选择器支持竖屏/窄屏折叠态（展示摘要胶囊与展开箭头）
  const collapsedWs = JSON.stringify(expandFn(sp.SessionWorkspacePicker({
    workspaces: [{ workspaceId: 'ws-a', title: 'demo-workspace', path: '/a' }],
    selectedWorkspaceId: 'ws-a',
    collapsible: true,
    defaultCollapsed: true,
  })));
  assert.match(collapsedWs, /dsh-au-sp-collapse-trigger is-collapsed/);
  assert.match(collapsedWs, /dsh-au-sp-collapse-val/);
  assert.match(collapsedWs, /demo-workspace/);
  assert.doesNotMatch(collapsedWs, /dsh-au-sp-ws-card/);
});
