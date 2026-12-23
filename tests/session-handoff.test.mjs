import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import dgram from 'node:dgram';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { createSessionHandoffService } from '../lib/session-handoff.js';
import { apply } from '../lib/index.js';

function createBaseCatalog() {
  return {
    default: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'medium' },
    groups: [
      {
        id: 'dsh-au-ext-bridge',
        name: 'Internal Bridge',
        models: [{ id: 'bridge-default', name: 'Bridge Default' }],
      },
      {
        id: 'dsh-au-ext:demo-ext',
        name: 'Demo Extension',
        models: [{ id: 'ext-model', name: 'Ext Model' }],
      },
      {
        id: 'provider-a',
        name: 'Provider A',
        models: [
          {
            id: 'model-a',
            name: 'Model A',
            description: 'extra-field-should-be-stripped',
            reasoning: {
              efforts: [
                { id: 'low', name: 'Low' },
                { id: 'medium', name: 'Medium' },
                { id: 'high', name: 'High' },
              ],
              defaultEffort: 'medium',
            },
          },
          {
            id: 'model-b',
            name: 'Model B',
          },
        ],
      },
    ],
  };
}

test('listTargets 聚合本机与在线/离线远程设备工作区，降级 native list，且不包含已有会话', async () => {
  const requestedDevices = [];
  const runtimeBridge = {
    getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
    listLocalWorkspaces: async () => [
      {
        workspaceId: 'ws-local-default',
        title: 'default-workspace',
        rawTitle: 'default-workspace',
        path: '/workspaces/default-workspace',
        sessions: [{ sessionId: 'old-local-session', title: '旧会话' }],
      },
      {
        workspaceId: 'ws-local-app',
        title: 'demo-workspace',
        path: '/workspaces/demo-workspace',
        sessions: [{ sessionId: 'old-local-session-2', title: '旧会话2' }],
      },
    ],
    getDevices: async () => [
      { deviceId: 'demo-remote-todo', name: 'demo-workstation', online: true, status: 'idle' },
      { deviceId: 'demo-remote-cards', name: 'demo-server', online: true, status: 'busy' },
      { deviceId: 'demo-remote-native', name: 'demo-mini', online: true, status: 'done' },
      { deviceId: 'demo-remote-offline', name: 'demo-tablet', online: false, status: 'offline' },
      { deviceId: 'demo-remote-broken', name: 'demo-broken', online: true, status: 'idle' },
    ],
    requestDevice: async (deviceId, path, body) => {
      requestedDevices.push({ deviceId, path, action: body?.action, method: body?.method });
      if (deviceId === 'demo-remote-todo' && path === '/dsh-au-todo/api') {
        return {
          ok: true,
          workspaces: [
            {
              workspaceId: 'ws-r1',
              title: 'remote-project',
              path: '/workspaces/remote-project',
              sessions: [{ sessionId: 'remote-session-1', title: '不应该返回' }],
            },
          ],
        };
      }
      if (deviceId === 'demo-remote-cards' && path === '/dsh-au-todo/api') {
        return {
          ok: true,
          cards: [
            {
              sessionId: 'card-1',
              workspaceId: 'ws-cards-1',
              workspace: 'cards-app',
              cwd: '/workspaces/cards-app',
            },
            {
              sessionId: 'card-2',
              workspace: 'cards-app',
              cwd: '/workspaces/cards-app',
            },
          ],
        };
      }
      if (deviceId === 'demo-remote-native') {
        if (path === '/dsh-au-todo/api') return { ok: false, httpStatus: 404, error: 'Not Found' };
        if (path === '/api/session/list') {
          return {
            type: 'server-response',
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                items: [
                  {
                    sessionId: 'nat-1',
                    cwd: '/workspaces/native-app',
                    workspaceId: 'ws-nat-1',
                  },
                  {
                    sessionId: 'nat-sub',
                    origin: 'subagent',
                    cwd: '/workspaces/subagent-ignored',
                  },
                  {
                    sessionId: 'nat-arch',
                    archived: true,
                    cwd: '/workspaces/archived-ignored',
                  },
                ],
              },
            },
          };
        }
      }
      if (deviceId === 'demo-remote-broken') {
        throw new Error('network timeout');
      }
      return { ok: false, error: 'unexpected' };
    },
  };

  const service = createSessionHandoffService({ ctx: {}, runtimeBridge });
  const res = await service.listTargets();

  assert.equal(res.ok, true);
  assert.equal(res.localDeviceId, 'demo-local');
  assert.equal(res.devices.length, 6);

  // 第一项始终是本机
  assert.deepEqual(res.devices[0], {
    deviceId: 'demo-local',
    deviceName: 'demo-laptop',
    isLocal: true,
    online: true,
    recommendedWorkspaceId: 'ws-local-default',
    workspaces: [
      {
        workspaceId: 'ws-local-default',
        title: '默认工作区',
        path: '/workspaces/default-workspace',
        isDefault: true,
      },
      {
        workspaceId: 'ws-local-app',
        title: 'demo-workspace',
        path: '/workspaces/demo-workspace',
        isDefault: false,
      },
    ],
  });

  // 离线设备不发起网络请求且工作区为空
  const offline = res.devices.find((d) => d.deviceId === 'demo-remote-offline');
  assert.deepEqual(offline, {
    deviceId: 'demo-remote-offline',
    deviceName: 'demo-tablet',
    isLocal: false,
    online: false,
    recommendedWorkspaceId: '',
    workspaces: [],
  });
  assert.equal(requestedDevices.some((r) => r.deviceId === 'demo-remote-offline'), false);

  // 兼容 workspaces 与 cards 返回
  assert.deepEqual(res.devices[1].workspaces, [
    { workspaceId: 'ws-r1', title: 'remote-project', path: '/workspaces/remote-project', isDefault: false },
  ]);
  assert.deepEqual(res.devices[2].workspaces, [
    { workspaceId: 'ws-cards-1', title: 'cards-app', path: '/workspaces/cards-app', isDefault: false },
  ]);

  // 404 降级 /api/session/list 按 cwd 聚合，排除 subagent 与 archived
  assert.deepEqual(res.devices[3].workspaces, [
    { workspaceId: 'ws-nat-1', title: 'native-app', path: '/workspaces/native-app', isDefault: false },
  ]);

  // 单台设备失败不阻塞其他设备
  assert.deepEqual(res.devices[5], {
    deviceId: 'demo-remote-broken',
    deviceName: 'demo-broken',
    isLocal: false,
    online: true,
    recommendedWorkspaceId: '',
    workspaces: [],
  });

  // 确认绝不包含任何会话字段
  assert.equal(JSON.stringify(res).includes('sessions'), false);
  assert.equal(JSON.stringify(res).includes('old-local-session'), false);
  assert.equal(JSON.stringify(res).includes('remote-session-1'), false);

  // 本机空工作区时不伪造假 workspaceId
  const emptyBridge = {
    getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
    listLocalWorkspaces: async () => [],
    getDevices: async () => [],
  };
  const emptyService = createSessionHandoffService({ ctx: {}, runtimeBridge: emptyBridge });
  const emptyTargets = await emptyService.listTargets();
  assert.deepEqual(emptyTargets.devices[0].workspaces, []);
});

