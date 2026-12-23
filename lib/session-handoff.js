import { randomUUID } from 'node:crypto';

const INTERNAL_BRIDGE_PROVIDER_ID = 'dsh-au-ext-bridge';
const TODO_ROUTE_PATH = '/dsh-au-todo/api';
const NATIVE_API_PATH = '/api';
const NATIVE_MODELS_CATALOG_PATH = '/api/models/catalog';
const NATIVE_SESSION_MODEL_CATALOG_PATH = '/api/session/modelCatalog';
const NATIVE_SESSION_SELECT_MODEL_PATH = '/api/session/selectModel';
const NATIVE_SESSION_LIST_PATH = '/api/session/list';
const NATIVE_SESSION_CREATE_PATH = '/api/session/create';
const NATIVE_SESSION_PROMPT_PATH = '/api/session/prompt';
const NATIVE_WORKSPACE_CREATE_PATH = '/api/workspace/create';
const NATIVE_SETTINGS_MUTATE_PATH = '/api/settings/mutate';

const MAX_ID_LENGTH = 128;
const MAX_SESSION_ID_LENGTH = 256;
const MAX_PROVIDER_LENGTH = 128;
const MAX_MODEL_LENGTH = 256;
const MAX_EFFORT_LENGTH = 64;
const MAX_GROUPS = 128;
const MAX_MODELS_PER_GROUP = 512;
const MAX_EFFORTS_PER_MODEL = 64;
const MAX_REQUEST_CACHE_SIZE = 256;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 严格 Cordis Proxy 下读取未注入属性会抛 without inject；统一优先走 ctx.get() 并安全兜底。 */
function safeReadCtxService(ctx, serviceName) {
  if (!ctx || !serviceName) return null;
  if (typeof ctx.get === 'function') {
    try {
      const svc = ctx.get(serviceName);
      if (svc) return svc;
    } catch {}
  }
  try {
    return ctx[serviceName] || null;
  } catch {
    return null;
  }
}

function cleanString(value, maxLength = 512) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : '';
}

function normalizePathKey(rawPath) {
  if (typeof rawPath !== 'string') return '';
  return rawPath.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function workspaceTitleFromPath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return '';
  const segments = rawPath.trim().replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] || '';
}

function looksLikeFilesystemPath(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return trimmed.includes('/') || trimmed.includes('\\') || /^[a-zA-Z]:/.test(trimmed);
}

function extractWorkspaceEntityId(item) {
  if (!isPlainObject(item)) return '';
  if (typeof item.workspaceId === 'string' && item.workspaceId.trim()) return item.workspaceId.trim();
  if (typeof item.id === 'string' && item.id.trim()) return item.id.trim();
  return '';
}

/** 排除前端或聚合兜底产生的占位 ID 与文件系统路径，只承认宿主真实分配的 workspaceId。 */
function isRealWorkspaceId(workspaceId) {
  if (typeof workspaceId !== 'string') return false;
  const trimmed = workspaceId.trim();
  if (!trimmed) return false;
  if (trimmed === 'default' || trimmed === 'default-workspace') return false;
  if (trimmed.startsWith('cwd:') || trimmed.startsWith('ws:')) return false;
  if (looksLikeFilesystemPath(trimmed)) return false;
  return true;
}

function isDeviceOnline(device) {
  return device?.online !== false && device?.status !== 'offline' && device?.status !== 'needs_auth';
}

function normalizeWorkspaceItem(ws) {
  if (!isPlainObject(ws)) return null;
  const rawTitle = typeof ws.rawTitle === 'string' ? ws.rawTitle.trim() : '';
  const origTitle = typeof ws.title === 'string' ? ws.title.trim() : '';
  const path = typeof ws.path === 'string'
    ? ws.path.trim()
    : (typeof ws.cwd === 'string' ? ws.cwd.trim() : '');
  const isDefault = Boolean(
    ws.isDefault === true
    || rawTitle === 'default-workspace'
    || origTitle === 'default-workspace'
    || origTitle === '默认工作区',
  );
  const title = (origTitle === 'default-workspace' || (!origTitle && isDefault))
    ? '默认工作区'
    : (origTitle || workspaceTitleFromPath(path) || '默认工作区');
  const workspaceId = extractWorkspaceEntityId(ws);
  return { workspaceId, title, path, isDefault };
}

function aggregateWorkspacesFromCards(cards) {
  if (!Array.isArray(cards) || !cards.length) return [];
  const groups = new Map();
  for (const card of cards) {
    if (!isPlainObject(card)) continue;
    const cwd = typeof card.cwd === 'string' ? card.cwd.trim() : '';
    const wsName = typeof card.workspace === 'string' ? card.workspace.trim() : '';
    const rawWsId = typeof card.workspaceId === 'string' ? card.workspaceId.trim() : '';
    const key = normalizePathKey(cwd) || (isRealWorkspaceId(rawWsId) ? rawWsId : '') || wsName || '__default__';
    const existing = groups.get(key);
    if (existing) {
      if (!existing.workspaceId && isRealWorkspaceId(rawWsId)) existing.workspaceId = rawWsId;
      if (!existing.path && cwd) existing.path = cwd;
      continue;
    }
    const isDefault = key === '__default__' || wsName === 'default-workspace' || wsName === '默认工作区';
    const title = isDefault
      ? '默认工作区'
      : ((wsName && wsName !== '未归类工作区') ? wsName : (workspaceTitleFromPath(cwd) || '默认工作区'));
    groups.set(key, {
      workspaceId: isRealWorkspaceId(rawWsId) ? rawWsId : '',
      title,
      path: cwd,
      isDefault,
    });
  }
  return [...groups.values()];
}

