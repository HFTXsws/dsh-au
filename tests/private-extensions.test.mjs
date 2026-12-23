import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearExtSecrets,
  createExtSecretStore,
  deleteExtSecret,
  getExtSecret,
  listExtSecretKeys,
  resolveExtSecretsPath,
  setExtSecret,
} from '../lib/ext-secrets.js';
import {
  hasPrivateExtensionStream,
  invokePrivateExtensionAction,
  invokePrivateExtensionStream,
  listPrivateExtensionsForClient,
  loadPrivateExtensionDescriptors,
  normalizeExtensionSurfaces,
  inspectExtensionStyleHardcodedColors,
  inspectExtensionStyleAuGuardrails,
  inspectExtensionClientAuGuardrails,
  generateTextWithHostLlm,
  runPrivateExtensionsDoctor,
} from '../lib/private-extensions.js';
import {
  BRIDGED_EXT_LLM_PROVIDER,
  isBridgedExtSessionId,
  toBridgedDshSessionId,
  groupEntriesIntoTurns,
  buildDshSeedEvents,
  syncExtSessionToNativeDsh,
  installExtNativeSessionBridge,
  resetBridgedSessionMemoryState,
  lookupBridgedOwner,
} from '../lib/ext-native-session-bridge.js';

test('未配置或不存在 syncRepoRoot 时返回空扩展列表（出厂隔离）', () => {
  const missingRoot = join(tmpdir(), `dsh-au-no-ext-${Date.now()}`);
  const list = loadPrivateExtensionDescriptors({ syncRepoRoot: missingRoot });
  assert.deepEqual(list, []);
  const clientList = listPrivateExtensionsForClient({ syncRepoRoot: missingRoot });
  assert.deepEqual(clientList, []);
});