test('getModelCatalog 读取本机与远程目录、过滤 dsh-au-ext-bridge 并筛选命中快捷槽位', async () => {
  const shortcutsConfig = {
    modelShortcuts: {
      slots: [
        { provider: 'provider-a', model: 'model-a', label: '主力推理', reasoningEffort: 'high' },
        { provider: 'provider-a', model: 'model-a', label: '不存在的强度', reasoningEffort: 'ultra' },
        { provider: 'dsh-au-ext-bridge', model: 'bridge-default', label: '应被过滤' },
        { provider: 'provider-b', model: 'missing-model', label: '跨设备失效项' },
        { provider: 'provider-a', model: 'model-b' },
      ],
    },
  };

  const localCtx = {
    get(name) {
      if (name === 'sessionController') {
        return {
          modelCatalog: async () => ({
            ok: true,
            value: {
              ...createBaseCatalog(),
              default: { provider: 'dsh-au-ext-bridge', model: 'bridge-default' },
            },
          }),
        };
      }
      return null;
    },
  };

  const runtimeBridge = {
    getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
    getDevices: async () => [
      { deviceId: 'demo-remote-1', name: 'demo-workstation', online: true },
      { deviceId: 'demo-remote-off', name: 'demo-offline', online: false },
      { deviceId: 'demo-remote-old', name: 'demo-old', online: true },
    ],
    requestDevice: async (deviceId, path, body) => {
      if (deviceId === 'demo-remote-1') {
        assert.equal(path, '/api');
        assert.equal(body.type, 'client-request');
        assert.ok(body.method === 'models/catalog' || body.method === 'session/modelCatalog');
        assert.deepEqual(body.payload, { args: {} });
        if (body.method === 'models/catalog') {
          return {
            type: 'server-response',
            rpcId: body.rpcId,
            result: { ok: false, error: { code: 'METHOD_NOT_FOUND', message: 'unknown method models/catalog' } },
          };
        }
        return {
          type: 'server-response',
          rpcId: body.rpcId,
          result: { ok: true, value: createBaseCatalog() },
        };
      }
      if (deviceId === 'demo-remote-old') {
        return { ok: false, httpStatus: 404, error: 'Not Found' };
      }
      return { ok: false, error: 'unknown' };
    },
  };

  const service = createSessionHandoffService({
    ctx: localCtx,
    runtimeBridge,
    readModelShortcuts: () => shortcutsConfig,
  });

  // 本机目录读取与过滤
  const localCatalog = await service.getModelCatalog();
  assert.equal(localCatalog.ok, true);
  assert.equal(localCatalog.deviceId, 'demo-local');
  assert.equal(localCatalog.isLocal, true);
  assert.equal(localCatalog.catalog.groups.some((g) => g.id === 'dsh-au-ext-bridge'), false);
  // 扩展模型提供方只服务各自的转接会话，交接目录同样过滤
  assert.equal(localCatalog.catalog.groups.some((g) => g.id.startsWith('dsh-au-ext:')), false);
  // default 原先指向被过滤的 dsh-au-ext-bridge，清洗后应为 null
  assert.equal(localCatalog.catalog.default, null);
  assert.equal(localCatalog.catalog.groups[0].models[0].description, undefined);
  assert.deepEqual(localCatalog.shortcuts, [
    { number: 1, label: '主力推理', provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
    { number: 5, label: 'Model B', provider: 'provider-a', model: 'model-b' },
  ]);

  // 远程目录读取
  const remoteCatalog = await service.getModelCatalog({ deviceId: 'demo-remote-1' });
  assert.equal(remoteCatalog.ok, true);
  assert.equal(remoteCatalog.deviceId, 'demo-remote-1');
  assert.equal(remoteCatalog.isLocal, false);
  assert.equal(remoteCatalog.catalog.groups.some((g) => g.id === 'dsh-au-ext-bridge'), false);
  assert.deepEqual(remoteCatalog.catalog.default, {
    provider: 'provider-a',
    model: 'model-a',
    reasoningEffort: 'medium',
  });
  assert.equal(remoteCatalog.shortcuts.length, 2);

  // 离线设备与不支持 404
  const offlineRes = await service.getModelCatalog({ deviceId: 'demo-remote-off' });
  assert.equal(offlineRes.ok, false);
  assert.ok(offlineRes.status >= 400);

  const unsupportedRes = await service.getModelCatalog({ deviceId: 'demo-remote-old' });
  assert.equal(unsupportedRes.ok, false);
  assert.equal(unsupportedRes.status, 501);
});

test('createAndSendNewSession 拒绝传入 sessionId 并校验 text 与 selection', async () => {
  let createCalled = 0;
  let sendCalled = 0;
  const service = createSessionHandoffService({
    ctx: {
      sessionController: {
        create: async () => { createCalled += 1; return { sessionId: 's-1' }; },
      },
    },
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
      sendTodo: async () => { sendCalled += 1; return { ok: true }; },
    },
  });

  const withSessionId = await service.createAndSendNewSession({
    sessionId: 'existing-session-1',
    text: 'hello',
  });
  assert.deepEqual(withSessionId, {
    ok: false,
    status: 400,
    error: '仅支持新建对话，不支持向已有对话发送',
  });

  const emptyText = await service.createAndSendNewSession({ text: '   ' });
  assert.equal(emptyText.ok, false);
  assert.equal(emptyText.status, 400);

  const badSelection = await service.createAndSendNewSession({
    text: 'hello',
    selection: { provider: 'provider-a', model: '' },
  });
  assert.equal(badSelection.ok, false);
  assert.equal(badSelection.status, 400);

  const emptyEffort = await service.createAndSendNewSession({
    text: 'hello',
    selection: { provider: 'provider-a', model: 'model-a', reasoningEffort: '  ' },
  });
  assert.equal(emptyEffort.ok, false);
  assert.equal(emptyEffort.status, 400);

  assert.equal(createCalled, 0);
  assert.equal(sendCalled, 0);
});

