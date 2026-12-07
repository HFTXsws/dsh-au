import { randomUUID as defaultRandomUUID } from 'node:crypto';
import { normalizeAutoContinue } from './features.js';

const OVERSIZED_RESPONSES_MESSAGE = 'Responses request exceeds 32 MiB';

/** 识别 413 / 超大请求体 / 上下文超限相关的错误消息模式 */
const PAYLOAD_TOO_LARGE_MESSAGE_RE = /\b413\b|payload too large|request_too_large|request too large|context_length_exceeded|prompt is too long|too many tokens|exceeds the maximum|Responses request exceeds 32 MiB/i;

const PAYLOAD_TOO_LARGE_CODES = new Set([
  'CONTEXT_OVERFLOW',
  'PAYLOAD_TOO_LARGE',
]);

/** 识别 413 / 上下文超限 / 超大请求体等需要先压缩后原地继续的错误 */
export function isPayloadTooLargeOrOverflowFailure(failure) {
  if (!failure || typeof failure !== 'object') return false;
  if (isTerminalAuthOrQuotaFailure(failure)) return false;

  const status = Number(failure.status);
  const code = typeof failure.code === 'string' ? failure.code.trim() : '';
  const message = String(failure.message || '');

  if (status === 413) return true;
  if (PAYLOAD_TOO_LARGE_CODES.has(code)) return true;
  if (PAYLOAD_TOO_LARGE_MESSAGE_RE.test(message)) return true;
  return false;
}

/** 可原地无痕重试的临时错误码集合 */
const RECOVERABLE_CODES = new Set([
  'SERVER',
  'TIMEOUT',
  'TRANSPORT',
  'RATE_LIMIT',
  'EMPTY_RESPONSE',
]);

/** 可原地恢复的上游断连、网关缺号、过载与异常结尾错误消息特征 */
const RECOVERABLE_MESSAGE_RE = /auth_unavailable|no auth available|Remote end closed connection|internal_server_error|service is currently unavailable|overloaded|ECONNRESET|ETIMEDOUT|socket hang up|requests ending with a model turn are not supported/i;

/** 上游请求超时或流式空闲超时错误消息特征（与上下文体积无关，禁止触发强制压缩） */
const TIMEOUT_MESSAGE_RE = /stream idle timeout|timed?\s*out|ETIMEDOUT|stream_timeout|upstream_stream_interrupted/i;

/** 429 场景下属于额度/余额耗尽而非速率限制的终态关键词 */
const QUOTA_EXHAUSTED_MESSAGE_RE = /quota|insufficient|balance|credit|billing|额度|余额|欠费/i;

const TERMINAL_AUTH_CODES = new Set([
  'AUTH',
  'INVALID_CREDENTIAL',
  'MISSING_CREDENTIAL',
  'QUOTA',
]);

/** 识别鉴权失败或账户额度耗尽终态，防止对不可恢复错误死循环重试。 */
export function isTerminalAuthOrQuotaFailure(failure) {
  const status = Number(failure?.status);
  const code = typeof failure?.code === 'string' ? failure.code.trim() : '';
  const message = String(failure?.message || '');
  if (status === 401 || status === 402 || status === 403) return true;
  if (TERMINAL_AUTH_CODES.has(code)) return true;
  if ((status === 429 || /\b429\b/.test(message)) && QUOTA_EXHAUSTED_MESSAGE_RE.test(message)) {
    return true;
  }
  return false;
}

const PREMATURE_STREAM_CLOSE_RE = /upstream stream closed prematurely|upstream_stream_interrupted/i;

/** 识别上游因单次生成静默超阈值（如 60s）而提前关闭流的错误：原样重试仍会撞同一阈值，应交由回合结束层引导拆小分片。 */
export function isPrematureStreamCloseFailure(failure) {
  if (!failure || typeof failure !== 'object') return false;
  const message = String(failure.message || '');
  return PREMATURE_STREAM_CLOSE_RE.test(message);
}

/** 识别回合结束原因为上游流静默超时提前关闭的 error 回合。 */
export function isPrematureStreamCloseTurnEnd(reason) {
  if (!reason || typeof reason !== 'object' || reason.kind !== 'error') return false;
  const message = typeof reason.error?.message === 'string' ? reason.error.message : '';
  return PREMATURE_STREAM_CLOSE_RE.test(message);
}

