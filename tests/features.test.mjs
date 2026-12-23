import './isolate-sync.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, saveConfig } from '../lib/config-store.js';
import {
  DEFAULT_AUTO_CONTINUE,
  DEFAULT_AUTO_CONTINUE_RULES,
  DEFAULT_FEATURES,
  normalizeAutoContinue,
  normalizeAutoContinueRule,
  normalizeFeatures,
} from '../lib/features.js';

// 旧配置和非布尔脏数据不能意外开启新的宿主级限制。
test('功能开关：todo 默认开启，权限与目标创建限制只有显式 true 才开启', () => {
  const cases = [
    [undefined, { todo: true, fullAccessByDefault: false, blockGoalCreation: false }],
    [{}, { todo: true, fullAccessByDefault: false, blockGoalCreation: false }],
    [{ todo: 'no' }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false }],
    [{ todo: 0 }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false }],
    [{ todo: false }, { todo: false, fullAccessByDefault: false, blockGoalCreation: false }],
    [{ fullAccessByDefault: true }, { todo: true, fullAccessByDefault: true, blockGoalCreation: false }],
    [{ fullAccessByDefault: 'yes' }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false }],
    [{ todo: false, fullAccessByDefault: true, blockGoalCreation: true }, { todo: false, fullAccessByDefault: true, blockGoalCreation: true }],
    ...[null, false, 'true', 1, [], {}].map((blockGoalCreation) => [
      { blockGoalCreation }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false },
    ]),
    [{ blockGoalCreation: true }, { todo: true, fullAccessByDefault: false, blockGoalCreation: true }],
    [{ disconnectRemotesOnLock: true }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false, disconnectRemotesOnLock: true }],
    ...[null, false, 'true', 1, [], {}].map((disconnectRemotesOnLock) => [
      { disconnectRemotesOnLock },
      { todo: true, fullAccessByDefault: false, blockGoalCreation: false },
    ]),
    [{ sidebarWorkbench: true }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false, sidebarWorkbench: true }],
    ...[null, false, 'true', 1, [], {}].map((sidebarWorkbench) => [
      { sidebarWorkbench },
      { todo: true, fullAccessByDefault: false, blockGoalCreation: false },
    ]),
    [{ plainReportCard: true }, { todo: true, fullAccessByDefault: false, blockGoalCreation: false, plainReportCard: true }],
    ...[null, false, 'true', 1, [], {}].map((plainReportCard) => [
      { plainReportCard },
      { todo: true, fullAccessByDefault: false, blockGoalCreation: false },
    ]),
  ];
  assert.deepEqual(normalizeFeatures(undefined), DEFAULT_FEATURES);
  for (const [raw, expected] of cases) {
    // 远程 DSH 管理缺字段时保持开启；侧边栏入口、说人话卡片与跨对话交接默认关闭；侧边栏扩展开关默认为空对象。
    assert.deepEqual(normalizeFeatures(raw), { remoteManagement: true, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: false, sessionHandoff: false, sidebarExtensions: {}, ...expected });
  }
  assert.equal(normalizeFeatures({ sessionHandoff: true }).sessionHandoff, true);
  assert.equal(normalizeFeatures({ sessionHandoff: 'true' }).sessionHandoff, false);
  // 侧边栏私人扩展开关仅保留显式布尔值，脏数据和非对象一律丢弃。
  assert.deepEqual(
    normalizeFeatures({ sidebarExtensions: { 'custom-bot': false, 'demo-workspace': true, bad: 'false', empty: 0, '  ': false } }).sidebarExtensions,
    { 'custom-bot': false, 'demo-workspace': true },
  );
  for (const bad of [null, undefined, [], 'custom-bot', 123]) {
    assert.deepEqual(normalizeFeatures({ sidebarExtensions: bad }).sidebarExtensions, {});
  }
  for (const remoteManagement of [undefined, null, 'false', 0, true]) {
    assert.equal(normalizeFeatures({ remoteManagement }).remoteManagement, true);
  }
  assert.equal(normalizeFeatures({ remoteManagement: false }).remoteManagement, false);
});