test('本机创建 → 选模（含 reasoningEffort）→ 发送成功 + pendingNavigation TTL 与 ACK', async () => {
  let currentNow = 1_000_000;
  const createPayloads = [];
  const selectPayloads = [];
  const sendCalls = [];

  const ctx = {
    get(name) {
      if (name === 'workspaceRegistry') {
        return {
          list: () => [{ workspaceId: 'ws-real-demo', path: '/workspaces/demo-workspace' }],
        };
      }
      if (name === 'sessionController') {
        return {
          create: async (payload) => {
            createPayloads.push(payload);
            return { sessionId: 'local-session-1', workspaceId: payload.workspaceId || '' };
          },
          selectModel: async (payload) => {
            selectPayloads.push(payload);
            return { ok: true, selected: { provider: payload.provider, model: payload.model, reasoningEffort: payload.reasoningEffort } };
          },
        };
      }
      return null;
    },
  };

  const runtimeBridge = {
    getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
    sendTodo: async (sessionId, text, options) => {
      sendCalls.push({ sessionId, text, options });
      return { ok: true };
    },
  };

  const service = createSessionHandoffService({
    ctx,
    runtimeBridge,
    now: () => currentNow,
    navigationTtlMs: 30_000,
  });

  // 传假 workspaceId 'default' 时应被忽略，通过 cwd 解析真实 ws-real-demo
  const res = await service.createAndSendNewSession({
    deviceId: 'local',
    workspaceId: 'default',
    cwd: '/workspaces/demo-workspace/',
    text: '  请开始分析  ',
    selection: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
    requestId: 'req-local-1',
  });

  assert.equal(res.ok, true);
  assert.equal(res.deviceId, 'demo-local');
  assert.equal(res.deviceName, 'demo-laptop');
  assert.equal(res.isLocal, true);
  assert.equal(res.workspaceId, 'ws-real-demo');
  assert.equal(res.sessionId, 'local-session-1');
  assert.deepEqual(res.selection, { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' });
  assert.equal(res.autoOpen, true);
  assert.ok(res.navId);

  assert.deepEqual(createPayloads, [{ workspaceId: 'ws-real-demo' }]);
  assert.deepEqual(selectPayloads, [{
    sessionId: 'local-session-1',
    provider: 'provider-a',
    model: 'model-a',
    reasoningEffort: 'high',
  }]);
  assert.deepEqual(sendCalls, [{
    sessionId: 'local-session-1',
    text: '请开始分析',
    options: { requestId: 'req-local-1' },
  }]);

  // pendingNavigation 浅拷贝与 TTL 校验
  const nav = service.getPendingNavigation();
  assert.equal(nav.id, res.navId);
  assert.equal(nav.sessionId, 'local-session-1');
  assert.equal(nav.createdAt, 1_000_000);
  assert.equal(nav.expiresAt, 1_030_000);
  nav.sessionId = 'mutated';
  assert.equal(service.getPendingNavigation().sessionId, 'local-session-1');

  // ACK 校验：错误 navId 不清空，正确 navId 清空
  assert.deepEqual(service.ackPendingNavigation('wrong-id'), { ok: true, cleared: false });
  assert.ok(service.getPendingNavigation());
  assert.deepEqual(service.ackPendingNavigation(res.navId), { ok: true, cleared: true });
  assert.equal(service.getPendingNavigation(), null);

  // 验证 TTL 自动过期清空 + autoOpen: false 不生成导航
  const res2 = await service.createAndSendNewSession({
    text: 'second',
    requestId: 'req-local-2',
    autoOpen: true,
  });
  assert.ok(service.getPendingNavigation());
  currentNow += 30_000;
  assert.equal(service.getPendingNavigation(), null);
  assert.ok(res2.navId);

  const res3 = await service.createAndSendNewSession({
    text: 'no auto open',
    requestId: 'req-local-3',
    autoOpen: false,
  });
  assert.equal(res3.autoOpen, false);
  assert.equal(res3.navId, '');
  assert.equal(service.getPendingNavigation(), null);
});

test('远程创建 → 选模 → 幂等发送成功 + 刷新远端', async () => {
  const calls = [];
  const refreshed = [];

  const runtimeBridge = {
    getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
    getDevices: async () => [{ deviceId: 'demo-remote-1', name: 'demo-workstation', online: true }],
    refreshDevice: async (deviceId) => { refreshed.push(deviceId); },
    requestDevice: async (deviceId, path, body) => {
      calls.push({ deviceId, path, body });
      if (path === '/api/workspace/create') {
        return {
          type: 'server-response',
          rpcId: body.rpcId,
          result: { ok: true, value: { workspace: { workspaceId: 'ws-remote-9' } } },
        };
      }
      if (path === '/api/session/create') {
        return {
          type: 'server-response',
          rpcId: body.rpcId,
          result: { ok: true, value: { sessionId: 'remote-session-9', workspaceId: 'ws-remote-9' } },
        };
      }
      if (path === '/api/settings/mutate') {
        return { type: 'server-response', rpcId: body.rpcId, result: { ok: true } };
      }
      if (path === '/api' && body.method === 'session/selectModel') {
        return {
          type: 'server-response',
          rpcId: body.rpcId,
          result: {
            ok: true,
            value: {
              selected: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
            },
          },
        };
      }
      if (path === '/api/session/prompt') {
        return { type: 'server-response', rpcId: body.rpcId, result: { ok: true } };
      }
      return { ok: false };
    },
  };

  const service = createSessionHandoffService({
    ctx: {},
    runtimeBridge,
    isFullAccessByDefault: () => true,
  });

  const res = await service.createAndSendNewSession({
    deviceId: 'demo-remote-1',
    cwd: '/workspaces/demo-app',
    text: '远程执行任务',
    selection: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
    requestId: 'req-remote-1',
  });

  // 等待微任务中的异步 settings/mutate 与 refreshDevice
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(res.ok, true);
  assert.equal(res.deviceId, 'demo-remote-1');
  assert.equal(res.deviceName, 'demo-workstation');
  assert.equal(res.isLocal, false);
  assert.equal(res.workspaceId, 'ws-remote-9');
  assert.equal(res.sessionId, 'remote-session-9');
  assert.deepEqual(res.selection, { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' });
  assert.ok(res.navId);

  const paths = calls.map((c) => c.path);
  assert.deepEqual(paths, [
    '/api/workspace/create',
    '/api/session/create',
    '/api/settings/mutate',
    '/api',
    '/api/session/prompt',
  ]);
  const selectCall = calls[3];
  assert.deepEqual(selectCall.body.payload.args.request, {
    sessionId: 'remote-session-9',
    provider: 'provider-a',
    model: 'model-a',
    reasoningEffort: 'high',
  });
  const promptCall = calls[4];
  assert.deepEqual(promptCall.body.payload.args.request, {
    requestId: 'dsh-au-handoff:remote-session-9:req-remote-1',
    sessionId: 'remote-session-9',
    mode: 'queue',
    content: [{ type: 'text', text: '远程执行任务' }],
  });
  assert.deepEqual(refreshed, ['demo-remote-1']);
});

test('本机与远程选模失败时立即中止且绝不调用发送接口', async () => {
  let localSendCount = 0;
  const localService = createSessionHandoffService({
    ctx: {
      sessionController: {
        create: async () => ({ sessionId: 'local-fail-s1' }),
        selectModel: async () => ({ ok: false, error: 'model unavailable' }),
      },
    },
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
      sendTodo: async () => {
        localSendCount += 1;
        return { ok: true };
      },
    },
  });

  const localFail = await localService.createAndSendNewSession({
    text: 'should not send',
    selection: { provider: 'provider-a', model: 'model-a' },
  });
  assert.equal(localFail.ok, false);
  assert.equal(localFail.status, 502);
  assert.equal(localFail.stage, 'select_model');
  assert.equal(localFail.sessionId, 'local-fail-s1');
  assert.equal(localSendCount, 0);

  let remotePromptCount = 0;
  const remoteService = createSessionHandoffService({
    ctx: {},
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
      getDevices: async () => [{ deviceId: 'demo-remote-1', name: 'demo-workstation', online: true }],
      requestDevice: async (_deviceId, path, body) => {
        if (path === '/api/session/create') {
          return {
            type: 'server-response',
            rpcId: body.rpcId,
            result: { ok: true, value: { sessionId: 'remote-fail-s1' } },
          };
        }
        if (path === '/api' && body.method === 'session/selectModel') {
          return {
            type: 'server-response',
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: { selected: { provider: 'provider-a', model: 'other-model' } },
            },
          };
        }
        if (path === '/api/session/prompt') {
          remotePromptCount += 1;
          return { type: 'server-response', rpcId: body.rpcId, result: { ok: true } };
        }
        return { ok: false };
      },
    },
  });

  const remoteFail = await remoteService.createAndSendNewSession({
    deviceId: 'demo-remote-1',
    text: 'should not prompt',
    selection: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
  });
  assert.equal(remoteFail.ok, false);
  assert.equal(remoteFail.status, 502);
  assert.equal(remoteFail.stage, 'select_model');
  assert.equal(remoteFail.sessionId, 'remote-fail-s1');
  assert.equal(remotePromptCount, 0);
});

test('相同 requestId 幂等去重不重复创建会话与发送消息', async () => {
  let createCalls = 0;
  let sendCalls = 0;
  const service = createSessionHandoffService({
    ctx: {
      sessionController: {
        create: async () => {
          createCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 15));
          return { sessionId: `s-${createCalls}` };
        },
        selectModel: async (payload) => ({
          ok: true,
          selected: { provider: payload.provider, model: payload.model },
        }),
      },
    },
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'demo-local', name: 'demo-laptop' }),
      sendTodo: async () => {
        sendCalls += 1;
        return { ok: true };
      },
    },
  });

  // 并发触发两次相同 requestId
  const [first, second] = await Promise.all([
    service.createAndSendNewSession({
      text: 'idempotent hello',
      selection: { provider: 'provider-a', model: 'model-a' },
      requestId: 'req-dedupe-1',
    }),
    service.createAndSendNewSession({
      text: 'idempotent hello',
      selection: { provider: 'provider-a', model: 'model-a' },
      requestId: 'req-dedupe-1',
    }),
  ]);

  assert.equal(first.ok, true);
  assert.equal(first.deduplicated, undefined);
  assert.equal(second.ok, true);
  assert.equal(second.deduplicated, true);
  assert.equal(second.sessionId, first.sessionId);
  assert.equal(second.navId, first.navId);

  // 完成后再次重试同一 requestId
  const third = await service.createAndSendNewSession({
    text: 'idempotent hello',
    selection: { provider: 'provider-a', model: 'model-a' },
    requestId: 'req-dedupe-1',
  });
  assert.equal(third.ok, true);
  assert.equal(third.deduplicated, true);
  assert.equal(third.sessionId, first.sessionId);
  assert.equal(createCalls, 1);
  assert.equal(sendCalls, 1);
});

