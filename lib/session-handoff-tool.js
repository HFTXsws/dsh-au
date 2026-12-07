/**
 * DSH 原生 Agent Tool：dsh_au_new_session
 * 仅通过依赖注入调用 S1 提供的 handoffService，用于发现目标设备/工作区、查询模型目录，
 * 以及在新建空白 DSH 对话中发送首条消息（严禁向已有对话发送）。
 */

export const SESSION_HANDOFF_TOOL_NAME = 'dsh_au_new_session';

const VALID_ACTIONS = new Set(['list_targets', 'list_models', 'create_and_send']);
const MAX_RENDER_JSON_CHARS = 6000;

/** 递归剔除 undefined 字段并确保值可被 DSH 无损 JSON 快照接受。 */
function toLosslessJson(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const normalized = toLosslessJson(item);
      return normalized === undefined ? null : normalized;
    });
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      const normalized = toLosslessJson(entry);
      if (normalized !== undefined) out[key] = normalized;
    }
    return out;
  }
  return String(value);
}

/** 构造统一的结构化错误返回值，确保字段满足 output.schema。 */
function buildErrorResult(action, stage, error, code, extra = {}) {
  return toLosslessJson({
    ...extra,
    ok: false,
    action: typeof action === 'string' && action ? action : 'unknown',
    stage,
    ...(code ? { code } : {}),
    error: typeof error === 'string' && error ? error : String(error || '未知错误'),
  });
}

/** 校验并提取可选字符串字段，非字符串返回错误描述。 */
function readOptionalString(args, field) {
  const raw = args[field];
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== 'string') {
    return { ok: false, error: `参数 ${field} 必须是字符串。` };
  }
  const trimmed = raw.trim();
  return { ok: true, value: trimmed || undefined };
}

/** 规范化 list_targets 返回结构，避免超长冗余字段污染上下文。 */
function formatTargetsResult(raw) {
  const devices = Array.isArray(raw.devices)
    ? raw.devices.map((device) => ({
        deviceId: device?.deviceId,
        deviceName: device?.deviceName,
        isLocal: Boolean(device?.isLocal),
        online: Boolean(device?.online),
        ...(device?.recommendedWorkspaceId ? { recommendedWorkspaceId: device.recommendedWorkspaceId } : {}),
        workspaces: Array.isArray(device?.workspaces)
          ? device.workspaces.map((ws) => ({
              workspaceId: ws?.workspaceId,
              title: ws?.title,
              path: ws?.path,
            }))
          : [],
      }))
    : [];
  return toLosslessJson({
    ok: Boolean(raw.ok),
    action: 'list_targets',
    localDeviceId: raw.localDeviceId,
    devices,
    ...(raw.stage != null ? { stage: String(raw.stage) } : {}),
    ...(raw.error != null ? { error: String(raw.error) } : {}),
  });
}

/** 规范化并精简 list_models 返回结构，减少上下文占用避免截断。 */
function formatModelsResult(raw) {
  const shortcuts = Array.isArray(raw.shortcuts)
    ? raw.shortcuts.map((item) => ({
        number: item?.number,
        label: item?.label,
        provider: item?.provider,
        model: item?.model,
        reasoningEffort: item?.reasoningEffort,
      }))
    : [];
  const compactCatalog = raw.catalog && Array.isArray(raw.catalog.groups)
    ? {
        default: raw.catalog.default || null,
        groups: raw.catalog.groups.map((group) => ({
          id: group?.id,
          name: group?.name,
          models: Array.isArray(group?.models)
            ? group.models.map((m) => ({
                id: m?.id,
                name: m?.name,
                efforts: Array.isArray(m?.reasoning?.efforts) ? m.reasoning.efforts.map((e) => e.id) : [],
                ...(m?.reasoning?.defaultEffort ? { defaultEffort: m.reasoning.defaultEffort } : {}),
              }))
            : [],
        })),
      }
    : raw.catalog;
  return toLosslessJson({
    ok: Boolean(raw.ok),
    action: 'list_models',
    deviceId: raw.deviceId,
    isLocal: raw.isLocal === undefined ? undefined : Boolean(raw.isLocal),
    currentMatch: raw.currentMatch ?? null,
    catalog: compactCatalog,
    shortcuts,
    ...(raw.stage != null ? { stage: String(raw.stage) } : {}),
    ...(raw.error != null ? { error: String(raw.error) } : {}),
  });
}