/** 识别允许第一层拦截并原地重试的临时网关/网络错误。 */
export function isTransientRecoverableFailure(failure) {
  if (!failure || typeof failure !== 'object') return false;
  const message = String(failure.message || '');
  if (message.includes(OVERSIZED_RESPONSES_MESSAGE)) return false;
  if (isTerminalAuthOrQuotaFailure(failure)) return false;
  // 宿主内置已做短重试，若仍因单次工具参数过大触发 60s 流静默提前关闭，
  // 禁止在 request-error 层再用 rule-503 原样慢速重试 5 次空转，而是透传至 turn/end 发送拆小分片续写提示。
  if (isPrematureStreamCloseFailure(failure)) return false;

  const status = Number(failure.status);
  const code = typeof failure.code === 'string' ? failure.code.trim() : '';
  if (status === 408 || status === 429 || (Number.isFinite(status) && status >= 500)) {
    return true;
  }
  if (RECOVERABLE_CODES.has(code)) return true;
  return RECOVERABLE_MESSAGE_RE.test(message);
}

/** 识别上游请求超时或流式空闲超时失败（此类超时非上下文溢出所致，重试时禁止触发强制压缩） */
export function isTimeoutFailure(failure) {
  if (!failure || typeof failure !== 'object') return false;
  if (isTerminalAuthOrQuotaFailure(failure)) return false;
  if (isPayloadTooLargeOrOverflowFailure(failure)) return false;

  const status = Number(failure.status);
  const code = typeof failure.code === 'string' ? failure.code.trim() : '';
  const message = String(failure.message || '');

  if (status === 408 || status === 504) return true;
  if (code === 'TIMEOUT') return true;
  return TIMEOUT_MESSAGE_RE.test(message);
}

/** 匹配第一条命中的自动续跑规则 */
export function matchAutoContinueRule(failure, rules) {
  if (!failure || typeof failure !== 'object') return null;
  if (isTerminalAuthOrQuotaFailure(failure)) return null;
  if (!Array.isArray(rules)) return null;

  const status = Number(failure.status);
  const message = typeof failure.message === 'string' ? failure.message : String(failure.message || '');
  const code = typeof failure.code === 'string' ? failure.code : String(failure.code || '');
  const lowerMessage = message.toLowerCase();
  const lowerCode = code.toLowerCase();

  const enabledRules = [];
  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    enabledRules.push(rule);

    const statusCodes = Array.isArray(rule.statusCodes) ? rule.statusCodes : [];
    const keywords = Array.isArray(rule.keywords) ? rule.keywords : [];

    const statusMatched = Number.isFinite(status) && statusCodes.includes(status);
    let keywordMatched = false;
    for (const kw of keywords) {
      if (typeof kw === 'string' && kw.length > 0) {
        const lowerKw = kw.toLowerCase();
        if (lowerMessage.includes(lowerKw) || lowerCode.includes(lowerKw)) {
          keywordMatched = true;
          break;
        }
      }
    }

    if (statusMatched || keywordMatched) {
      return rule;
    }
  }

  // 兜底兼容：未直接命中状态码或关键词时，检查历史错误特征兼容匹配
  for (const rule of enabledRules) {
    const statusCodes = Array.isArray(rule.statusCodes) ? rule.statusCodes : [];
    const is413Rule = rule.id === 'rule-413' || statusCodes.includes(413);
    if (is413Rule && isPayloadTooLargeOrOverflowFailure(failure)) {
      return rule;
    }

    const is503Rule = rule.id === 'rule-503' || statusCodes.includes(503);
    if (is503Rule && isTransientRecoverableFailure(failure)) {
      return rule;
    }
  }

  return null;
}

/** 优先从当前 Agent Preset 隔离域取压缩服务，旧宿主才回退全局压缩服务。 */
function compactionServiceFor(ctx, agent) {
  const presets = ctx.get?.('agentPresets');
  if (presets) return presets.serviceFor?.(agent, 'compaction');
  return ctx.get?.('compaction');
}

/** 提取 turn/end 的原因类型字符串 */
function reasonKind(reason) {
  if (!reason) return undefined;
  if (typeof reason === 'string') return reason;
  if (typeof reason === 'object' && typeof reason.kind === 'string') return reason.kind;
  return undefined;
}

