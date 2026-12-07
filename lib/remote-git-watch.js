const MAX_ID_LENGTH = 128;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanString(value, maxLength = MAX_ID_LENGTH) {
  if (typeof value !== 'string') return '';
  const result = value.trim();
  return result && result.length <= maxLength ? result : '';
}

function failure(error, status = 400) {
  return { ok: false, error, status };
}

/**
 * 判断请求是否指向远程设备；本机与空标识一律按本地处理，避免误走跨机通道。
 */
export function isRemoteGitWatchTarget(deviceId, { localDeviceId = '', cfgLocalDeviceId = '' } = {}) {
  const cleanId = cleanString(deviceId);
  if (!cleanId || cleanId === 'local') return false;
  if (cfgLocalDeviceId && cleanId === cfgLocalDeviceId) return false;
  if (localDeviceId && cleanId === localDeviceId) return false;
  return true;
}

/**
 * 清洗远端返回的自定义动作列表：按照 2A 规范，远端视图保留新开对话动作，
 * 独立终端动作一律强制置为不可用并标注「仅本机可用」。
 */
function sanitizeRemoteGitWatchActions(rawActions) {
  if (!Array.isArray(rawActions)) return [];
  return rawActions
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .map((item) => {
      if (item.type === 'terminal') {
        return {
          ...item,
          available: false,
          unavailableReason: '独立终端动作仅本机可用',
        };
      }
      return { ...item };
    });
}

/**
 * 校验并整理远端 Git 工作区响应：
 * 旧版远端插件不认识未知 action 时会兜底返回普通状态快照（200 OK 但缺 dirs/groups），
 * 必须识别并按 501 拒绝，绝不把旧版伪成功或本机状态冒充为远端 Git 状态。
 */
function unwrapRemoteGitWatchResponse(response, operation = 'Git 工作区状态') {
  if (!response || typeof response !== 'object') {
    return failure(`远端${operation}请求失败`, 502);
  }
  if (response.status === 400 && response.ok === false) {
    return failure(response.error || '目标远程路线无效', 400);
  }
  if (response.httpStatus === 404 || response.httpStatus === 405) {
    return failure('远端 DSH AU 不支持 Git 工作区状态接口，请先更新远端插件', 501);
  }
  if (response.httpStatus && (response.httpStatus < 200 || response.httpStatus >= 300)) {
    return failure(response.error || `远端${operation}请求失败（HTTP ${response.httpStatus}）`, 502);
  }
  if (response.ok === false) {
    return failure(response.error || `远端${operation}请求失败`, 502);
  }
  // 识别旧版兜底返回的状态快照（缺少 dirs/groups 数组），明确提示升级远端。
  if (!Array.isArray(response.dirs) || !Array.isArray(response.groups)) {
    return failure('远端 DSH AU 版本过旧，不支持 Git 工作区状态接口，请先更新远端插件', 501);
  }

  return {
    ok: true,
    dirs: response.dirs,
    scannedAt: typeof response.scannedAt === 'string' ? response.scannedAt : '',
    summary: isPlainObject(response.summary) ? response.summary : {},
    groups: response.groups,
    actions: sanitizeRemoteGitWatchActions(response.actions),
    remote: true,
  };
}

/**
 * 后端远程 Git 工作区代理：按显式 deviceId（及可选 routeId）转发到远端 `/dsh-au/api`，
 * 不传 deviceId 给远端以防止套娃转发，失败时直接报错，绝不回退本机目录。
 */
export function createRemoteGitWatch({ runtimeBridge }) {
  async function requestRemoteGitWatch(action, body = {}) {
    const deviceId = cleanString(body.deviceId);
    if (!deviceId) return failure('缺少有效 deviceId', 400);
    const routeId = cleanString(body.routeId);
    if (body.routeId !== undefined && body.routeId !== '' && !routeId) {
      return failure('routeId 无效', 400);
    }

    const forwardBody = { action };
    if (action === 'saveGitWatchDirs') {
      if (!Array.isArray(body.dirs)) {
        return failure('dirs 必须为目录路径数组', 400);
      }
      forwardBody.dirs = body.dirs;
    }

    const options = routeId ? { routeId } : {};
    const response = await runtimeBridge.requestDevice(deviceId, '/dsh-au/api', forwardBody, options);
    const operation = action === 'saveGitWatchDirs' ? '保存 Git 监控目录' : '扫描 Git 工作区';
    return unwrapRemoteGitWatchResponse(response, operation);
  }

  return {
    getRemoteGitWatchStatus: (body) => requestRemoteGitWatch('getGitWatchStatus', body),
    saveRemoteGitWatchDirs: (body) => requestRemoteGitWatch('saveGitWatchDirs', body),
  };
}
