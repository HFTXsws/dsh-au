import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_HANDOFF_TOOL_NAME,
  createSessionHandoffToolDefinition,
  registerSessionHandoffTool,
} from '../lib/session-handoff-tool.js';

const SUPPORTED_SCHEMA_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);
const SUPPORTED_KEYWORDS = new Set([
  'type', 'oneOf', 'properties', 'required', 'additionalProperties',
  'items', 'enum', 'const', 'description', 'title', 'default', 'examples',
]);

/** 模拟 DSH @deepseek-ai/dsh-tools 的 JSON Schema 子集约束校验，确保脱离 ASAR 也能验证契约。 */
function assertDshSchemaSubset(node, path = 'schema') {
  assert.equal(typeof node, 'object', `${path} 必须是对象`);
  assert.notEqual(node, null, `${path} 不能为 null`);
  assert.equal(Array.isArray(node), false, `${path} 不能为数组`);
  for (const key of Object.keys(node)) {
    assert.ok(SUPPORTED_KEYWORDS.has(key), `${path}.${key} 不在 DSH 支持的 JSON Schema 子集内`);
  }
  if (Object.hasOwn(node, 'type')) {
    assert.ok(SUPPORTED_SCHEMA_TYPES.has(node.type), `${path}.type=${node.type} 不受支持`);
  }
  if (node.type === 'object') {
    if (Object.hasOwn(node, 'additionalProperties')) {
      assert.equal(typeof node.additionalProperties, 'boolean', `${path}.additionalProperties 必须是布尔值`);
    }
    if (Object.hasOwn(node, 'properties')) {
      for (const [prop, child] of Object.entries(node.properties)) {
        assertDshSchemaSubset(child, `${path}.properties.${prop}`);
      }
    }
    if (Object.hasOwn(node, 'required')) {
      assert.ok(Array.isArray(node.required), `${path}.required 必须是数组`);
      for (const reqKey of node.required) {
        assert.ok(Object.hasOwn(node.properties || {}, reqKey), `${path}.required 中的 ${reqKey} 未在 properties 声明`);
      }
    }
  }
  if (node.type === 'array' && Object.hasOwn(node, 'items')) {
    assertDshSchemaSubset(node.items, `${path}.items`);
  }
  if (Object.hasOwn(node, 'oneOf')) {
    assert.ok(Array.isArray(node.oneOf) && node.oneOf.length >= 2, `${path}.oneOf 至少需要两个分支`);
    node.oneOf.forEach((branch, index) => assertDshSchemaSubset(branch, `${path}.oneOf[${index}]`));
  }
}

/** 构造模拟 DSH tools.register() 校验器，检查 register 入参与 output.render 返回值。 */
function createDshToolRegistryFake() {
  const registered = new Map();
  let disposeCount = 0;
  return {
    registered,
    getDisposeCount: () => disposeCount,
    tools: {
      register(definition) {
        assert.equal(typeof definition?.name, 'string');
        assert.equal(typeof definition?.description, 'string');
        assert.equal(typeof definition?.execute, 'function');
        assert.equal(typeof definition?.output, 'object');
        assert.equal(typeof definition?.output?.render, 'function');
        assertDshSchemaSubset(definition.parameters, 'parameters');
        assertDshSchemaSubset(definition.output.schema, 'output.schema');
        registered.set(definition.name, definition);
        return () => {
          disposeCount += 1;
          registered.delete(definition.name);
        };
      },
    },
  };
}

