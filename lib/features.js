/** 归一化单机侧边栏扩展开关映射：仅保留合法扩展 ID 的显式布尔值，缺省键视为默认开启。 */
export function normalizeSidebarExtensions(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const [key, value] of Object.entries(source)) {
    const id = typeof key === 'string' ? key.trim() : '';
    if (!id || typeof value !== 'boolean') continue;
    result[id] = value;
  }
  return result;
}

/** 需要宿主机参与的内置功能开关；mobile 只影响各访问端的浏览器，开关存在浏览器本地，不进这里。 */
export const DEFAULT_FEATURES = Object.freeze({
  todo: true,
  // 远程 DSH 管理（设备栏、远程页面与远端工作区）默认开启，老用户升级后保持原样。
  remoteManagement: true,
  fullAccessByDefault: false,
  blockGoalCreation: false,
  // 锁屏断开远程 DSH 只属于这台电脑，默认关闭，不进云偏好。
  disconnectRemotesOnLock: false,
  // 侧边栏显示 DSH AU 工作台入口默认关闭，由用户按需开启。
  sidebarWorkbench: false,
  // 结构化汇报与步骤卡片（au-report / au-steps 围栏渲染）默认关闭，实验阶段由用户按需开启。
  plainReportCard: false,
  // 跨对话交接（代码块发新对话按钮与工具）默认关闭，显式开启后生效。
  sessionHandoff: false,
  // 本机侧边栏私人扩展开关（extId -> boolean）；仅存本机不进云偏好，未记录的扩展默认开启。
  sidebarExtensions: Object.freeze({}),
});

/** todo、远程管理缺字段时开启；权限、目标限制、锁屏断开、侧边栏入口、结构化汇报卡片与跨对话交接只有显式 true 才启用，旧配置保持原行为。 */
export function normalizeFeatures(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    todo: source.todo !== false,
    remoteManagement: source.remoteManagement !== false,
    fullAccessByDefault: source.fullAccessByDefault === true,
    blockGoalCreation: source.blockGoalCreation === true,
    disconnectRemotesOnLock: source.disconnectRemotesOnLock === true,
    sidebarWorkbench: source.sidebarWorkbench === true,
    plainReportCard: source.plainReportCard === true,
    sessionHandoff: source.sessionHandoff === true,
    sidebarExtensions: normalizeSidebarExtensions(source.sidebarExtensions),
  };
}

/** 出厂不带续跑规则。503 / 413 属于私人同步配置，不写进每个人的默认值。 */
export const DEFAULT_AUTO_CONTINUE_RULES = Object.freeze([]);

