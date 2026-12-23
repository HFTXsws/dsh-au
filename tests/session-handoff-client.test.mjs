import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/build-client.js';

const handoffSourcePath = fileURLToPath(new URL('../client/src/14b-session-handoff.js', import.meta.url));

function loadSessionHandoffClient({
  callApi = async () => ({ ok: true }),
  controlled = false,
  todoClient = undefined,
  remoteWorkspacesClient = undefined,
  win = undefined,
  doc = undefined,
  react = undefined,
} = {}) {
  const source = readFileSync(handoffSourcePath, 'utf8');
  const fakeReact = react || {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (val) => ({ current: val }),
    useMemo: (fn) => fn(),
  };
  const listeners = new Map();
  const dispatchedEvents = [];
  const topMessages = [];
  const fakeWindow = win || {
    top: controlled ? { postMessage: (msg, origin) => topMessages.push({ msg, origin }) } : null,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent: (ev) => {
      dispatchedEvents.push(ev);
      for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
    },
  };
  if (!controlled && !fakeWindow.top) fakeWindow.top = fakeWindow;

  const CustomEventShim = class {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };

  const fn = new Function(
    'React',
    'h',
    'useState',
    'useEffect',
    'useCallback',
    'useRef',
    'useMemo',
    'callApi',
    'isControlledFrame',
    'DEVICE_SELECT_EVENT',
    'todoClient',
    'remoteWorkspacesClient',
    'window',
    'document',
    'CustomEvent',
    'AuSelect',
    `${source}\nreturn sessionHandoffClient;`,
  );

  const client = fn(
    fakeReact,
    fakeReact.createElement,
    fakeReact.useState,
    fakeReact.useEffect,
    fakeReact.useCallback,
    fakeReact.useRef,
    fakeReact.useMemo,
    callApi,
    () => controlled,
    'dsh-au:select-device',
    todoClient,
    remoteWorkspacesClient,
    fakeWindow,
    doc,
    CustomEventShim,
    function AuSelect(props) { return fakeReact.createElement('button', { type: 'button', 'data-au-select': 'true', ...props }); },
  );

  return {
    client,
    source,
    fakeWindow,
    dispatchedEvents,
    topMessages,
    emitWindow: (type, event) => {
      for (const fn of [...(listeners.get(type) || [])]) fn(event);
    },
  };
}

test('源文件格式符合 factory 拼接规范（无顶层 import/export，末尾换行）', () => {
  const source = readFileSync(handoffSourcePath, 'utf8');
  assert.ok(source.endsWith('\n'), '14b-session-handoff.js 必须以换行符结尾');
  assert.doesNotMatch(source, /^\s*(?:import|export)\b/m, '禁止顶层 import/export 语法');
  assert.doesNotMatch(source, /@deepseek-ai\/dsh-client-ui-primitives/, '禁止依赖宿主 UI 包');
  const { client } = loadSessionHandoffClient();
  assert.equal(client.OPEN_HANDOFF_MODAL_MESSAGE, 'dsh-au:open-handoff-modal');
  assert.equal(typeof client.openModal, 'function');
  assert.equal(typeof client.closeModal, 'function');
  assert.equal(typeof client.installCodeBlockButtons, 'function');
  assert.equal(typeof client.installTopModalMessageBridge, 'function');
  assert.equal(typeof client.Overlay, 'function');
  assert.equal(typeof client.consumePendingNavigation, 'function');
  assert.equal(typeof client.helpers.normalizeCatalogForModal, 'function');
  assert.equal(typeof client.helpers.resolveEffortsForModel, 'function');
  assert.equal(typeof client.helpers.buildSubmitPayload, 'function');
  assert.equal(typeof client.helpers.createPendingNavigationConsumer, 'function');
  assert.equal(typeof client.helpers.extractCodeBlockText, 'function');
});