test('远程 /api 返回 404 时自动回退到 /api/session/modelCatalog 与 /api/session/selectModel', async () => {
  const paths = [];
  const runtimeBridge = {
    getLocalDevice: () => ({ deviceId: 'dev-local', name: 'Local' }),
    getDevices: async () => [{ deviceId: 'dev-remote', name: 'Remote', online: true }],
    requestDevice: async (_deviceId, reqPath, body) => {
      paths.push(reqPath);
      if (reqPath === '/api') return { ok: false, httpStatus: 404, error: 'HTTP 404' };
      if (reqPath === '/api/session/modelCatalog') {
        return {
          type: 'server-response',
          rpcId: body.rpcId,
          result: {
            ok: true,
            value: {
              groups: [{ id: 'provider-a', name: 'Provider A', models: [{ id: 'model-a', name: 'Model A' }] }],
              default: { provider: 'provider-a', model: 'model-a' },
            },
          },
        };
      }
      if (reqPath === '/api/session/create') {
        return { result: { ok: true, value: { sessionId: 'remote-fallback-1' } } };
      }
      if (reqPath === '/api/session/selectModel') {
        return {
          type: 'server-response',
          rpcId: body.rpcId,
          result: { ok: true, value: { selected: { provider: 'provider-a', model: 'model-a' } } },
        };
      }
      if (reqPath === '/api/session/prompt') {
        return { result: { ok: true } };
      }
      return { ok: false, httpStatus: 404 };
    },
  };
  const service = createSessionHandoffService({ ctx: {}, runtimeBridge });
  const catalogRes = await service.getModelCatalog({ deviceId: 'dev-remote' });
  assert.equal(catalogRes.ok, true);
  assert.equal(catalogRes.catalog.groups[0].models[0].id, 'model-a');

  const sendRes = await service.createAndSendNewSession({
    deviceId: 'dev-remote',
    text: 'hello fallback',
    selection: { provider: 'provider-a', model: 'model-a' },
  });
  assert.equal(sendRes.ok, true);
  assert.equal(sendRes.sessionId, 'remote-fallback-1');
  assert.ok(paths.includes('/api/session/modelCatalog'));
  assert.ok(paths.includes('/api/session/selectModel'));
});