/** 归一化单条自动续跑规则：补齐缺省值与合法边界裁剪 */
export function normalizeAutoContinueRule(rule, index = 0) {
  const rawId = typeof rule?.id === 'string' ? rule.id.trim() : '';
  const id = rawId || `rule-${index + 1}`;

  const rawName = typeof rule?.name === 'string' ? rule.name.trim() : '';
  const name = rawName || `自定义错误规则 ${index + 1}`;

  const enabled = rule?.enabled !== false;

  let rawCodes = [];
  if (Array.isArray(rule?.statusCodes)) {
    rawCodes = rule.statusCodes;
  } else if (typeof rule?.statusCodes === 'string') {
    rawCodes = rule.statusCodes.split(/[,\s]+/);
  } else if (typeof rule?.statusCodes === 'number') {
    rawCodes = [rule.statusCodes];
  }
  const statusCodes = [];
  const seenCodes = new Set();
  for (const item of rawCodes) {
    const n = Math.round(Number(item));
    if (Number.isInteger(n) && n >= 100 && n <= 599 && !seenCodes.has(n)) {
      seenCodes.add(n);
      statusCodes.push(n);
    }
  }

  let rawKeywords = [];
  if (Array.isArray(rule?.keywords)) {
    rawKeywords = rule.keywords;
  } else if (typeof rule?.keywords === 'string') {
    rawKeywords = rule.keywords.split(',');
  }
  const keywords = [];
  const seenKeywords = new Set();
  for (const item of rawKeywords) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seenKeywords.has(trimmed)) {
        seenKeywords.add(trimmed);
        keywords.push(trimmed);
      }
    }
  }

  const action = (rule?.action === 'compact_retry' || rule?.action === 'followup_prompt')
    ? rule.action
    : 'wait_retry';

  const defaultDelay = action === 'compact_retry' ? 0 : 60;
  const rawDelay = rule?.delaySec;
  let delaySec = defaultDelay;
  if (rawDelay !== undefined && rawDelay !== null && String(rawDelay).trim() !== '') {
    const num = Number(rawDelay);
    if (Number.isFinite(num)) {
      delaySec = Math.min(600, Math.max(0, Math.round(num)));
    }
  }

  const rawRetries = rule?.maxRetries;
  let maxRetries = 5;
  if (rawRetries !== undefined && rawRetries !== null && String(rawRetries).trim() !== '') {
    const num = Number(rawRetries);
    if (Number.isFinite(num)) {
      maxRetries = Math.min(30, Math.max(1, Math.round(num)));
    }
  }

  const compactOnSecondAttempt = Boolean(rule?.compactOnSecondAttempt);

  return {
    id,
    name,
    enabled,
    statusCodes,
    keywords,
    action,
    delaySec,
    maxRetries,
    compactOnSecondAttempt,
  };
}

/** 智能恢复与自动续跑默认关闭，且没有规则。私人仓库同步过来的配置会原样保留。 */
export const DEFAULT_AUTO_CONTINUE = Object.freeze({
  enabled: false,
  retryDelaySec: 60,
  maxRetries: 5,
  compactOnDisconnect: true,
  continueOnTruncate: true,
  prompt: '继续',
  // 上游输出被内容过滤中断时，自动提示模型换一种表述从中断处继续（默认关闭）
  rephraseOnFiltered: false,
  filteredMaxRetries: 2,
  filteredPrompt: '上一条回复被上游内容过滤中断。请换一种表述和推进顺序从中断处继续，避免复述中断前的原句；如需写入较大内容，请拆分成更小片段逐步完成。',
  // 上游因单次生成的工具参数或输出耗时过长触发流静默超时提前关闭时，自动提示模型改用小分片续写（默认关闭）
  splitOnPrematureStream: false,
  prematureStreamMaxRetries: 2,
  prematureStreamPrompt: '上一条回复因上游流提前中断而未完成。请从中断处继续，避免单次输出或写入过大内容，改为拆成较小片段逐步完成。',
  rules: DEFAULT_AUTO_CONTINUE_RULES,
});

