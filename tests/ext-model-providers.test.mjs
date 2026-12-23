// 私人扩展声明模型清单 → DSH 原生模型菜单与强度菜单 → 发送携带选项
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BRIDGED_EXT_LLM_PROVIDER,
  buildDshSeedEvents,
  installExtNativeSessionBridge,
  lookupBridgedOwner,
  rememberBridgedOwner,
  syncExtSessionToNativeDsh,
  toBridgedDshSessionId,
  toExtModelProviderId,
} from '../lib/ext-native-session-bridge.js';
import { inspectExtensionModelList } from '../lib/private-extensions.js';

/** 写一个测试扩展：可选声明模型清单；sendMessage 原样回显收到的字段。 */
function writeExt(root, id, { models = null } = {}) {
  const dir = join(root, 'dsh-sync', 'extensions', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'extension.json'), JSON.stringify({ id, title: `${id} 标题`, surfaces: ['sidebar'] }), 'utf8');
  writeFileSync(join(dir, 'client.js'), 'return () => ({ renderStage: () => null });', 'utf8');
  writeFileSync(join(dir, 'server.js'), `
    const MODELS = ${JSON.stringify(models)};
    export async function handleAction({ action, body }) {
      if (action === 'listModels') {
        return MODELS ? { ok: true, models: MODELS, defaultModelId: MODELS[0].id } : { ok: false, error: 'unknown action' };
      }
      if (action === 'getTranscript') return { ok: true, entries: [] };
      if (action === 'sendMessage') {
        return { ok: true, reply: JSON.stringify({ sessionId: body.sessionId, text: body.text, modelOption: body.modelOption ?? null, effort: body.effort ?? null }) };
      }
      return { ok: true };
    }
  `, 'utf8');
}

function createMockLlm() {
  const registrations = [];
  return {
    registrations,
    registerAdapter(providers, adapter) {
      const reg = { providers: [...providers], adapter };
      registrations.push(reg);
      const handle = () => { reg.providers = []; };
      handle.replace = (next) => { reg.providers = [...next]; };
      return handle;
    },
  };
}

async function collectReply(adapter, options) {
  let text = '';
  for await (const chunk of adapter.stream(options)) {
    if (chunk.type === 'block-end') text = chunk.block.text;
  }
  return text;
}

const MODELS = [
  { id: 'plain', name: '普通档', reasoning: { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }], defaultEffort: 'low' } },
  { id: 'expert', name: '专家', description: '带专项能力', reasoning: { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }], defaultEffort: 'high' } },
];