test('listTargets(cwd) 自动匹配同名推荐工作区，getModelCatalog(currentModel) 优先定位当前模型', async () => {
  const runtimeBridge = {
    getLocalDevice: () => ({ deviceId: 'dev-local', name: 'Local' }),
    listLocalWorkspaces: async () => [
      { workspaceId: 'ws-other', title: 'other-repo', path: '/tmp/other-repo' },
      { workspaceId: 'ws-demo', title: 'demo-repo', path: '/tmp/demo-repo' },
    ],
    getDevices: async () => [{ deviceId: 'dev-remote', name: 'Remote', online: true }],
    requestDevice: async (_deviceId, reqPath) => {
      if (reqPath === '/dsh-au-todo/api') {
        return {
          ok: true,
          workspaces: [
            { workspaceId: 'r-default', title: '默认工作区', path: '/home/demo/default', isDefault: true },
            { workspaceId: 'r-demo', title: 'demo-repo', path: '/Users/demo/Projects/demo-repo' },
          ],
        };
      }
      return { ok: false, httpStatus: 404 };
    },
  };
  const service = createSessionHandoffService({
    ctx: {
      sessionController: {
        modelCatalog: async () => ({
          groups: [
            {
              id: 'provider-a',
              name: 'Provider A',
              models: [
                { id: 'model-current', name: 'Current Model', reasoning: { efforts: [{ id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }], defaultEffort: 'medium' } },
              ],
            },
          ],
        }),
      },
    },
    runtimeBridge,
  });

  const targets = await service.listTargets({ cwd: 'D:\\Work\\demo-repo' });
  assert.equal(targets.devices[0].recommendedWorkspaceId, 'ws-demo');
  assert.equal(targets.devices[1].recommendedWorkspaceId, 'r-demo');

  const catalog = await service.getModelCatalog({ deviceId: 'local', currentModel: 'model-current' });
  assert.equal(catalog.ok, true);
  assert.equal(catalog.currentMatch.provider, 'provider-a');
  assert.equal(catalog.currentMatch.model, 'model-current');
  assert.deepEqual(catalog.currentMatch.efforts, ['medium', 'high']);
});