/** 规范化 create_and_send 返回结构，完整透传后端 stage/error 以便模型排障。 */
function formatCreateAndSendResult(raw) {
  return toLosslessJson({
    ok: Boolean(raw.ok),
    action: 'create_and_send',
    deviceId: raw.deviceId,
    deviceName: raw.deviceName,
    isLocal: raw.isLocal === undefined ? undefined : Boolean(raw.isLocal),
    workspaceId: raw.workspaceId,
    sessionId: raw.sessionId,
    selection: raw.selection,
    autoOpen: raw.autoOpen === undefined ? undefined : Boolean(raw.autoOpen),
    navId: raw.navId,
    ...(raw.stage != null ? { stage: String(raw.stage) } : {}),
    ...(raw.error != null ? { error: String(raw.error) } : {}),
  });
}

/** 生成精炼的中文摘要与受控长度 JSON 文本块，满足 DSH output.render 协议。 */
function renderToolResult(value) {
  let summary = '';
  if (!value || value.ok !== true) {
    const stagePart = value?.stage ? `（阶段: ${value.stage}）` : '';
    summary = `操作失败${stagePart}：${value?.error || '未知错误'}`;
  } else if (value.action === 'list_targets') {
    const devices = Array.isArray(value.devices) ? value.devices : [];
    const onlineCount = devices.filter((item) => item?.online).length;
    summary = `已发现 ${devices.length} 台设备（在线 ${onlineCount} 台，本机: ${value.localDeviceId || 'local'}）。`;
  } else if (value.action === 'list_models') {
    const shortcutCount = Array.isArray(value.shortcuts) ? value.shortcuts.length : 0;
    summary = `已获取设备 ${value.deviceId || 'local'} 的模型目录（快捷预设 ${shortcutCount} 个）。`;
  } else if (value.action === 'create_and_send') {
    const targetLabel = value.deviceName || value.deviceId || 'local';
    summary = `已在新对话创建并发送首条消息（设备: ${targetLabel}，sessionId: ${value.sessionId || '-'}）。`;
  } else {
    summary = '已完成操作。';
  }

  let jsonText = JSON.stringify(value ?? null);
  if (jsonText.length > MAX_RENDER_JSON_CHARS) {
    jsonText = `${jsonText.slice(0, MAX_RENDER_JSON_CHARS)}... [已截断，原始长度 ${jsonText.length} 字符]`;
  }
  return [{ type: 'text', text: `${summary}\n${jsonText}` }];
}