function aggregateWorkspacesFromNativeSessions(items) {
  if (!Array.isArray(items) || !items.length) return [];
  const groups = new Map();
  for (const item of items) {
    if (!isPlainObject(item) || !item.sessionId) continue;
    if (item.origin === 'subagent' || Number(item.delegationDepth) > 0 || item.archived || item.isArchived) continue;
    const values = isPlainObject(item.projections?.values) ? item.projections.values : {};
    const cwd = cleanString(item.cwd || values.workingDirectory || '', 1024);
    const rawWsId = cleanString(item.workspaceId || values.workspaceId || '', MAX_ID_LENGTH);
    const key = normalizePathKey(cwd) || (isRealWorkspaceId(rawWsId) ? rawWsId : '') || '__default__';
    const existing = groups.get(key);
    if (existing) {
      if (!existing.workspaceId && isRealWorkspaceId(rawWsId)) existing.workspaceId = rawWsId;
      continue;
    }
    const isDefault = key === '__default__' && !cwd;
    const title = workspaceTitleFromPath(cwd) || '默认工作区';
    groups.set(key, {
      workspaceId: isRealWorkspaceId(rawWsId) ? rawWsId : '',
      title,
      path: cwd,
      isDefault,
    });
  }
  return [...groups.values()];
}

function normalizeSelectionInput(raw) {
  if (!isPlainObject(raw)) return { ok: false, error: 'selection 必须是对象' };
  const provider = cleanString(raw.provider, MAX_PROVIDER_LENGTH);
  const model = cleanString(raw.model, MAX_MODEL_LENGTH);
  if (!provider || !model) return { ok: false, error: 'selection 必须包含有效 provider 和 model' };
  const selection = { provider, model };
  if (Object.hasOwn(raw, 'reasoningEffort') && raw.reasoningEffort !== undefined) {
    const effort = cleanString(raw.reasoningEffort, MAX_EFFORT_LENGTH);
    if (!effort) return { ok: false, error: 'selection.reasoningEffort 必须是非空字符串' };
    selection.reasoningEffort = effort;
  }
  return { ok: true, selection };
}

function sanitizeCatalog(raw) {
  if (!isPlainObject(raw) || !Array.isArray(raw.groups)) return null;
  const groups = [];
  for (const rawGroup of raw.groups.slice(0, MAX_GROUPS)) {
    if (!isPlainObject(rawGroup)) continue;
    const id = cleanString(rawGroup.id, MAX_PROVIDER_LENGTH);
    const name = cleanString(rawGroup.name, MAX_PROVIDER_LENGTH) || id;
    // 转接提供方与扩展模型提供方只服务各自的转接会话，不能作为跨对话交接的目标模型
    if (!id || id === INTERNAL_BRIDGE_PROVIDER_ID || id.startsWith('dsh-au-ext:') || !Array.isArray(rawGroup.models)) continue;
    const models = [];
    for (const rawModel of rawGroup.models.slice(0, MAX_MODELS_PER_GROUP)) {
      if (!isPlainObject(rawModel)) continue;
      const modelId = cleanString(rawModel.id, MAX_MODEL_LENGTH);
      const modelName = cleanString(rawModel.name, MAX_MODEL_LENGTH) || modelId;
      if (!modelId) continue;
      const model = { id: modelId, name: modelName };
      const rawReasoning = rawModel.reasoning;
      if (isPlainObject(rawReasoning) && Array.isArray(rawReasoning.efforts)) {
        const efforts = [];
        for (const rawEffort of rawReasoning.efforts.slice(0, MAX_EFFORTS_PER_MODEL)) {
          if (!isPlainObject(rawEffort)) continue;
          const effortId = cleanString(rawEffort.id, MAX_EFFORT_LENGTH);
          const effortName = cleanString(rawEffort.name, MAX_EFFORT_LENGTH) || effortId;
          if (effortId) efforts.push({ id: effortId, name: effortName });
        }
        const reasoning = { efforts };
        const defaultEffort = cleanString(rawReasoning.defaultEffort, MAX_EFFORT_LENGTH);
        if (defaultEffort && efforts.some((item) => item.id === defaultEffort)) {
          reasoning.defaultEffort = defaultEffort;
        }
        model.reasoning = reasoning;
      }
      models.push(model);
    }
    groups.push({ id, name, models });
  }

  let safeDefault = null;
  const parsedDefault = isPlainObject(raw.default) ? normalizeSelectionInput(raw.default) : null;
  if (parsedDefault?.ok) {
    const cand = parsedDefault.selection;
    const group = groups.find((item) => item.id === cand.provider);
    const model = group?.models.find((item) => item.id === cand.model);
    const efforts = model?.reasoning?.efforts || [];
    if (group && model && (!cand.reasoningEffort || efforts.some((item) => item.id === cand.reasoningEffort))) {
      safeDefault = cand;
    }
  }
  return { groups, default: safeDefault };
}

function matchCatalogModel(catalog, selection) {
  if (!catalog || !Array.isArray(catalog.groups)) return null;
  const group = catalog.groups.find((item) => item.id === selection.provider);
  if (!group) return null;
  const model = group.models.find((item) => item.id === selection.model);
  if (!model) return null;
  if (selection.reasoningEffort) {
    const efforts = model.reasoning?.efforts || [];
    if (!efforts.some((item) => item.id === selection.reasoningEffort)) return null;
  }
  return model;
}