test('lib/index.js /dsh-au/api 路由正确透传 listHandoffTargets(cwd) 与 getHandoffModelCatalog(currentProvider, currentModel)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-handoff-route-'));
  const envPatch = {
    DSH_HOME: dir,
    DSH_AU_LOCAL_DIR: join(dir, 'local'),
    DSH_AU_CLOUD_MANIFEST_PATH: join(dir, 'cloud.json'),
    DSH_AU_DISABLE_AUTO_START: '1',
  };
  const previous = Object.fromEntries(Object.keys(envPatch).map((key) => [key, process.env[key]]));
  Object.assign(process.env, envPatch);
  writeFileSync(envPatch.DSH_AU_CLOUD_MANIFEST_PATH, JSON.stringify({ schemaVersion: 1, services: {}, devices: [], plugins: {} }));

  t.mock.method(http.Server.prototype, 'listen', function (...args) {
    this.address = () => ({ port: 49105 });
    this.close = () => this;
    queueMicrotask(() => args.at(-1)?.());
    return this;
  });
  t.mock.method(dgram, 'createSocket', () => Object.assign(new EventEmitter(), {
    bind(_port, ready) { ready?.(); },
    setBroadcast() {},
    send() {},
    close() {},
  }));
  t.mock.method(childProcess, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding() {} }),
      stderr: new EventEmitter(),
      kill() {},
    });
    queueMicrotask(() => {
      child.stdout.emit('data', '{"services":[]}');
      child.emit('close', 0);
    });
    return child;
  });
  syncBuiltinESMExports();

  const routes = new Map();
  const cleanups = [];
  const webServer = {
    port: 0,
    register(route) {
      routes.set(route.path, route.handler);
      return () => routes.delete(route.path);
    },
  };
  const workspaceRegistry = {
    archivedSessionIds: [],
    pinnedSessionIds: [],
    list: () => [
      { workspaceId: 'ws-default', title: 'default-workspace', path: '/workspaces/default-workspace', sessionIds: [] },
      { workspaceId: 'ws-demo', title: 'demo-workspace', path: '/workspaces/demo-workspace', sessionIds: [] },
    ],
  };
  const sessionController = {
    modelCatalog: async () => ({
      ok: true,
      value: {
        default: { provider: 'provider-a', model: 'model-a' },
        groups: [
          {
            id: 'provider-a',
            name: 'Provider A',
            models: [
              { id: 'model-a', name: 'Model A' },
              {
                id: 'model-current',
                name: 'Current Model',
                reasoning: {
                  defaultEffort: 'high',
                  efforts: [{ id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }],
                },
              },
            ],
          },
          {
            id: 'provider-b',
            name: 'Provider B',
            models: [{ id: 'model-current', name: 'Other Provider Same Model' }],
          },
        ],
      },
    }),
  };
  const ctx = {
    webServer,
    get(name) {
      if (name === 'webServer') return webServer;
      if (name === 'workspaceRegistry') return workspaceRegistry;
      if (name === 'sessionController') return sessionController;
      return undefined;
    },
    on() {},
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') cleanups.push(dispose);
      return dispose;
    },
    inject(deps, fn) {
      if (!Array.isArray(deps) || !deps.includes('webServer')) return () => {};
      const dispose = fn(ctx);
      if (typeof dispose === 'function') cleanups.push(dispose);
      return dispose;
    },
  };

  t.after(() => {
    for (const fn of cleanups.reverse()) {
      try { fn(); } catch {}
    }
    t.mock.restoreAll();
    syncBuiltinESMExports();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  apply(ctx);
  await new Promise((resolve) => setImmediate(resolve));

  async function postApi(body) {
    const req = Object.assign(new EventEmitter(), { method: 'POST', headers: {}, setEncoding() {} });
    let status = 0;
    let payload = null;
    const pending = routes.get('/dsh-au/api')(req, {
      writeHead(code) { status = code; },
      end(chunk) { payload = JSON.parse(chunk); },
    });
    req.emit('data', JSON.stringify(body));
    req.emit('end');
    await pending;
    return { status, ...payload };
  }

  const targetsRes = await postApi({ action: 'listHandoffTargets', cwd: '/workspaces/demo-workspace' });
  assert.equal(targetsRes.status, 200);
  assert.equal(targetsRes.ok, true);
  assert.equal(targetsRes.devices[0].recommendedWorkspaceId, 'ws-demo');

  const catalogRes = await postApi({
    action: 'getHandoffModelCatalog',
    deviceId: 'local',
    currentProvider: 'provider-b',
    currentModel: 'model-current',
  });
  assert.equal(catalogRes.status, 200);
  assert.equal(catalogRes.ok, true);
  assert.equal(catalogRes.currentMatch?.provider, 'provider-b');
  assert.equal(catalogRes.currentMatch?.model, 'model-current');
});