test('1. ctx.inject(["tools"]) 注册、卸载清理及无 tools 静默降级', () => {
  const service = { listTargets: async () => ({ ok: true, localDeviceId: 'local', devices: [] }) };
  const fake = createDshToolRegistryFake();
  const effectCleanups = [];
  let injectSetup = null;

  const ctxWithInject = {
    inject(deps, setup) {
      assert.deepEqual(deps, ['tools']);
      injectSetup = setup;
      const toolCtx = {
        tools: fake.tools,
        effect(fn) {
          const cleanup = fn();
          if (typeof cleanup === 'function') effectCleanups.push(cleanup);
          return cleanup;
        },
      };
      setup(toolCtx);
    },
  };

  const cleanup = registerSessionHandoffTool(ctxWithInject, service);
  assert.ok(injectSetup);
  assert.equal(fake.registered.has(SESSION_HANDOFF_TOOL_NAME), true);

  // 通过返回的清理函数卸载，且重复调用保持幂等
  cleanup();
  cleanup();
  assert.equal(fake.registered.has(SESSION_HANDOFF_TOOL_NAME), false);
  assert.equal(fake.getDisposeCount(), 1);

  // 通过 toolCtx.effect 生命周期卸载
  const fake2 = createDshToolRegistryFake();
  const disposers = [];
  registerSessionHandoffTool({
    inject(_deps, setup) {
      setup({
        tools: fake2.tools,
        effect(fn) {
          const d = fn();
          if (typeof d === 'function') disposers.push(d);
        },
      });
    },
  }, service);
  assert.equal(fake2.registered.has(SESSION_HANDOFF_TOOL_NAME), true);
  for (const d of disposers) d();
  assert.equal(fake2.registered.has(SESSION_HANDOFF_TOOL_NAME), false);
  assert.equal(fake2.getDisposeCount(), 1);

  // 无 ctx.inject 但直接挂有 ctx.tools.register
  const fake3 = createDshToolRegistryFake();
  const directCleanup = registerSessionHandoffTool({ tools: fake3.tools }, service);
  assert.equal(fake3.registered.has(SESSION_HANDOFF_TOOL_NAME), true);
  directCleanup();
  assert.equal(fake3.registered.has(SESSION_HANDOFF_TOOL_NAME), false);

  // 无 tools 服务或 ctx 为空时静默降级不抛错
  assert.doesNotThrow(() => {
    const noop1 = registerSessionHandoffTool(null, service);
    const noop2 = registerSessionHandoffTool({}, service);
    const noop3 = registerSessionHandoffTool({ inject: (_deps, setup) => setup({}) }, service);
    noop1();
    noop2();
    noop3();
  });
});

test('2. list_targets 与 list_models 透传与返回结构', async () => {
  const calls = [];
  const service = {
    async listTargets(args) {
      calls.push(['listTargets', args]);
      return {
        ok: true,
        localDeviceId: 'dev-local',
        devices: [
          {
            deviceId: 'dev-local',
            deviceName: '示例本机工作站',
            isLocal: true,
            online: true,
            workspaces: [{ workspaceId: 'ws-main', title: 'demo-workspace', path: '/srv/demo-workspace' }],
          },
          {
            deviceId: 'dev-remote-1',
            deviceName: 'example-laptop',
            isLocal: false,
            online: true,
            workspaces: [{ workspaceId: 'ws-docs', title: 'docs-workspace', path: '/srv/docs-workspace' }],
          },
        ],
      };
    },
    async getModelCatalog(args) {
      calls.push(['getModelCatalog', args]);
      return {
        ok: true,
        deviceId: args.deviceId || 'dev-local',
        isLocal: !args.deviceId || args.deviceId === 'local',
        catalog: {
          groups: [{ provider: 'provider-a', models: [{ id: 'model-pro', reasoningEfforts: ['low', 'high'] }] }],
          default: { provider: 'provider-a', model: 'model-pro', reasoningEffort: 'medium' },
        },
        shortcuts: [
          { number: 1, label: '主力推理', provider: 'provider-a', model: 'model-pro', reasoningEffort: 'high' },
        ],
      };
    },
  };

  const def = createSessionHandoffToolDefinition(service);

  const targetsResult = await def.execute({ action: 'list_targets', cwd: '/srv/demo-workspace' });
  assert.equal(targetsResult.ok, true);
  assert.equal(targetsResult.action, 'list_targets');
  assert.equal(targetsResult.localDeviceId, 'dev-local');
  assert.equal(targetsResult.devices.length, 2);
  assert.equal(targetsResult.devices[1].deviceName, 'example-laptop');
  const renderedTargets = def.output.render({ action: 'list_targets' }, targetsResult);
  assert.equal(renderedTargets[0].type, 'text');
  assert.match(renderedTargets[0].text, /已发现 2 台设备/);

  const modelsResult = await def.execute({
    action: 'list_models',
    deviceId: 'dev-remote-1',
    currentProvider: 'provider-a',
    currentModel: 'model-pro',
  });
  assert.equal(modelsResult.ok, true);
  assert.equal(modelsResult.action, 'list_models');
  assert.equal(modelsResult.deviceId, 'dev-remote-1');
  assert.equal(modelsResult.shortcuts[0].reasoningEffort, 'high');
  assert.deepEqual(calls, [
    ['listTargets', { cwd: '/srv/demo-workspace' }],
    ['getModelCatalog', { deviceId: 'dev-remote-1', currentProvider: 'provider-a', currentModel: 'model-pro' }],
  ]);
  const renderedModels = def.output.render({ action: 'list_models', deviceId: 'dev-remote-1' }, modelsResult);
  assert.equal(renderedModels[0].type, 'text');
  assert.match(renderedModels[0].text, /dev-remote-1/);
});