test('1. 模型目录归一化与选中模型动态解析思考强度（有档位 / 无档位 / 快捷预设一键选中）', () => {
  const { client } = loadSessionHandoffClient();
  const { normalizeCatalogForModal, resolveEffortsForModel } = client.helpers;

  const rawResponse = {
    catalog: {
      default: { provider: 'provider-a', model: 'model-plain' },
      groups: [
        {
          id: 'provider-a',
          name: 'Provider A',
          models: [
            { id: 'model-plain', name: 'Model Plain' },
            {
              id: 'model-reason',
              name: 'Model Reason',
              reasoning: {
                defaultEffort: 'medium',
                efforts: [
                  { id: 'low', name: '低' },
                  { id: 'medium', name: '中' },
                  { id: 'high', name: '高' },
                ],
              },
            },
            {
              id: 'model-no-medium',
              name: 'Model Custom Efforts',
              reasoning: {
                efforts: [
                  { id: 'minimal', name: '极简' },
                  { id: 'max', name: '最高' },
                ],
              },
            },
          ],
        },
      ],
    },
    shortcuts: [
      { number: 1, provider: 'provider-a', model: 'model-reason', label: '深度推理', reasoningEffort: 'high' },
      { number: 2, provider: 'provider-a', model: 'model-plain', label: '极速模型' },
      { number: 3, provider: 'provider-missing', model: 'ghost', label: '不可用模型' },
      null,
    ],
  };

  const catalog = normalizeCatalogForModal(rawResponse);
  assert.equal(catalog.groups.length, 1);
  assert.equal(catalog.models.length, 3);
  assert.deepEqual(catalog.defaultModel, {
    provider: 'provider-a',
    model: 'model-plain',
    label: 'Model Plain',
    providerLabel: 'Provider A',
    reasoningEffort: '',
  });

  // 仅保留当前设备命中的快捷槽位
  assert.equal(catalog.shortcuts.length, 2);
  assert.deepEqual(catalog.shortcuts[0], {
    number: 1,
    provider: 'provider-a',
    model: 'model-reason',
    label: '深度推理',
    providerLabel: 'Provider A',
    reasoningEffort: 'high',
    effortLabel: '高',
    available: true,
  });
  assert.equal(catalog.shortcuts[1].number, 2);
  assert.equal(catalog.shortcuts[1].reasoningEffort, '');

  // 有思考档位：默认选 defaultEffort ('medium')
  const withEfforts = resolveEffortsForModel(catalog, 'provider-a', 'model-reason');
  assert.equal(withEfforts.hasEfforts, true);
  assert.equal(withEfforts.defaultEffort, 'medium');
  assert.equal(withEfforts.selectedEffort, 'medium');
  assert.equal(withEfforts.efforts.length, 3);

  // 快捷预设一键选中：带入快捷槽位指定的 'high'
  const fromShortcut = resolveEffortsForModel(
    catalog,
    catalog.shortcuts[0].provider,
    catalog.shortcuts[0].model,
    catalog.shortcuts[0].reasoningEffort,
  );
  assert.equal(fromShortcut.hasEfforts, true);
  assert.equal(fromShortcut.selectedEffort, 'high');

  // 无 defaultEffort 且无 medium 时回退到首项
  const fallbackFirst = resolveEffortsForModel(catalog, 'provider-a', 'model-no-medium');
  assert.equal(fallbackFirst.hasEfforts, true);
  assert.equal(fallbackFirst.defaultEffort, 'minimal');
  assert.equal(fallbackFirst.selectedEffort, 'minimal');

  // 无思考档位模型：隐藏思考强度区
  const withoutEfforts = resolveEffortsForModel(catalog, 'provider-a', 'model-plain');
  assert.equal(withoutEfforts.hasEfforts, false);
  assert.deepEqual(withoutEfforts.efforts, []);
  assert.equal(withoutEfforts.selectedEffort, '');
});

test('2. 构造提交 payload：默认模型不传 selection；指定模型+思考强度正确传 selection；空文本拦截', () => {
  const { client } = loadSessionHandoffClient();
  const { buildSubmitPayload } = client.helpers;

  // 空文本拦截（空字符串 / 纯空白）
  const emptyRes = buildSubmitPayload({ deviceId: 'local', workspaceId: '', text: '' });
  assert.equal(emptyRes.ok, false);
  assert.match(emptyRes.error, /内容/);
  assert.equal(emptyRes.payload, null);

  const blankRes = buildSubmitPayload({ deviceId: 'local', workspaceId: '', text: '   \n\t  ' });
  assert.equal(blankRes.ok, false);

  // 沿用默认模型：严禁传 selection 字段
  const defaultModelRes = buildSubmitPayload({
    deviceId: 'local',
    workspaceId: 'ws-demo',
    text: 'const x = 1;',
    useDefaultModel: true,
    provider: 'provider-a',
    model: 'model-reason',
    reasoningEffort: 'high',
    autoOpen: true,
  });
  assert.equal(defaultModelRes.ok, true);
  assert.equal(Object.hasOwn(defaultModelRes.payload, 'selection'), false);
  assert.deepEqual(defaultModelRes.payload, {
    deviceId: 'local',
    workspaceId: 'ws-demo',
    text: 'const x = 1;',
    autoOpen: true,
  });

  // 指定模型 + 思考强度：正确传 selection
  const explicitModelRes = buildSubmitPayload({
    deviceId: 'example-laptop',
    workspaceId: '',
    text: '  console.log("hi");',
    useDefaultModel: false,
    provider: 'provider-a',
    model: 'model-reason',
    reasoningEffort: 'high',
    autoOpen: false,
  });
  assert.equal(explicitModelRes.ok, true);
  assert.deepEqual(explicitModelRes.payload, {
    deviceId: 'example-laptop',
    workspaceId: '',
    text: '  console.log("hi");',
    autoOpen: false,
    selection: {
      provider: 'provider-a',
      model: 'model-reason',
      reasoningEffort: 'high',
    },
  });

  // 指定无思考档位模型：selection 不带空 reasoningEffort
  const noEffortModelRes = buildSubmitPayload({
    deviceId: 'local',
    workspaceId: 'ws-demo',
    text: 'hello',
    useDefaultModel: false,
    provider: 'provider-a',
    model: 'model-plain',
    reasoningEffort: '',
  });
  assert.equal(noEffortModelRes.ok, true);
  assert.deepEqual(noEffortModelRes.payload.selection, {
    provider: 'provider-a',
    model: 'model-plain',
  });
});