test('从私人仓库加载扩展并拒绝路径穿越与未知扩展调用', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-'));
  const extDir = join(root, 'dsh-sync', 'extensions', 'demo-ext');
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, 'extension.json'), JSON.stringify({
    id: 'demo',
    title: '演示扩展',
    order: 20,
    clientFile: 'client.js',
    styleFile: 'styles.css',
    serverFile: 'server.js',
  }), 'utf8');
  writeFileSync(join(extDir, 'client.js'), 'return () => ({ renderCenter: () => null, renderInspector: () => null });', 'utf8');
  writeFileSync(join(extDir, 'styles.css'), '.demo { color: red; }', 'utf8');
  writeFileSync(join(extDir, 'server.js'), 'export async function handleAction({ action, body }) { return { ok: true, echoed: action, val: body?.x || 0 }; }', 'utf8');

  // 非法路径穿越扩展会被拦截（无法读取越界文件）
  writeFileSync(join(root, 'secret.js'), 'SECRET_LEAK', 'utf8');
  const badDir = join(root, 'dsh-sync', 'extensions', 'bad-ext');
  mkdirSync(badDir, { recursive: true });
  writeFileSync(join(badDir, 'extension.json'), JSON.stringify({
    id: 'bad',
    title: 'Bad',
    clientFile: '../../secret.js',
  }), 'utf8');

  try {
    const clientList = listPrivateExtensionsForClient({ syncRepoRoot: root });
    const demoExt = clientList.find((x) => x.id === 'demo');
    const badExt = clientList.find((x) => x.id === 'bad');
    assert.ok(demoExt);
    assert.equal(demoExt.title, '演示扩展');
    assert.match(demoExt.styleText, /\.demo/);
    assert.equal(badExt?.scriptText || '', '');

    const okRes = await invokePrivateExtensionAction('demo', 'ping', { x: 42 }, {}, { syncRepoRoot: root });
    assert.deepEqual(okRes, { ok: true, echoed: 'ping', val: 42 });

    const errRes = await invokePrivateExtensionAction('not-exist', 'ping', {}, {}, { syncRepoRoot: root });
    assert.equal(errRes.ok, false);
    assert.match(errRes.error, /未就绪|未找到/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('runPrivateExtensionsDoctor 校验正常扩展与各类异常（缺 handleAction/语法错误/重复 id）', async () => {
  const missingRoot = join(tmpdir(), `dsh-au-doc-miss-${Date.now()}`);
  const unconf = await runPrivateExtensionsDoctor({ syncRepoRoot: missingRoot });
  assert.equal(unconf.ok, true);
  assert.equal(unconf.status, 'empty');

  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-doc-'));
  const okDir = join(root, 'dsh-sync', 'extensions', 'a-ok-ext');
  const dupDir = join(root, 'dsh-sync', 'extensions', 'dup-ext');
  const badSrvDir = join(root, 'dsh-sync', 'extensions', 'bad-srv');
  mkdirSync(okDir, { recursive: true });
  mkdirSync(dupDir, { recursive: true });
  mkdirSync(badSrvDir, { recursive: true });

  writeFileSync(join(okDir, 'extension.json'), JSON.stringify({ id: 'alpha', title: 'Alpha', order: 10 }), 'utf8');
  writeFileSync(join(okDir, 'client.js'), 'return () => ({ renderCenter: () => null });', 'utf8');
  writeFileSync(join(okDir, 'server.js'), 'export async function handleAction() { return { ok: true }; }', 'utf8');

  writeFileSync(join(dupDir, 'extension.json'), JSON.stringify({ id: 'alpha', title: 'Dup Alpha', order: 20 }), 'utf8');
  writeFileSync(join(dupDir, 'client.js'), 'return 123;', 'utf8');

  writeFileSync(join(badSrvDir, 'extension.json'), JSON.stringify({ id: 'beta', title: 'Beta', order: 30 }), 'utf8');
  writeFileSync(join(badSrvDir, 'client.js'), 'return { useExtension: () => ({}) };', 'utf8');
  writeFileSync(join(badSrvDir, 'server.js'), 'export const notHandle = 1;', 'utf8');

  try {
    const rep = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    assert.equal(rep.ok, false);
    assert.equal(rep.summary.total, 3);
    assert.equal(rep.summary.okCount, 1);
    assert.equal(rep.summary.failCount, 2);

    const dup = rep.extensions.find((e) => e.folder === 'dup-ext');
    assert.ok(dup.issues.some((m) => m.includes('重复')));
    assert.ok(dup.issues.some((m) => m.includes('未返回 useExtension 函数')));

    const badSrv = rep.extensions.find((e) => e.folder === 'bad-srv');
    assert.ok(badSrv.issues.some((m) => m.includes('缺少 renderCenter 函数')));
    assert.ok(badSrv.issues.some((m) => m.includes('未导出 handleAction')));

    const single = await runPrivateExtensionsDoctor({ syncRepoRoot: root, extId: 'alpha' });
    assert.equal(single.ok, false);
    assert.equal(single.extensions.length, 2);

    const notFound = await runPrivateExtensionsDoctor({ syncRepoRoot: root, extId: 'missing' });
    assert.equal(notFound.ok, false);
    assert.match(notFound.issues[0], /未找到扩展/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('支持声明 surfaces: ["sidebar"] 的侧边栏与主舞台扩展及 Doctor 校验', async () => {
  assert.deepEqual(normalizeExtensionSurfaces({}), ['workbench']);
  assert.deepEqual(normalizeExtensionSurfaces({ sidebar: true }), ['sidebar']);
  assert.deepEqual(normalizeExtensionSurfaces({ surfaces: ['sidebar', 'workbench'] }), ['sidebar', 'workbench']);

  const root = mkdtempSync(join(tmpdir(), 'dsh-au-sb-ext-'));
  const sbOkDir = join(root, 'dsh-sync', 'extensions', 'sb-ok');
  const sbBadDir = join(root, 'dsh-sync', 'extensions', 'sb-bad');
  mkdirSync(sbOkDir, { recursive: true });
  mkdirSync(sbBadDir, { recursive: true });

  writeFileSync(join(sbOkDir, 'extension.json'), JSON.stringify({
    id: 'sb-ok',
    title: '侧栏团队扩展',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(sbOkDir, 'client.js'), 'return () => ({ renderSidebar: () => null, renderStage: () => null });', 'utf8');
  writeFileSync(join(sbOkDir, 'server.js'), 'export async function handleAction() { return { ok: true }; }', 'utf8');

  writeFileSync(join(sbBadDir, 'extension.json'), JSON.stringify({
    id: 'sb-bad',
    title: '缺少侧栏函数扩展',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(sbBadDir, 'client.js'), 'return () => ({});', 'utf8');

  try {
    const clientList = listPrivateExtensionsForClient({ syncRepoRoot: root });
    const sbOk = clientList.find((x) => x.id === 'sb-ok');
    assert.ok(sbOk);
    assert.deepEqual(sbOk.surfaces, ['sidebar']);

    const rep = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    assert.equal(rep.ok, false);
    const okItem = rep.extensions.find((x) => x.id === 'sb-ok');
    const badItem = rep.extensions.find((x) => x.id === 'sb-bad');
    assert.equal(okItem.status, 'ok');
    assert.equal(badItem.status, 'fail');
    assert.ok(badItem.issues.some((m) => m.includes('renderSidebar')));
    assert.ok(badItem.issues.some((m) => m.includes('renderStage')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('sidebarTree 数据驱动侧边栏扩展可通过 Doctor，缺失时被明确拦截', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-sb-tree-'));
  const treeOkDir = join(root, 'dsh-sync', 'extensions', 'sb-tree-ok');
  const treeBadDir = join(root, 'dsh-sync', 'extensions', 'sb-tree-bad');
  mkdirSync(treeOkDir, { recursive: true });
  mkdirSync(treeBadDir, { recursive: true });

  writeFileSync(join(treeOkDir, 'extension.json'), JSON.stringify({
    id: 'sb-tree-ok',
    title: '原生侧栏树扩展',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(treeOkDir, 'client.js'), `return () => ({
    sidebarTree: {
      title: '原生分组',
      badge: 1,
      groups: [{ id: 'g1', title: '工作区', items: [{ id: 's1', title: '会话 1' }] }],
    },
  });`, 'utf8');
  writeFileSync(join(treeOkDir, 'server.js'), 'export async function handleAction() { return { ok: true }; }', 'utf8');

  writeFileSync(join(treeBadDir, 'extension.json'), JSON.stringify({
    id: 'sb-tree-bad',
    title: '缺失侧栏树与渲染器扩展',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(treeBadDir, 'client.js'), 'return () => ({ sidebarTree: null });', 'utf8');

  try {
    const rep = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    assert.equal(rep.ok, false);
    const okItem = rep.extensions.find((x) => x.id === 'sb-tree-ok');
    const badItem = rep.extensions.find((x) => x.id === 'sb-tree-bad');
    assert.equal(okItem.status, 'ok');
    assert.deepEqual(okItem.issues, []);
    assert.equal(badItem.status, 'fail');
    assert.ok(badItem.issues.some((m) => m.includes('缺少 sidebarTree 对象或 renderSidebar 函数')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('client/src 使用的 React Hook 必须在 01-runtime.js 顶部统一解构', () => {
  const srcDir = join(process.cwd(), 'client', 'src');
  const runtimeText = readFileSync(join(srcDir, '01-runtime.js'), 'utf8');
  const destructMatch = runtimeText.match(/const\s*\{([^}]+)\}\s*=\s*React\s*;/);
  assert.ok(destructMatch, '01-runtime.js 缺少 const { ... } = React; 解构');
  const declared = new Set(destructMatch[1].split(',').map((s) => s.trim()).filter(Boolean));

  const hooks = ['useState', 'useEffect', 'useCallback', 'useRef', 'useMemo', 'useReducer', 'useLayoutEffect', 'useContext', 'useId', 'useImperativeHandle'];
  const files = readdirSync(srcDir).filter((f) => f.endsWith('.js')).sort();
  for (const file of files) {
    const text = readFileSync(join(srcDir, file), 'utf8');
    for (const hook of hooks) {
      const bareCallRe = new RegExp(`(?<![.\\w$])${hook}\\s*\\(`, 'g');
      if (bareCallRe.test(text)) {
        assert.ok(declared.has(hook), `${file} 调用了 ${hook}() 但未在 01-runtime.js 解构`);
      }
    }
  }
});


test('外部会话原生转接层将 外部自定义扩展 历史投影为 DSH v4 事件流并拦截 LlmAdapter 续聊', async () => {
  assert.equal(typeof installExtNativeSessionBridge, 'function');

  const bridgedId = toBridgedDshSessionId('demo-workspace', 'sess-1');
  assert.ok(bridgedId.startsWith('0000e870-'));
  assert.equal(isBridgedExtSessionId(bridgedId), true);
  assert.equal(isBridgedExtSessionId('regular-session-id'), false);

  const entries = [
    { role: 'user', content: '用户提问内容', timestampMs: 1000 },
    { role: 'assistant', content: '助手回复内容', timestampMs: 2000 },
  ];
  const turns = groupEntriesIntoTurns(entries, 'demo-workspace');
  assert.equal(turns.length, 1);
  assert.equal(turns[0].userText, '用户提问内容');
  assert.equal(turns[0].assistantText, '助手回复内容');

  const events = buildDshSeedEvents({
    dshSessionId: bridgedId,
    extId: 'demo-workspace',
    itemId: 'sess-1',
    title: '外部工作区会话',
    turns,
    startSeq: 0,
    startTurn: 1,
  });

  assert.ok(events.length > 0);
  assert.equal(events[0].seq, 0);
  for (let i = 0; i < events.length; i += 1) {
    assert.equal(events[i].seq, i);
  }

  const eventTypes = events.map((e) => e.type);
  const requiredTypes = [
    'model/selection',
    'session/title',
    'turn/start',
    'step/start',
    'system/message',
    'user/message',
    'assistant/message',
    'step/end',
    'turn/end',
  ];
  for (const expectedType of requiredTypes) {
    assert.ok(eventTypes.includes(expectedType), '缺少预期事件类型: ' + expectedType);
  }

  const tempOwnerRoot = mkdtempSync(join(tmpdir(), 'dsh-au-bridge-unit-'));
  const ownerFilePath = join(tempOwnerRoot, 'owners.json');
  const createdEvents = [];
  let createdHeader = null;
  const mockCtx = {
    sessionPersistence: {
      create: async (header) => {
        createdHeader = header;
        return {
          append: async (events) => {
            createdEvents.push(...events);
            return true;
          },
        };
      },
    },
  };

  try {
    const syncRes = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-workspace',
      itemId: 'sess-1',
      title: '外部工作区会话',
      entries,
      pathOpts: { ownerFilePath },
    });

    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.dshSessionId, bridgedId);
    assert.equal(syncRes.persisted, true);
    assert.equal(createdEvents.length, events.length);
    assert.equal(createdHeader?.id, bridgedId);
  } finally {
    rmSync(tempOwnerRoot, { recursive: true, force: true });
  }
});

test('ext-secrets.js 命名空间隔离、读写删、listKeys 与非法参数校验', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-secrets-'));
  const secretsPath = join(root, 'nested', 'ext-secrets.json');
  const prevEnv = process.env.DSH_AU_EXT_SECRETS_PATH;

  try {
    process.env.DSH_AU_EXT_SECRETS_PATH = join(root, 'env-secrets.json');
    assert.equal(resolveExtSecretsPath(), join(root, 'env-secrets.json'));
    assert.equal(resolveExtSecretsPath({ secretsPath }), secretsPath);

    const storeA = createExtSecretStore('ext-alpha', { secretsPath });
    const storeB = createExtSecretStore('ext-beta', { secretsPath });

    assert.equal(storeA.has('api.token'), false);
    assert.equal(storeA.get('api.token'), '');

    assert.deepEqual(storeA.set('api.token', 'secret-a-123'), { ok: true });
    assert.deepEqual(storeA.set('endpoint_url', 'https://example.invalid'), { ok: true });
    assert.deepEqual(storeB.set('api.token', 'secret-b-999'), { ok: true });

    // 命名空间互不干扰，且 listKeys 仅返回键名
    assert.equal(storeA.get('api.token'), 'secret-a-123');
    assert.equal(storeB.get('api.token'), 'secret-b-999');
    assert.equal(storeA.has('api.token'), true);
    assert.deepEqual(storeA.listKeys(), ['api.token', 'endpoint_url']);
    assert.deepEqual(listExtSecretKeys('ext-beta', { secretsPath }), ['api.token']);

    // 空字符串视为删除
    storeA.set('endpoint_url', '');
    assert.equal(storeA.has('endpoint_url'), false);
    assert.deepEqual(storeA.listKeys(), ['api.token']);

    // 删除与清空
    deleteExtSecret('ext-alpha', 'api.token', { secretsPath });
    assert.equal(getExtSecret('ext-alpha', 'api.token', { secretsPath }), '');
    assert.equal(getExtSecret('ext-beta', 'api.token', { secretsPath }), 'secret-b-999');
    clearExtSecrets('ext-beta', { secretsPath });
    assert.deepEqual(storeB.listKeys(), []);

    if (process.platform !== 'win32') {
      assert.equal(statSync(secretsPath).mode & 0o777, 0o600);
    }

    // 非法 ID / Key 拒绝
    assert.throws(() => createExtSecretStore('../bad', { secretsPath }), /非法扩展 ID/);
    assert.throws(() => setExtSecret('BadUpper', 'token', '1', { secretsPath }), /非法扩展 ID/);
    assert.throws(() => storeA.set('__proto__', 'x'), /非法私密存储键名/);
    assert.throws(() => storeA.set('bad/key', 'x'), /非法私密存储键名/);
    assert.throws(() => storeA.get('constructor'), /非法私密存储键名/);
  } finally {
    if (prevEnv === undefined) delete process.env.DSH_AU_EXT_SECRETS_PATH;
    else process.env.DSH_AU_EXT_SECRETS_PATH = prevEnv;
    rmSync(root, { recursive: true, force: true });
  }
});

test('invokePrivateExtensionAction 注入 ctx.secrets 且 Doctor 兼容检查 streamAction', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-sec-'));
  const secretsPath = join(root, 'secrets.json');
  const okDir = join(root, 'dsh-sync', 'extensions', 'sec-ext');
  const warnDir = join(root, 'dsh-sync', 'extensions', 'warn-stream-ext');
  mkdirSync(okDir, { recursive: true });
  mkdirSync(warnDir, { recursive: true });

  writeFileSync(join(okDir, 'extension.json'), JSON.stringify({
    id: 'sec-ext',
    title: '安全存储测试扩展',
  }), 'utf8');
  writeFileSync(join(okDir, 'client.js'), 'return () => ({ renderCenter: () => null });', 'utf8');
  writeFileSync(join(okDir, 'server.js'), `
    export async function handleAction({ action, body, ctx }) {
      if (action === 'save') {
        ctx.secrets.set(body.key, body.value);
        return { ok: true, keys: ctx.secrets.listKeys() };
      }
      if (action === 'read') {
        return { ok: true, val: ctx.secrets.get(body.key) };
      }
      return { ok: false, error: 'unknown' };
    }
  `, 'utf8');

  writeFileSync(join(warnDir, 'extension.json'), JSON.stringify({
    id: 'warn-stream',
    title: '非函数流扩展',
  }), 'utf8');
  writeFileSync(join(warnDir, 'client.js'), 'return () => ({ renderCenter: () => null });', 'utf8');
  writeFileSync(join(warnDir, 'server.js'), `
    export const streamAction = 'not-a-function';
    export async function handleAction() { return { ok: true }; }
  `, 'utf8');

  try {
    const saveRes = await invokePrivateExtensionAction('sec-ext', 'save', { key: 'apiKey', value: 'v-42' }, {}, { syncRepoRoot: root, secretsPath });
    assert.deepEqual(saveRes, { ok: true, keys: ['apiKey'] });
    const readRes = await invokePrivateExtensionAction('sec-ext', 'read', { key: 'apiKey' }, {}, { syncRepoRoot: root, secretsPath });
    assert.deepEqual(readRes, { ok: true, val: 'v-42' });

    // invokePrivateExtensionStream 对未导出 streamAction 的扩展自动回退 handleAction
    assert.equal(await hasPrivateExtensionStream('sec-ext', { syncRepoRoot: root }), false);
    const doc = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    assert.equal(doc.ok, true);
    const warnItem = doc.extensions.find((x) => x.id === 'warn-stream');
    assert.equal(warnItem.status, 'warn');
    assert.ok(warnItem.warnings.some((w) => w.includes('streamAction')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('installExtNativeSessionBridge 动态解析标题、拒绝无分隔符模型并支持 streamAction 流式对话与回退', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-bridge-stream-'));
  const streamDir = join(root, 'dsh-sync', 'extensions', 'stream-ext');
  const legacyDir = join(root, 'dsh-sync', 'extensions', 'legacy-ext');
  mkdirSync(streamDir, { recursive: true });
  mkdirSync(legacyDir, { recursive: true });

  writeFileSync(join(streamDir, 'extension.json'), JSON.stringify({
    id: 'stream-ext',
    title: '流式远程助手',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(streamDir, 'client.js'), 'return () => ({ renderSidebar: () => null, renderStage: () => null });', 'utf8');
  writeFileSync(join(streamDir, 'server.js'), `
    export const interrupted = [];
    export async function handleAction({ action, body }) {
      if (action === 'interruptRun') {
        interrupted.push(body?.sessionId || '');
        return { ok: true };
      }
      return { ok: true, reply: 'fallback-unused' };
    }
    export async function* streamAction({ action, body, signal }) {
      if (action !== 'sendMessage') return;
      yield { type: 'text-delta', text: '第一段:' + (body?.text || '') };
      yield '第二段';
      if (!signal?.aborted) {
        yield { type: 'text-delta', text: ':完成' };
      }
    }
  `, 'utf8');

  writeFileSync(join(legacyDir, 'extension.json'), JSON.stringify({
    id: 'legacy-ext',
    title: '传统同步助手',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(legacyDir, 'client.js'), 'return () => ({ renderSidebar: () => null, renderStage: () => null });', 'utf8');
  writeFileSync(join(legacyDir, 'server.js'), `
    export async function handleAction({ action, body }) {
      if (action === 'sendMessage') {
        return { ok: true, reply: '同步回复:' + (body?.text || '') };
      }
      return { ok: true };
    }
  `, 'utf8');

  let registeredAdapter = null;
  const mockCtx = {
    llm: {
      registerAdapter(providers, adapter) {
        assert.deepEqual(providers, [BRIDGED_EXT_LLM_PROVIDER]);
        registeredAdapter = adapter;
        return () => { registeredAdapter = null; };
      },
    },
  };

  const dispose = installExtNativeSessionBridge(mockCtx, { syncRepoRoot: root });
  try {
    assert.ok(registeredAdapter);

    // 1. resolveModel 动态返回扩展 title，不再硬编码 Claude
    const streamModel = await registeredAdapter.resolveModel(BRIDGED_EXT_LLM_PROVIDER, 'stream-ext::item-1');
    assert.equal(streamModel.name, '流式远程助手');
    const legacyModel = await registeredAdapter.resolveModel(BRIDGED_EXT_LLM_PROVIDER, 'legacy-ext::item-2');
    assert.equal(legacyModel.name, '传统同步助手');
    const unknownModel = await registeredAdapter.resolveModel(BRIDGED_EXT_LLM_PROVIDER, 'unknown-ext::item-3');
    assert.equal(unknownModel.name, 'unknown-ext');

    // 2. streamAction 逐块流式产出与汇总 block-end
    assert.equal(await hasPrivateExtensionStream('stream-ext', { syncRepoRoot: root }), true);
    const streamChunks = [];
    for await (const chunk of registeredAdapter.stream({
      model: 'stream-ext::item-1',
      messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }],
    })) {
      streamChunks.push(chunk);
    }
    const deltas = streamChunks.filter((c) => c.type === 'text-delta').map((c) => c.text);
    assert.deepEqual(deltas, ['第一段:你好', '第二段', ':完成']);
    const blockEnd = streamChunks.find((c) => c.type === 'block-end');
    assert.equal(blockEnd?.block?.text, '第一段:你好第二段:完成');
    assert.equal(streamChunks.at(-1)?.type, 'finish');

    // 3. 未导出 streamAction 时兼容回退 handleAction
    const legacyChunks = [];
    for await (const chunk of registeredAdapter.stream({
      model: 'legacy-ext::item-2',
      messages: [{ role: 'user', content: [{ type: 'text', text: '测试回退' }] }],
    })) {
      legacyChunks.push(chunk);
    }
    assert.deepEqual(
      legacyChunks.filter((c) => c.type === 'text-delta').map((c) => c.text),
      ['同步回复:测试回退'],
    );
    assert.equal(legacyChunks.find((c) => c.type === 'block-end')?.block?.text, '同步回复:测试回退');

    // 4. 无 :: 分隔符返回清晰错误，不硬编码回退
    const invalidChunks = [];
    for await (const chunk of registeredAdapter.stream({
      model: 'missing-separator',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    })) {
      invalidChunks.push(chunk);
    }
    const invalidEnd = invalidChunks.find((c) => c.type === 'block-end');
    assert.match(invalidEnd?.block?.text || '', /无效的外部扩展会话模型标识/);

    // 5. 直接调用 invokePrivateExtensionStream 时未导出 streamAction 也会回退到 handleAction 单块输出
    const directFallback = [];
    for await (const chunk of invokePrivateExtensionStream(
      'legacy-ext',
      'sendMessage',
      { text: '直连' },
      {},
      { syncRepoRoot: root },
    )) {
      directFallback.push(chunk);
    }
    assert.deepEqual(directFallback, [{ type: 'text-delta', text: '同步回复:直连' }]);
  } finally {
    dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

test('权威内容哈希投影：空白→半截旁白→最终结论、命中短路、流式保护、滑窗清理、重启恢复与纯图片渲染', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-auth-proj-'));
  const ownerFilePath = join(root, 'dsh-au.bridged-sessions.json');
  const extDir = join(root, 'dsh-sync', 'extensions', 'demo-bot');
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, 'extension.json'), JSON.stringify({
    id: 'demo-bot',
    title: '演示机器人',
    surfaces: ['sidebar'],
  }), 'utf8');
  writeFileSync(join(extDir, 'client.js'), 'return () => ({ renderSidebar: () => null, renderStage: () => null });', 'utf8');
  writeFileSync(join(extDir, 'server.js'), `
    let releaseStream = null;
    export async function handleAction({ action }) {
      if (action === 'unblock') {
        if (releaseStream) {
          releaseStream();
          releaseStream = null;
        }
        return { ok: true };
      }
      if (action === 'getTranscript') return { ok: true, entries: [] };
      return { ok: true };
    }
    export async function* streamAction({ action }) {
      if (action !== 'sendMessage') return;
      yield { type: 'text-delta', text: '流式前半段' };
      await new Promise((resolve) => { releaseStream = resolve; });
      yield { type: 'text-delta', text: '-流式收尾' };
    }
  `, 'utf8');

  // 内存持久化桩：记录 create / delete 调用与当前磁盘文件集合
  const files = new Map();
  let createCalls = 0;
  const deletedIds = [];
  const liveSessions = new Map();
  const persistence = {
    async stat(id) {
      return files.has(id) ? { size: files.get(id).length } : null;
    },
    async create(header) {
      if (files.has(header.id)) throw new Error(`already exists: ${header.id}`);
      createCalls += 1;
      files.set(header.id, []);
      return {
        async append(evts) { files.get(header.id).push(...evts); },
        async flush() {},
        async close() {},
      };
    },
    async open(id) {
      if (!files.has(id)) throw new Error(`not found: ${id}`);
      return {
        async read() { return { events: [...files.get(id)] }; },
        async append(evts) { files.get(id).push(...evts); },
        async flush() {},
        async close() {},
      };
    },
    async delete(id) {
      deletedIds.push(id);
      files.delete(id);
    },
  };
  let registeredAdapter = null;
  const mockCtx = {
    sessionPersistence: persistence,
    sessions: {
      get: (id) => liveSessions.get(id) || null,
    },
    llm: {
      registerAdapter(providers, adapter) {
        if (providers.includes(BRIDGED_EXT_LLM_PROVIDER)) registeredAdapter = adapter;
        return () => {};
      },
    },
  };

  const pathOpts = { syncRepoRoot: root, ownerFilePath };
  const dispose = installExtNativeSessionBridge(mockCtx, pathOpts);
  const readAssistantTexts = (dshSessionId) => (files.get(dshSessionId) || [])
    .filter((e) => e.type === 'assistant/message')
    .map((e) => e.data?.message?.content?.[0]?.text || '');

  try {
    resetBridgedSessionMemoryState();

    // 1. 空白会话 (gen=0) → 同轮半截旁白 (isCommentary: true) → 同轮最终结论到达后重进
    const s0 = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-commentary',
      title: '演示对话',
      entries: [],
      pathOpts,
    });
    assert.equal(s0.ok, true);
    assert.equal(s0.mode, 'created');
    assert.equal(s0.dshSessionId, toBridgedDshSessionId('demo-bot', 'item-commentary', 0));

    // 同轮仅出现过程旁白：不丢弃、不用 PENDING_REPLY_TEXT 覆盖，标记 inProgress: true，且必然换代同步
    const commentaryEntries = [
      { role: 'user', content: '帮我看下日志', timestampMs: 1000 },
      { role: 'assistant', isCommentary: true, content: '正在检索错误日志…', timestampMs: 1100 },
    ];
    const parsedCommentary = groupEntriesIntoTurns(commentaryEntries, 'demo-bot');
    assert.equal(parsedCommentary.length, 1);
    assert.equal(parsedCommentary[0].inProgress, true);
    assert.match(parsedCommentary[0].assistantText, /正在检索错误日志…/);
    assert.doesNotMatch(parsedCommentary[0].assistantText, /等待回复中/);

    const s1 = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-commentary',
      title: '演示对话',
      entries: commentaryEntries,
      pathOpts,
    });
    assert.equal(s1.mode, 'synced');
    assert.equal(s1.rebuilt, true);
    assert.equal(s1.dshSessionId, toBridgedDshSessionId('demo-bot', 'item-commentary', 1));
    assert.match(readAssistantTexts(s1.dshSessionId)[0], /正在检索错误日志…/);
    assert.equal(files.has(s0.dshSessionId), false, 'gen=0 旧僵尸文件应被即时清理');

    // 同轮最终结论到达（即使 turnCount 仍为 1）：旁白与正文分离展示，且必然同步出最新结论，绝不卡在 up-to-date
    const finalEntries = [
      ...commentaryEntries,
      { role: 'assistant', isCommentary: false, finishReason: 'stop', content: '根因已定位并修复。', timestampMs: 1200 },
    ];
    const parsedFinal = groupEntriesIntoTurns(finalEntries, 'demo-bot');
    assert.equal(parsedFinal[0].inProgress, false);
    assert.equal(parsedFinal[0].assistantText, '> 正在检索错误日志…\n\n根因已定位并修复。');

    const s2 = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-commentary',
      title: '演示对话',
      entries: finalEntries,
      pathOpts,
    });
    assert.equal(s2.mode, 'synced');
    assert.equal(s2.rebuilt, true);
    assert.equal(s2.dshSessionId, toBridgedDshSessionId('demo-bot', 'item-commentary', 2));
    assert.equal(readAssistantTexts(s2.dshSessionId)[0], '> 正在检索错误日志…\n\n根因已定位并修复。');
    assert.equal(files.has(s1.dshSessionId), false, 'gen=1 旧僵尸文件应被即时清理');

    // 2. 内容完全一致重复打开：命中 snapshotHash 短路，零新建/零换代
    const createsBefore = createCalls;
    const dup = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-commentary',
      title: '演示对话',
      entries: finalEntries,
      pathOpts,
    });
    assert.equal(dup.mode, 'up-to-date');
    assert.equal(dup.rebuilt, false);
    assert.equal(dup.dshSessionId, s2.dshSessionId);
    assert.equal(createCalls, createsBefore);

    // 3. 正在流式输出中重进：命中 activeExtStreams 保护，不新建副本撕裂当前流；流结束后清空 snapshotHash
    assert.ok(registeredAdapter);
    const streamIter = registeredAdapter.stream({
      model: 'demo-bot::item-commentary',
      sessionId: s2.dshSessionId,
      messages: [{ role: 'user', content: [{ type: 'text', text: '继续追问' }] }],
    });
    const firstChunk = await streamIter.next();
    assert.equal(firstChunk.done, false);
    // 确保进入 streamAction 并产出一个 text-delta（此时 stream 处于挂起活跃态）
    const deltaChunk = await streamIter.next();
    assert.equal(deltaChunk.value?.type, 'text-delta');

    const duringStream = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-commentary',
      title: '演示对话',
      entries: finalEntries,
      pathOpts,
    });
    assert.equal(duringStream.mode, 'streaming');
    assert.equal(duringStream.rebuilt, false);
    assert.equal(duringStream.dshSessionId, s2.dshSessionId);

    // 放行流并消费到结束：先触发下一次 next() 让 streamAction 挂起到 Promise，再异步放行
    const nextAfterDelta = streamIter.next();
    await new Promise((r) => setTimeout(r, 20));
    await invokePrivateExtensionAction('demo-bot', 'unblock', {}, {}, pathOpts);
    const secondDelta = await nextAfterDelta;
    assert.equal(secondDelta.value?.text, '-流式收尾');
    while (!(await streamIter.next()).done) { /* drain */ }

    const ledgerAfterStream = JSON.parse(readFileSync(ownerFilePath, 'utf8'));
    assert.equal(ledgerAfterStream.items['demo-bot::item-commentary']?.snapshotHash, '');
    assert.equal(ledgerAfterStream.items['demo-bot::item-commentary']?.dshSessionId, s2.dshSessionId);

    // 4. 长会话滑窗（最老一条滑出窗口，turnCount 不变但内容窗口整体后移）：平滑同步并清理旧僵尸文件
    const windowA = [
      { role: 'user', content: 'Q1', timestampMs: 2001 },
      { role: 'assistant', content: 'A1', timestampMs: 2002 },
      { role: 'user', content: 'Q2', timestampMs: 2003 },
      { role: 'assistant', content: 'A2', timestampMs: 2004 },
    ];
    const w0 = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-window',
      title: '滑窗会话',
      entries: windowA,
      pathOpts,
    });
    assert.equal(w0.mode, 'created');
    const windowB = [
      { role: 'user', content: 'Q2', timestampMs: 2003 },
      { role: 'assistant', content: 'A2', timestampMs: 2004 },
      { role: 'user', content: 'Q3', timestampMs: 2005 },
      { role: 'assistant', content: 'A3', timestampMs: 2006 },
    ];
    const w1 = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-window',
      title: '滑窗会话',
      entries: windowB,
      pathOpts,
    });
    assert.equal(w1.mode, 'synced');
    assert.equal(w1.rebuilt, true);
    assert.deepEqual(readAssistantTexts(w1.dshSessionId), ['A2', 'A3']);
    assert.equal(files.has(w0.dshSessionId), false, '滑窗替换后应清理旧代次磁盘文件');

    // 5. 重启模拟（清空内存状态，仅保留 ownerFilePath 磁盘文件）：重启后从持久化 items 恢复最新代次，不回退 gen=0
    resetBridgedSessionMemoryState();
    const afterRestartSame = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-window',
      title: '滑窗会话',
      entries: windowB,
      pathOpts,
    });
    assert.equal(afterRestartSame.mode, 'up-to-date');
    assert.equal(afterRestartSame.dshSessionId, w1.dshSessionId);

    const windowC = [
      ...windowB,
      { role: 'user', content: 'Q4', timestampMs: 2007 },
      { role: 'assistant', content: 'A4', timestampMs: 2008 },
    ];
    const afterRestartNext = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'demo-bot',
      itemId: 'item-window',
      title: '滑窗会话',
      entries: windowC,
      pathOpts,
    });
    assert.equal(afterRestartNext.mode, 'synced');
    assert.equal(afterRestartNext.dshSessionId, toBridgedDshSessionId('demo-bot', 'item-window', 2));
    assert.deepEqual(lookupBridgedOwner(afterRestartNext.dshSessionId, ownerFilePath), {
      extId: 'demo-bot',
      itemId: 'item-window',
    });
    // owners 中同一条目最多保留当前 + 1 个旧代次，最早 gen=0 已被清理
    const ledgerAfterRestart = JSON.parse(readFileSync(ownerFilePath, 'utf8'));
    const windowOwners = Object.entries(ledgerAfterRestart.owners)
      .filter(([, v]) => v.extId === 'demo-bot' && v.itemId === 'item-window')
      .map(([k]) => k);
    assert.ok(windowOwners.length <= 2);
    assert.equal(windowOwners.includes(w0.dshSessionId), false);

    // 6. 纯图片消息与带 images 数组消息（兼容 http(s):// 与 data:image/）不被丢弃
    const imageTurns = groupEntriesIntoTurns([
      {
        role: 'user',
        content: '',
        images: [{ url: 'data:image/png;base64,iVBORw0KGgo=', alt: '截图' }],
        timestampMs: 3001,
      },
      {
        role: 'assistant',
        content: '',
        images: [{ resolvedUrl: 'https://example.invalid/chart.png', alt: '图表' }],
        timestampMs: 3002,
      },
    ], 'demo-bot');
    assert.equal(imageTurns.length, 1);
    assert.equal(imageTurns[0].userText, '![截图](data:image/png;base64,iVBORw0KGgo=)');
    assert.equal(imageTurns[0].assistantText, '![图表](https://example.invalid/chart.png)');
    assert.ok(deletedIds.length >= 2);
  } finally {
    dispose();
    resetBridgedSessionMemoryState();
    rmSync(root, { recursive: true, force: true });
  }
});

test('syncExtSessionToNativeDsh preferCache=true：命中本地快照跳过 getTranscript 秒开，未命中或快照缺失时回退拉取', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-cache-'));
  const extDir = join(root, 'dsh-sync', 'extensions', 'cache-bot');
  const ownerFilePath = join(root, 'bridged-owners.json');
  const pathOpts = { syncRepoRoot: root, ownerFilePath };
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, 'extension.json'), JSON.stringify({
    id: 'cache-bot',
    title: '缓存测试助手',
    mount: 'sidebar',
    server: 'server.js',
  }), 'utf8');
  writeFileSync(join(extDir, 'server.js'), [
    'let transcriptCalls = 0;',
    'let currentEntries = [',
    '  { role: "user", content: "第一句", timestampMs: 1000 },',
    '  { role: "assistant", content: "第一回", timestampMs: 1100 },',
    '];',
    'export async function handleAction({ action, body }) {',
    '  if (action === "getTranscript") {',
    '    transcriptCalls += 1;',
    '    return { ok: true, entries: currentEntries, title: "历史对话 A" };',
    '  }',
    '  if (action === "getStats") return { ok: true, transcriptCalls };',
    '  if (action === "appendTurn") {',
    '    currentEntries = [...currentEntries, ...(body?.entries || [])];',
    '    return { ok: true };',
    '  }',
    '  return { ok: false, error: "unsupported" };',
    '}',
  ].join('\n'), 'utf8');

  const files = new Map();
  const mockCtx = {
    sessionPersistence: {
      async create(header) {
        if (files.has(header.id)) throw new Error('already exists');
        const list = [];
        files.set(header.id, list);
        return {
          async append(events) { list.push(...events); },
          async flush() {},
          async close() {},
        };
      },
      async stat(id) { return files.has(id) ? { id } : null; },
      async delete(id) { files.delete(id); },
    },
  };

  try {
    resetBridgedSessionMemoryState();

    // 1. 首次打开（本地无缓存）：即使 preferCache=true 也拉取远端历史并创建快照
    const first = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'cache-bot',
      itemId: 'sess-1',
      title: '历史对话 A',
      preferCache: true,
      pathOpts,
    });
    assert.equal(first.ok, true);
    assert.equal(first.mode, 'created');
    let stats = await invokePrivateExtensionAction('cache-bot', 'getStats', {}, {}, pathOpts);
    assert.equal(stats.transcriptCalls, 1);

    // 2. 再次打开（本地有可读快照）：preferCache=true 直接短路返回 cached，零 getTranscript 网络请求
    const cached = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'cache-bot',
      itemId: 'sess-1',
      title: '历史对话 A',
      preferCache: true,
      pathOpts,
    });
    assert.equal(cached.ok, true);
    assert.equal(cached.mode, 'cached');
    assert.equal(cached.needsBackgroundSync, true);
    assert.equal(cached.dshSessionId, first.dshSessionId);
    stats = await invokePrivateExtensionAction('cache-bot', 'getStats', {}, {}, pathOpts);
    assert.equal(stats.transcriptCalls, 1, '命中本地快照时不应发起 getTranscript');

    // 3. 后台静默对账（preferCache=false）：远端无新消息时返回 up-to-date 且复用原会话 ID
    const bgSame = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'cache-bot',
      itemId: 'sess-1',
      title: '历史对话 A',
      preferCache: false,
      pathOpts,
    });
    assert.equal(bgSame.ok, true);
    assert.equal(bgSame.mode, 'up-to-date');
    assert.equal(bgSame.dshSessionId, first.dshSessionId);
    stats = await invokePrivateExtensionAction('cache-bot', 'getStats', {}, {}, pathOpts);
    assert.equal(stats.transcriptCalls, 2);

    // 4. 远端新增一轮后：后台对账生成新代次快照，随后 preferCache=true 直接秒开新代次
    await invokePrivateExtensionAction('cache-bot', 'appendTurn', {
      entries: [
        { role: 'user', content: '第二句', timestampMs: 2000 },
        { role: 'assistant', content: '第二回', timestampMs: 2100 },
      ],
    }, {}, pathOpts);
    const bgUpdated = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'cache-bot',
      itemId: 'sess-1',
      title: '历史对话 A',
      preferCache: false,
      pathOpts,
    });
    assert.equal(bgUpdated.ok, true);
    assert.equal(bgUpdated.mode, 'synced');
    assert.notEqual(bgUpdated.dshSessionId, first.dshSessionId);

    const cachedUpdated = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'cache-bot',
      itemId: 'sess-1',
      title: '历史对话 A',
      preferCache: true,
      pathOpts,
    });
    assert.equal(cachedUpdated.mode, 'cached');
    assert.equal(cachedUpdated.dshSessionId, bgUpdated.dshSessionId);

    // 5. 本地快照被删不可读时：preferCache=true 自动回退拉取远端重建
    files.delete(bgUpdated.dshSessionId);
    const rebuilt = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'cache-bot',
      itemId: 'sess-1',
      title: '历史对话 A',
      preferCache: true,
      pathOpts,
    });
    assert.equal(rebuilt.ok, true);
    assert.equal(rebuilt.mode, 'synced');
    assert.notEqual(rebuilt.dshSessionId, bgUpdated.dshSessionId);
  } finally {
    resetBridgedSessionMemoryState();
    rmSync(root, { recursive: true, force: true });
  }
});