test('配置读写往返保留全部宿主功能开关，旧配置缺目标限制字段时不改变原行为', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-features-'));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = dir;
  try {
    assert.deepEqual(loadConfig().features, { todo: true, remoteManagement: true, fullAccessByDefault: false, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: false, sessionHandoff: false, sidebarExtensions: {} });
    const cfg = loadConfig();
    cfg.features = normalizeFeatures({ todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: true, disconnectRemotesOnLock: true, sidebarWorkbench: true, plainReportCard: true, sessionHandoff: true, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });
    saveConfig(cfg);
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: true, disconnectRemotesOnLock: true, sidebarWorkbench: true, plainReportCard: true, sessionHandoff: true, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });

    const filePath = join(dir, 'dsh-au.config.json');
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    delete raw.features.blockGoalCreation;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: false, disconnectRemotesOnLock: true, sidebarWorkbench: true, plainReportCard: true, sessionHandoff: true, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });
    delete raw.features.disconnectRemotesOnLock;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: true, plainReportCard: true, sessionHandoff: true, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });
    delete raw.features.sidebarWorkbench;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: true, sessionHandoff: true, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });
    delete raw.features.plainReportCard;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: false, sessionHandoff: true, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });
    delete raw.features.sessionHandoff;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: false, sessionHandoff: false, sidebarExtensions: { 'custom-bot': false, 'demo-workspace': false } });
    delete raw.features.sidebarExtensions;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: false, remoteManagement: true, fullAccessByDefault: true, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: false, sessionHandoff: false, sidebarExtensions: {} });
    delete raw.features;
    writeFileSync(filePath, JSON.stringify(raw), 'utf8');
    assert.deepEqual(loadConfig().features, { todo: true, remoteManagement: true, fullAccessByDefault: false, blockGoalCreation: false, disconnectRemotesOnLock: false, sidebarWorkbench: false, plainReportCard: false, sessionHandoff: false, sidebarExtensions: {} });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
  }
});

test('设置源码提供四个功能开关，目标创建限制与完全权限同组并仅保存当前宿主', () => {
  // 客户端由主任务统一构建；这里验证设置源码，不强迫子任务重建已有用户 bundle。
  const client = readFileSync(new URL('../client/src/13-settings.js', import.meta.url), 'utf8');
  assert.match(client, /callApi\('getFeatures'\)/);
  assert.match(client, /callApi\('saveFeatures', \{ todo: Boolean\(next\) \}\)/);
  assert.match(client, /callApi\('saveFeatures', \{ fullAccessByDefault: Boolean\(next\) \}\)/);
  assert.match(client, /callApi\('saveFeatures', \{ blockGoalCreation: Boolean\(next\) \}\)/);
  assert.match(client, /callApi\('saveFeatures', \{ sidebarWorkbench: Boolean\(next\) \}\)/);
  assert.match(client, /callApi\('saveFeatures', \{ plainReportCard: Boolean\(next\) \}\)/);
  assert.match(client, /callApi\('saveFeatures', \{ sidebarExtensions: \{ \[extId\]: Boolean\(next\) \} \}\)/);
  assert.match(client, /h\(SidebarExtensionsFeatureGroup\)/);
  assert.match(client, /title: '侧栏「最近」置顶分组'/);
  assert.match(client, /title: '在侧边栏显示 dsh-au'/);
  assert.match(client, /badge: '用户自定义'/);
  assert.match(client, /title: '结构化汇报与步骤卡片（实验）'/);
  assert.match(client, /title: '新开对话默认完全权限'/);
  assert.match(client, /title: '启用移动端适配'/);
  assert.match(client, /writeMobileFeatureEnabled\(next\)/);
  assert.match(client, /callApi\('saveFeatures', \{ disconnectRemotesOnLock: Boolean\(next\) \}\)/);
  assert.match(client, /title: '锁屏时断开远程 DSH'/);
  assert.match(client, /h\(SidebarWorkbenchFeatureGroup\),\s*h\(SidebarExtensionsFeatureGroup\),\s*h\(TodoFeatureGroup\)/);
  assert.match(client, /h\(MobileFeatureGroup\),\s*h\(WindowMemoryFeatureGroup\)/);
  assert.match(client, /h\(FullAccessFeatureGroup\),\s*h\(GoalCreationFeatureGroup\)/);
  assert.deepEqual(normalizeAutoContinue(undefined), DEFAULT_AUTO_CONTINUE);
  assert.deepEqual(normalizeAutoContinue({ enabled: false, retryDelaySec: 1, maxRetries: 99, prompt: '  接着写  ' }), {
    enabled: false,
    retryDelaySec: 5,
    maxRetries: 30,
    compactOnDisconnect: true,
    continueOnTruncate: true,
    prompt: '接着写',
    rephraseOnFiltered: false,
    filteredMaxRetries: DEFAULT_AUTO_CONTINUE.filteredMaxRetries,
    filteredPrompt: DEFAULT_AUTO_CONTINUE.filteredPrompt,
    splitOnPrematureStream: false,
    prematureStreamMaxRetries: DEFAULT_AUTO_CONTINUE.prematureStreamMaxRetries,
    prematureStreamPrompt: DEFAULT_AUTO_CONTINUE.prematureStreamPrompt,
    rules: [],
  });
});