test('3. pendingNavigation 消费：本机跳转、远程跳转、同一 nav.id 幂等防重、过期忽略', async () => {
  const ackCalls = [];
  let nowMs = 1_700_000_000_000;
  const { client, dispatchedEvents } = loadSessionHandoffClient({
    callApi: async (action, payload) => {
      ackCalls.push({ action, payload });
      return { ok: true };
    },
  });

  const consumer = client.helpers.createPendingNavigationConsumer({
    ack: (navId) => {
      ackCalls.push({ action: 'ackPendingNavigation', payload: { navId } });
      return Promise.resolve({ ok: true });
    },
    now: () => nowMs,
  });

  // 3a. 本机跳转：先切回本机 + sessions.refresh() + openLocalSession(sessionId)
  const localSteps = [];
  const localRes = consumer.consume(
    {
      id: 'nav-local-1',
      deviceId: 'local',
      sessionId: 'sess-local-1',
      workspaceId: 'ws-1',
      expiresAt: nowMs + 30_000,
    },
    {
      selectLocal: (info) => localSteps.push(['selectLocal', info.sessionId]),
      sessions: { refresh: () => localSteps.push(['refresh']) },
      openLocalSession: (sid) => localSteps.push(['openLocalSession', sid]),
    },
  );
  assert.equal(localRes.consumed, true);
  assert.deepEqual(localSteps, [
    ['selectLocal', 'sess-local-1'],
    ['refresh'],
    ['openLocalSession', 'sess-local-1'],
  ]);
  assert.deepEqual(ackCalls[0], { action: 'ackPendingNavigation', payload: { navId: 'nav-local-1' } });

  // 3b. 同一 nav.id 幂等防重：不二次跳转、不二次 ack
  const dupRes = consumer.consume(
    {
      id: 'nav-local-1',
      deviceId: 'local',
      sessionId: 'sess-local-1',
      expiresAt: nowMs + 30_000,
    },
    {
      openLocalSession: () => localSteps.push(['should-not-run']),
    },
  );
  assert.equal(dupRes.consumed, false);
  assert.equal(dupRes.reason, 'duplicate');
  assert.equal(localSteps.length, 3);
  assert.equal(ackCalls.length, 1);

  // 3c. 远程跳转：切到目标设备 + syncExternalRemoteSelection（若无则回退 todoClient）
  const remoteCalls = [];
  const remoteRes = consumer.consume(
    {
      id: 'nav-remote-1',
      deviceId: 'example-laptop',
      sessionId: 'sess-remote-1',
      workspaceId: 'demo-workspace',
      expiresAt: nowMs + 30_000,
    },
    {
      syncExternalRemoteSelection: (card) => remoteCalls.push(card),
    },
  );
  assert.equal(remoteRes.consumed, true);
  assert.equal(dispatchedEvents.some((ev) => ev.type === 'dsh-au:select-device' && ev.detail?.deviceId === 'example-laptop'), true);
  assert.deepEqual(remoteCalls, [{
    deviceId: 'example-laptop',
    sessionId: 'sess-remote-1',
    workspaceId: 'demo-workspace',
    isLocal: false,
  }]);

  // 3d. 若未传 syncExternalRemoteSelection，则走全局 remoteWorkspacesClient 或 todoClient
  const todoFallbackCalls = [];
  const { client: fallbackClient } = loadSessionHandoffClient({
    todoClient: {
      helpers: {
        dispatchDeviceAndSessionGlobal: (card) => todoFallbackCalls.push(card),
      },
    },
    callApi: async (action, payload) => {
      ackCalls.push({ action, payload });
      return { ok: true };
    },
  });
  const fallbackRes = fallbackClient.consumePendingNavigation({
    id: 'nav-remote-todo',
    deviceId: 'example-desktop',
    sessionId: 'sess-remote-2',
    expiresAt: Date.now() + 30_000,
  });
  assert.equal(fallbackRes.consumed, true);
  assert.deepEqual(todoFallbackCalls, [{
    deviceId: 'example-desktop',
    sessionId: 'sess-remote-2',
    workspaceId: '',
    isLocal: false,
  }]);

  // 3e. 过期忽略（不跳转、不 ack）
  const beforeAckCount = ackCalls.length;
  const expiredRes = consumer.consume(
    {
      id: 'nav-expired-1',
      deviceId: 'local',
      sessionId: 'sess-expired',
      expiresAt: nowMs - 1,
    },
    {
      openLocalSession: () => { throw new Error('expired navigation must not open session'); },
    },
  );
  assert.equal(expiredRes.consumed, false);
  assert.equal(expiredRes.reason, 'expired');
  assert.equal(ackCalls.length, beforeAckCount);
});

test('4. 代码块文本提取排除注入按钮文字', () => {
  const { client } = loadSessionHandoffClient();
  const { extractCodeBlockText } = client.helpers;

  // 结构 A：<pre> 内含 <code> 与注入的「新对话」按钮（甚至按钮就在 pre/code 内）
  const preWithCode = {
    tagName: 'PRE',
    querySelector: (sel) => (sel === 'code' ? preWithCode.codeNode : null),
    codeNode: {
      tagName: 'CODE',
      childNodes: [
        { nodeType: 3, nodeValue: 'function add(a, b) {\n' },
        {
          tagName: 'SPAN',
          childNodes: [{ nodeType: 3, nodeValue: '  return a + b;\n}' }],
        },
        {
          tagName: 'BUTTON',
          getAttribute: (k) => (k === 'data-dsh-au-handoff-btn' ? '1' : null),
          textContent: '新对话',
          childNodes: [{ nodeType: 3, nodeValue: '新对话' }],
        },
      ],
    },
  };
  assert.equal(extractCodeBlockText(preWithCode), 'function add(a, b) {\n  return a + b;\n}');

  // 结构 B：<pre> 无 <code>，直接包含文本节点与注入按钮 + 原生复制按钮
  const preWithoutCode = {
    tagName: 'PRE',
    querySelector: () => null,
    childNodes: [
      { nodeType: 3, nodeValue: 'echo "hello world"\n' },
      {
        tagName: 'BUTTON',
        getAttribute: () => null,
        className: 'copy-btn',
        childNodes: [{ nodeType: 3, nodeValue: '复制' }],
      },
      {
        tagName: 'BUTTON',
        getAttribute: (k) => (k === 'data-dsh-au-handoff-btn' ? '1' : null),
        className: 'dsh-au-handoff-btn is-floating',
        childNodes: [{ nodeType: 3, nodeValue: '↗ 新对话' }],
      },
    ],
  };
  assert.equal(extractCodeBlockText(preWithoutCode), 'echo "hello world"');
});