test('DSH WorkspaceEntity 仅提供 .id 时，listLocalWorkspaces 与本机/远程创建会话均解析真实 UUID，避免产生未归类工作区', async () => {
  const { listLocalWorkspaces } = await import('../lib/session-reader.js');
  const entity = {
    id: '4bc1ae02-real-uuid',
    title: 'demo-workspace',
    path: 'D:\\Work\\demo-workspace',
    sessionIds: [],
    createdAt: '2026-10-23T07:22:55.957Z',
  };
  const registry = {
    pinnedSessionIds: [],
    list: () => [entity],
    get: (id) => (id === entity.id ? entity : undefined),
  };

  // 1. listLocalWorkspaces 必须取到真实 UUID .id，而非回退成路径
  const localWsList = await listLocalWorkspaces({
    get: (name) => (name === 'workspaceRegistry' ? registry : null),
  }, null, 50, []);
  assert.equal(localWsList.length, 1);
  assert.equal(localWsList[0].workspaceId, '4bc1ae02-real-uuid');

  // 2. 本机创建时，即使前端或旧缓存传来路径作为 workspaceId，也必须按 workspaceRegistry 反查真实 UUID
  const createPayloads = [];
  const service = createSessionHandoffService({
    ctx: {
      get: (name) => {
        if (name === 'workspaceRegistry') return registry;
        if (name === 'sessionController') {
          return {
            create: async (payload) => {
              createPayloads.push(payload);
              if (payload.workspaceId !== '4bc1ae02-real-uuid') {
                throw new Error(`workspace "${payload.workspaceId}" not found`);
              }
              return { ok: true, value: { sessionId: 'sess-attached-1' } };
            },
          };
        }
        return null;
      },
    },
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'dev-local', name: '本机' }),
      getDevices: async () => [{ deviceId: 'dev-remote', name: '远程机', online: true }],
      sendTodo: async () => ({ ok: true }),
      requestDevice: async (_devId, reqPath, body) => {
        if (reqPath === '/api/workspace/create') {
          assert.equal(body.payload.args.request.path, '/Users/demo/demo-workspace');
          return { ok: true, result: { ok: true, value: { workspace: { id: 'remote-real-uuid' } } } };
        }
        if (reqPath === '/api/session/create') {
          assert.equal(body.payload.args.request.workspaceId, 'remote-real-uuid');
          return { ok: true, result: { ok: true, value: { sessionId: 'sess-remote-attached-1' } } };
        }
        if (reqPath === '/api/session/prompt') {
          return { ok: true, result: { ok: true } };
        }
        return { ok: false, httpStatus: 404 };
      },
    },
  });

  const localRes = await service.createAndSendNewSession({
    deviceId: 'local',
    workspaceId: 'D:\\Work\\demo-workspace',
    cwd: 'D:\\Work\\demo-workspace',
    text: '测试归属工作区',
  });
  assert.equal(localRes.ok, true);
  assert.equal(localRes.workspaceId, '4bc1ae02-real-uuid');
  assert.deepEqual(createPayloads, [{ workspaceId: '4bc1ae02-real-uuid' }]);

  // 3. 远程创建时，若旧版远端把路径填进 workspaceId，先走 workspace/create 换取真实 UUID 再建会话
  const remoteRes = await service.createAndSendNewSession({
    deviceId: 'dev-remote',
    workspaceId: '/Users/demo/demo-workspace',
    cwd: '/Users/demo/demo-workspace',
    text: '远程测试归属工作区',
  });
  assert.equal(remoteRes.ok, true);
  assert.equal(remoteRes.workspaceId, 'remote-real-uuid');
});