test('内容过滤续写配置：默认关闭、显式开启生效、限次裁剪到 1~5、空提示词回退默认', () => {
  assert.equal(DEFAULT_AUTO_CONTINUE.rephraseOnFiltered, false);
  assert.equal(normalizeAutoContinue(undefined).rephraseOnFiltered, false);
  assert.equal(normalizeAutoContinue({ rephraseOnFiltered: 'true' }).rephraseOnFiltered, false);
  assert.equal(normalizeAutoContinue({ rephraseOnFiltered: true }).rephraseOnFiltered, true);
  assert.equal(normalizeAutoContinue({ filteredMaxRetries: 99 }).filteredMaxRetries, 5);
  assert.equal(normalizeAutoContinue({ filteredMaxRetries: 0 }).filteredMaxRetries, 1);
  assert.equal(normalizeAutoContinue({ filteredMaxRetries: '' }).filteredMaxRetries, DEFAULT_AUTO_CONTINUE.filteredMaxRetries);
  assert.equal(normalizeAutoContinue({ rephraseOnFiltered: false }).rephraseOnFiltered, false);
  assert.equal(normalizeAutoContinue({ filteredPrompt: '   ' }).filteredPrompt, DEFAULT_AUTO_CONTINUE.filteredPrompt);
  assert.equal(normalizeAutoContinue({ filteredPrompt: ' 换说法 ' }).filteredPrompt, '换说法');
});

test('上游流静默超时分片续写配置：默认关闭、显式开启生效、限次裁剪到 1~5、空提示词回退默认', () => {
  assert.equal(DEFAULT_AUTO_CONTINUE.splitOnPrematureStream, false);
  assert.equal(normalizeAutoContinue(undefined).splitOnPrematureStream, false);
  assert.equal(normalizeAutoContinue({ splitOnPrematureStream: 'true' }).splitOnPrematureStream, false);
  assert.equal(normalizeAutoContinue({ splitOnPrematureStream: true }).splitOnPrematureStream, true);
  assert.equal(DEFAULT_AUTO_CONTINUE.prematureStreamMaxRetries, 2);
  assert.equal(normalizeAutoContinue({ prematureStreamMaxRetries: 99 }).prematureStreamMaxRetries, 5);
  assert.equal(normalizeAutoContinue({ prematureStreamMaxRetries: 0 }).prematureStreamMaxRetries, 1);
  assert.equal(
    normalizeAutoContinue({ prematureStreamMaxRetries: '' }).prematureStreamMaxRetries,
    DEFAULT_AUTO_CONTINUE.prematureStreamMaxRetries,
  );
  assert.equal(normalizeAutoContinue({ splitOnPrematureStream: false }).splitOnPrematureStream, false);
  assert.equal(
    normalizeAutoContinue({ prematureStreamPrompt: '   ' }).prematureStreamPrompt,
    DEFAULT_AUTO_CONTINUE.prematureStreamPrompt,
  );
  assert.equal(normalizeAutoContinue({ prematureStreamPrompt: ' 拆小片段 ' }).prematureStreamPrompt, '拆小片段');
  const longPrompt = 'a'.repeat(450);
  assert.equal(normalizeAutoContinue({ prematureStreamPrompt: longPrompt }).prematureStreamPrompt.length, 400);
});

test('出厂不带续跑规则，总开关默认关闭', () => {
  assert.equal(DEFAULT_AUTO_CONTINUE.enabled, false);
  assert.equal(DEFAULT_AUTO_CONTINUE_RULES.length, 0);
  assert.deepEqual(normalizeAutoContinue(undefined).rules, []);
  assert.equal(normalizeAutoContinue(undefined).enabled, false);
});