test('5. 受控端 iframe 转发与顶层桥接打开弹窗、工作区过滤与预选辅助函数', () => {
  // 受控端点击按钮：postMessage 到 window.top
  const codeText = 'npm test';
  const preNode = {
    nodeType: 1,
    tagName: 'PRE',
    classList: { add() {}, remove() {} },
    attrs: {},
    children: [],
    childNodes: [{ nodeType: 3, nodeValue: codeText }],
    closest: () => null,
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector(sel) {
      if (sel === '[data-dsh-au-handoff-btn="1"]') {
        return this.children.find((c) => c.attrs?.['data-dsh-au-handoff-btn'] === '1') || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    appendChild(child) { this.children.push(child); },
  };
  const fakeDoc = {
    head: { appendChild() {} },
    body: {
      querySelectorAll: (sel) => (sel === 'pre' ? [preNode] : []),
    },
    getElementById: () => ({ textContent: '' }),
    createElement: (tag) => {
      const listeners = {};
      return {
        tagName: tag.toUpperCase(),
        attrs: {},
        style: {},
        className: '',
        classList: { add(c) { this.className += ` ${c}`; } },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] ?? null; },
        addEventListener(type, fn) { listeners[type] = fn; },
        click() { listeners.click?.({ preventDefault() {}, stopPropagation() {} }); },
      };
    },
    querySelectorAll: (sel) => (sel === 'pre' ? [preNode] : []),
  };

  const controlledEnv = loadSessionHandoffClient({ controlled: true, doc: fakeDoc });
  const disposeButtons = controlledEnv.client.installCodeBlockButtons({}, fakeDoc);
  assert.equal(preNode.children.length, 1);
  // 重复扫描不重复注入
  controlledEnv.client.installCodeBlockButtons({}, fakeDoc);
  assert.equal(preNode.children.length, 1);

  preNode.children[0].click();
  assert.equal(controlledEnv.topMessages.length, 1);
  assert.deepEqual(controlledEnv.topMessages[0].msg, {
    source: 'dsh-au',
    type: 'dsh-au:open-handoff-modal',
    text: 'npm test',
  });
  disposeButtons();

  // 顶层桥接收消息并打开弹窗
  const topEnv = loadSessionHandoffClient({
    remoteWorkspacesClient: {
      helpers: {
        resolveDeviceIdFromMessageSource: () => 'example-laptop',
      },
    },
  });
  const disposeBridge = topEnv.client.installTopModalMessageBridge();
  topEnv.emitWindow('message', {
    source: {},
    data: { source: 'dsh-au', type: 'dsh-au:open-handoff-modal', text: 'npm test' },
  });
  // 验证 Overlay 在打开状态能正常渲染
  const tree = topEnv.client.Overlay({});
  assert.ok(tree);

  topEnv.client.closeModal();
  const closedTree = topEnv.client.Overlay({});
  assert.equal(closedTree, null);
  disposeBridge();

  // 目标设备与工作区辅助函数（对齐后端 listHandoffTargets 的 deviceName 与 recommendedWorkspaceId 字段）
  const targets = topEnv.client.helpers.normalizeHandoffTargets({
    localDeviceId: 'dev-local',
    devices: [
      { deviceId: 'dev-remote-off', deviceName: '离线机', online: false, workspaces: [] },
      {
        deviceId: 'dev-remote-on',
        deviceName: '远程Mac',
        online: true,
        recommendedWorkspaceId: 'ws-remote-match',
        workspaces: [
          { workspaceId: 'ws-remote-other', title: 'other', path: '/Users/demo/other' },
          { workspaceId: 'ws-remote-match', title: 'demo-sync-repo', path: '/Users/demo/demo-sync-repo' },
        ],
      },
      {
        deviceId: 'dev-local',
        deviceName: '本机',
        isLocal: true,
        workspaces: [
          { workspaceId: 'ws-a', title: 'demo-workspace', path: '/demo/workspace' },
          { workspaceId: 'default-workspace', title: 'default-workspace', isDefault: true },
        ],
      },
    ],
  });
  assert.equal(targets[0].isLocal, true);
  assert.equal(targets[0].name, '本机');
  const remoteOn = targets.find((t) => t.deviceId === 'dev-remote-on');
  const remoteOff = targets.find((t) => t.deviceId === 'dev-remote-off');
  assert.equal(remoteOff.online, false);
  assert.equal(remoteOff.name, '离线机');
  assert.equal(topEnv.client.helpers.resolveDefaultWorkspaceId(targets[0], 'ws-a'), 'ws-a');
  assert.equal(topEnv.client.helpers.resolveDefaultWorkspaceId(remoteOn, 'ws-a'), 'ws-remote-match');
  assert.equal(
    topEnv.client.helpers.resolveDefaultWorkspaceId(
      { ...remoteOn, recommendedWorkspaceId: '' },
      'ws-a',
      { path: '/demo/work/demo-sync-repo' }
    ),
    'ws-remote-match'
  );
  assert.equal(topEnv.client.helpers.filterWorkspaces(targets[0].workspaces, 'demo').length, 1);
  assert.equal(topEnv.client.helpers.filterWorkspaces(targets[0].workspaces, 'missing').length, 0);

  // 模型目录归一化应保留 defaultModel 具体名称与 currentMatch
  const modalCatalog = topEnv.client.helpers.normalizeCatalogForModal({
    groups: [
      {
        id: 'prov-a',
        name: 'Provider A',
        models: [
          { id: 'model-1', name: 'Model One', reasoning: { efforts: ['low', 'high'], defaultEffort: 'high' } },
          { id: 'model-2', name: 'Model Two' },
        ],
      },
    ],
    default: { provider: 'prov-a', model: 'model-2' },
    currentMatch: { provider: 'prov-a', model: 'model-1', name: 'Model One', defaultEffort: 'high' },
  });
  assert.equal(modalCatalog.defaultModel.label, 'Model Two');
  assert.equal(modalCatalog.currentMatch.model, 'model-1');
  assert.equal(modalCatalog.currentMatch.label, 'Model One');
});