test('syncExtSessionToNativeDsh 防误刷新：缺省标题不触发假重建、空指纹本地回合一致免重建、重建保留已选模型与强度', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-norefresh-'));
  const extDir = join(root, 'dsh-sync', 'extensions', 'stable-bot');
  const ownerFilePath = join(root, 'bridged-owners.json');
  const pathOpts = { syncRepoRoot: root, ownerFilePath };
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, 'extension.json'), JSON.stringify({
    id: 'stable-bot',
    title: '稳定测试助手',
    mount: 'sidebar',
    server: 'server.js',
  }), 'utf8');
  writeFileSync(join(extDir, 'server.js'), [
    'let entries = [',
    '  { role: "user", content: "第一句", timestampMs: 1000 },',
    '  { role: "assistant", content: "第一回", timestampMs: 1100 },',
    '];',
    'export async function handleAction({ action, body }) {',
    '  if (action === "listModels") {',
    '    return { ok: true, defaultModelId: "base", models: [{ id: "base", name: "Base", reasoning: { efforts: [{ id: "low", name: "Low" }, { id: "high", name: "High" }], defaultEffort: "low" } }, { id: "pro", name: "Pro", reasoning: { efforts: [{ id: "high", name: "High" }], defaultEffort: "high" } }] };',
    '  }',
    '  if (action === "getTranscript") return { ok: true, entries };',
    '  if (action === "appendTurn") {',
    '    entries = [...entries, ...(body?.entries || [])];',
    '    return { ok: true };',
    '  }',
    '  return { ok: false, error: "unsupported" };',
    '}',
  ].join('\n'), 'utf8');

  const files = new Map();
  const mockCtx = {
    sessionPersistence: {
      async create(header) {
        if (files.has(header.id)) throw new Error('already exists');
        const list = [];
        files.set(header.id, list);
        return {
          async append(events) { list.push(...events); },
          async flush() {},
          async close() {},
        };
      },
      async stat(id) { return files.has(id) ? { id } : null; },
      async open(id) {
        if (!files.has(id)) return null;
        return {
          async read() { return { events: files.get(id) }; },
          async close() {},
        };
      },
      async delete(id) { files.delete(id); },
    },
  };

  try {
    resetBridgedSessionMemoryState();

    // 1. 首次带真实标题打开
    const first = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'stable-bot',
      itemId: 'sess-stable',
      title: '新对话 12-08 16:00:00',
      pathOpts,
    });
    assert.equal(first.ok, true);
    assert.equal(first.mode, 'created');

    // 2. 窗口重获焦点静默同步漏传 title（为空）：内容回合未变，绝不触发假重建
    const focusSyncNoTitle = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'stable-bot',
      itemId: 'sess-stable',
      title: '',
      pathOpts,
    });
    assert.equal(focusSyncNoTitle.ok, true);
    assert.equal(focusSyncNoTitle.mode, 'up-to-date');
    assert.equal(focusSyncNoTitle.rebuilt, false);
    assert.equal(focusSyncNoTitle.dshSessionId, first.dshSessionId);

    // 3. 模拟流式对话结束后账本 snapshotHash 被置空，但本地持久化事件已包含一致的对话回合：就地补记指纹复用原会话
    const ledger = JSON.parse(readFileSync(ownerFilePath, 'utf8'));
    ledger.items['stable-bot::sess-stable'].snapshotHash = '';
    writeFileSync(ownerFilePath, JSON.stringify(ledger), 'utf8');
    resetBridgedSessionMemoryState();

    const afterStreamSync = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'stable-bot',
      itemId: 'sess-stable',
      title: '新对话 12-08 16:00:00',
      pathOpts,
    });
    assert.equal(afterStreamSync.ok, true);
    assert.equal(afterStreamSync.mode, 'up-to-date');
    assert.equal(afterStreamSync.rebuilt, false);
    assert.equal(afterStreamSync.dshSessionId, first.dshSessionId);
    const ledgerBackfilled = JSON.parse(readFileSync(ownerFilePath, 'utf8'));
    assert.ok(ledgerBackfilled.items['stable-bot::sess-stable'].snapshotHash, '应回写补全 snapshotHash');

    // 4. 远端真有新增消息且前端传入已选模型：重建新快照时保留已选模型与思考强度
    await invokePrivateExtensionAction('stable-bot', 'appendTurn', {
      entries: [
        { role: 'user', content: '第二句', timestampMs: 2000 },
        { role: 'assistant', content: '第二回', timestampMs: 2100 },
      ],
    }, {}, pathOpts);
    const syncedWithModel = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'stable-bot',
      itemId: 'sess-stable',
      title: '新对话 12-08 16:00:00',
      modelSelection: { provider: 'dsh-au-ext:stable-bot', model: 'pro', reasoningEffort: 'high' },
      pathOpts,
    });
    assert.equal(syncedWithModel.ok, true);
    assert.equal(syncedWithModel.mode, 'synced');
    const modelEvt1 = (files.get(syncedWithModel.dshSessionId) || []).find((e) => e.type === 'model/selection');
    assert.deepEqual(modelEvt1?.data, {
      provider: 'dsh-au-ext:stable-bot',
      model: 'pro',
      reasoningEffort: 'high',
    });

    // 5. 再次有新消息且未显式传 modelSelection：自动从旧快照最后一条 model/selection 继承已选模型，不重置回默认
    await invokePrivateExtensionAction('stable-bot', 'appendTurn', {
      entries: [
        { role: 'user', content: '第三句', timestampMs: 3000 },
        { role: 'assistant', content: '第三回', timestampMs: 3100 },
      ],
    }, {}, pathOpts);
    const syncedInherited = await syncExtSessionToNativeDsh(mockCtx, {
      extId: 'stable-bot',
      itemId: 'sess-stable',
      title: '新对话 12-08 16:00:00',
      pathOpts,
    });
    assert.equal(syncedInherited.ok, true);
    assert.equal(syncedInherited.mode, 'synced');
    const modelEvt2 = (files.get(syncedInherited.dshSessionId) || []).find((e) => e.type === 'model/selection');
    assert.deepEqual(modelEvt2?.data, {
      provider: 'dsh-au-ext:stable-bot',
      model: 'pro',
      reasoningEffort: 'high',
    });
  } finally {
    resetBridgedSessionMemoryState();
    rmSync(root, { recursive: true, force: true });
  }
});