/** 构建供 DSH ctx.tools.register() 使用的原生工具定义对象。 */
export function createSessionHandoffToolDefinition(handoffService, { isEnabled = () => true } = {}) {
  return {
    name: SESSION_HANDOFF_TOOL_NAME,
    description:
      '用于查询本机及远程在线 DSH 设备与工作区（list_targets）、查询指定设备的可用模型、思考强度及快捷预设（list_models），以及在指定设备与工作区新建空白 DSH 对话并发送首条消息（create_and_send）。仅允许新建空白对话，严禁向已有对话发送消息；调用 create_and_send 前必须先经用户明确确认目标设备、工作区及模型/思考强度。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['list_targets', 'list_models', 'create_and_send'],
          description:
            '操作类型：list_targets 查询在线设备与工作区；list_models 查询指定设备的模型与快捷预设；create_and_send 新建空白对话并发送首条消息。',
        },
        deviceId: {
          type: 'string',
          description: "目标设备 ID；不传或传 'local' 表示本机。",
        },
        workspaceId: {
          type: 'string',
          description: '目标工作区 ID；不传则使用默认工作区。',
        },
        cwd: {
          type: 'string',
          description: '当前或新对话工作目录；list_targets 时用于自动匹配推荐同名工作区，create_and_send 时作为初始工作目录。',
        },
        currentProvider: {
          type: 'string',
          description: '当前对话使用的模型提供方 ID（list_models 时可选传入，用于优先推荐当前模型）。',
        },
        currentModel: {
          type: 'string',
          description: '当前对话使用的模型 ID（list_models 时可选传入，用于优先推荐当前模型）。',
        },
        provider: {
          type: 'string',
          description: '模型提供方 ID；必须与 model 成对传入。',
        },
        model: {
          type: 'string',
          description: '模型 ID；必须与 provider 成对传入。',
        },
        reasoningEffort: {
          type: 'string',
          description: '模型思考强度（如 low、medium、high）；必须同时传入 provider 与 model。',
        },
        text: {
          type: 'string',
          description: '新对话的首条消息内容；action 为 create_and_send 时必填且不可为空白。',
        },
        requestId: {
          type: 'string',
          description: '可选幂等请求 ID，用于去重或追踪新建请求。',
        },
        autoOpen: {
          type: 'boolean',
          default: true,
          description: '新建并发送后是否自动跳转到该新对话，默认 true。',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'action'],
        properties: {
          ok: { type: 'boolean' },
          action: {
            type: 'string',
            enum: ['list_targets', 'list_models', 'create_and_send', 'unknown'],
          },
          stage: { type: 'string' },
          code: { type: 'string' },
          error: { type: 'string' },
        },
      },
      render: (_args, value) => renderToolResult(value),
    },
    async execute(args) {
      // 开关关闭时在参数校验前直接拦截，避免未开启功能时暴露动作执行
      if (typeof isEnabled === 'function' && !isEnabled()) {
        return buildErrorResult(
          typeof args?.action === 'string' ? args.action : 'unknown',
          'feature_disabled',
          '当前未开启「跨对话交接」功能，请在 DSH AU 设置中开启后再试。',
          'FEATURE_DISABLED',
        );
      }
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        return buildErrorResult('unknown', 'validate_args', '调用参数必须是 JSON 对象。', 'INVALID_ARGS');
      }
      const action = args.action;
      if (typeof action !== 'string' || !VALID_ACTIONS.has(action)) {
        return buildErrorResult(action, 'validate_args', 'action 必须为 list_targets、list_models 或 create_and_send。', 'INVALID_ACTION');
      }

      // 逐项校验可选字符串与布尔参数，避免非法类型穿透到后端。
      const stringFields = ['deviceId', 'workspaceId', 'cwd', 'currentProvider', 'currentModel', 'provider', 'model', 'reasoningEffort', 'requestId'];
      const parsed = {};
      for (const field of stringFields) {
        const res = readOptionalString(args, field);
        if (!res.ok) return buildErrorResult(action, 'validate_args', res.error, 'INVALID_ARGS');
        parsed[field] = res.value;
      }

      if (args.autoOpen !== undefined && typeof args.autoOpen !== 'boolean') {
        return buildErrorResult(action, 'validate_args', '参数 autoOpen 必须是布尔值。', 'INVALID_ARGS');
      }

      // 模型与思考强度配对校验：不允许单传 provider/model 或脱离模型单独传 reasoningEffort。
      const hasProvider = Boolean(parsed.provider);
      const hasModel = Boolean(parsed.model);
      if (hasProvider !== hasModel) {
        return buildErrorResult(action, 'validate_args', 'provider 与 model 必须成对传入，不能仅传其中一个。', 'INCOMPLETE_MODEL_SELECTION');
      }
      if (parsed.reasoningEffort && (!hasProvider || !hasModel)) {
        return buildErrorResult(action, 'validate_args', '指定 reasoningEffort 时必须同时传入 provider 与 model。', 'REASONING_WITHOUT_MODEL');
      }

      if (action === 'list_targets') {
        if (typeof handoffService?.listTargets !== 'function') {
          return buildErrorResult(action, 'service_unavailable', 'handoffService.listTargets 不可用。', 'SERVICE_UNAVAILABLE');
        }
        try {
          const targetArgs = parsed.cwd !== undefined ? { cwd: parsed.cwd } : {};
          const result = await handoffService.listTargets(targetArgs);
          if (!result || typeof result !== 'object') {
            return buildErrorResult(action, 'invalid_response', '后端 listTargets 返回了无效结果。', 'INVALID_RESPONSE');
          }
          return formatTargetsResult(result);
        } catch (err) {
          return buildErrorResult(action, 'handoff_error', err instanceof Error ? err.message : String(err), 'HANDOFF_ERROR');
        }
      }

      if (action === 'list_models') {
        if (typeof handoffService?.getModelCatalog !== 'function') {
          return buildErrorResult(action, 'service_unavailable', 'handoffService.getModelCatalog 不可用。', 'SERVICE_UNAVAILABLE');
        }
        try {
          const payload = {
            ...(parsed.deviceId !== undefined ? { deviceId: parsed.deviceId } : {}),
            ...(parsed.currentProvider !== undefined ? { currentProvider: parsed.currentProvider } : {}),
            ...(parsed.currentModel !== undefined ? { currentModel: parsed.currentModel } : {}),
          };
          const result = await handoffService.getModelCatalog(payload);
          if (!result || typeof result !== 'object') {
            return buildErrorResult(action, 'invalid_response', '后端 getModelCatalog 返回了无效结果。', 'INVALID_RESPONSE');
          }
          return formatModelsResult(result);
        } catch (err) {
          return buildErrorResult(action, 'handoff_error', err instanceof Error ? err.message : String(err), 'HANDOFF_ERROR');
        }
      }

      // create_and_send 必须具备非空 text；保留原始换行与正文内容，仅以 trim 判空。
      if (typeof args.text !== 'string' || args.text.trim().length === 0) {
        return buildErrorResult(action, 'validate_args', 'create_and_send 必须提供非空的 text 消息内容。', 'MISSING_TEXT');
      }
      if (typeof handoffService?.createAndSendNewSession !== 'function') {
        return buildErrorResult(action, 'service_unavailable', 'handoffService.createAndSendNewSession 不可用。', 'SERVICE_UNAVAILABLE');
      }

      const selection = hasProvider && hasModel
        ? {
            provider: parsed.provider,
            model: parsed.model,
            ...(parsed.reasoningEffort ? { reasoningEffort: parsed.reasoningEffort } : {}),
          }
        : undefined;

      const payload = {
        ...(parsed.deviceId !== undefined ? { deviceId: parsed.deviceId } : {}),
        ...(parsed.workspaceId !== undefined ? { workspaceId: parsed.workspaceId } : {}),
        ...(parsed.cwd !== undefined ? { cwd: parsed.cwd } : {}),
        ...(selection !== undefined ? { selection } : {}),
        text: args.text,
        ...(parsed.requestId !== undefined ? { requestId: parsed.requestId } : {}),
        autoOpen: args.autoOpen !== undefined ? args.autoOpen : true,
      };

      try {
        const result = await handoffService.createAndSendNewSession(payload);
        if (!result || typeof result !== 'object') {
          return buildErrorResult(action, 'invalid_response', '后端 createAndSendNewSession 返回了无效结果。', 'INVALID_RESPONSE');
        }
        return formatCreateAndSendResult(result);
      } catch (err) {
        return buildErrorResult(action, 'handoff_error', err instanceof Error ? err.message : String(err), 'HANDOFF_ERROR');
      }
    },
  };
}