test('6. resolveDefaultWorkspaceId：前端 UUID + 后端路径作 workspaceId + recommendedWorkspaceId 兜底默认工作区时，本机与远程均命中匹配工作区', () => {
  const { client } = loadSessionHandoffClient();
  const { normalizeHandoffTargets, resolveDefaultWorkspaceId } = client.helpers;

  const targets = normalizeHandoffTargets({
    localDeviceId: 'dev-local',
    devices: [
      {
        deviceId: 'dev-local',
        deviceName: '本机',
        isLocal: true,
        recommendedWorkspaceId: 'default-workspace',
        workspaces: [
          { workspaceId: 'default-workspace', title: 'default-workspace', path: '/workspaces/default-workspace', isDefault: true },
          { workspaceId: '/workspaces/other-repo', title: 'other-repo', path: '/workspaces/other-repo' },
          { workspaceId: '/workspaces/demo-workspace', title: 'demo-workspace', path: '/workspaces/demo-workspace' },
        ],
      },
      {
        deviceId: 'dev-remote',
        deviceName: '远程工作站',
        isLocal: false,
        online: true,
        recommendedWorkspaceId: 'remote-default-id',
        workspaces: [
          { workspaceId: 'remote-default-id', title: 'default-workspace', path: '/Users/demo/default', isDefault: true },
          { workspaceId: 'ws-remote-other', title: 'other', path: '/Users/demo/other' },
          { workspaceId: 'ws-remote-demo', title: 'demo-workspace', path: '/Users/demo/demo-workspace' },
        ],
      },
    ],
  });

  const localTarget = targets.find((t) => t.isLocal);
  const remoteTarget = targets.find((t) => !t.isLocal);

  // 本机：前端为 UUID，后端列表以路径为 workspaceId 且 recommendedWorkspaceId 兜底 default-workspace，必须通过 fallbackHint 命中 demo-workspace
  assert.equal(
    resolveDefaultWorkspaceId(localTarget, '4bc1ae02-95b8-4b9b-a40e-4b629c2ea324', { path: '/workspaces/demo-workspace' }),
    '/workspaces/demo-workspace',
  );

  // 本机：candidate 本身为带尾部斜杠的路径时也应直接命中非默认工作区
  assert.equal(
    resolveDefaultWorkspaceId(localTarget, '/workspaces/demo-workspace/', null),
    '/workspaces/demo-workspace',
  );

  // 远程：recommendedWorkspaceId 兜底为 defaultWorkspaceItem.workspaceId 时，不得截胡 fallbackHint
  assert.equal(
    resolveDefaultWorkspaceId(remoteTarget, '4bc1ae02-95b8-4b9b-a40e-4b629c2ea324', { path: '/workspaces/demo-workspace' }),
    'ws-remote-demo',
  );

  // 仅当未命中任何非默认工作区且 candidate 显式命中默认工作区时，才返回 __default__
  assert.equal(
    resolveDefaultWorkspaceId(remoteTarget, '', { path: '/workspaces/not-exist' }),
    '__default__',
  );
});