test('支持 surfaces: ["modal"] 独立大弹窗扩展及 Doctor 硬编码色值非阻断提醒', async () => {
  assert.deepEqual(normalizeExtensionSurfaces({ surfaces: ['modal'] }), ['modal']);
  // var(--au-*, #fallback) 兜底不误报，裸写 #hex / rgba() 会给 warning
  assert.deepEqual(
    inspectExtensionStyleHardcodedColors('.box { color: var(--au-text-primary, #111); background: var(--au-surface-card); }'),
    [],
  );
  const warns = inspectExtensionStyleHardcodedColors('.box { color: #ff0000; background: rgba(0, 0, 0, 0.5); }');
  assert.equal(warns.length, 1);
  assert.match(warns[0], /裸硬编码色值/);

  const root = mkdtempSync(join(tmpdir(), 'dsh-au-modal-ext-'));
  const okDir = join(root, 'dsh-sync', 'extensions', 'ok-modal');
  const badDir = join(root, 'dsh-sync', 'extensions', 'bad-modal');
  mkdirSync(okDir, { recursive: true });
  mkdirSync(badDir, { recursive: true });

  writeFileSync(join(okDir, 'extension.json'), JSON.stringify({
    id: 'ok-modal',
    title: '弹窗扩展',
    order: 35,
    surfaces: ['modal'],
  }), 'utf8');
  writeFileSync(join(okDir, 'client.js'), 'return () => ({ renderModal: () => null });', 'utf8');
  writeFileSync(join(okDir, 'styles.css'), '.box { color: var(--au-text-primary); }', 'utf8');

  writeFileSync(join(badDir, 'extension.json'), JSON.stringify({
    id: 'bad-modal',
    title: '坏弹窗',
    order: 36,
    surfaces: ['modal'],
  }), 'utf8');
  writeFileSync(join(badDir, 'client.js'), 'return () => ({});', 'utf8');
  writeFileSync(join(badDir, 'styles.css'), '.bad { color: #123456; }', 'utf8');

  try {
    const report = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    const okEntry = report.extensions.find((e) => e.id === 'ok-modal');
    const badEntry = report.extensions.find((e) => e.id === 'bad-modal');
    assert.equal(okEntry?.status, 'ok');
    assert.deepEqual(okEntry?.warnings, []);
    assert.equal(badEntry?.status, 'fail');
    assert.ok(badEntry.issues.some((i) => /renderModal/.test(i)));
    assert.ok(badEntry.warnings.some((w) => /裸硬编码色值/.test(w)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('generateTextWithHostLlm 无痕调用宿主 ctx.llm.prepareCall + stream 并支持自动回退默认模型', async () => {
  let receivedConfig = null;
  let receivedMessages = null;
  const fakeCtx = {
    get: (name) => (name === 'llm' ? {
      prepareCall: async (cfg) => {
        receivedConfig = cfg;
        return {
          config: cfg,
          stream: async function* (opts) {
            receivedMessages = opts.messages;
            yield { type: 'text-delta', text: '### 新增与优化\n' };
            yield { type: 'text-delta', text: '- **直调模型**：无痕生成成功' };
            yield { type: 'finish', reason: { kind: 'stop' } };
          },
        };
      },
    } : null),
  };

  const res = await generateTextWithHostLlm(fakeCtx, {
    systemPrompt: '你是日志助手',
    userPrompt: '生成发布日志',
    getModelCatalog: async () => ({
      ok: true,
      catalog: { defaultModel: { provider: 'gbu', model: 'gemini-4-neon', reasoningEffort: 'medium' } },
    }),
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, 'gbu');
  assert.equal(res.model, 'gemini-4-neon');
  assert.equal(res.text, '### 新增与优化\n- **直调模型**：无痕生成成功');
  assert.equal(receivedConfig.provider, 'gbu');
  assert.equal(receivedMessages.length, 2);
  assert.equal(receivedMessages[0].role, 'system');
  assert.equal(receivedMessages[1].role, 'user');
});

test('surfaces: ["bridge"] 纯桥接扩展不挂载工作台页签、Doctor 放行且允许预览沙盒调用', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-bridge-ext-'));
  try {
    const extDir = join(root, 'dsh-sync', 'extensions', 'demo-bridge');
    mkdirSync(extDir, { recursive: true });
    writeFileSync(join(extDir, 'extension.json'), JSON.stringify({
      id: 'demo-bridge',
      title: '纯桥接服务',
      surfaces: ['bridge'],
      allowPreviewBridge: true,
      serverFile: 'server.js',
    }), 'utf8');
    writeFileSync(join(extDir, 'server.js'), `
      export async function handleAction({ action }) {
        if (action === 'ping') return { ok: true, pong: true };
        return { ok: false, error: 'unknown' };
      }
    `, 'utf8');

    // 不暴露给工作台客户端，避免占位产生空白页签
    const clientList = listPrivateExtensionsForClient({ syncRepoRoot: root });
    assert.equal(clientList.length, 0);

    // Doctor 校验通过（不要求提供 client.js）
    const doctor = await runPrivateExtensionsDoctor({ syncRepoRoot: root });
    assert.equal(doctor.ok, true);
    assert.equal(doctor.extensions.length, 1);
    assert.equal(doctor.extensions[0].status, 'ok');

    // 预览沙盒中继仍可正常调用服务端动作
    const res = await invokePrivateExtensionAction('demo-bridge', 'ping', {}, { fromPreviewBridge: true }, { syncRepoRoot: root });
    assert.deepEqual(res, { ok: true, pong: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Au 设计系统静态体检：自动拦截原生 select / checkbox、DSH 深色四边纯白框与英文代码字段括号，规范写法零警告', () => {
  const badClient = `
    return function useExtension() {
      const label = '桌面显示名 (labelOverride)';
      return {
        renderCenter: () => h('div', null,
          h('select', null, h('option', null, 'a')),
          h('input', { type: 'checkbox' })
        ),
      };
    };
  `;
  const clientWarnings = inspectExtensionClientAuGuardrails(badClient, 'client.js');
  assert.equal(clientWarnings.length, 3);
  assert.match(clientWarnings[0], /select/);
  assert.match(clientWarnings[1], /checkbox/);
  assert.match(clientWarnings[2], /labelOverride/);

  const badCss = '.card.is-selected { border-color: var(--au-accent); } .btn.primary { border-color: var(--au-accent); } .choice.is-active { border-color: color-mix(in srgb, var(--au-accent) 42%, var(--au-line-strong)); }';
  const cssWarnings = inspectExtensionStyleAuGuardrails(badCss, 'styles.css');
  assert.equal(cssWarnings.length, 1);
  assert.match(cssWarnings[0], /\.card\.is-selected/);

  const cleanClient = `
    return function useExtension() {
      return {
        renderCenter: () => h('div', { className: 'au-segmented' },
          h('button', { type: 'button', role: 'switch', className: 'au-switch is-on' }),
          h('span', null, '桌面显示名')
        ),
      };
    };
  `;
  assert.deepEqual(inspectExtensionClientAuGuardrails(cleanClient, 'client.js'), []);
  const cleanCss = '.row.is-selected { background: var(--au-accent-soft); box-shadow: inset 2.5px 0 0 color-mix(in srgb, var(--au-accent) 55%, var(--au-line-strong)); }';
  assert.deepEqual(inspectExtensionStyleAuGuardrails(cleanCss, 'styles.css'), []);
});