test('声明清单的扩展注册独立提供方：目录、强度、按会话归属发送、误选拦截、重启找回', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-models-'));
  const ownerFilePath = join(root, 'owners.json');
  writeExt(root, 'with-models', { models: MODELS });
  writeExt(root, 'no-models');
  const llm = createMockLlm();
  const dispose = installExtNativeSessionBridge({ llm }, { syncRepoRoot: root, ownerFilePath });
  try {
    const routes = await dispose.refreshExtModelProviders();
    const provider = toExtModelProviderId('with-models');
    // 只给声明了清单的扩展注册提供方；旧转接提供方仍单独注册
    assert.deepEqual(routes, [provider]);
    assert.deepEqual(llm.registrations[0].providers, [BRIDGED_EXT_LLM_PROVIDER]);
    const extReg = llm.registrations.find((r) => r.providers.includes(provider));
    assert.ok(extReg);
    const adapter = extReg.adapter;
    assert.equal(adapter.providerInfo(provider).name, 'with-models 标题');

    // 目录：模型名称与描述；强度：解析结果里带完整强度清单
    const listed = await adapter.listModels(provider);
    assert.deepEqual(listed.map((m) => [m.id, m.name]), [['plain', '普通档'], ['expert', '专家']]);
    const resolved = await adapter.resolveModel(provider, 'expert');
    assert.deepEqual(resolved.reasoning, { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }], defaultEffort: 'high' });

    // 新会话：初始选择写扩展提供方 + 默认模型 + 默认强度，归属落盘
    const synced = await syncExtSessionToNativeDsh({}, { extId: 'with-models', itemId: 'item-1', entries: [], pathOpts: { syncRepoRoot: root, ownerFilePath } });
    assert.equal(synced.ok, true);
    assert.deepEqual(lookupBridgedOwner(synced.dshSessionId, ownerFilePath), { extId: 'with-models', itemId: 'item-1' });

    // 发送：按 DSH 会话 id 找回条目，并携带所选模型与强度
    const reply = await collectReply(adapter, {
      provider, model: 'expert', reasoningEffort: 'high', sessionId: synced.dshSessionId,
      messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }],
    });
    assert.deepEqual(JSON.parse(reply), { sessionId: 'item-1', text: '你好', modelOption: 'expert', effort: 'high' });

    // 普通 DSH 会话误选扩展模型：拦下并提示，不发给扩展
    const blocked = await collectReply(adapter, {
      provider, model: 'plain', sessionId: 'not-a-bridged-session',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    });
    assert.match(blocked, /消息没有发出/);

    // 重启后：只剩落盘文件也能找回归属
    rememberBridgedOwner('restart-session', { extId: 'with-models', itemId: 'item-9' }, ownerFilePath);
    const afterRestart = await collectReply(adapter, {
      provider, model: 'plain', sessionId: 'restart-session',
      messages: [{ role: 'user', content: [{ type: 'text', text: '重启后' }] }],
    });
    assert.equal(JSON.parse(afterRestart).sessionId, 'item-9');

    // 旧转接提供方：历史会话照旧可发，且不带新字段
    const legacy = await collectReply(llm.registrations[0].adapter, {
      model: 'no-models::old-item', messages: [{ role: 'user', content: [{ type: 'text', text: '旧会话' }] }],
    });
    assert.deepEqual(JSON.parse(legacy), { sessionId: 'old-item', text: '旧会话', modelOption: null, effort: null });
  } finally {
    dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

test('种子事件：传入初始选择时写扩展提供方，不传时沿用旧转接标识', () => {
  const withSel = buildDshSeedEvents({ dshSessionId: 's', extId: 'e', itemId: 'i', modelSelection: { provider: 'dsh-au-ext:e', model: 'm', reasoningEffort: 'low' } });
  assert.deepEqual(withSel[0].data, { provider: 'dsh-au-ext:e', model: 'm', reasoningEffort: 'low' });
  const legacy = buildDshSeedEvents({ dshSessionId: 's', extId: 'e', itemId: 'i' });
  assert.deepEqual(legacy[0].data, { provider: BRIDGED_EXT_LLM_PROVIDER, model: 'e::i' });
});

test('体检：合法清单无警告，结构不合法给出警告，未实现 listModels 不报警', async () => {
  const mk = (res) => ({ handleAction: async () => res });
  assert.deepEqual(await inspectExtensionModelList(mk({ ok: true, models: MODELS, defaultModelId: 'plain' })), []);
  assert.deepEqual(await inspectExtensionModelList(mk({ ok: false, error: 'unknown action' })), []);
  const bad = await inspectExtensionModelList(mk({ ok: true, models: [{ id: 'a' }, { id: 'a', reasoning: { efforts: [{ id: 'x' }], defaultEffort: 'y' } }], defaultModelId: 'zz' }));
  assert.equal(bad.length, 3);
});

test('空的外部会话落盘一轮开场消息，DSH 不再显示首页；再次打开不重建，外部有回合后正常替换', async () => {
  const files = new Map();
  const persistence = {
    create: async (header) => {
      if (files.has(header.id)) throw new Error('exists');
      files.set(header.id, []);
      return { append: async (evts) => { files.get(header.id).push(...evts); }, flush: async () => {}, close: async () => {} };
    },
    open: async (id) => ({
      read: async () => ({ events: [...files.get(id)] }),
      append: async (evts) => { files.get(id).push(...evts); },
      flush: async () => {},
      close: async () => {},
    }),
  };
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-welcome-'));
  writeExt(root, 'welcome-ext');
  const pathOpts = { syncRepoRoot: root, ownerFilePath: join(root, 'owners.json') };
  const ctx = { sessionPersistence: persistence };
  try {
    const first = await syncExtSessionToNativeDsh(ctx, { extId: 'welcome-ext', itemId: 'empty-item', entries: [], pathOpts });
    assert.equal(first.mode, 'created');
    const events = files.get(first.dshSessionId);
    // 恰好一轮，只有助手开场消息，没有用户消息
    assert.equal(events.filter((e) => e.type === 'turn/end').length, 1);
    assert.equal(events.filter((e) => e.type === 'user/message').length, 0);
    const welcome = events.find((e) => e.type === 'assistant/message');
    assert.match(welcome.data.message.content[0].text, /已连接「welcome-ext 标题」/);

    // 外部仍为空时再次打开：识别开场轮，不重建
    const again = await syncExtSessionToNativeDsh(ctx, { extId: 'welcome-ext', itemId: 'empty-item', entries: [], pathOpts });
    assert.equal(again.dshSessionId, first.dshSessionId);
    assert.equal(again.mode, 'up-to-date');

    // 旧版本留下的零轮次空会话：打开时重建并补上开场轮
    const legacyId = toBridgedDshSessionId('welcome-ext', 'legacy-item', 0);
    files.set(legacyId, buildDshSeedEvents({ dshSessionId: legacyId, extId: 'welcome-ext', itemId: 'legacy-item' }));
    const legacy = await syncExtSessionToNativeDsh(ctx, { extId: 'welcome-ext', itemId: 'legacy-item', entries: [], pathOpts });
    assert.equal(legacy.rebuilt, true);
    assert.equal(legacy.mode, 'synced');
    assert.equal(files.get(legacy.dshSessionId).filter((e) => e.type === 'turn/end').length, 1);

    // 外部已有真实回合：换成真实历史，不再带开场轮
    const real = await syncExtSessionToNativeDsh(ctx, {
      extId: 'welcome-ext', itemId: 'empty-item', pathOpts,
      entries: [{ role: 'user', content: '真实提问', ts: 1 }, { role: 'assistant', content: '真实回答', ts: 2 }],
    });
    const realEvents = files.get(real.dshSessionId);
    assert.equal(realEvents.filter((e) => e.type === 'user/message').length, 1);
    assert.equal(realEvents.some((e) => String(e?.data?.message?.id || '').endsWith(':welcome')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('转发只取用户本人输入：跳过 DSH 追加在其后的工作区说明、运行环境、技能目录与时间上下文', async () => {
  const { extractLatestPromptPayload } = await import('../lib/ext-native-session-bridge.js');
  const ctxMsg = (kind, text) => ({ role: 'user', source: { kind }, content: [{ type: 'text', text }] });
  const messages = [
    { role: 'assistant', content: [{ type: 'text', text: '已连接「Auu」' }] },
    { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '你好' }] },
    ctxMsg('agent-instructions', '<system-reminder> 工作区说明'),
    ctxMsg('runtime-context', '<system-reminder> 运行环境'),
    ctxMsg('skill-catalog', '<system-reminder> 技能目录'),
    ctxMsg('time-context', 'Time sampled while preparing turn 2'),
  ];
  assert.equal((await extractLatestPromptPayload(messages)).text, '你好');
  // 旧数据没有来源字段时仍视为用户输入
  assert.equal((await extractLatestPromptPayload([{ role: 'user', content: [{ type: 'text', text: '旧格式' }] }])).text, '旧格式');
});

test('外部最后一轮还没回完时不落盘占位；旧版本留下的占位在回复到达后重建', async () => {
  const files = new Map();
  const persistence = {
    create: async (header) => {
      if (files.has(header.id)) throw new Error('exists');
      files.set(header.id, []);
      return { append: async (evts) => { files.get(header.id).push(...evts); }, flush: async () => {}, close: async () => {} };
    },
    open: async (id) => ({ read: async () => ({ events: [...files.get(id)] }), append: async (evts) => { files.get(id).push(...evts); }, flush: async () => {}, close: async () => {} }),
  };
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-pending-'));
  writeExt(root, 'pending-ext');
  const pathOpts = { syncRepoRoot: root, ownerFilePath: join(root, 'owners.json') };
  const ctx = { sessionPersistence: persistence };
  const texts = (id) => files.get(id).filter((e) => e.type === 'assistant/message').map((e) => e.data.message.content[0].text);
  try {
    const half = await syncExtSessionToNativeDsh(ctx, { extId: 'pending-ext', itemId: 'p1', pathOpts, entries: [{ role: 'user', content: '还没回' }] });
    assert.equal(texts(half.dshSessionId).includes('（等待回复中…）'), false);

    // 模拟旧版本：已落盘一轮「等待回复」占位
    const staleId = toBridgedDshSessionId('pending-ext', 'p2', 0);
    files.set(staleId, buildDshSeedEvents({ dshSessionId: staleId, extId: 'pending-ext', itemId: 'p2', turns: [{ userText: '问题', userTime: 1, assistantText: '（等待回复中…）', assistantTime: 2 }] }));
    const healed = await syncExtSessionToNativeDsh(ctx, { extId: 'pending-ext', itemId: 'p2', pathOpts, entries: [{ role: 'user', content: '问题', timestampMs: 1 }, { role: 'assistant', content: '真实回答', timestampMs: 2 }] });
    assert.deepEqual(texts(healed.dshSessionId), ['真实回答']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('图片附件只带内容编号时：按附件服务或本地附件仓库读出字节，以 data URL 交给扩展', async () => {
  const { extractLatestPromptPayload } = await import('../lib/ext-native-session-bridge.js');
  const home = mkdtempSync(join(tmpdir(), 'dsh-au-att-'));
  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const digest = 'b'.repeat(64);
  const bytes = Buffer.from('fake-webp-bytes');
  mkdirSync(join(home, 'attachments', 'v1', 'objects', 'bb'), { recursive: true });
  writeFileSync(join(home, 'attachments', 'v1', 'objects', 'bb', digest), bytes);
  const ref = { attachmentId: `sha256:${digest}`, mediaType: 'image/webp', name: 'image.png', width: 1, height: 1, bytes: bytes.length };
  const messages = [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '看图' }, { type: 'image', attachment: ref }] }];
  const expected = `data:image/webp;base64,${bytes.toString('base64')}`;
  try {
    // 1. 上下文没有注入附件服务（get 抛错）：回退本地附件仓库
    const throwingCtx = { get: () => { throw new Error('cannot get property "attachments" without inject'); } };
    const viaStore = await extractLatestPromptPayload(messages, throwingCtx);
    assert.equal(viaStore.text, '看图');
    assert.equal(viaStore.attachments[0].dataUrl, expected);
    // 2. 附件服务可用：readImage 收到完整引用（不是裸编号）
    let received = null;
    const svcCtx = { get: () => ({ readImage: async (r) => { received = r; return { ref: r, data: bytes }; } }) };
    const viaSvc = await extractLatestPromptPayload(messages, svcCtx);
    assert.equal(received?.attachmentId, ref.attachmentId);
    assert.equal(viaSvc.attachments[0].dataUrl, expected);
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prevHome;
    rmSync(home, { recursive: true, force: true });
  }
});

test('纯工作台扩展（无 sidebar 入口）即使实现了 listModels 也不会注册为模型提供方', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-au-ext-workbench-only-'));
  const ownerFilePath = join(root, 'owners.json');
  const dir = join(root, 'dsh-sync', 'extensions', 'wb-only');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'extension.json'), JSON.stringify({ id: 'wb-only', title: '纯工作台管理页' }), 'utf8');
  writeFileSync(join(dir, 'client.js'), 'return () => ({ renderCenter: () => null });', 'utf8');
  writeFileSync(join(dir, 'server.js'), `
    export async function handleAction({ action }) {
      if (action === 'listModels') return { ok: true, models: [{ id: 'fake', name: 'Fake' }], defaultModelId: 'fake' };
      return { ok: true };
    }
  `, 'utf8');
  const llm = createMockLlm();
  const dispose = installExtNativeSessionBridge({ llm }, { syncRepoRoot: root, ownerFilePath });
  try {
    const routes = await dispose.refreshExtModelProviders();
    assert.deepEqual(routes, []);
  } finally {
    dispose();
    rmSync(root, { recursive: true, force: true });
  }
});