/**
 * 向 DSH tools 服务注册 dsh_au_new_session 工具并返回幂等清理函数。
 * 优先走 ctx.inject(['tools']) + toolCtx.effect 生命周期；无 tools 服务时静默降级不抛错。
 */
export function registerSessionHandoffTool(ctx, handoffService, options = {}) {
  if (!ctx || typeof ctx !== 'object') return () => {};

  const definition = createSessionHandoffToolDefinition(handoffService, options);

  if (typeof ctx.inject === 'function') {
    let activeDispose = null;
    let disposed = false;

    const releaseActive = () => {
      const fn = activeDispose;
      activeDispose = null;
      if (typeof fn === 'function') fn();
    };

    const registerInto = (toolCtx) => {
      if (disposed) return undefined;
      const toolsService = toolCtx?.tools ?? toolCtx?.get?.('tools');
      if (typeof toolsService?.register !== 'function') return undefined;
      const regDispose = toolsService.register(definition);
      activeDispose = typeof regDispose === 'function' ? regDispose : null;
      return releaseActive;
    };

    let injectResult;
    try {
      injectResult = ctx.inject(['tools'], (toolCtx) => {
        if (typeof toolCtx?.effect === 'function') {
          return toolCtx.effect(() => registerInto(toolCtx), 'dsh-au: session handoff tool');
        }
        return registerInto(toolCtx);
      });
    } catch {
      return () => {};
    }

    return () => {
      if (disposed) return;
      disposed = true;
      releaseActive();
      if (typeof injectResult === 'function') {
        injectResult();
      } else if (injectResult && typeof injectResult.dispose === 'function') {
        injectResult.dispose();
      }
    };
  }

  if (typeof ctx.tools?.register === 'function') {
    let disposed = false;
    const regDispose = ctx.tools.register(definition);
    return () => {
      if (disposed) return;
      disposed = true;
      if (typeof regDispose === 'function') regDispose();
    };
  }

  return () => {};
}