test('7. ctx.workspaces / ctx.modelDirectories 访问抛错时仍通过安全读取获取本机工作区与模型，且跳过 __dshAuRemote 桥接项', async () => {
  const { client } = loadSessionHandoffClient();
  assert.equal(typeof client.helpers.readCurrentLocalWorkspaceCwd, 'function');
  assert.equal(typeof client.helpers.readCurrentLocalSessionModel, 'function');

  const wsSnapshot = {
    current: '',
    items: [
      {
        workspaceId: 'dsh-au-remote:dev-remote:ws-remote-1',
        __dshAuRemote: true,
        path: '/remote/should-be-skipped',
        sessionIds: ['local-s1'],
      },
      {
        workspaceId: '4bc1ae02-local-uuid',
        path: '/workspaces/demo-workspace',
        sessionIds: ['local-s1'],
      },
    ],
  };
  const sessSnapshot = {
    current: 'local-s1',
    byId: {
      'local-s1': { id: 'local-s1', retainedBy: { mainView: 1 }, workspaceId: '4bc1ae02-local-uuid' },
    },
  };
  const uiWorkspace = {
    workspaces: { list: { getSnapshot: () => wsSnapshot } },
    sessions: { list: { getSnapshot: () => sessSnapshot } },
  };
  const modelDirectories = {
    directoryFor: (sid) => ({
      load: async () => (sid === 'local-s1'
        ? { current: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' } }
        : null),
    }),
  };

  const cordisLikeCtx = {
    get(name) {
      if (name === 'uiWorkspace') return uiWorkspace;
      if (name === 'sessions') return uiWorkspace.sessions;
      if (name === 'modelDirectories') return modelDirectories;
      return undefined;
    },
  };
  Object.defineProperty(cordisLikeCtx, 'workspaces', {
    get() { throw new Error('cannot access workspaces without inject'); },
  });
  Object.defineProperty(cordisLikeCtx, 'modelDirectories', {
    get() { throw new Error('cannot access modelDirectories without inject'); },
  });

  assert.equal(client.helpers.readCurrentLocalWorkspaceId({ ctx: cordisLikeCtx }), '4bc1ae02-local-uuid');
  assert.equal(client.helpers.readCurrentLocalWorkspaceCwd({ ctx: cordisLikeCtx }), '/workspaces/demo-workspace');
  assert.deepEqual(
    await client.helpers.readCurrentLocalSessionModel({ ctx: cordisLikeCtx }),
    { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
  );
});

test('8. 受控远程 iframe 点击「新对话」附带 cwd/workspaceId，顶层桥接优先使用该上下文查询与匹配工作区', async () => {
  const preNode = {
    nodeType: 1,
    tagName: 'PRE',
    classList: { add() {}, remove() {} },
    attrs: {},
    children: [],
    childNodes: [{ nodeType: 3, nodeValue: 'npm test' }],
    closest: () => null,
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector(sel) {
      if (sel === '[data-dsh-au-handoff-btn="1"]') {
        return this.children.find((c) => c.attrs?.['data-dsh-au-handoff-btn'] === '1') || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    appendChild(child) { this.children.push(child); },
  };
  const fakeDoc = {
    head: { appendChild() {} },
    body: { querySelectorAll: (sel) => (sel === 'pre' ? [preNode] : []) },
    getElementById: () => ({ textContent: '' }),
    createElement: (tag) => {
      const listeners = {};
      return {
        tagName: tag.toUpperCase(),
        attrs: {},
        style: {},
        className: '',
        classList: { add(c) { this.className += ` ${c}`; } },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] ?? null; },
        addEventListener(type, fn) { listeners[type] = fn; },
        click() { listeners.click?.({ preventDefault() {}, stopPropagation() {} }); },
      };
    },
    querySelectorAll: (sel) => (sel === 'pre' ? [preNode] : []),
  };

  const controlledCtx = {
    get(name) {
      if (name === 'uiWorkspace') {
        return {
          workspaces: {
            list: {
              getSnapshot: () => ({
                current: 'ws-remote-active',
                items: [{ workspaceId: 'ws-remote-active', path: '/Users/demo/demo-workspace' }],
              }),
            },
          },
        };
      }
      return undefined;
    },
  };
  Object.defineProperty(controlledCtx, 'workspaces', {
    get() { throw new Error('cannot access workspaces without inject'); },
  });

  const controlledEnv = loadSessionHandoffClient({ controlled: true, doc: fakeDoc });
  const disposeButtons = controlledEnv.client.installCodeBlockButtons(controlledCtx, fakeDoc);
  preNode.children[0].click();
  assert.deepEqual(controlledEnv.topMessages[0].msg, {
    source: 'dsh-au',
    type: 'dsh-au:open-handoff-modal',
    text: 'npm test',
    cwd: '/Users/demo/demo-workspace',
    workspaceId: 'ws-remote-active',
  });
  disposeButtons();

  // 顶层接收消息并打开弹窗：优先使用受控端发来的 cwd / workspaceId 而非本机当前工作区
  const apiCalls = [];
  const effects = [];
  const stateValues = new Map();
  let stateIndex = 0;
  const statefulReact = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => {
      const idx = stateIndex++;
      if (!stateValues.has(idx)) stateValues.set(idx, typeof init === 'function' ? init() : init);
      const setter = (val) => {
        const next = typeof val === 'function' ? val(stateValues.get(idx)) : val;
        stateValues.set(idx, next);
      };
      return [stateValues.get(idx), setter];
    },
    useEffect: (fn) => { effects.push(fn); },
    useCallback: (fn) => fn,
    useRef: (val) => ({ current: val }),
    useMemo: (fn) => fn(),
  };

  const topEnv = loadSessionHandoffClient({
    react: statefulReact,
    remoteWorkspacesClient: {
      helpers: {
        resolveDeviceIdFromMessageSource: () => 'dev-remote',
      },
    },
    callApi: async (action, payload) => {
      apiCalls.push({ action, payload });
      if (action === 'listHandoffTargets') {
        return {
          ok: true,
          localDeviceId: 'dev-local',
          devices: [
            {
              deviceId: 'dev-local',
              deviceName: '本机',
              isLocal: true,
              recommendedWorkspaceId: 'ws-local-demo',
              workspaces: [
                { workspaceId: 'ws-local-other', title: 'other-repo', path: '/workspaces/other-repo' },
                { workspaceId: 'ws-local-demo', title: 'demo-workspace', path: '/workspaces/demo-workspace' },
              ],
            },
            {
              deviceId: 'dev-remote',
              deviceName: '远程工作站',
              isLocal: false,
              online: true,
              recommendedWorkspaceId: 'remote-default',
              workspaces: [
                { workspaceId: 'remote-default', title: 'default-workspace', path: '/Users/demo/default', isDefault: true },
                { workspaceId: 'ws-remote-other', title: 'other', path: '/Users/demo/other' },
                { workspaceId: 'ws-remote-active', title: 'demo-workspace', path: '/Users/demo/demo-workspace' },
              ],
            },
          ],
        };
      }
      return { ok: true, catalog: { groups: [] }, shortcuts: [] };
    },
  });

  const disposeBridge = topEnv.client.installTopModalMessageBridge();
  topEnv.emitWindow('message', {
    source: {},
    data: controlledEnv.topMessages[0].msg,
  });

  const overlayTree = topEnv.client.Overlay({
    readLocalWorkspaceId: () => 'ws-local-other',
    readLocalWorkspaceCwd: () => '/workspaces/other-repo',
  });
  const modalNode = overlayTree.children.find((c) => c && typeof c.type === 'function');
  assert.ok(modalNode);
  stateIndex = 0;
  stateValues.clear();
  modalNode.type(modalNode.props);
  for (const eff of effects) eff();
  await new Promise((resolve) => setTimeout(resolve, 20));

  stateIndex = 0;
  const rerenderedModal = modalNode.type(modalNode.props);
  const findNodes = (node, pred, out = []) => {
    if (!node) return out;
    if (Array.isArray(node)) { node.forEach((n) => findNodes(n, pred, out)); return out; }
    if (typeof node === 'object') {
      if (pred(node)) out.push(node);
      findNodes(node.children, pred, out);
    }
    return out;
  };
  const wsOptions = findNodes(rerenderedModal, (n) => n.type === 'button' && n.props?.role === 'option' && String(n.props?.className || '').includes('dsh-au-handoff-ws-item'));
  const selectedWsOption = wsOptions.find((b) => b.props['aria-selected'] === true);
  const readText = (node) => {
    if (Array.isArray(node)) return node.map(readText).join(' ');
    if (!node || typeof node === 'boolean') return '';
    return typeof node === 'object' ? readText(node.children) : String(node);
  };

  const listCall = apiCalls.find((c) => c.action === 'listHandoffTargets');
  assert.deepEqual(listCall?.payload, { cwd: '/Users/demo/demo-workspace' });
  assert.ok(selectedWsOption, '应选中匹配的远程工作区');
  assert.match(readText(selectedWsOption), /demo-workspace/);
  disposeBridge();
});

test('9. 16-entry dsh-au-session-handoff inject 安全读取服务且跳过 __dshAuRemote；14a 正确挂载与清理 wsList.__dshAuOrigGetSnapshot', async () => {
  const code = build();
  let captured = null;
  const win = {
    name: '',
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
    location: { href: 'http://127.0.0.1:8722/' },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ ok: true }) }),
    __ModuleLoader__: { load(def) { captured = def; } },
  };
  const fakeReact = {
    createElement: (type, props, children) => ({ type, props: { ...(props || {}), children } }),
    Fragment: 'Fragment',
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (val) => ({ current: val }),
    useMemo: (fn) => fn(),
  };
  const fakeReactDom = {
    createPortal: (child, container) => ({ portal: child, container }),
    render: () => {},
    unmountComponentAtNode: () => {},
  };
  const fakeDoc = {
    documentElement: { setAttribute() {}, getAttribute: () => null },
    head: { appendChild() {} },
    body: { appendChild() {}, querySelectorAll: () => [] },
    getElementById: () => null,
    createElement: () => ({ id: '', textContent: '', setAttribute() {}, style: {} }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  new Function('window', 'document', 'navigator', 'localStorage', 'fetch', code)(
    win,
    fakeDoc,
    win.navigator,
    { getItem: () => null, setItem() {}, removeItem() {} },
    win.fetch,
  );
  const plugin = captured.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return fakeReactDom;
    throw new Error(`unexpected require: ${id}`);
  });

  const wsList = {
    getSnapshot: () => ({
      current: '',
      items: [
        { workspaceId: 'dsh-au-remote:r1:ws1', __dshAuRemote: true, path: '/remote/ws', sessionIds: ['local-s1'] },
        { workspaceId: '4bc1ae02-local-uuid', path: '/workspaces/demo-workspace', sessionIds: ['local-s1'] },
      ],
    }),
    subscribe: () => () => {},
  };
  const sessList = {
    getSnapshot: () => ({
      current: 'local-s1',
      byId: {
        'local-s1': { id: 'local-s1', retainedBy: { mainView: 1 }, workspaceId: '4bc1ae02-local-uuid' },
      },
    }),
    subscribe: () => () => {},
  };
  const uiWorkspace = { workspaces: { list: wsList }, sessions: { list: sessList } };
  const modelDirectories = {
    directoryFor: () => ({ load: async () => ({ current: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'medium' } }) }),
  };

  const registeredSlots = [];
  const cleanups = [];
  const ctx = {
    slots: {
      inject: (_slot, factory) => factory(),
      register: (meta, comp) => { registeredSlots.push({ meta, comp }); return () => {}; },
    },
    layout: { selectPanel() {}, toggleSidebar() {} },
    shortcuts: { register: () => () => {} },
    uiWorkspace,
    sessions: uiWorkspace.sessions,
    get(name) {
      if (name === 'uiWorkspace') return uiWorkspace;
      if (name === 'sessions') return uiWorkspace.sessions;
      if (name === 'modelDirectories') return modelDirectories;
      if (name === 'layout') return this.layout;
      return undefined;
    },
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') cleanups.push(dispose);
      return dispose;
    },
  };
  Object.defineProperty(ctx, 'workspaces', {
    get() { throw new Error('cannot access workspaces without inject'); },
  });
  Object.defineProperty(ctx, 'modelDirectories', {
    get() { throw new Error('cannot access modelDirectories without inject'); },
  });

  const origWsGet = wsList.getSnapshot;
  plugin.apply(ctx);
  const handoffSlot = registeredSlots.find((s) => s.meta?.id === 'dsh-au-session-handoff');
  assert.ok(handoffSlot);
  const hostActions = handoffSlot.meta.inject();

  assert.equal(typeof wsList.__dshAuOrigGetSnapshot, 'function');
  assert.notEqual(wsList.getSnapshot, origWsGet);
  assert.equal(hostActions.readLocalWorkspaceId(), '4bc1ae02-local-uuid');
  assert.equal(hostActions.readLocalWorkspaceCwd(), '/workspaces/demo-workspace');
  assert.deepEqual(
    await hostActions.readLocalSessionModel(),
    { provider: 'provider-a', model: 'model-a', reasoningEffort: 'medium' },
  );

  for (const fn of cleanups.reverse()) {
    try { fn(); } catch {}
  }
  assert.equal(wsList.__dshAuOrigGetSnapshot, undefined);
  assert.equal(wsList.getSnapshot().items.length, 2);
});