/** 归一化自动续跑配置：边界裁剪并补齐缺省值，防止异常数值引发死循环。 */
export function normalizeAutoContinue(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const isDefaultRulesRef = source.rules === DEFAULT_AUTO_CONTINUE_RULES ||
    (typeof DEFAULT_AUTO_CONTINUE === 'object' && source.rules === DEFAULT_AUTO_CONTINUE?.rules);
  const hasRules = Array.isArray(source.rules) && source.rules.length > 0 && !isDefaultRulesRef;
  const compactOnDisconnect = source.compactOnDisconnect !== false;

  let rules;
  let retryDelaySec;
  let maxRetries;

  if (hasRules) {
    rules = source.rules.map((rule, idx) => normalizeAutoContinueRule(rule, idx));
    const targetRule = rules.find((r) => r.id === 'rule-503') || rules.find((r) => r.action === 'wait_retry');

    if (source.retryDelaySec !== undefined && source.retryDelaySec !== null && String(source.retryDelaySec).trim() !== '') {
      const delayNum = Number(source.retryDelaySec);
      retryDelaySec = Number.isFinite(delayNum)
        ? Math.min(600, Math.max(5, Math.round(delayNum)))
        : DEFAULT_AUTO_CONTINUE.retryDelaySec;
    } else if (targetRule) {
      retryDelaySec = Math.min(600, Math.max(5, Math.round(targetRule.delaySec)));
    } else {
      retryDelaySec = DEFAULT_AUTO_CONTINUE.retryDelaySec;
    }

    if (source.maxRetries !== undefined && source.maxRetries !== null && String(source.maxRetries).trim() !== '') {
      const retriesNum = Number(source.maxRetries);
      maxRetries = Number.isFinite(retriesNum)
        ? Math.min(30, Math.max(1, Math.round(retriesNum)))
        : DEFAULT_AUTO_CONTINUE.maxRetries;
    } else if (targetRule) {
      maxRetries = Math.min(30, Math.max(1, Math.round(targetRule.maxRetries)));
    } else {
      maxRetries = DEFAULT_AUTO_CONTINUE.maxRetries;
    }
  } else {
    const delayNum = Number(source.retryDelaySec);
    const retriesNum = Number(source.maxRetries);
    retryDelaySec = Number.isFinite(delayNum)
      ? Math.min(600, Math.max(5, Math.round(delayNum)))
      : DEFAULT_AUTO_CONTINUE.retryDelaySec;
    maxRetries = Number.isFinite(retriesNum)
      ? Math.min(30, Math.max(1, Math.round(retriesNum)))
      : DEFAULT_AUTO_CONTINUE.maxRetries;

    rules = [];
  }

  const rawPrompt = typeof source.prompt === 'string' ? source.prompt.trim() : '';
  const rawFilteredPrompt = typeof source.filteredPrompt === 'string' ? source.filteredPrompt.trim() : '';
  const filteredRetriesNum = Number(source.filteredMaxRetries);
  const rawPrematureStreamPrompt = typeof source.prematureStreamPrompt === 'string' ? source.prematureStreamPrompt.trim() : '';
  const prematureStreamRetriesNum = Number(source.prematureStreamMaxRetries);

  return {
    enabled: source.enabled === true,
    retryDelaySec,
    maxRetries,
    compactOnDisconnect,
    continueOnTruncate: source.continueOnTruncate !== false,
    prompt: rawPrompt ? rawPrompt.slice(0, 200) : DEFAULT_AUTO_CONTINUE.prompt,
    rephraseOnFiltered: source.rephraseOnFiltered === true,
    // 过滤续写单独限次（1~5），防止换说法后仍连续撞过滤导致死循环
    filteredMaxRetries: source.filteredMaxRetries !== undefined && source.filteredMaxRetries !== null
      && String(source.filteredMaxRetries).trim() !== '' && Number.isFinite(filteredRetriesNum)
      ? Math.min(5, Math.max(1, Math.round(filteredRetriesNum)))
      : DEFAULT_AUTO_CONTINUE.filteredMaxRetries,
    filteredPrompt: rawFilteredPrompt ? rawFilteredPrompt.slice(0, 400) : DEFAULT_AUTO_CONTINUE.filteredPrompt,
    splitOnPrematureStream: source.splitOnPrematureStream === true,
    // 流静默超时分片续写单独限次（1~5），防止反复触发同一超时阈值
    prematureStreamMaxRetries: source.prematureStreamMaxRetries !== undefined && source.prematureStreamMaxRetries !== null
      && String(source.prematureStreamMaxRetries).trim() !== '' && Number.isFinite(prematureStreamRetriesNum)
      ? Math.min(5, Math.max(1, Math.round(prematureStreamRetriesNum)))
      : DEFAULT_AUTO_CONTINUE.prematureStreamMaxRetries,
    prematureStreamPrompt: rawPrematureStreamPrompt
      ? rawPrematureStreamPrompt.slice(0, 400)
      : DEFAULT_AUTO_CONTINUE.prematureStreamPrompt,
    rules,
  };
}