function filterShortcutsForCatalog(rawShortcuts, catalog) {
  const slots = Array.isArray(rawShortcuts?.modelShortcuts?.slots)
    ? rawShortcuts.modelShortcuts.slots
    : (Array.isArray(rawShortcuts?.slots) ? rawShortcuts.slots : []);
  const matched = [];
  slots.forEach((slot, index) => {
    if (!isPlainObject(slot)) return;
    const parsed = normalizeSelectionInput(slot);
    if (!parsed.ok) return;
    const model = matchCatalogModel(catalog, parsed.selection);
    if (!model) return;
    const label = cleanString(slot.label, MAX_MODEL_LENGTH) || model.name || parsed.selection.model;
    const entry = {
      number: index + 1,
      label,
      provider: parsed.selection.provider,
      model: parsed.selection.model,
    };
    if (parsed.selection.reasoningEffort) entry.reasoningEffort = parsed.selection.reasoningEffort;
    matched.push(entry);
  });
  return matched;
}

function classifyRemoteFailure(res, defaultError, defaultStatus = 502) {
  if (!res || typeof res !== 'object') return { status: defaultStatus, error: defaultError };
  if (res.httpStatus === 404 || res.httpStatus === 405) {
    return { status: 501, error: '远端 DSH 不支持该接口' };
  }
  if (res.status === 400) return { status: 400, error: res.error || defaultError };
  const msg = res.result?.error?.message || res.result?.error || res.error || defaultError;
  if (typeof msg === 'string' && (msg.includes('不可访问') || msg.includes('离线'))) {
    return { status: 503, error: msg };
  }
  return { status: defaultStatus, error: typeof msg === 'string' && msg ? msg : defaultError };
}

function isMatchingSelection(selected, expected) {
  if (!isPlainObject(selected)) return false;
  const provider = cleanString(selected.provider, MAX_PROVIDER_LENGTH);
  const model = cleanString(selected.model, MAX_MODEL_LENGTH);
  if (provider !== expected.provider || model !== expected.model) return false;
  if (expected.reasoningEffort) {
    const effort = cleanString(selected.reasoningEffort, MAX_EFFORT_LENGTH);
    if (effort !== expected.reasoningEffort) return false;
  }
  return true;
}

/**
 * 跨设备新开对话与选模发送核心服务：
 * 1. 聚合本机与远程设备及工作区（仅返回目标，不返回会话）；
 * 2. 拉取并清洗模型/思考强度目录（过滤内部转接供应商并匹配本机快捷槽位）；
 * 3. 创建空白会话 → 严格选模门禁 → 幂等发送首条消息 → 生成限时跳转凭证。
 */