test('10. buildOrderedWorkspaceOptions 将当前匹配工作区置顶到第一位（排在默认工作区之前）', () => {
  const env = loadSessionHandoffClient();
  const defaultWs = { workspaceId: 'default-ws', title: '默认工作区', path: '/default', isDefault: true };
  const list = [
    { workspaceId: '/workspaces/alpha', title: 'alpha', path: '/workspaces/alpha', isDefault: false },
    { workspaceId: '/workspaces/beta', title: 'beta', path: '/workspaces/beta', isDefault: false },
    { workspaceId: '/workspaces/gamma', title: 'gamma', path: '/workspaces/gamma', isDefault: false },
  ];

  const pinned = env.client.helpers.buildOrderedWorkspaceOptions(list, defaultWs, '/workspaces/gamma');
  assert.deepEqual(
    pinned.map((item) => item.key),
    ['/workspaces/gamma', '__default__', '/workspaces/alpha', '/workspaces/beta'],
  );
  assert.equal(pinned[0].isDefaultOption, false);
  assert.equal(pinned[1].isDefaultOption, true);

  const fallbackDefault = env.client.helpers.buildOrderedWorkspaceOptions(list, defaultWs, '__default__');
  assert.deepEqual(
    fallbackDefault.map((item) => item.key),
    ['__default__', '/workspaces/alpha', '/workspaces/beta', '/workspaces/gamma'],
  );

  const missingPreferred = env.client.helpers.buildOrderedWorkspaceOptions(
    env.client.helpers.filterWorkspaces(list, 'alpha'),
    defaultWs,
    '/workspaces/gamma',
  );
  assert.deepEqual(
    missingPreferred.map((item) => item.key),
    ['__default__', '/workspaces/alpha'],
  );
});