test('normalizeAutoContinueRule 边界值校验与容错解析', () => {
  // 缺省值
  const def = normalizeAutoContinueRule(undefined, 2);
  assert.equal(def.id, 'rule-3');
  assert.equal(def.name, '自定义错误规则 3');
  assert.equal(def.enabled, true);
  assert.deepEqual(def.statusCodes, []);
  assert.deepEqual(def.keywords, []);
  assert.equal(def.action, 'wait_retry');
  assert.equal(def.delaySec, 60);
  assert.equal(def.maxRetries, 5);
  assert.equal(def.compactOnSecondAttempt, false);

  // compact_retry 默认延迟为 0
  const compactDef = normalizeAutoContinueRule({ action: 'compact_retry' });
  assert.equal(compactDef.delaySec, 0);

  // 允许 delaySec 为 0 秒
  const zeroDelay = normalizeAutoContinueRule({ action: 'wait_retry', delaySec: 0 });
  assert.equal(zeroDelay.delaySec, 0);

  // 非法 action 回退 wait_retry
  const invalidAction = normalizeAutoContinueRule({ action: 'unknown_action' });
  assert.equal(invalidAction.action, 'wait_retry');

  // statusCodes 支持字符串与数组，且过滤 100..599、去重与取整
  const codeParsed = normalizeAutoContinueRule({
    statusCodes: '503, 502 503 99 600 foo 429.2',
  });
  assert.deepEqual(codeParsed.statusCodes, [503, 502, 429]);

  // keywords 支持字符串与数组，去重且 trim 过滤空项
  const kwParsed = normalizeAutoContinueRule({
    keywords: ' auth_unavailable , no auth available, auth_unavailable,  , ',
  });
  assert.deepEqual(kwParsed.keywords, ['auth_unavailable', 'no auth available']);

  // maxRetries 裁剪到 1..30
  assert.equal(normalizeAutoContinueRule({ maxRetries: 0 }).maxRetries, 1);
  assert.equal(normalizeAutoContinueRule({ maxRetries: 50 }).maxRetries, 30);
});

test('normalizeAutoContinue 自定义 rules 同步回顶层兼容字段', () => {
  const norm = normalizeAutoContinue({
    rules: [
      {
        id: 'rule-503',
        action: 'wait_retry',
        delaySec: 45,
        maxRetries: 8,
      },
      {
        id: 'rule-413',
        action: 'compact_retry',
      },
    ],
  });
  assert.equal(norm.retryDelaySec, 45);
  assert.equal(norm.maxRetries, 8);
  assert.equal(norm.rules.length, 2);
  assert.equal(norm.rules[0].id, 'rule-503');
});

test('双通道接入前端契约：公开界面不裸露 plain-report.json，具备跨对话交接开关与 5 类 AI 接入提示词入口', () => {
  const bundle = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  assert.match(bundle, /function SessionHandoffFeatureGroup\(/);
  assert.match(bundle, /title: '启用跨对话交接'/);
  assert.match(bundle, /callApi\('saveFeatures', \{ sessionHandoff: Boolean\(next\) \}\)/);
  assert.match(bundle, /上游内容过滤拦截时自动换词重发重试/);
  assert.match(bundle, /流式输出提前中断时自动分段续跑/);

  // 公开设置描述不再直接裸露内部隐藏配置文件名，而是仅在 AI 提示词生成器中供 AI 读取
  const plainGroupSlice = bundle.slice(bundle.indexOf('function PlainReportCardFeatureGroup()'), bundle.indexOf('function SidebarExtensionsFeatureGroup()'));
  assert.doesNotMatch(plainGroupSlice, /plain-report\.json/);
  assert.match(plainGroupSlice, /完成汇报默认标题/);
  assert.match(plainGroupSlice, /复制 AI 定制提示词/);

  for (const kind of ['git-actions', 'plain-report', 'local-service', 'command-menu', 'sync-and-extensions']) {
    assert.match(bundle, new RegExp(`kind === '${kind}'`));
  }
  assert.match(bundle, /AI 接入动作/);
  assert.match(bundle, /复制 AI 接入菜单提示词/);
  assert.match(bundle, /复制 AI 接入服务提示词/);
});