export function createSessionHandoffService({
  ctx,
  runtimeBridge,
  isFullAccessByDefault = () => false,
  readModelShortcuts = () => ({ modelShortcuts: { slots: [] } }),
  getModelController = null,
  getSessionController = null,
  now = Date.now,
  navigationTtlMs = 30_000,
} = {}) {
  const completedRequests = new Map();
  const inFlightRequests = new Map();
  let pendingNavigation = null;

  function getLocalDeviceInfo() {
    const raw = runtimeBridge?.getLocalDevice?.() || {};
    return {
      deviceId: cleanString(raw.deviceId, MAX_ID_LENGTH) || 'local',
      name: cleanString(raw.name || raw.deviceName, MAX_ID_LENGTH) || '本机',
    };
  }

  function rememberCompletedRequest(requestId, result) {
    completedRequests.set(requestId, result);
    if (completedRequests.size > MAX_REQUEST_CACHE_SIZE) {
      const oldestKey = completedRequests.keys().next().value;
      if (oldestKey !== undefined) completedRequests.delete(oldestKey);
    }
  }

  async function fetchRemoteDeviceWorkspaces(device) {
    try {
      const todoRes = await runtimeBridge.requestDevice(device.deviceId, TODO_ROUTE_PATH, {
        action: 'getLocalWorkspaces',
        deviceId: 'local',
      });
      if (todoRes?.ok === true) {
        if (Array.isArray(todoRes.workspaces) && todoRes.workspaces.length > 0) {
          return todoRes.workspaces.map(normalizeWorkspaceItem).filter(Boolean);
        }
        if (Array.isArray(todoRes.cards) && todoRes.cards.length > 0) {
          return aggregateWorkspacesFromCards(todoRes.cards);
        }
        if (Array.isArray(todoRes.workspaces)) return [];
      }
    } catch {}

    // 旧版或未挂载 dsh-au-todo 的远端设备，降级调原生 /api/session/list 按 cwd 聚合工作区。
    try {
      const listRes = await runtimeBridge.requestDevice(device.deviceId, NATIVE_SESSION_LIST_PATH, {
        type: 'client-request',
        rpcId: randomUUID(),
        method: 'session/list',
        payload: { args: { _request: {} } },
      });
      const items = listRes?.result?.ok && Array.isArray(listRes.result.value?.items)
        ? listRes.result.value.items
        : (Array.isArray(listRes?.items) ? listRes.items : []);
      return aggregateWorkspacesFromNativeSessions(items);
    } catch {
      return [];
    }
  }

  /** 复用路径归一与目录名提取逻辑，为每台设备挑选与当前工作目录最匹配的推荐工作区。 */
  function pickRecommendedWorkspaceId(workspaces, cwd) {
    if (!Array.isArray(workspaces) || workspaces.length === 0) return '';
    const cleanCwd = typeof cwd === 'string' ? cwd.trim() : '';
    if (cleanCwd) {
      const cwdKey = normalizePathKey(cleanCwd);
      const exact = workspaces.find((ws) => ws?.path && normalizePathKey(ws.path) === cwdKey);
      if (exact?.workspaceId) return exact.workspaceId;
      const baseName = workspaceTitleFromPath(cleanCwd).toLowerCase();
      if (baseName) {
        const byTitle = workspaces.find((ws) => (
          (ws?.title && ws.title.trim().toLowerCase() === baseName)
          || (ws?.path && workspaceTitleFromPath(ws.path).toLowerCase() === baseName)
        ));
        if (byTitle?.workspaceId) return byTitle.workspaceId;
      }
    }
    const fallbackDefault = workspaces.find((ws) => ws?.isDefault);
    return fallbackDefault?.workspaceId || workspaces[0]?.workspaceId || '';
  }

  /** 复用 matchCatalogModel 在目标设备目录中定位当前对话正在使用的模型及可用思考档位。 */
  function findCurrentModelInCatalog(catalog, currentProvider = '', currentModel = '') {
    const targetModel = cleanString(currentModel, MAX_MODEL_LENGTH);
    if (!targetModel || !catalog || !Array.isArray(catalog.groups)) return null;
    const targetProvider = cleanString(currentProvider, MAX_PROVIDER_LENGTH);
    if (targetProvider) {
      const matched = matchCatalogModel(catalog, { provider: targetProvider, model: targetModel });
      if (matched) {
        return {
          provider: targetProvider,
          model: matched.id,
          name: matched.name,
          efforts: (matched.reasoning?.efforts || []).map((e) => e.id),
          ...(matched.reasoning?.defaultEffort ? { defaultEffort: matched.reasoning.defaultEffort } : {}),
        };
      }
    }
    for (const group of catalog.groups) {
      const matched = group.models.find((item) => item.id === targetModel);
      if (matched) {
        return {
          provider: group.id,
          model: matched.id,
          name: matched.name,
          efforts: (matched.reasoning?.efforts || []).map((e) => e.id),
          ...(matched.reasoning?.defaultEffort ? { defaultEffort: matched.reasoning.defaultEffort } : {}),
        };
      }
    }
    return null;
  }

  async function listTargets({ cwd = '' } = {}) {
    const local = getLocalDeviceInfo();
    let localWorkspaces = [];
    try {
      const rawLocal = await runtimeBridge?.listLocalWorkspaces?.();
      if (Array.isArray(rawLocal)) {
        localWorkspaces = rawLocal.map(normalizeWorkspaceItem).filter(Boolean);
      }
    } catch {
      localWorkspaces = [];
    }

    const rawRemoteDevices = await runtimeBridge?.getDevices?.();
    const remoteDevices = Array.isArray(rawRemoteDevices) ? rawRemoteDevices : [];

    const remoteTargets = await Promise.all(remoteDevices.map(async (device) => {
      const deviceId = cleanString(device?.deviceId, MAX_ID_LENGTH);
      const deviceName = cleanString(device?.name || device?.deviceName, MAX_ID_LENGTH) || deviceId || '远程设备';
      if (!deviceId || !isDeviceOnline(device)) {
        return { deviceId, deviceName, isLocal: false, online: false, recommendedWorkspaceId: '', workspaces: [] };
      }
      const workspaces = await fetchRemoteDeviceWorkspaces(device);
      return {
        deviceId,
        deviceName,
        isLocal: false,
        online: true,
        recommendedWorkspaceId: pickRecommendedWorkspaceId(workspaces, cwd),
        workspaces,
      };
    }));

    return {
      ok: true,
      localDeviceId: local.deviceId,
      devices: [
        {
          deviceId: local.deviceId,
          deviceName: local.name,
          isLocal: true,
          online: true,
          recommendedWorkspaceId: pickRecommendedWorkspaceId(localWorkspaces, cwd),
          workspaces: localWorkspaces,
        },
        ...remoteTargets,
      ],
    };
  }

  async function getModelCatalog({ deviceId = '', currentProvider = '', currentModel = '' } = {}) {
    const local = getLocalDeviceInfo();
    const rawDeviceId = typeof deviceId === 'string' ? deviceId.trim() : '';
    const isLocal = !rawDeviceId || rawDeviceId === 'local' || rawDeviceId === local.deviceId;
    const effectiveDeviceId = isLocal ? local.deviceId : rawDeviceId;

    let rawCatalog = null;
    if (isLocal) {
      // DSH 0.3+ 由 modelController.catalog() 提供全局模型目录；0.2.x 回退 sessionController.modelCatalog({})。
      const modelController = (typeof getModelController === 'function' ? getModelController() : null) || safeReadCtxService(ctx, 'modelController');
      const sessionController = (typeof getSessionController === 'function' ? getSessionController() : null) || safeReadCtxService(ctx, 'sessionController');
      const callLocalCatalog = typeof modelController?.catalog === 'function'
        ? () => modelController.catalog()
        : (typeof sessionController?.modelCatalog === 'function'
            ? () => sessionController.modelCatalog({})
            : null);
      if (!callLocalCatalog) {
        return { ok: false, status: 501, error: '当前本机 DSH 不支持模型目录查询' };
      }
      try {
        const res = await callLocalCatalog();
        if (res?.ok === false || res?.result?.ok === false) {
          return {
            ok: false,
            status: 502,
            error: res?.error?.message || res?.error || res?.result?.error?.message || '获取本机模型目录失败',
          };
        }
        rawCatalog = res?.value ?? res?.result?.value ?? res;
      } catch (error) {
        return { ok: false, status: 502, error: error?.message || '获取本机模型目录失败' };
      }
    } else {
      const rawRemoteDevices = await runtimeBridge?.getDevices?.();
      const remoteDevices = Array.isArray(rawRemoteDevices) ? rawRemoteDevices : [];
      const matched = remoteDevices.find((item) => item?.deviceId === effectiveDeviceId);
      if (matched && !isDeviceOnline(matched)) {
        return { ok: false, status: 503, error: '目标设备当前离线或不可访问' };
      }
      const tryRemoteCatalog = async (method, fallbackNamedPath) => {
        const rpcId = randomUUID();
        const catalogPayload = {
          type: 'client-request',
          rpcId,
          method,
          payload: { args: {} },
        };
        let res;
        try {
          res = await runtimeBridge.requestDevice(effectiveDeviceId, NATIVE_API_PATH, catalogPayload);
          if (res?.httpStatus === 404 || res?.httpStatus === 405) {
            res = await runtimeBridge.requestDevice(effectiveDeviceId, fallbackNamedPath, catalogPayload);
          }
        } catch (error) {
          return { ok: false, retryLegacy: false, status: 502, error: error?.message || '远端模型目录请求失败' };
        }
        if (!res || (res.ok === false && res.type !== 'server-response')
          || (res.httpStatus && (res.httpStatus < 200 || res.httpStatus >= 300))) {
          const failure = classifyRemoteFailure(res, '远端模型目录请求失败');
          const retryLegacy = res?.httpStatus === 404 || res?.httpStatus === 405 || res?.httpStatus === 501;
          return { ok: false, retryLegacy, status: failure.status, error: failure.error };
        }
        if (typeof res.rpcId === 'string' && res.rpcId !== rpcId) {
          return { ok: false, retryLegacy: false, status: 502, error: '远端模型目录响应校验失败' };
        }
        if (res.result && res.result.ok !== true) {
          const failure = classifyRemoteFailure(res, '远端模型目录被拒绝');
          const errCode = String(res.result?.error?.code || '').toLowerCase();
          const errMsg = String(res.result?.error?.message || res.result?.error || '').toLowerCase();
          const isAuthOrPolicy = failure.status === 401 || failure.status === 403 || failure.status === 503;
          const retryLegacy = !isAuthOrPolicy && (
            !errCode && !errMsg
            || /unknown|not[_ -]?found|unregistered|unsupported|no such|method|endpoint/.test(`${errCode} ${errMsg}`)
          );
          return { ok: false, retryLegacy, status: failure.status, error: failure.error };
        }
        return {
          ok: true,
          rawCatalog: res?.result?.value ?? res?.value ?? (Array.isArray(res?.groups) ? res : null),
        };
      };
      // 优先请求 DSH 0.3+ 的 models/catalog；若远端仍为 0.2.x 不认识该方法，则自动回退 session/modelCatalog。
      let remoteAttempt = await tryRemoteCatalog('models/catalog', NATIVE_MODELS_CATALOG_PATH);
      if (!remoteAttempt.ok && remoteAttempt.retryLegacy) {
        remoteAttempt = await tryRemoteCatalog('session/modelCatalog', NATIVE_SESSION_MODEL_CATALOG_PATH);
      }
      if (!remoteAttempt.ok) {
        return { ok: false, status: remoteAttempt.status, error: remoteAttempt.error };
      }
      rawCatalog = remoteAttempt.rawCatalog;
    }

    const catalog = sanitizeCatalog(rawCatalog);
    if (!catalog) {
      return { ok: false, status: 502, error: '模型目录格式无效' };
    }

    let shortcuts = [];
    try {
      shortcuts = filterShortcutsForCatalog(readModelShortcuts(), catalog);
    } catch {
      shortcuts = [];
    }

    const currentMatch = findCurrentModelInCatalog(catalog, currentProvider, currentModel);

    return {
      ok: true,
      deviceId: effectiveDeviceId,
      isLocal,
      catalog,
      shortcuts,
      currentMatch,
    };
  }

  async function resolveLocalWorkspaceId(rawWorkspaceId, cleanCwd) {
    const cleanRawId = typeof rawWorkspaceId === 'string' ? rawWorkspaceId.trim() : '';
    const registry = safeReadCtxService(ctx, 'workspaceRegistry');
    const list = typeof registry?.list === 'function' ? registry.list() : null;

    if (isRealWorkspaceId(cleanRawId)) {
      if (!registry) return cleanRawId;
      if (typeof registry.get === 'function') {
        const direct = registry.get(cleanRawId);
        if (direct) return extractWorkspaceEntityId(direct) || cleanRawId;
      }
      if (Array.isArray(list)) {
        const matchedById = list.find((item) => extractWorkspaceEntityId(item) === cleanRawId);
        if (matchedById) return extractWorkspaceEntityId(matchedById) || cleanRawId;
      } else {
        return cleanRawId;
      }
    }

    const lookupPath = cleanCwd || (looksLikeFilesystemPath(cleanRawId) ? cleanRawId : '');
    if (!lookupPath) {
      return isRealWorkspaceId(cleanRawId) ? cleanRawId : '';
    }
    const targetKey = normalizePathKey(lookupPath);
    if (Array.isArray(list)) {
      const matched = list.find((item) => normalizePathKey(item?.path) === targetKey);
      const matchedId = extractWorkspaceEntityId(matched);
      if (isRealWorkspaceId(matchedId)) return matchedId;
    }
    if (typeof registry?.create === 'function') {
      try {
        const created = await registry.create({ path: lookupPath });
        const wsId = typeof created === 'string'
          ? created
          : (extractWorkspaceEntityId(created)
            || extractWorkspaceEntityId(created?.workspace)
            || extractWorkspaceEntityId(created?.value)
            || extractWorkspaceEntityId(created?.value?.workspace)
            || '');
        if (isRealWorkspaceId(wsId)) return wsId.trim();
      } catch {}
    }
    return isRealWorkspaceId(cleanRawId) ? cleanRawId : '';
  }

  async function resolveRemoteWorkspaceId(deviceId, rawWorkspaceId, cleanCwd) {
    if (isRealWorkspaceId(rawWorkspaceId)) return rawWorkspaceId.trim();
    const cleanRawId = typeof rawWorkspaceId === 'string' ? rawWorkspaceId.trim() : '';
    const lookupPath = cleanCwd || (looksLikeFilesystemPath(cleanRawId) ? cleanRawId : '');
    if (!lookupPath) return '';
    try {
      const res = await runtimeBridge.requestDevice(deviceId, NATIVE_WORKSPACE_CREATE_PATH, {
        type: 'client-request',
        rpcId: randomUUID(),
        method: 'workspace/create',
        payload: { args: { request: { path: lookupPath } } },
      });
      const wsId = extractWorkspaceEntityId(res?.result?.value?.workspace)
        || extractWorkspaceEntityId(res?.result?.value)
        || extractWorkspaceEntityId(res?.value?.workspace)
        || extractWorkspaceEntityId(res?.value)
        || extractWorkspaceEntityId(res?.workspace)
        || '';
      return isRealWorkspaceId(wsId) ? wsId.trim() : '';
    } catch {
      return '';
    }
  }

  async function executeLocalHandoff({ rawWorkspaceId, cleanCwd, cleanText, selection, requestId }) {
    const sessionController = (typeof getSessionController === 'function' ? getSessionController() : null) || safeReadCtxService(ctx, 'sessionController');
    if (typeof sessionController?.create !== 'function') {
      return { ok: false, status: 501, stage: 'create_session', error: '当前本机 DSH 不支持创建会话' };
    }

    const resolvedWsId = await resolveLocalWorkspaceId(rawWorkspaceId, cleanCwd);
    const candidates = [];
    if (resolvedWsId) candidates.push({ workspaceId: resolvedWsId });
    if (cleanCwd) candidates.push({ cwd: cleanCwd });
    candidates.push({});

    let sessionId = '';
    let finalWorkspaceId = resolvedWsId;
    let lastError = '本机创建会话失败';
    for (const payload of candidates) {
      try {
        const res = await sessionController.create(payload);
        if (res?.ok === false || res?.result?.ok === false) {
          lastError = res?.error?.message || res?.error || res?.result?.error?.message || lastError;
          continue;
        }
        const sid = res?.sessionId || res?.value?.sessionId || res?.session?.id || res?.result?.value?.sessionId || '';
        if (typeof sid === 'string' && sid.trim()) {
          sessionId = sid.trim();
          finalWorkspaceId = cleanString(
            res?.workspaceId || res?.value?.workspaceId || res?.session?.workspaceId || payload.workspaceId || resolvedWsId || '',
            MAX_ID_LENGTH,
          );
          break;
        }
      } catch (error) {
        lastError = error?.message || lastError;
      }
    }

    if (!sessionId) {
      return { ok: false, status: 502, stage: 'create_session', error: lastError };
    }

    // 选模门禁：显式选模时必须先在本机 sessionController 确认成功，失败则立即中止，绝不投递消息。
    let appliedSelection = null;
    if (selection) {
      if (typeof sessionController.selectModel !== 'function') {
        return { ok: false, status: 502, stage: 'select_model', sessionId, error: '当前本机 DSH 不支持设置模型' };
      }
      try {
        const selectPayload = {
          sessionId,
          provider: selection.provider,
          model: selection.model,
          ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
        };
        const selectRes = await sessionController.selectModel(selectPayload);
        if (selectRes?.ok === false || selectRes?.result?.ok === false) {
          return {
            ok: false,
            status: 502,
            stage: 'select_model',
            sessionId,
            error: selectRes?.error?.message || selectRes?.error || selectRes?.result?.error?.message || '本机设置模型失败',
          };
        }
        const returnedSelected = selectRes?.selected ?? selectRes?.value?.selected ?? selectRes?.result?.value?.selected;
        if (returnedSelected !== undefined && !isMatchingSelection(returnedSelected, selection)) {
          return { ok: false, status: 502, stage: 'select_model', sessionId, error: '本机模型选择响应与目标不匹配' };
        }
        appliedSelection = { ...selection };
      } catch (error) {
        return { ok: false, status: 502, stage: 'select_model', sessionId, error: error?.message || '本机设置模型异常' };
      }
    }

    // 优先走官方 sessionController.prompt（source.kind = 'user'），原生触发 DSH 首句即时标题与 LLM 自动起名；
    // 仅在旧版/精简宿主未提供 prompt 方法时回退到 runtimeBridge.sendTodo。
    let sentViaNativePrompt = false;
    if (typeof sessionController.prompt === 'function') {
      try {
        const promptRes = await sessionController.prompt(
          {
            sessionId,
            requestId: `dsh-au-handoff:${sessionId}:${requestId}`,
            mode: 'queue',
            content: [{ type: 'text', text: cleanText }],
          },
          new AbortController().signal,
        );
        if (promptRes?.ok === false || promptRes?.result?.ok === false) {
          return {
            ok: false,
            status: 502,
            stage: 'send_message',
            sessionId,
            error: promptRes?.error?.message || promptRes?.error || promptRes?.result?.error?.message || '本机发送消息失败',
          };
        }
        sentViaNativePrompt = true;
      } catch (error) {
        return {
          ok: false,
          status: 502,
          stage: 'send_message',
          sessionId,
          error: error?.message || '本机发送消息失败',
        };
      }
    }

    if (!sentViaNativePrompt) {
      const sendRes = await runtimeBridge.sendTodo(sessionId, cleanText, { requestId });
      if (!sendRes?.ok) {
        return {
          ok: false,
          status: 502,
          stage: 'send_message',
          sessionId,
          error: sendRes?.error || '本机发送消息失败',
        };
      }
    }

    return { ok: true, workspaceId: finalWorkspaceId, sessionId, selection: appliedSelection };
  }

  async function executeRemoteHandoff({ targetDeviceId, rawWorkspaceId, cleanCwd, cleanText, selection, requestId }) {
    let resolvedWsId = await resolveRemoteWorkspaceId(targetDeviceId, rawWorkspaceId, cleanCwd);
    const candidates = [];
    if (resolvedWsId) candidates.push({ workspaceId: resolvedWsId });
    if (cleanCwd) candidates.push({ cwd: cleanCwd });
    candidates.push({});

    let sessionId = '';
    let finalWorkspaceId = resolvedWsId;
    let lastError = '远程创建会话失败';
    let retriedFreshWorkspace = !cleanCwd;

    for (let index = 0; index < candidates.length; index += 1) {
      const requestPayload = candidates[index];
      let res;
      try {
        res = await runtimeBridge.requestDevice(targetDeviceId, NATIVE_SESSION_CREATE_PATH, {
          type: 'client-request',
          rpcId: randomUUID(),
          method: 'session/create',
          payload: { args: { request: requestPayload } },
        });
      } catch (error) {
        lastError = error?.message || lastError;
        continue;
      }
      const sid = res?.result?.value?.sessionId || res?.value?.sessionId || res?.sessionId || '';
      const createOk = res?.result ? res.result.ok === true : res?.ok === true;
      if (createOk && typeof sid === 'string' && sid.trim()) {
        sessionId = sid.trim();
        finalWorkspaceId = cleanString(
          res?.result?.value?.workspaceId || requestPayload.workspaceId || resolvedWsId || '',
          MAX_ID_LENGTH,
        );
        break;
      }
      lastError = res?.result?.error?.message || res?.result?.error || res?.error || lastError;
      if (!retriedFreshWorkspace && requestPayload.workspaceId && cleanCwd) {
        retriedFreshWorkspace = true;
        const freshWsId = await resolveRemoteWorkspaceId(targetDeviceId, '', cleanCwd);
        if (freshWsId && freshWsId !== resolvedWsId) {
          resolvedWsId = freshWsId;
          candidates.splice(index + 1, 0, { workspaceId: freshWsId });
        }
      }
    }

    if (!sessionId) {
      return { ok: false, status: 502, stage: 'create_session', error: lastError };
    }

    if (isFullAccessByDefault()) {
      void Promise.resolve(runtimeBridge.requestDevice(targetDeviceId, NATIVE_SETTINGS_MUTATE_PATH, {
        type: 'client-request',
        rpcId: randomUUID(),
        method: 'settings/mutate',
        payload: {
          args: {
            ns: 'permission',
            ops: [{ op: 'set', path: ['defaultPreset'], value: 'danger-full-access' }],
          },
        },
      })).catch(() => {});
    }

    // 选模门禁：显式选模时必须通过 RPC 确认 result.ok === true 且选中项一致，否则立即中止不发首条消息。
    let appliedSelection = null;
    if (selection) {
      const rpcId = randomUUID();
      const selectRequest = {
        sessionId,
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
      };
      let selectRes;
      const selectPayload = {
        type: 'client-request',
        rpcId,
        method: 'session/selectModel',
        payload: { args: { request: selectRequest } },
      };
      try {
        selectRes = await runtimeBridge.requestDevice(targetDeviceId, NATIVE_API_PATH, selectPayload);
        // 兼容仅挂载 /api/session/selectModel 具名路径的远端 DSH 或反代网关
        if (selectRes?.httpStatus === 404 || selectRes?.httpStatus === 405) {
          selectRes = await runtimeBridge.requestDevice(targetDeviceId, NATIVE_SESSION_SELECT_MODEL_PATH, selectPayload);
        }
      } catch (error) {
        return { ok: false, status: 502, stage: 'select_model', sessionId, error: error?.message || '远端设置模型失败' };
      }
      if (!selectRes || (selectRes.ok === false && selectRes.type !== 'server-response')
        || (selectRes.httpStatus && (selectRes.httpStatus < 200 || selectRes.httpStatus >= 300))
        || (typeof selectRes.rpcId === 'string' && selectRes.rpcId !== rpcId)
        || selectRes.result?.ok !== true
        || !isMatchingSelection(selectRes.result?.value?.selected, selection)) {
        const failure = classifyRemoteFailure(selectRes, '远端设置模型失败');
        return { ok: false, status: 502, stage: 'select_model', sessionId, error: failure.error };
      }
      appliedSelection = { ...selection };
    }

    let promptRes;
    try {
      promptRes = await runtimeBridge.requestDevice(targetDeviceId, NATIVE_SESSION_PROMPT_PATH, {
        type: 'client-request',
        rpcId: randomUUID(),
        method: 'session/prompt',
        payload: {
          args: {
            request: {
              requestId: `dsh-au-handoff:${sessionId}:${requestId}`,
              sessionId,
              mode: 'queue',
              content: [{ type: 'text', text: cleanText }],
            },
          },
        },
      });
    } catch (error) {
      return { ok: false, status: 502, stage: 'send_message', sessionId, error: error?.message || '远端发送消息失败' };
    }

    const promptOk = promptRes?.result ? promptRes.result.ok === true : promptRes?.ok === true;
    if (!promptOk) {
      const failure = classifyRemoteFailure(promptRes, '远端发送消息失败');
      return { ok: false, status: 502, stage: 'send_message', sessionId, error: failure.error };
    }

    void Promise.resolve(runtimeBridge.refreshDevice?.(targetDeviceId)).catch(() => {});
    return { ok: true, workspaceId: finalWorkspaceId, sessionId, selection: appliedSelection };
  }

  async function createAndSendNewSession(body = {}) {
    if (!isPlainObject(body)) {
      return { ok: false, status: 400, error: '请求参数必须是对象' };
    }
    if (typeof body.sessionId === 'string'
      ? body.sessionId.trim().length > 0
      : (body.sessionId !== undefined && body.sessionId !== null && body.sessionId !== '')) {
      return { ok: false, status: 400, error: '仅支持新建对话，不支持向已有对话发送' };
    }
    if (typeof body.text !== 'string' || !body.text.trim()) {
      return { ok: false, status: 400, error: '消息内容不能为空' };
    }
    const cleanText = body.text.trim();

    let selection = null;
    if (body.selection !== undefined && body.selection !== null) {
      const parsedSelection = normalizeSelectionInput(body.selection);
      if (!parsedSelection.ok) {
        return { ok: false, status: 400, error: parsedSelection.error };
      }
      selection = parsedSelection.selection;
    }

    const rawRequestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const requestId = rawRequestId || randomUUID();
    const autoOpen = body.autoOpen !== false;

    if (completedRequests.has(requestId)) {
      return { ...completedRequests.get(requestId), deduplicated: true };
    }
    if (inFlightRequests.has(requestId)) {
      const result = await inFlightRequests.get(requestId);
      return result?.ok ? { ...result, deduplicated: true } : result;
    }

    const task = (async () => {
      const local = getLocalDeviceInfo();
      const rawDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
      const isLocal = !rawDeviceId || rawDeviceId === 'local' || rawDeviceId === local.deviceId;
      const effectiveDeviceId = isLocal ? local.deviceId : rawDeviceId;
      let effectiveDeviceName = isLocal ? local.name : effectiveDeviceId;

      if (!isLocal) {
        const rawRemoteDevices = await runtimeBridge?.getDevices?.();
        const remoteDevices = Array.isArray(rawRemoteDevices) ? rawRemoteDevices : [];
        const matchedDevice = remoteDevices.find((item) => item?.deviceId === effectiveDeviceId);
        if (matchedDevice) {
          effectiveDeviceName = cleanString(matchedDevice.name || matchedDevice.deviceName, MAX_ID_LENGTH) || effectiveDeviceId;
          if (!isDeviceOnline(matchedDevice)) {
            return { ok: false, status: 503, stage: 'create_session', error: '目标设备当前离线或不可访问' };
          }
        }
      }

      const rawWorkspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : '';
      const cleanCwd = typeof body.cwd === 'string'
        ? body.cwd.trim()
        : (typeof body.path === 'string' ? body.path.trim() : '');

      const outcome = isLocal
        ? await executeLocalHandoff({ rawWorkspaceId, cleanCwd, cleanText, selection, requestId })
        : await executeRemoteHandoff({ targetDeviceId: effectiveDeviceId, rawWorkspaceId, cleanCwd, cleanText, selection, requestId });

      if (!outcome.ok) return outcome;

      let nav = null;
      if (autoOpen) {
        const createdAt = now();
        nav = {
          id: randomUUID(),
          deviceId: effectiveDeviceId,
          deviceName: effectiveDeviceName,
          isLocal,
          workspaceId: outcome.workspaceId,
          sessionId: outcome.sessionId,
          createdAt,
          expiresAt: createdAt + navigationTtlMs,
        };
        pendingNavigation = nav;
      }

      const response = {
        ok: true,
        deviceId: effectiveDeviceId,
        deviceName: effectiveDeviceName,
        isLocal,
        workspaceId: outcome.workspaceId,
        sessionId: outcome.sessionId,
        selection: outcome.selection,
        autoOpen,
        navId: nav?.id || '',
      };
      rememberCompletedRequest(requestId, response);
      return response;
    })();

    inFlightRequests.set(requestId, task);
    try {
      return await task;
    } finally {
      if (inFlightRequests.get(requestId) === task) {
        inFlightRequests.delete(requestId);
      }
    }
  }

  function getPendingNavigation() {
    if (!pendingNavigation) return null;
    if (now() < pendingNavigation.expiresAt) {
      return { ...pendingNavigation };
    }
    pendingNavigation = null;
    return null;
  }

  function ackPendingNavigation(navId = '') {
    if (!navId || pendingNavigation?.id === navId) {
      pendingNavigation = null;
      return { ok: true, cleared: true };
    }
    return { ok: true, cleared: false };
  }

  return {
    listTargets,
    getModelCatalog,
    createAndSendNewSession,
    getPendingNavigation,
    ackPendingNavigation,
  };
}