test('11. locateCodeBlockButtonMount 优先识别 DSH 原生 [data-code-block-banner] 顶栏并插在折行/复制按钮左侧', () => {
  const env = loadSessionHandoffClient();
  const wrapBtn = { tagName: 'BUTTON', getAttribute: () => null };
  const copyBtn = { tagName: 'BUTTON', getAttribute: () => null };
  const actionsRow = { tagName: 'DIV', children: [wrapBtn, copyBtn] };
  wrapBtn.parentElement = actionsRow;
  copyBtn.parentElement = actionsRow;
  const banner = {
    tagName: 'DIV',
    querySelectorAll: (sel) => (sel === 'button' ? [wrapBtn, copyBtn] : []),
  };
  const contentWrap = { tagName: 'DIV' };
  const pre = {
    tagName: 'PRE',
    children: [],
    parentElement: contentWrap,
    previousElementSibling: null,
    contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: (sel) => (sel === '[data-code-block-content]' ? contentWrap : null),
  };
  const cardHost = {
    tagName: 'DIV',
    querySelectorAll: (sel) => (sel === 'pre' ? [pre] : []),
    querySelector: (sel) => (sel === '[data-code-block-banner]' ? banner : null),
  };
  contentWrap.parentElement = cardHost;

  const mount = env.client.helpers.locateCodeBlockButtonMount(pre);
  assert.equal(mount.mode, 'inline');
  assert.equal(mount.container, actionsRow);
  assert.equal(mount.beforeNode, wrapBtn);
});