test('3. create_and_send 完整透传 deviceId / workspaceId / selection(含 reasoningEffort) / text / autoOpen', async () => {
  const received = [];
  const service = {
    async createAndSendNewSession(payload) {
      received.push(payload);
      return {
        ok: true,
        deviceId: payload.deviceId || 'local',
        deviceName: 'example-laptop',
        isLocal: false,
        workspaceId: payload.workspaceId || 'ws-default',
        sessionId: 'sess-new-001',
        selection: payload.selection || null,
        autoOpen: payload.autoOpen,
        navId: 'nav-001',
      };
    },
  };

  const def = createSessionHandoffToolDefinition(service);

  const res1 = await def.execute({
    action: 'create_and_send',
    deviceId: 'dev-remote-1',
    workspaceId: 'ws-demo',
    cwd: '/srv/demo-workspace',
    provider: 'provider-a',
    model: 'model-pro',
    reasoningEffort: 'high',
    text: '请检查测试覆盖情况并给出摘要。',
    requestId: 'req-1001',
    autoOpen: false,
  });

  assert.deepEqual(received[0], {
    deviceId: 'dev-remote-1',
    workspaceId: 'ws-demo',
    cwd: '/srv/demo-workspace',
    selection: {
      provider: 'provider-a',
      model: 'model-pro',
      reasoningEffort: 'high',
    },
    text: '请检查测试覆盖情况并给出摘要。',
    requestId: 'req-1001',
    autoOpen: false,
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.sessionId, 'sess-new-001');
  assert.equal(res1.autoOpen, false);
  assert.equal(res1.selection.reasoningEffort, 'high');

  // 未传 autoOpen 时默认为 true；未传模型时不构造 selection
  const res2 = await def.execute({
    action: 'create_and_send',
    text: '使用默认工作区与默认模型启动。',
  });
  assert.deepEqual(received[1], {
    text: '使用默认工作区与默认模型启动。',
    autoOpen: true,
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.autoOpen, true);
});

test('4. 非法参数拦截（缺 text、单传 provider/model、孤立 reasoningEffort 等）且不触发后端', async () => {
  let backendCalled = 0;
  const service = {
    async listTargets() { backendCalled += 1; return { ok: true }; },
    async getModelCatalog() { backendCalled += 1; return { ok: true }; },
    async createAndSendNewSession() { backendCalled += 1; return { ok: true }; },
  };
  const def = createSessionHandoffToolDefinition(service);

  const cases = [
    { name: '缺少 text', args: { action: 'create_and_send', deviceId: 'local' } },
    { name: '空白 text', args: { action: 'create_and_send', text: '   \n\t ' } },
    { name: '只传 provider 不传 model', args: { action: 'create_and_send', provider: 'provider-a', text: '你好' } },
    { name: '只传 model 不传 provider', args: { action: 'create_and_send', model: 'model-pro', text: '你好' } },
    { name: '只传 reasoningEffort 无模型', args: { action: 'create_and_send', reasoningEffort: 'high', text: '你好' } },
    { name: '非法 action', args: { action: 'send_existing', text: '你好' } },
    { name: '非法 autoOpen 类型', args: { action: 'create_and_send', text: '你好', autoOpen: 'yes' } },
  ];

  for (const item of cases) {
    const result = await def.execute(item.args);
    assert.equal(result.ok, false, `${item.name} 应返回 ok=false`);
    assert.equal(result.stage, 'validate_args', `${item.name} 应标记 validate_args 阶段`);
    assert.ok(typeof result.error === 'string' && result.error.length > 0, `${item.name} 应包含明确 error`);
    const rendered = def.output.render(item.args, result);
    assert.equal(rendered[0].type, 'text');
    assert.match(rendered[0].text, /操作失败/);
  }
  assert.equal(backendCalled, 0, '参数校验失败时严禁调用任何后端方法');
});

test('5. 透传后端 select_model 失败状态，不掩盖 stage 与 error', async () => {
  const service = {
    async createAndSendNewSession() {
      return {
        ok: false,
        deviceId: 'dev-remote-1',
        deviceName: 'example-laptop',
        isLocal: false,
        workspaceId: 'ws-demo',
        sessionId: 'sess-partial-002',
        selection: { provider: 'provider-a', model: 'model-unknown', reasoningEffort: 'high' },
        autoOpen: true,
        navId: 'nav-002',
        stage: 'select_model',
        error: '目标设备不支持模型 model-unknown',
      };
    },
  };
  const def = createSessionHandoffToolDefinition(service);
  const result = await def.execute({
    action: 'create_and_send',
    deviceId: 'dev-remote-1',
    workspaceId: 'ws-demo',
    provider: 'provider-a',
    model: 'model-unknown',
    reasoningEffort: 'high',
    text: '测试失败透传',
  });

  assert.equal(result.ok, false);
  assert.equal(result.stage, 'select_model');
  assert.equal(result.error, '目标设备不支持模型 model-unknown');
  assert.equal(result.sessionId, 'sess-partial-002');
  const rendered = def.output.render({}, result);
  assert.match(rendered[0].text, /select_model/);
  assert.match(rendered[0].text, /目标设备不支持模型 model-unknown/);
});

test('6. DSH tools.register() Schema 合法性与可选真实 @deepseek-ai/dsh-tools 校验', async () => {
  const fake = createDshToolRegistryFake();
  const def = createSessionHandoffToolDefinition({
    listTargets: async () => ({ ok: true, localDeviceId: 'local', devices: [] }),
  });

  const dispose = fake.tools.register(def);
  assert.equal(fake.registered.get(SESSION_HANDOFF_TOOL_NAME), def);
  const res = await def.execute({ action: 'list_targets' });
  assert.equal(typeof res.ok, 'boolean');
  assert.equal(res.action, 'list_targets');
  const rendered = def.output.render({ action: 'list_targets' }, res);
  assert.ok(Array.isArray(rendered) && rendered[0]?.type === 'text');
  dispose();

  // 若运行在 DSH Electron/ASAR 环境中可解析 @deepseek-ai/dsh-tools，则同步执行真实包导出检查
  try {
    const dshTools = await import('@deepseek-ai/dsh-tools');
    if (typeof dshTools.defineTool === 'function') {
      assert.equal(typeof def.output.schema, 'object');
      assert.equal(typeof def.output.render, 'function');
    }
  } catch {
    // 普通 Node 单测环境无 @deepseek-ai/dsh-tools 依赖时，已在上方完成等价严格校验。
  }
});

test('7. isEnabled 返回 false 时在参数校验前直接拦截并返回 FEATURE_DISABLED', async () => {
  let called = 0;
  const service = {
    async listTargets() {
      called += 1;
      return { ok: true, localDeviceId: 'local', devices: [] };
    },
  };
  const def = createSessionHandoffToolDefinition(service, { isEnabled: () => false });
  const res = await def.execute({ action: 'list_targets' });
  assert.equal(res.ok, false);
  assert.equal(res.action, 'list_targets');
  assert.equal(res.stage, 'feature_disabled');
  assert.equal(res.code, 'FEATURE_DISABLED');
  assert.equal(called, 0);

  // 通过 registerSessionHandoffTool 透传 isEnabled 同样生效
  const fake = createDshToolRegistryFake();
  const cleanup = registerSessionHandoffTool({ tools: fake.tools }, service, { isEnabled: () => false });
  const registeredDef = fake.registered.get(SESSION_HANDOFF_TOOL_NAME);
  const res2 = await registeredDef.execute({ action: 'create_and_send' });
  assert.equal(res2.ok, false);
  assert.equal(res2.code, 'FEATURE_DISABLED');
  cleanup();
});