/**
 * 识别「上游输出被内容过滤中断」的回合结束：
 * - 网关将上游 CONTENT_FILTERED 映射为 refusal 或写入 content_filtered / content_filter 标记；
 * - 未映射时，宿主会报 Unhandled stop reason: content_filtered。
 * 两种都只出现在 kind=error 的回合里。
 */
const CONTENT_FILTERED_MESSAGE_RE = /content_filtered|content_filter/i;
export function isContentFilteredTurnEnd(reason) {
  if (!reason || typeof reason !== 'object' || reason.kind !== 'error') return false;
  const message = typeof reason.error?.message === 'string' ? reason.error.message : '';
  return CONTENT_FILTERED_MESSAGE_RE.test(message);
}

/** 排除子代理会话与后台审查会话，避免覆盖父代理调度 */
function isExcludedSession(session, excludedSubstrings = ['-loop-review-']) {
  if (!session || typeof session !== 'object') return true;
  const sid = typeof session.id === 'string' ? session.id : '';
  if (Array.isArray(excludedSubstrings)) {
    for (const sub of excludedSubstrings) {
      if (typeof sub === 'string' && sub && sid.includes(sub)) return true;
    }
  }
  if (session.header?.origin === 'subagent') return true;
  return false;
}

/** 默认可中断等待实现：支持 AbortSignal 随时取消 */
function defaultInterruptibleSleep(delayMs, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, Math.max(0, delayMs));
    timer.unref?.();
    function onAbort() {
      clearTimeout(timer);
      resolve(false);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 安装 DSH-AU 智能恢复与自动续跑：
 * 1. 请求层（agent/request-error）：遇到 503/5xx/远端断连/413 等符合规则的错误时原地恢复。
 * 2. 回合层（session/event turn/end）：遇到 max-tokens 输出截断或 interrupted 孤儿轮时，
 *    短延迟 2 秒后自动发送 followup 续写指令。
 */
export function installAutoContinueRecovery(ctx, getConfig, options = {}) {
  const sleep = typeof options.sleep === 'function' ? options.sleep : defaultInterruptibleSleep;
  const makeUuid = typeof options.randomUUID === 'function' ? options.randomUUID : defaultRandomUUID;
  const truncateDelayMs = Number.isFinite(options.truncateDelayMs) ? Math.max(0, options.truncateDelayMs) : 2000;
  // 支持外部传入排除会话 ID 子串列表，消除硬编码并保持向后兼容
  const excludedSubstrings = Array.isArray(options.excludedSessionSubstrings)
    ? options.excludedSessionSubstrings.filter((s) => typeof s === 'string' && s.length > 0)
    : ['-loop-review-'];

  const requestStateByAgent = new WeakMap();
  const agentsBySession = new WeakMap();
  const truncateStateBySessionId = new Map();
  // 内容过滤换说法续写：按会话单独计数，与截断续写互不占用次数
  const filteredStateBySessionId = new Map();
  // 上游流静默超时提前关闭后拆小分片续写：按会话单独计数
  const prematureStreamStateBySessionId = new Map();
  const disposers = [];

  const readAutoContinue = () => {
    const raw = typeof getConfig === 'function' ? getConfig()?.autoContinue : getConfig?.autoContinue;
    return normalizeAutoContinue(raw);
  };

  const stateForAgent = (agent) => {
    let st = requestStateByAgent.get(agent);
    if (!st) {
      st = { attempts: 0, compactedOnce: false, ruleAttempts: {} };
      requestStateByAgent.set(agent, st);
    }
    if (!st.ruleAttempts) {
      st.ruleAttempts = {};
    }
    const session = agent?.session;
    if (session && (typeof session === 'object' || typeof session === 'function')) {
      let set = agentsBySession.get(session);
      if (!set) {
        set = new Set();
        agentsBySession.set(session, set);
      }
      set.add(agent);
    }
    return st;
  };

  const resetAgentState = (agent) => {
    if (!agent || (typeof agent !== 'object' && typeof agent !== 'function')) return;
    requestStateByAgent.delete(agent);
    const session = agent.session;
    const set = session && agentsBySession.get(session);
    if (set) {
      set.delete(agent);
      if (set.size === 0) agentsBySession.delete(session);
    }
  };

  const resetSessionAgents = (session) => {
    if (!session || (typeof session !== 'object' && typeof session !== 'function')) return;
    const set = agentsBySession.get(session);
    if (set) {
      for (const agent of set) requestStateByAgent.delete(agent);
      agentsBySession.delete(session);
    }
  };

  const cancelTruncateTimer = (sid) => {
    const st = truncateStateBySessionId.get(sid);
    if (st?.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
  };

  /**
   * 安全取回会话当前的 agent：
   * DSH 宿主上直接读 ctx.agents 会因未 inject 抛出致命异常（定时器回调里抛错会让整个 Host 退出），
   * 因此按 ctx.get('agents') → ctx.agents 顺序取用，全部包在 try 内，取不到就放弃续写。
   */
  const resolveLiveAgent = (sid) => {
    let service;
    try { service = typeof ctx.get === 'function' ? ctx.get('agents') : undefined; } catch { service = undefined; }
    if (!service) {
      try { service = ctx.agents; } catch { service = undefined; }
    }
    try {
      if (typeof service?.get === 'function') {
        const agent = service.get(sid);
        if (agent) return agent;
      }
      if (typeof service?.list === 'function') {
        const list = service.list() || [];
        return list.find((item) => (item?.session?.id || item?.id) === sid);
      }
    } catch {}
    return undefined;
  };

  const cancelFilteredTimer = (sid) => {
    const st = filteredStateBySessionId.get(sid);
    if (st?.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
  };

  /**
   * 上游内容过滤中断后自动换说法续写：
   * 1. 过滤由模型某次措辞触发，换说法重试通常即可通过，因此发送专用提示词而非普通「继续」；
   * 2. 单独限次（filteredMaxRetries），超过后停下交给用户，避免连续撞过滤死循环；
   * 3. 正常完成（completed）时重置计数。
   */
  const scheduleFilteredRephrase = (session, sid) => {
    if (isExcludedSession(session, excludedSubstrings)) return;
    const cfg = readAutoContinue();
    if (!cfg.enabled || !cfg.rephraseOnFiltered) return;

    let st = filteredStateBySessionId.get(sid);
    if (!st) {
      st = { attempts: 0, timer: null };
      filteredStateBySessionId.set(sid, st);
    }
    if (st.timer !== null || st.attempts >= cfg.filteredMaxRetries) return;

    // 定时器回调里任何未捕获异常都会让 DSH Host 整体退出，因此整体兜底，异步失败也只吞掉
    const fire = () => {
      st.timer = null;
      try {
        const latestCfg = readAutoContinue();
        if (!latestCfg.enabled || !latestCfg.rephraseOnFiltered) return;
        const liveAgent = resolveLiveAgent(sid);
        if (!liveAgent || typeof liveAgent.followup !== 'function') return;
        st.attempts += 1;
        const pending = liveAgent.followup({
          id: makeUuid(),
          role: 'user',
          content: [{ type: 'text', text: latestCfg.filteredPrompt }],
          source: { kind: 'dsh-au-filtered-rephrase' },
        });
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch (error) {
        console.warn('[dsh-au] filtered rephrase followup failed:', error?.message || error);
      }
    };

    if (truncateDelayMs <= 0) {
      fire();
    } else {
      st.timer = setTimeout(fire, truncateDelayMs);
      st.timer.unref?.();
    }
  };

  const cancelPrematureStreamTimer = (sid) => {
    const st = prematureStreamStateBySessionId.get(sid);
    if (st?.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
  };

  /**
   * 上游流静默超时提前关闭后自动引导拆小分片续写：
   * 1. 原样重试仍会因单次工具参数或输出耗时过长撞同一超时阈值，因此改为回合结束发送拆小分片提示词；
   * 2. 单独限次（prematureStreamMaxRetries），超过后停下交给用户；
   * 3. 正常完成（completed）时重置计数。
   */
  const schedulePrematureStreamSplit = (session, sid) => {
    if (isExcludedSession(session, excludedSubstrings)) return;
    const cfg = readAutoContinue();
    if (!cfg.enabled || !cfg.splitOnPrematureStream) return;

    let st = prematureStreamStateBySessionId.get(sid);
    if (!st) {
      st = { attempts: 0, timer: null };
      prematureStreamStateBySessionId.set(sid, st);
    }
    if (st.timer !== null || st.attempts >= cfg.prematureStreamMaxRetries) return;

    // 定时器回调里任何未捕获异常都会让 DSH Host 整体退出，因此整体兜底，异步失败也只吞掉
    const fire = () => {
      st.timer = null;
      try {
        const latestCfg = readAutoContinue();
        if (!latestCfg.enabled || !latestCfg.splitOnPrematureStream) return;
        const liveAgent = resolveLiveAgent(sid);
        if (!liveAgent || typeof liveAgent.followup !== 'function') return;
        st.attempts += 1;
        const pending = liveAgent.followup({
          id: makeUuid(),
          role: 'user',
          content: [{ type: 'text', text: latestCfg.prematureStreamPrompt }],
          source: { kind: 'dsh-au-split-continue' },
        });
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch (error) {
        console.warn('[dsh-au] premature stream split followup failed:', error?.message || error);
      }
    };

    if (truncateDelayMs <= 0) {
      fire();
    } else {
      st.timer = setTimeout(fire, truncateDelayMs);
      st.timer.unref?.();
    }
  };

  // 第一层：请求错误原地恢复（不结束回合，不往聊天记录塞垃圾消息）
  if (typeof ctx?.on === 'function') {
    disposers.push(ctx.on('agent/request-error', async ({ agent, failure, signal } = {}, next) => {
      const cfg = readAutoContinue();
      if (!cfg.enabled || signal?.aborted) return next();
      if (!agent || (typeof agent !== 'object' && typeof agent !== 'function')) return next();
      if (isExcludedSession(agent.session, excludedSubstrings)) return next();

      const rule = matchAutoContinueRule(failure, cfg.rules);
      if (!rule) return next();

      const st = stateForAgent(agent);
      const ruleId = rule.id || 'default';
      const ruleAttempts = st.ruleAttempts[ruleId] || 0;
      const ruleMaxRetries = Number.isFinite(rule.maxRetries) && rule.maxRetries > 0 ? rule.maxRetries : cfg.maxRetries;

      if (ruleAttempts >= ruleMaxRetries) {
        return next();
      }

      if (rule.action === 'compact_retry') {
        const compaction = compactionServiceFor(ctx, agent);
        if (typeof compaction?.compactIfNeeded !== 'function') {
          return next();
        }

        try {
          await compaction.compactIfNeeded(agent, 'context-overflow', signal);
        } catch {
          return next();
        }

        if (signal?.aborted) return next();

        st.attempts += 1;
        st.ruleAttempts[ruleId] = ruleAttempts + 1;

        if (Number.isFinite(rule.delaySec) && rule.delaySec > 0) {
          const completedWait = await sleep(rule.delaySec * 1000, signal);
          if (!completedWait || signal?.aborted) return next();
        }

        return { kind: 'retry' };
      }

      if (rule.action === 'wait_retry') {
        st.attempts += 1;
        st.ruleAttempts[ruleId] = ruleAttempts + 1;

        // 连续第 2 次及以上报错（或远端因大包断连重试）且开启了断连自动压缩时，先尝试隔离压缩一次；
        // 流空闲超时/网关超时与上下文长度无关，禁止在 wait_retry 中触发强制压缩
        const shouldCompact = (rule.compactOnSecondAttempt || cfg.compactOnDisconnect)
          && !st.compactedOnce
          && st.attempts >= 2
          && !isTimeoutFailure(failure);
        if (shouldCompact) {
          st.compactedOnce = true;
          try {
            const compaction = compactionServiceFor(ctx, agent);
            if (typeof compaction?.compactIfNeeded === 'function') {
              await compaction.compactIfNeeded(agent, 'context-overflow', signal);
            }
          } catch {
            // 压缩失败不阻断后续延迟重试
          }
        }

        if (signal?.aborted) return next();

        const retryAfterMs = Number.isFinite(failure?.providerRetryAfterMs) && failure.providerRetryAfterMs > 0
          ? failure.providerRetryAfterMs
          : 0;
        const configuredDelaySec = Number.isFinite(rule.delaySec) ? rule.delaySec : cfg.retryDelaySec;
        const delayMs = Math.min(600_000, Math.max(configuredDelaySec * 1000, retryAfterMs));
        const completedWait = await sleep(delayMs, signal);
        if (!completedWait || signal?.aborted) return next();

        return { kind: 'retry' };
      }

      if (rule.action === 'followup_prompt') {
        st.attempts += 1;
        st.ruleAttempts[ruleId] = ruleAttempts + 1;

        const delaySec = Number.isFinite(rule.delaySec) ? rule.delaySec : 2;
        const delayMs = delaySec * 1000;
        if (delayMs > 0) {
          const completedWait = await sleep(delayMs, signal);
          if (!completedWait || signal?.aborted) return next();
        }
        return { kind: 'retry' };
      }

      return next();
    }));

    disposers.push(ctx.on('agent/status', ({ agent, status } = {}) => {
      if (status === 'idle') resetAgentState(agent);
    }));

    // 第二层：会话事件监听（重置恢复状态 + 处理 max-tokens / interrupted 接力续写）
    disposers.push(ctx.on('session/event', (session, event) => {
      if (!event || typeof event !== 'object') return;
      if (event.type === 'assistant/message') {
        resetSessionAgents(session);
        return;
      }
      const sid = typeof session?.id === 'string' ? session.id : '';
      if (!sid) return;

      if (event.type === 'turn/start') {
        cancelTruncateTimer(sid);
        cancelFilteredTimer(sid);
        cancelPrematureStreamTimer(sid);
        return;
      }
      if (event.type !== 'turn/end') return;

      const kind = reasonKind(event.data?.reason);
      if (kind === 'completed') {
        resetSessionAgents(session);
        cancelTruncateTimer(sid);
        truncateStateBySessionId.delete(sid);
        cancelFilteredTimer(sid);
        filteredStateBySessionId.delete(sid);
        cancelPrematureStreamTimer(sid);
        prematureStreamStateBySessionId.delete(sid);
        return;
      }
      if (isContentFilteredTurnEnd(event.data?.reason)) {
        scheduleFilteredRephrase(session, sid);
        return;
      }
      if (isPrematureStreamCloseTurnEnd(event.data?.reason)) {
        schedulePrematureStreamSplit(session, sid);
        return;
      }
      if (kind !== 'max-tokens' && kind !== 'interrupted') return;
      if (isExcludedSession(session, excludedSubstrings)) return;

      const cfg = readAutoContinue();
      if (!cfg.enabled || !cfg.continueOnTruncate) return;

      let st = truncateStateBySessionId.get(sid);
      if (!st) {
        st = { attempts: 0, timer: null };
        truncateStateBySessionId.set(sid, st);
      }
      if (st.timer !== null || st.attempts >= cfg.maxRetries) return;

      // 定时器回调里任何未捕获异常都会让 DSH Host 整体退出，因此整体兜底，异步失败也只吞掉
      const fireFollowup = () => {
        st.timer = null;
        try {
          const latestCfg = readAutoContinue();
          if (!latestCfg.enabled || !latestCfg.continueOnTruncate) return;
          const liveAgent = resolveLiveAgent(sid);
          if (!liveAgent || typeof liveAgent.followup !== 'function') return;
          st.attempts += 1;
          const pending = liveAgent.followup({
            id: makeUuid(),
            role: 'user',
            content: [{ type: 'text', text: latestCfg.prompt }],
            source: { kind: 'dsh-au-continue' },
          });
          if (pending && typeof pending.catch === 'function') pending.catch(() => {});
        } catch (error) {
          console.warn('[dsh-au] truncate continue followup failed:', error?.message || error);
        }
      };

      if (truncateDelayMs <= 0) {
        fireFollowup();
      } else {
        st.timer = setTimeout(fireFollowup, truncateDelayMs);
        st.timer.unref?.();
      }
    }));
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    for (const sid of truncateStateBySessionId.keys()) cancelTruncateTimer(sid);
    truncateStateBySessionId.clear();
    for (const sid of filteredStateBySessionId.keys()) cancelFilteredTimer(sid);
    filteredStateBySessionId.clear();
    for (const sid of prematureStreamStateBySessionId.keys()) cancelPrematureStreamTimer(sid);
    prematureStreamStateBySessionId.clear();
    for (const dispose of disposers.reverse()) {
      if (typeof dispose === 'function') dispose();
    }
  };
}

export const install = installAutoContinueRecovery;