test('本机新对话优先调用官方 sessionController.prompt(request, signal) 以触发 DSH 原生自动起标题', async () => {
  const promptCalls = [];
  let sendTodoCalled = false;
  const service = createSessionHandoffService({
    ctx: {
      get: (name) => {
        if (name === 'sessionController') {
          return {
            create: async () => ({ ok: true, value: { sessionId: 'sess-titled-1' } }),
            prompt: async (request, signal) => {
              signal.throwIfAborted();
              promptCalls.push({ request, hasSignal: signal instanceof AbortSignal });
              return { accepted: true };
            },
          };
        }
        return null;
      },
    },
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'dev-local', name: '本机' }),
      sendTodo: async () => {
        sendTodoCalled = true;
        return { ok: true };
      },
    },
  });

  const res = await service.createAndSendNewSession({
    deviceId: 'local',
    workspaceId: '4bc1ae02-real-uuid',
    text: '目标：测试新对话自动起标题',
    requestId: 'req-title-1',
  });
  assert.equal(res.ok, true);
  assert.equal(sendTodoCalled, false);
  assert.equal(promptCalls.length, 1);
  assert.equal(promptCalls[0].hasSignal, true);
  assert.equal(promptCalls[0].request.sessionId, 'sess-titled-1');
  assert.equal(promptCalls[0].request.mode, 'queue');
  assert.deepEqual(promptCalls[0].request.content, [{ type: 'text', text: '目标：测试新对话自动起标题' }]);
});

test('DSH 0.3+ 本机优先通过 modelController.catalog() 读取模型目录且不依赖旧 sessionController.modelCatalog', async () => {
  let modelCtrlCalls = 0;
  const service = createSessionHandoffService({
    ctx: {
      get: (name) => {
        if (name === 'modelController') {
          return {
            catalog: async () => {
              modelCtrlCalls += 1;
              return createBaseCatalog();
            },
          };
        }
        if (name === 'sessionController') {
          return {};
        }
        return null;
      },
    },
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'dev-local', name: '本机' }),
    },
  });

  const res = await service.getModelCatalog({ deviceId: 'local' });
  assert.equal(res.ok, true);
  assert.equal(modelCtrlCalls, 1);
  assert.equal(res.catalog.groups[0].id, 'provider-a');
});

test('严格 Cordis Proxy 访问未注入的 modelController 不抛 without inject，安全回退到已注入的 sessionController', async () => {
  const strictProxyCtx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'get') return () => undefined;
      throw new Error(`cannot get property "${String(prop)}" without inject`);
    },
  });
  let fallbackCalls = 0;
  const service = createSessionHandoffService({
    ctx: strictProxyCtx,
    getSessionController: () => ({
      modelCatalog: async () => {
        fallbackCalls += 1;
        return createBaseCatalog();
      },
    }),
    runtimeBridge: {
      getLocalDevice: () => ({ deviceId: 'dev-local', name: '本机' }),
    },
  });

  const res = await service.getModelCatalog({ deviceId: 'local' });
  assert.equal(res.ok, true);
  assert.equal(fallbackCalls, 1);
  assert.equal(res.catalog.groups[0].id, 'provider-a');
});
