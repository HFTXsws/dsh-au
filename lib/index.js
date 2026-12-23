import { existsSync, watch } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, hostname } from 'node:os';
import { join, relative, sep } from 'node:path';
import {
  buildLanShareUrl,
  deleteSharedDevice,
  deleteSharedDeviceRoute,
  getLocalDshPluginInventory,
  getLocalHostInfo,
  getMachineDshPluginIds,
  getMachineDshPluginProfiles,
  getMachineServiceProfile,
  getMachineServiceProfiles,
  getSharedCloudServiceIds,
  getSharedDevices,
  getSharedDshPlugins,
  isRuntimeLanRouteId,
  loadConfig,
  mergeRuntimeLanIntoDevices,
  mergeRuntimeLanIntoRemotes,
  normalizeRemote,
  promoteLocalDshPluginToCloud,
  promoteLocalServiceToCloud,
  readLocalDshBundleOrder,
  removeCloudDshPlugin,
  saveConfig,
  updateMachineServiceProfile,
  updateMachineServiceFlag,
  updateSharedDevice,
  updateSharedDeviceRoute,
} from './config-store.js';
import { createStatusTracker } from './status-tracker.js';
import { createAckStore } from './ack-store.js';
import { isSameWindowGeometry, maximizeWindowsAppWindow, normalizeWindowGeometry, normalizeWindowState, resolveRestoreTarget } from './window-state.js';
import { normalizeAutoContinue, normalizeFeatures } from './features.js';
import { installAutoContinueRecovery } from './auto-continue-recovery.js';
import { installGoalCreationPolicy } from './goal-creation-policy.js';
import { getPlainReportClientProfile, installPlainReportPolicy, normalizePlainReportOverride } from './plain-report-policy.js';
import { normalizeGitWatchDirs, scanGitWatchDirs } from './git-watch.js';
import { listGitWatchActionsForClient, runGitWatchActionById } from './git-watch-actions.js';
import {
  areSelectedSyncItemsInSync,
  backupUncheckedSettingsToMachine,
  buildCloudPluginSyncItems,
  buildOfficialSyncItems,
  buildOfficialSyncItemsByProfile,
  buildPreferenceSyncItems,
  computeLocalOfficialSettingsHash,
  computeOfficialSettingsHash,
  decideStartupOfficialSyncAction,
  findOutdatedCloudPlugins,
  pushNewerInstalledPluginVersions,
  getAllCloudPluginIds,
  getSelectableDshProfiles,
  loadDshProfilesManifest,
  normalizeCloudSyncConfig,
  pushLocalOfficialSettingsToRepo,
  restoreUncheckedSettingsFromMachine,
  runRestoreScriptForCloudSync,
  runRestoreScriptForCloudSyncAsync,
  syncOfficialDshAuPreferences,
} from './official-settings-sync.js';
import { registerTodoRoutes } from './todo/index.js';
import { createLanBridge } from './lan-bridge.js';
import { CLIENT_IP_VERSION_HEADER, detectClientIpVersion } from './proxy-core.js';
import { LAN_PASSWORD_MIN_LENGTH, hashLanPassword, verifyLanPassword } from './lan-auth.js';
import { createLanDiscovery } from './lan-discovery.js';
import { createRemoteProxyPool } from './remote-proxy-pool.js';
import { destroyUpstreamAgents } from './upstream-proxy.js';
import { applyScreenLockRemoteConnections } from './screen-lock-remotes.js';
import { startWindowsSessionLockWatcher } from './windows-session-lock.js';
import { createMenuRunner, loadMenuSpec, normalizePlatformOs } from './menu-runner.js';
import { createBackgroundServiceManager, detectLocalServicePathByPort, isWindowsSystemBootService, setRuntimeServicePort, syncBootStartupEntry } from './background-services.js';
import {
  listMachineBindings,
  loadLocalBindings,
  loadMenuFavorites,
  normalizeMenuFavorites,
  saveLocalWindowGeometry,
  saveMachinePreferences,
  saveMachineSettingsBackup,
  saveMenuFavorites,
  updateMachinePlugins,
  switchActiveBinding,
  cloudDefinitionToLocalBinding,
  setLocalBindingService,
  writeLocalBindingState,
} from './local-bindings.js';
import { readCloudManifest, readCloudManifestLayerMap, removeCloudService, upsertCloudService } from './cloud-manifest.js';
import { readModelShortcuts, saveModelShortcuts } from './model-shortcuts.js';
import { readFamilyTiers, saveFamilyTiers } from './family-tiers.js';
import { createRemoteModelShortcuts } from './remote-model-shortcuts.js';
import { createRemoteGitWatch, isRemoteGitWatchTarget } from './remote-git-watch.js';
import { createRuntimeBridge } from './runtime-bridge.js';
import { createSessionHandoffService } from './session-handoff.js';
import { registerSessionHandoffTool } from './session-handoff-tool.js';
import { createInitialSessionFocusResolver } from './initial-session-focus.js';
import { createSessionPreloadCache } from './session-preload.js';
import { listRootSessionIds, readSessionEventsAfter, subscribeSessionEvents } from './session-reader.js';
import { logNet, readNetLog, recordClientEvent, recordRouteChange, resolveNetLogPath } from './net-log.js';
import { runLocalServicesDoctor } from './service-doctor.js';
import { installOversizedRequestRecovery } from './oversized-request-recovery.js';
import { createClientControlIpcServer } from './client-control/ipc-server.js';
import { capturePluginBundle, previewPluginRestore } from './plugin-sync-core.js';
import { getRepoRoot, hasSyncRepo, resolveOverlaySyncRepoInfo } from './sync-repo.js';
import { applySingleDshPluginState, runPluginsDoctor, syncDshPlugins } from './plugin-sync-jobs.js';
import {
  invokePrivateExtensionAction,
  listPrivateExtensionsForClient,
} from './private-extensions.js';
import {
  installExtNativeSessionBridge,
  syncExtSessionToNativeDsh,
} from './ext-native-session-bridge.js';
import { getConnectionRejection } from './http-auth.js';

export const name = 'dsh-au';
const HOST_APPLY_LOCK = '__dshAuHostApplyActive';

function hasSameStringSet(a, b) {
  const left = new Set(Array.isArray(a) ? a : []);
  const right = new Set(Array.isArray(b) ? b : []);
  if (left.size !== right.size) return false;
  for (const item of left) {
    if (!right.has(item)) return false;
  }
  return true;
}

function hasAddedStringItem(prevList, nextList) {
  const prevSet = new Set(Array.isArray(prevList) ? prevList : []);
  return (Array.isArray(nextList) ? nextList : []).some((item) => !prevSet.has(item));
}

export function hasSyncSelectionChanged(prev = {}, next = {}) {
  return !hasSameStringSet(prev?.selectedItems, next?.selectedItems)
    || !hasSameStringSet(prev?.selectedPreferences, next?.selectedPreferences)
    || !hasSameStringSet(prev?.selectedPlugins, next?.selectedPlugins)
    || !hasSameStringSet(prev?.syncPluginConfigs, next?.syncPluginConfigs);
}

/**
 * 依据本轮自动推送结果与防抖来源生成简短中文摘要，空摘要回退为「本机配置」。
 */
export function buildAutoPushToastSummary({ pushed = {}, reasons = [], selectedPreferences = null } = {}) {
  const reasonSet = new Set(Array.isArray(reasons) ? reasons.filter((item) => typeof item === 'string' && item) : []);
  const prefSet = Array.isArray(selectedPreferences)
    ? new Set(selectedPreferences.filter((item) => typeof item === 'string' && item))
    : null;
  const summary = [];
  const add = (label) => {
    if (label && !summary.includes(label)) summary.push(label);
  };

  if (reasonSet.has('modelShortcuts') && (!prefSet || prefSet.has('modelShortcuts'))) {
    add('快捷模型配置');
  }
  if (pushed?.machinePreferencesUpdated && !reasonSet.has('modelShortcuts')) {
    if (!prefSet || prefSet.has('modelShortcuts')) add('快捷模型配置');
    if (prefSet?.has('shortcuts')) add('快捷键配置');
  } else if (pushed?.machinePreferencesUpdated && prefSet?.has('shortcuts')) {
    add('快捷键配置');
  }
  if (pushed?.desktopUpdated || reasonSet.has('desktop-preferences')) {
    add('桌面设置');
  }
  if (
    (Array.isArray(pushed?.updatedPatchIds) && pushed.updatedPatchIds.length > 0)
    || pushed?.claudeLauncherUpdated
    || pushed?.codexCatalogUpdated
    || reasonSet.has('official')
  ) {
    add('官方配置');
  }
  if (Array.isArray(pushed?.updatedPlugins) && pushed.updatedPlugins.length > 0) {
    add('云插件配置');
  }
  if (pushed?.dshAuPrefsUpdated) {
    add('dsh-au 基础开关');
  }

  return summary.length > 0 ? summary : ['本机配置'];
}

/**
 * 判断本轮自动推送是否确实向仓库写入了实质内容（或刷新了云端摘要哈希），避免无变化空转乱弹 Toast。
 */
export function hasAutoPushRepoChanges({ pushed = {}, lastSyncedHash = '' } = {}) {
  const hasPatchWrite = Array.isArray(pushed?.updatedPatchIds) && pushed.updatedPatchIds.length > 0;
  const hasSingleFileWrite = Boolean(
    pushed?.desktopUpdated
    || pushed?.claudeLauncherUpdated
    || pushed?.codexCatalogUpdated,
  );
  const hashChanged = Boolean(pushed?.hash && pushed.hash !== lastSyncedHash);
  return hasPatchWrite || hasSingleFileWrite || hashChanged;
}

/**
 * 保存云同步勾选时防止旧云端版本反向覆盖本机新增勾选项：
 * - 若勾选后的项目全部与云端一致，立即刷新双端基线并清冲突；
 * - 若有新增勾选项且本机与云端不一致（排除首次打开 enabled 的引导场景），显式置 conflict: true 暂停自动覆盖。
 */
export function resolveSaveCloudSyncState({
  prev = {},
  next = {},
  hasSyncRepoReady = false,
  allInSync = true,
  currentHash = '',
  currentLocalHash = '',
} = {}) {
  const selectionChanged = hasSyncSelectionChanged(prev, next);
  const selectionAdded = hasAddedStringItem(prev?.selectedItems, next?.selectedItems)
    || hasAddedStringItem(prev?.selectedPreferences, next?.selectedPreferences)
    || hasAddedStringItem(prev?.selectedPlugins, next?.selectedPlugins)
    || hasAddedStringItem(prev?.syncPluginConfigs, next?.syncPluginConfigs);

  if (!selectionChanged || !next?.enabled || !hasSyncRepoReady) {
    return next;
  }

  if (allInSync) {
    return {
      ...next,
      lastSyncedHash: currentHash || next.lastSyncedHash || '',
      lastLocalHash: currentLocalHash || next.lastLocalHash || '',
      conflict: false,
      conflictReason: '',
    };
  }

  const isFirstEnableOnly = !prev?.enabled && Boolean(next?.enabled) && !prev?.lastSyncedHash && !selectionAdded;
  if (selectionAdded && !isFirstEnableOnly) {
    return {
      ...next,
      conflict: true,
      conflictReason: '新勾选的同步项与云端内容不一致，已暂停自动覆盖，请手动选择「用本机」或「用云端」',
    };
  }

  return next;
}

/**
 * 把这台机器上一个插件的 patch 配置块存进仓库（sync/plugins/<slug>/）。
 * 找不到配置块不算失败：没有 config 的插件照样只同步「安装 + 启用」。
 */
function writeLocalPluginBundle(packageName) {
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
  const captured = capturePluginBundle({
    packageName: typeof packageName === 'string' ? packageName : '',
    dshHome,
    syncedFrom: hostname(),
  });
  if (!captured.ok) throw new Error(captured.error);
  return {
    slug: captured.slug,
    dir: captured.dir,
    files: captured.files,
    hasConfig: captured.hasConfig,
    patchId: captured.patchId,
  };
}

/** 读取 JSON 请求体 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      if (raw.length < 256 * 1024) raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

/**
 * 解析请求的客户端 IP 版本：
 * 优先读取经内部代理/网桥清洗并注入的安全头 CLIENT_IP_VERSION_HEADER（仅接受严格的 '4' 或 '6'），
 * 否则直接从当前请求头（如反向代理直连场景下的 XFF/X-Real-IP）及 socket remoteAddress 回退探测。
 */
function resolveRequestIpVersion(req) {
  const versionHeader = req?.headers?.[CLIENT_IP_VERSION_HEADER];
  if (versionHeader === '4' || versionHeader === '6') {
    return versionHeader;
  }
  return detectClientIpVersion(req?.headers, req?.socket?.remoteAddress);
}

/** 读取顶部设备栏提交的同源跳转表单；路线 ID 白名单始终在服务端验证。 */
function readFormBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { if (raw.length < 16 * 1024) raw += chunk; });
    req.on('end', () => {
      try { resolve(Object.fromEntries(new URLSearchParams(raw))); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

/** 服务端将本机保存的 Basic Auth 凭据只写进一次性导航响应，不让密码进入客户端 API 数据。 */
function buildAuthenticatedRemoteUrl(remote) {
  const target = new URL(remote.url);
  if (remote.username || remote.password) {
    target.username = remote.username || '';
    target.password = remote.password || '';
  }
  return target.href;
}

/** 把锁屏变化交给当前这份宿主。热重载后仍指向活着的连接池。 */
function publishScreenLock(locked) {
  const next = locked === true;
  if (globalThis.__dshAuScreenLockSeen === true && globalThis.__dshAuSystemLocked === next) return;
  globalThis.__dshAuScreenLockSeen = true;
  globalThis.__dshAuSystemLocked = next;
  console.info(next ? '[dsh-au] screen locked' : '[dsh-au] screen unlocked');
  try {
    globalThis.__dshAuNotifyScreenLock?.(next);
  } catch (err) {
    console.warn('[dsh-au] screen lock handler failed:', err?.message || err);
  }
}

/**
 * 插件是 ESM，直接 require 会抛错；宿主又是 Node 模式的 Electron，通常没有 powerMonitor。
 * 两种都失败时，改读 Windows 会话锁。测试进程不启动常驻监视器。
 */
function installScreenLockMonitor() {
  if (globalThis.__dshAuScreenLockWatcher) return;
  try {
    const { powerMonitor } = createRequire(import.meta.url)('electron');
    if (powerMonitor && typeof powerMonitor.on === 'function') {
      powerMonitor.on('lock-screen', () => publishScreenLock(true));
      powerMonitor.on('unlock-screen', () => publishScreenLock(false));
      globalThis.__dshAuScreenLockWatcher = { stop() {} };
      console.info('[dsh-au] powerMonitor screen-lock listener registered');
      return;
    }
  } catch (err) {
    if (process.env.DSH_AU_DEBUG) {
      console.debug('[dsh-au] powerMonitor unavailable:', err?.message || err);
    }
  }
  if (process.platform !== 'win32' || process.env.NODE_TEST_CONTEXT) return;
  console.info('[dsh-au] screen lock watcher started (windows session events)');
  globalThis.__dshAuScreenLockWatcher = startWindowsSessionLockWatcher({
    onLockChange: publishScreenLock,
    onError(err) {
      console.warn('[dsh-au] screen lock watcher failed:', err?.message || err);
    },
  });
}
installScreenLockMonitor();

export function apply(ctx) {
  // 市场热挂载与 profile bundle 同时存在时，只让第一个宿主实例注册路由和后台轮询。
  if (globalThis[HOST_APPLY_LOCK]) {
    console.warn('[dsh-au] skipped duplicate host loader');
    return;
  }
  globalThis[HOST_APPLY_LOCK] = true;
  let cfg = loadConfig();
  // 全局 guard 随 tools 注入生命周期注册一次，并始终读取同一个实时配置入口。
  const goalCreationPolicy = installGoalCreationPolicy(ctx, () => cfg);
  installPlainReportPolicy(ctx, () => cfg);
  let observedLocalPort = 0;
  let activeWebServer = null;

  /**
   * 将宿主权限预设中的 defaultPreset 与 fullAccessByDefault 开关状态同步。
   * 开启时设为 danger-full-access，关闭时恢复为 workspace-write。
   */
  async function syncHostDefaultPreset(enabled, { silentNotReady = false } = {}) {
    const targetPreset = enabled ? 'danger-full-access' : 'workspace-write';
    try {
      const settings = ctx.get?.('settings') || ctx.settings;
      if (settings && typeof settings.mutate === 'function') {
        await settings.mutate('permission', [
          { op: 'set', path: ['defaultPreset'], value: targetPreset },
        ]);
        return true;
      }
      if (settings && typeof settings.update === 'function') {
        await settings.update('permission', { defaultPreset: targetPreset });
        return true;
      }
      return false;
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (silentNotReady && /No configurable plugin entry/i.test(msg)) {
        return false;
      }
      console.warn('[dsh-au] failed to sync host defaultPreset:', msg);
      return false;
    }
  }

  // 监听宿主新会话创建事件：若开启 fullAccessByDefault，确保新会话应用 danger-full-access
  ctx.on?.('session/created', (session) => {
    if (!cfg.features?.fullAccessByDefault) return;
    // DSH 在 session/created 同步回调结束前禁止向会话追加事件；延后到当前微任务完成再应用预设。
    queueMicrotask(() => {
      if (!cfg.features?.fullAccessByDefault) return;
      try {
        const presets = ctx.get?.('permissionPresets') || ctx.permissionPresets;
        if (presets && typeof presets.apply === 'function') {
          presets.apply(session, 'danger-full-access');
        }
      } catch (err) {
        console.warn('[dsh-au] failed to apply danger-full-access on session/created:', err?.message || err);
      }
    });
  });

  if (cfg.features?.fullAccessByDefault) {
    const runInitialPresetSync = () => {
      let retryTimer = null;
      let disposed = false;
      void (async () => {
        if (disposed || !cfg.features?.fullAccessByDefault) return;
        const ok = await syncHostDefaultPreset(true, { silentNotReady: true });
        if (ok || disposed || !cfg.features?.fullAccessByDefault) return;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!disposed && cfg.features?.fullAccessByDefault) {
            void syncHostDefaultPreset(true);
          }
        }, 1500);
        retryTimer.unref?.();
      })();
      return () => {
        disposed = true;
        if (retryTimer) clearTimeout(retryTimer);
      };
    };
    if (typeof ctx.inject === 'function') {
      ctx.inject(['settings', 'permissionPresets'], (readyCtx) => {
        readyCtx.effect(runInitialPresetSync, 'dsh-au: initial defaultPreset sync');
      });
    } else {
      void syncHostDefaultPreset(true);
    }
  }

  // 只接管 Responses 网关 32 MiB 的 413：从当前 Agent preset 取隔离压缩服务，成功替换历史后原地重试一次。
  ctx.effect(() => installOversizedRequestRecovery(ctx), 'dsh-au: oversized Responses request recovery');
  // 接管 503/断连原地等待与自动压缩重试，以及 max-tokens/interrupted 截断续写。
  ctx.effect(() => installAutoContinueRecovery(ctx, () => cfg), 'dsh-au: auto-continue recovery');
  // 注册外部扩展原生对话转接层 LlmAdapter，使 DSH 原生输入框可直接与外部会话通信。
  ctx.effect(() => installExtNativeSessionBridge(ctx), 'dsh-au: external session native bridge');

  // 通过标准 Cordis inject 捕获宿主 llm / modelController / sessionController 服务引用（避免裸读 Proxy 触发 without inject）。
  let injectedHostLlm = null;
  let injectedModelController = null;
  let injectedSessionController = null;
  try {
    ctx.inject(['llm'], (llmCtx) => {
      injectedHostLlm = llmCtx?.llm || llmCtx?.get?.('llm') || null;
      llmCtx.effect?.(() => () => { injectedHostLlm = null; }, 'dsh-au: host llm ref');
    });
  } catch {}
  try {
    ctx.inject(['modelController'], (mcCtx) => {
      injectedModelController = mcCtx?.modelController || mcCtx?.get?.('modelController') || null;
      mcCtx.effect?.(() => () => { injectedModelController = null; }, 'dsh-au: host modelController ref');
    });
  } catch {}
  try {
    ctx.inject(['sessionController'], (scCtx) => {
      injectedSessionController = scCtx?.sessionController || scCtx?.get?.('sessionController') || null;
      scCtx.effect?.(() => () => { injectedSessionController = null; }, 'dsh-au: host sessionController ref');
    });
  } catch {}

  // Agent 控制面只监听本机 named pipe / Unix socket；不注册 HTTP 路由，避免 LAN/远端页面代发消息。
  ctx.inject(['sessionController'], (hostCtx) => {
    const clientControl = createClientControlIpcServer({ ctx });
    void clientControl.start().then((paths) => {
      console.info(`[dsh-au] client-control IPC ready: ${paths.endpoint}`);
    }).catch((error) => {
      console.warn('[dsh-au] client-control IPC unavailable:', error?.message || error);
    });
    hostCtx.effect(() => () => { void clientControl.close(); }, 'dsh-au: client-control IPC');
  });

  let suppressCloudWatchUntil = 0;
  const setStartupCloudSyncNotice = (notice) => {
    globalThis.__dshAuStartupCloudSyncNotice = notice
      ? {
          id: notice.id || `${notice.status || 'info'}:${Date.now()}`,
          updatedAt: new Date().toISOString(),
          ...notice,
        }
      : null;
  };
  const setCloudSyncToast = (toast) => {
    globalThis.__dshAuCloudSyncToast = toast
      ? {
          id: toast.id || `${toast.status || 'ok'}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
          ...toast,
        }
      : null;
  };
  let scheduleRealtimeOfficialPush = () => {};

  // 启动时：只要连上私人仓库，先为未勾选云共享的官方项与插件配置做本机缺省恢复（绝不覆盖本机已有配置）。
  if (hasSyncRepo() && process.env.DSH_AU_DISABLE_AUTO_START !== '1') {
    try {
      const startupSyncCfg = normalizeCloudSyncConfig(cfg.cloudSync);
      restoreUncheckedSettingsFromMachine({
        repoRoot: getRepoRoot(),
        profile: startupSyncCfg.profile,
        selectedItems: startupSyncCfg.selectedItems,
        selectedPlugins: startupSyncCfg.selectedPlugins,
        syncPluginConfigs: startupSyncCfg.syncPluginConfigs,
        cloudSyncEnabled: Boolean(startupSyncCfg.enabled),
      });
    } catch (err) {
      console.warn('[dsh-au] startup machine backup restore failed:', err?.message || err);
    }
  }

  // 启动时先把「仅版本更新」的勾选插件写上云，再按双基线判定（后台异步执行，绝不阻塞 DSH 主进程启动）。
  if (cfg.cloudSync?.enabled && process.env.DSH_AU_DISABLE_AUTO_START !== '1') {
    void (async () => {
    let startupPullFailed = false;
    let startupHasConflict = false;
    try {
      const hashBefore = computeOfficialSettingsHash(getRepoRoot(), cfg.cloudSync.profile, {
        selectedPreferences: cfg.cloudSync.selectedPreferences,
      });
      let pushedVersions = { updated: [] };
      try {
        pushedVersions = pushNewerInstalledPluginVersions({
          repoRoot: getRepoRoot(),
          selectedPlugins: cfg.cloudSync.selectedPlugins,
        });
      } catch (err) {
        console.warn('[dsh-au] plugin version auto sync failed:', err?.message || err);
      }
      const currentHash = computeOfficialSettingsHash(getRepoRoot(), cfg.cloudSync.profile, {
        selectedPreferences: cfg.cloudSync.selectedPreferences,
      });
      // 这次哈希变化只来自刚推上去的版本号。本机已经装着这些版本，不能再按云端把它们装一遍。
      const onlyVersionPush = pushedVersions.updated?.length > 0
        && hashBefore
        && hashBefore === cfg.cloudSync.lastSyncedHash
        && currentHash
        && currentHash !== hashBefore;
      if (onlyVersionPush) {
        cfg.cloudSync = normalizeCloudSyncConfig({
          ...cfg.cloudSync,
          lastSyncedHash: currentHash,
          lastSyncedAt: new Date().toISOString(),
        });
        saveConfig(cfg);
      }

      const localHash = computeLocalOfficialSettingsHash({
        repoRoot: getRepoRoot(),
        selectedItems: cfg.cloudSync.selectedItems,
        selectedPreferences: cfg.cloudSync.selectedPreferences,
        selectedPlugins: cfg.cloudSync.selectedPlugins,
        syncPluginConfigs: cfg.cloudSync.syncPluginConfigs,
      });
      const decision = decideStartupOfficialSyncAction({
        cloudHash: currentHash,
        lastSyncedHash: cfg.cloudSync.lastSyncedHash,
        localHash,
        lastLocalHash: cfg.cloudSync.lastLocalHash,
      });

      if (decision.action === 'init_local_baseline') {
        cfg.cloudSync = normalizeCloudSyncConfig({
          ...cfg.cloudSync,
          lastLocalHash: localHash,
          conflict: false,
          conflictReason: '',
        });
        saveConfig(cfg);
      } else if (decision.action === 'pull') {
        suppressCloudWatchUntil = Date.now() + 3000;
        const synced = await runRestoreScriptForCloudSyncAsync({
          repoRoot: getRepoRoot(),
          profile: cfg.cloudSync.profile,
          selectedItems: cfg.cloudSync.selectedItems,
          selectedPlugins: cfg.cloudSync.selectedPlugins,
          syncPluginConfigs: cfg.cloudSync.syncPluginConfigs,
          preferences: cfg.cloudSync.selectedPreferences,
          autoSync: true,
        });
        suppressCloudWatchUntil = Date.now() + 2000;
        if (synced.ok && !synced.skipped) {
          cfg = loadConfig();
          const afterLocalHash = computeLocalOfficialSettingsHash({
            repoRoot: getRepoRoot(),
            selectedItems: cfg.cloudSync.selectedItems,
            selectedPreferences: cfg.cloudSync.selectedPreferences,
            selectedPlugins: cfg.cloudSync.selectedPlugins,
            syncPluginConfigs: cfg.cloudSync.syncPluginConfigs,
          });
          cfg.cloudSync = normalizeCloudSyncConfig({
            ...cfg.cloudSync,
            lastSyncedHash: synced.hash,
            lastLocalHash: afterLocalHash,
            lastSyncedAt: synced.syncedAt || new Date().toISOString(),
            conflict: false,
            conflictReason: '',
          });
          saveConfig(cfg);
          globalThis.__dshAuCloudSyncRestartRequired = Boolean(synced.restartRequired);
          setStartupCloudSyncNotice(null);
        } else if (!synced.ok) {
          startupPullFailed = true;
          const errMsg = synced.error || '执行自动云同步脚本失败';
          console.warn('[dsh-au] startup cloud sync pull failed:', errMsg);
          setStartupCloudSyncNotice({
            status: 'pull_failed',
            title: '启动自动云同步失败',
            message: errMsg,
          });
        }
      } else if (decision.action === 'push') {
        const pushed = pushLocalOfficialSettingsToRepo({
          repoRoot: getRepoRoot(),
          profile: cfg.cloudSync.profile,
          selectedItems: cfg.cloudSync.selectedItems,
          selectedPlugins: cfg.cloudSync.selectedPlugins,
          syncPluginConfigs: cfg.cloudSync.syncPluginConfigs,
          selectedPreferences: cfg.cloudSync.selectedPreferences,
          syncDshAuPreferences: true,
          removeUninstalledPlugins: false,
        });
        cfg = loadConfig();
        cfg.cloudSync = normalizeCloudSyncConfig({
          ...cfg.cloudSync,
          lastSyncedHash: pushed.hash,
          lastLocalHash: localHash,
          lastSyncedAt: new Date().toISOString(),
          conflict: false,
          conflictReason: '',
        });
        saveConfig(cfg);
        setStartupCloudSyncNotice(null);
      } else if (decision.action === 'conflict') {
        // 双基线哈希同时变化时，再核对所选项实际内容；若已全部与云一致，直接刷新双基线避免假冲突。
        const allInSync = areSelectedSyncItemsInSync({
          repoRoot: getRepoRoot(),
          profile: cfg.cloudSync.profile,
          selectedItems: cfg.cloudSync.selectedItems,
          selectedPreferences: cfg.cloudSync.selectedPreferences,
          selectedPlugins: cfg.cloudSync.selectedPlugins,
        });
        if (allInSync) {
          cfg.cloudSync = normalizeCloudSyncConfig({
            ...cfg.cloudSync,
            lastSyncedHash: currentHash,
            lastLocalHash: localHash,
            conflict: false,
            conflictReason: '',
          });
          saveConfig(cfg);
          setStartupCloudSyncNotice(null);
        } else {
          startupHasConflict = true;
          cfg.cloudSync = normalizeCloudSyncConfig({
            ...cfg.cloudSync,
            conflict: true,
            conflictReason: decision.reason,
          });
          saveConfig(cfg);
          console.warn('[dsh-au] startup cloud sync paused due to conflict:', decision.reason);
          setStartupCloudSyncNotice({
            status: 'conflict',
            title: '启动自动云同步已暂停（双端有未同步改动）',
            message: decision.reason,
          });
        }
      } else if (cfg.cloudSync.conflict) {
        cfg.cloudSync = normalizeCloudSyncConfig({
          ...cfg.cloudSync,
          conflict: false,
          conflictReason: '',
        });
        saveConfig(cfg);
        setStartupCloudSyncNotice(null);
      }
    } catch (err) {
      startupPullFailed = true;
      const errMsg = err?.message || String(err);
      console.warn('[dsh-au] startup cloud sync check failed:', errMsg);
      setStartupCloudSyncNotice({
        status: 'pull_failed',
        title: '启动自动云同步检查异常',
        message: errMsg,
      });
    }

    // 启动同步未发生冲突或失败时，检查是否有勾选的云插件（含托管插件如 ACP）版本落后于云端，
    // 若落后则在后台 Worker 线程异步追齐云端版本，不阻塞 DSH 启动与官方设置同步。
    if (!startupPullFailed && !startupHasConflict) {
      try {
        const dshHomeDir = process.env.DSH_HOME || join(homedir(), '.dsh');
        const repoRoot = getRepoRoot();
        const outdated = findOutdatedCloudPlugins({
          repoRoot,
          dshHome: dshHomeDir,
          selectedPlugins: cfg.cloudSync.selectedPlugins,
          profile: cfg.cloudSync.profile,
        });
        if (outdated.length > 0) {
          const pluginSummary = outdated
            .map((item) => `${item.name} (${item.localVersion || '未安装'} → ${item.cloudVersion || '云端版'})`)
            .join('、');
          setStartupCloudSyncNotice({
            status: 'upgrading',
            title: '正在后台更新云端插件',
            message: `检测到以下插件版本落后于云端，正在后台自动更新：${pluginSummary}`,
            plugins: outdated.map((item) => ({
              id: item.id,
              name: item.name,
              package: item.package,
              localVersion: item.localVersion,
              cloudVersion: item.cloudVersion,
            })),
          });
          setImmediate(() => {
            const upgradeTargets = outdated.map((item) => ({
              ...item.plugin,
              // profile-managed 插件（如 ACP 适配器）平时由方案还原托管，
              // 后台单独追齐版本时需放开 activation，让 syncDshPlugins 真实执行安装。
              activation: '',
            }));
            void syncDshPlugins({
              dshHome: dshHomeDir,
              profile: 'desktop',
              dshProfile: cfg.cloudSync.profile,
              plugins: upgradeTargets,
              selectedIds: outdated.map((item) => item.id),
              applyConfiguration: false,
              bundleRepoRoot: repoRoot,
            }).then((upgradeRes) => {
              if (upgradeRes?.ok && !upgradeRes?.partialFailure) {
                globalThis.__dshAuCloudSyncRestartRequired = true;
                setStartupCloudSyncNotice({
                  status: 'upgraded_restart_required',
                  title: '云端插件已自动更新，请重启 DSH 生效',
                  message: `以下插件已自动更新到云端版本：${pluginSummary}`,
                  plugins: outdated.map((item) => ({
                    id: item.id,
                    name: item.name,
                    package: item.package,
                    localVersion: item.localVersion,
                    cloudVersion: item.cloudVersion,
                  })),
                });
              } else {
                const errDetail = upgradeRes?.error
                  || (upgradeRes?.errors || []).map((e) => e?.error || e?.message).filter(Boolean).join('；')
                  || '未知错误';
                console.warn('[dsh-au] startup background plugin upgrade failed:', errDetail);
                setStartupCloudSyncNotice({
                  status: 'upgrade_failed',
                  title: '云端插件后台自动更新失败',
                  message: `${pluginSummary} 更新失败：${errDetail}`,
                  recoveryRequired: Boolean(upgradeRes?.recoveryRequired),
                  plugins: outdated.map((item) => ({
                    id: item.id,
                    name: item.name,
                    package: item.package,
                    localVersion: item.localVersion,
                    cloudVersion: item.cloudVersion,
                  })),
                });
              }
            }).catch((err) => {
              const errDetail = err?.message || String(err);
              console.warn('[dsh-au] startup background plugin upgrade error:', errDetail);
              setStartupCloudSyncNotice({
                status: 'upgrade_failed',
                title: '云端插件后台自动更新异常',
                message: `${pluginSummary} 更新异常：${errDetail}`,
              });
            });
          });
        }
      } catch (err) {
        console.warn('[dsh-au] failed to check outdated cloud plugins:', err?.message || err);
      }
    }
    })();
  }

  // 启动同步完成后：只要连上私人仓库，将未勾选云共享的官方 8 项与云插件私有配置做一次脱敏单机备份。
  if (hasSyncRepo() && process.env.DSH_AU_DISABLE_AUTO_START !== '1') {
    try {
      const latestSyncCfg = normalizeCloudSyncConfig(cfg.cloudSync);
      backupUncheckedSettingsToMachine({
        repoRoot: getRepoRoot(),
        profile: latestSyncCfg.profile,
        selectedItems: latestSyncCfg.selectedItems,
        selectedPlugins: latestSyncCfg.selectedPlugins,
        syncPluginConfigs: latestSyncCfg.syncPluginConfigs,
        cloudSyncEnabled: Boolean(latestSyncCfg.enabled),
      });
    } catch (err) {
      console.warn('[dsh-au] startup machine backup failed:', err?.message || err);
    }
  }

  // 运行中监听本机官方设置变化，防抖 2.5 秒后自动推送到本地私人仓库目录（还原期锁定避免回环）。
  if (process.env.DSH_AU_DISABLE_AUTO_START !== '1') {
    const dshHomeDir = process.env.DSH_HOME || join(homedir(), '.dsh');
    const profileDir = join(dshHomeDir, 'profiles', 'desktop');
    const watchers = [];
    const pendingPushReasons = new Set();
    let debounceTimer = null;

    const flushRealtimeOfficialPush = () => {
      debounceTimer = null;
      const reasons = Array.from(pendingPushReasons);
      pendingPushReasons.clear();
      if (Date.now() < suppressCloudWatchUntil) return;
      try {
        const latestCfg = loadConfig();
        const syncCfg = normalizeCloudSyncConfig(latestCfg.cloudSync);
        // 无论是否开启云端共享总开关，只要连上私人仓库，未勾选云共享的官方项与插件配置均自动脱敏单机备份。
        if (hasSyncRepo()) {
          try {
            backupUncheckedSettingsToMachine({
              repoRoot: getRepoRoot(),
              dshHome: dshHomeDir,
              profile: syncCfg.profile,
              selectedItems: syncCfg.selectedItems,
              selectedPlugins: syncCfg.selectedPlugins,
              syncPluginConfigs: syncCfg.syncPluginConfigs,
              cloudSyncEnabled: Boolean(syncCfg.enabled),
            });
          } catch (backupErr) {
            console.warn('[dsh-au] realtime machine backup failed:', backupErr?.message || backupErr);
          }
        }
        // 只要开启云同步且存在私有仓库，8 项固定共享开关与已勾选官方项/云插件/偏好均可触发自动推送。
        if (!syncCfg.enabled || !hasSyncRepo()) return;
        const localHash = computeLocalOfficialSettingsHash({
          repoRoot: getRepoRoot(),
          dshHome: dshHomeDir,
          selectedItems: syncCfg.selectedItems,
          selectedPreferences: syncCfg.selectedPreferences,
          selectedPlugins: syncCfg.selectedPlugins,
          syncPluginConfigs: syncCfg.syncPluginConfigs,
        });
        if (!localHash || localHash === syncCfg.lastLocalHash) return;

        const cloudHash = computeOfficialSettingsHash(getRepoRoot(), syncCfg.profile, {
          selectedPreferences: syncCfg.selectedPreferences,
        });
        // 无论云端基线是否变化，推送前都先做一次语义等价比对：
        // 避免外部恢复脚本写入本机（注释/数组空格/JSON 键序差异）触发无实质变化的反向写回。
        const allInSync = areSelectedSyncItemsInSync({
          repoRoot: getRepoRoot(),
          dshHome: dshHomeDir,
          profile: syncCfg.profile,
          selectedItems: syncCfg.selectedItems,
          selectedPreferences: syncCfg.selectedPreferences,
          selectedPlugins: syncCfg.selectedPlugins,
        });
        if (allInSync) {
          latestCfg.cloudSync = normalizeCloudSyncConfig({
            ...syncCfg,
            lastSyncedHash: cloudHash || syncCfg.lastSyncedHash,
            lastLocalHash: localHash,
            conflict: false,
            conflictReason: '',
          });
          saveConfig(latestCfg);
          return;
        }
        if (syncCfg.lastSyncedHash && cloudHash && cloudHash !== syncCfg.lastSyncedHash) {
          latestCfg.cloudSync = normalizeCloudSyncConfig({
            ...syncCfg,
            conflict: true,
            conflictReason: '检测到本机与云端均有未同步改动，已暂停自动推送，请手动选择「推送到云」或「立即从云同步」',
          });
          saveConfig(latestCfg);
          setCloudSyncToast({
            status: 'warn',
            title: '自动同步已暂停',
            message: '检测到本机与云端均有改动，本次本地修改未自动推送到云，请打开云端同步设置手动处理',
          });
          return;
        }

        const pushed = pushLocalOfficialSettingsToRepo({
          repoRoot: getRepoRoot(),
          dshHome: dshHomeDir,
          profile: syncCfg.profile,
          selectedItems: syncCfg.selectedItems,
          selectedPlugins: syncCfg.selectedPlugins,
          syncPluginConfigs: syncCfg.syncPluginConfigs,
          selectedPreferences: syncCfg.selectedPreferences,
          syncDshAuPreferences: true,
          removeUninstalledPlugins: false,
        });
        latestCfg.cloudSync = normalizeCloudSyncConfig({
          ...syncCfg,
          lastSyncedHash: pushed.hash,
          lastLocalHash: localHash,
          lastSyncedAt: new Date().toISOString(),
          conflict: false,
          conflictReason: '',
        });
        saveConfig(latestCfg);
        if (hasAutoPushRepoChanges({ pushed, lastSyncedHash: syncCfg.lastSyncedHash })) {
          const summaryList = buildAutoPushToastSummary({
            pushed,
            reasons,
            selectedPreferences: syncCfg.selectedPreferences,
          });
          setCloudSyncToast({
            status: 'ok',
            title: '已自动同步到云端',
            message: `已自动推送：${summaryList.join('、')}`,
          });
        }
      } catch (err) {
        console.warn('[dsh-au] realtime official settings push failed:', err?.message || err);
      }
    };

    scheduleRealtimeOfficialPush = (reason = '') => {
      if (Date.now() < suppressCloudWatchUntil) return;
      if (reason) pendingPushReasons.add(reason);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(flushRealtimeOfficialPush, 2500);
      debounceTimer.unref?.();
    };

    try {
      if (existsSync(profileDir)) {
        watchers.push(watch(profileDir, (_eventType, filename) => {
          const name = filename ? String(filename) : '';
          if (!name || name === 'cordis.patch.yml' || name === 'package.json') {
            scheduleRealtimeOfficialPush(name === 'cordis.patch.yml' || name === 'package.json' ? 'official' : '');
          }
        }));
      }
    } catch {}

    try {
      if (existsSync(dshHomeDir)) {
        // 监听 desktop-preferences.json 与 model-shortcuts.json；不监听 dsh-au.config.json 避免写回基线造成死循环。
        watchers.push(watch(dshHomeDir, (_eventType, filename) => {
          const name = filename ? String(filename) : '';
          if (!name || name === 'desktop-preferences.json' || name === 'model-shortcuts.json') {
            const reason = name === 'model-shortcuts.json'
              ? 'modelShortcuts'
              : (name === 'desktop-preferences.json' ? 'desktop-preferences' : '');
            scheduleRealtimeOfficialPush(reason);
          }
        }));
      }
    } catch {}

    ctx.effect(() => () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      pendingPushReasons.clear();
      for (const watcher of watchers) {
        try { watcher.close(); } catch {}
      }
    }, 'dsh-au: official settings realtime push watcher');
  }

  /**
   * 只按云清单与本机配置算出四张名单，不探测任何端口。
   * 开关保存后立刻回传这份数据，前端据此更新显示，不必等一轮健康检测。
   */
  function localStateLists(host) {
    const profile = getMachineServiceProfile(cfg, host);
    return {
      enabled: profile.enabled,
      autoStartOnBoot: profile.autoStartOnBoot,
      autoStartOnDsh: profile.autoStartOnDsh,
      cloud: getSharedCloudServiceIds(),
    };
  }

  /**
   * 常用收藏只认当前机器备份。没有私人仓库，或备份里没写收藏时，就是空的。
   * 不再回落到本机旧名单，避免清空私人路径后还看到以前的收藏。
   */
  function resolveMenuFavorites(host = hostname()) {
    const local = loadMenuFavorites(host);
    return Array.isArray(local.favorites) ? local.favorites : [];
  }

  /** 仓库内路径展示成相对路径，仓库外原样保留，避免把绝对路径回传给面板。 */
  function displayPath(filePath) {
    const rel = relative(getRepoRoot(), filePath);
    return rel && !rel.startsWith('..') ? rel.split(sep).join('/') : filePath;
  }

  /**
   * 本机绑定视图：当前用的是哪一份云备份、一共几份、每份属于哪台机器。
   * 只读目录，不探测端口，也不改任何文件。
   */
  function localBindingSnapshot(host = hostname()) {
    const bindings = loadLocalBindings(host);
    const listed = listMachineBindings(host);
    // 备份里存的是云清单的插件 id；面板给人看，转成包名更好认。
    const pluginLabels = new Map(getSharedDshPlugins().map((plugin) => [plugin.id, plugin.package || plugin.name || plugin.id]));
    const labelOf = (id) => pluginLabels.get(id) || id;
    return {
      machineId: listed.activeId || bindings.machineId,
      serviceIds: Object.keys(bindings.services || {}),
      displayName: bindings.displayName || '',
      file: displayPath(bindings.filePath),
      exists: Boolean(bindings.exists),
      plugins: bindings.plugins || [],
      pluginBundleOrder: bindings.pluginBundleOrder || [],
      currentHostId: listed.currentHostId,
      machinesDir: displayPath(listed.dir),
      machines: listed.items.map((item) => ({
        machineId: item.machineId,
        displayName: item.displayName,
        hostname: item.hostname,
        platform: item.platform,
        updatedAt: item.updatedAt,
        serviceCount: item.serviceCount,
        favoriteCount: item.favoriteCount,
        plugins: item.plugins.map(labelOf),
        pluginIds: item.plugins,
        pluginBundleOrder: item.pluginBundleOrder || [],
        pluginCount: item.pluginCount,
        broken: item.broken,
        active: item.active,
        currentHost: item.currentHost,
        file: displayPath(item.filePath),
      })),
    };
  }

  /** 刷新 state.json 里的 cloud 标记；其余开关本就读自 state.json（JSON 是唯一来源）。 */
  function mirrorLocalBindingState(targetHost) {
    try {
      const profile = getMachineServiceProfile(cfg, targetHost);
      const cloudIds = getSharedCloudServiceIds();
      writeLocalBindingState(targetHost, (serviceId) => ({
        enabled: profile.enabled.includes(serviceId),
        autoStartOnBoot: profile.autoStartOnBoot.includes(serviceId),
        autoStartOnDsh: profile.autoStartOnDsh.includes(serviceId),
        cloud: cloudIds.includes(serviceId),
      }));
    } catch {
      // 刷新失败不影响主流程。
    }
  }

  const statusTracker = createStatusTracker(() => ctx.get?.('agents'), {
    ackStore: createAckStore(),
    getArchivedSessionIds: () => ctx.get?.('workspaceRegistry')?.archivedSessionIds || [],
    listSessionIds: () => listRootSessionIds(ctx),
    readEventsAfter: (sessionId, afterSeq) => readSessionEventsAfter(ctx, sessionId, afterSeq),
    subscribe: (handler, hooks) => subscribeSessionEvents(ctx, handler, hooks),
  });
  let notifySseStateChanged = () => {};
  const remotePool = createRemoteProxyPool({
    getAllowedOrigins: getLocalDshAllowedOrigins,
    onRemoteIdentity(remoteId, identity) {
      // 将已验证身份与本机远端配置一起保存，认证短暂失效时仍能识别同一物理设备。
      const remote = cfg.remotes.find((item) => item.id === remoteId);
      if (!remote) return;
      remote.knownIdentity = identity;
      saveConfig(cfg);
    },
    onProbeChange(info) {
      notifySseStateChanged('remote', info?.deviceId || '');
    },
  });
  const platformOs = normalizePlatformOs();
  const menuRunner = createMenuRunner(platformOs);
  const bgServices = createBackgroundServiceManager();
  let lanBridge = null;
  let discovery = null;
  const getEffectiveDevices = () => {
    const port = lanBridge?.getPort?.() || 0;
    const localLanUrl = cfg.lanShareEnabled && port > 0 ? buildLanShareUrl(getLocalHostInfo().ips, port) : '';
    return mergeRuntimeLanIntoDevices(getSharedDevices(), discovery?.listPeers?.() || [], {
      localDeviceId: cfg.localDeviceId,
      lanShareEnabled: cfg.lanShareEnabled,
      localLanUrl,
    });
  };
  const getEffectiveRemotes = (targetCfg = cfg) => mergeRuntimeLanIntoRemotes(
    targetCfg.remotes,
    getSharedDevices(),
    discovery?.listPeers?.() || [],
    targetCfg,
  );

  function isLocalProbeTarget(remote) {
    if (!remote) return true;
    if (cfg.localDeviceId && remote.deviceId === cfg.localDeviceId) return true;
    if (remote.transport === 'lan') {
      try {
        const host = new URL(remote.url).hostname;
        if (host && (getLocalHostInfo().ips || []).includes(host)) return true;
      } catch {}
    }
    return false;
  }
  const getProbeableRemotes = (targetCfg = cfg) => getEffectiveRemotes(targetCfg).filter((remote) => !isLocalProbeTarget(remote));

  // dsh-au-todo 等同进程插件只通过此桥访问会话、多机请求与蓝灯确认，禁止复制代理鉴权实现。
  const runtimeBridge = createRuntimeBridge({
    ctx,
    getConfig: () => cfg,
    remotePool,
    statusTracker,
    getLocalHostInfo,
    getEffectiveDevices,
    getEffectiveRemotes,
  });
  // Host-owned native observations are shared across preload callers and disposed with this lifecycle.
  const sessionPreloadCache = createSessionPreloadCache({ ctx, onDiagnostic: (diag) => logNet('session.preload-stage', diag) });
  const remoteModelShortcuts = createRemoteModelShortcuts({ runtimeBridge });
  const remoteGitWatch = createRemoteGitWatch({ runtimeBridge });
  const sendRemoteModelResult = (res, result) => {
    const status = result?.ok ? 200 : (result?.status === 400 ? 400 : result?.status === 501 ? 501 : 502);
    sendJson(res, status, result?.ok ? result : { ok: false, error: result?.error || '远程模型请求失败' });
  };
  // 跨设备新开对话并发送统一服务：供网页代码块按钮与 DSH 原生 Agent Tool 共用同一实现。
  const sessionHandoff = createSessionHandoffService({
    ctx,
    runtimeBridge,
    isFullAccessByDefault: () => Boolean(cfg.features?.fullAccessByDefault),
    readModelShortcuts,
    getModelController: () => injectedModelController,
    getSessionController: () => injectedSessionController,
  });
  const sendHandoffResult = (res, result) => {
    const status = result?.ok
      ? 200
      : (Number.isInteger(result?.status) && result.status >= 400 && result.status < 600 ? result.status : 400);
    sendJson(res, status, result || { ok: false, error: '跨设备交接请求失败' });
  };
  const disposeHandoffTool = registerSessionHandoffTool(ctx, sessionHandoff, {
    isEnabled: () => cfg.features?.sessionHandoff === true,
  });
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      try { disposeHandoffTool?.(); } catch {}
    }, 'dsh-au: session handoff tool');
  }
  globalThis.__dshAuBridge = runtimeBridge;

  // 开关打开时，锁屏关掉到远程 DSH 的代理；解锁或关掉开关后再探活重连。
  function syncScreenLockConnections(locked) {
    const result = applyScreenLockRemoteConnections({
      locked: locked === true,
      enabled: cfg.features?.disconnectRemotesOnLock === true,
      pool: remotePool,
      probe: () => { void remotePool.probeAll(getProbeableRemotes()); },
    });
    if (result === 'suspended') console.info('[dsh-au] screen lock closed remote DSH connections');
    else if (result === 'resumed') console.info('[dsh-au] screen unlock reopening remote DSH connections');
  }
  globalThis.__dshAuNotifyScreenLock = syncScreenLockConnections;

  function getLocalDshTarget() {
    const ws = activeWebServer || ctx.get?.('webServer');
    const wsPort = Number(ws?.port) || observedLocalPort;
    if (!wsPort) return { origin: null, authUrl: null };
    const origin = `http://127.0.0.1:${wsPort}`;
    const conn = ctx.get?.('connection');
    let authUrl = origin;
    try {
      if (typeof conn?.authenticatedUrl === 'function') {
        authUrl = conn.authenticatedUrl(origin);
      }
    } catch {}
    if (authUrl === origin && typeof ctx.emit === 'function') {
      try {
        const entries = [];
        if (ws) ctx.emit(ws, 'webserver/entry-url', origin, entries);
        if (entries.length === 0) ctx.emit('webserver/entry-url', origin, entries);
        for (const entry of entries) {
          if (!entry?.url) continue;
          const parsed = new URL(entry.url);
          if (parsed.origin === origin && parsed.searchParams.get('token')) {
            authUrl = parsed.href;
            break;
          }
        }
      } catch {}
    }
    return { origin, authUrl };
  }

  /** 当前真实端口、运行态局域网入口和已登记本机入口是跨源授权来源，不从请求头猜测可信设备。 */
  function getLocalDshAllowedOrigins() {
    const { origin } = getLocalDshTarget();
    const origins = origin ? [origin] : [];
    if (origin) {
      const port = new URL(origin).port;
      origins.push(`http://localhost:${port}`, `http://[::1]:${port}`);
    }
    const bridgePort = lanBridge?.getPort?.() || 0;
    if (cfg.lanShareEnabled && bridgePort > 0) {
      for (const ip of getLocalHostInfo().ips || []) {
        origins.push(`http://${ip}:${bridgePort}`);
      }
    }
    const localDevice = getSharedDevices().find((device) => device.id === cfg.localDeviceId);
    for (const route of localDevice?.routes || []) {
      try { origins.push(new URL(route.url).origin); } catch {}
    }
    return [...new Set(origins)];
  }

  lanBridge = createLanBridge({
    instanceId: cfg.instanceId,
    preferredPort: cfg.bridgePort,
    getLanShareEnabled: () => cfg.lanShareEnabled,
    getLanPasswordHash: () => cfg.lanPasswordHash,
    getLocalDshTarget,
    getAllowedOrigins: getLocalDshAllowedOrigins,
    getStatus: () => statusTracker.getSnapshot(),
    getDeviceId: () => cfg.localDeviceId,
  });

  const seenRuntimePeerUrls = new Map();
  discovery = createLanDiscovery({
    instanceId: cfg.instanceId,
    udpPort: cfg.udpPort,
    getBridgeState: () => ({ enabled: cfg.lanShareEnabled, port: lanBridge.getPort() }),
    getStatus: () => statusTracker.getSnapshot(),
    getDeviceId: () => cfg.localDeviceId,
      onPeer: (peer) => {
        if (!peer?.deviceId || !peer?.url || peer.deviceId === cfg.localDeviceId) return;
        const prevUrl = seenRuntimePeerUrls.get(peer.deviceId);
        if (prevUrl !== peer.url) {
          seenRuntimePeerUrls.set(peer.deviceId, peer.url);
          if (!remotePool.isConnectionsSuspended()) {
            void remotePool.probeAll(getProbeableRemotes());
          }
        }
      },
  });

  /** 安全读取本机宿主 workspaceRegistry 的权威置顶会话 ID 列表（最多 200 条）。 */
  function readLocalPinnedSessionIds() {
    try {
      const raw = ctx?.get?.('workspaceRegistry')?.pinnedSessionIds;
      if (!Array.isArray(raw)) return [];
      const seen = new Set();
      for (const item of raw) {
        if (typeof item !== 'string') continue;
        const id = item.trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        if (seen.size >= 200) break;
      }
      return [...seen];
    } catch {
      return [];
    }
  }

  /** 构造本机状态与身份摘要（纯内存读取，无磁盘扫描；供全量快照与远端轻量探活复用）。 */
  function buildSelfSnapshot() {
    const { origin: localUrl } = getLocalDshTarget();
    const { hostname, ips } = getLocalHostInfo();
    const statusSnapshot = statusTracker.getSnapshot();
    const { status, runningCount } = statusSnapshot;
    return {
      instanceId: cfg.instanceId,
      // 本机只认用户显式保存的设备归属，不用 hostname / IP 猜测。
      deviceId: cfg.localDeviceId,
      hostname,
      ips,
      localUrl,
      platformOs,
      lanShareEnabled: cfg.lanShareEnabled,
      // 只告诉前端是否已设置密码，哈希本身不出本机后端。
      lanPasswordSet: Boolean(cfg.lanPasswordHash),
      features: cfg.features,
      bridgePort: lanBridge.getPort(),
      status,
      runningCount,
      // status / runningCount / sessionStates 保持旧四值语义（waiting 折叠为 busy），旧版本设备只认这些；
      // 新版设备读取下面带 V2 的扩展字段，得到与本机一致的五值灯色。
      statusV2: statusSnapshot.statusV2,
      waitingCount: statusSnapshot.waitingCount,
      stateVersion: statusSnapshot.stateVersion,
      sessionStatesV2: statusSnapshot.sessionsV2,
      // 新字段只追加日志/已读水位；旧设备继续读取 V2 灯色字符串。
      sessionStateDetails: statusSnapshot.sessionsDetails,
      sessionStateVersion: 1,
      // 仅会话 ID 到状态映射；供受信任的同设备插件同步蓝灯，不含对话内容。
      sessionStates: statusSnapshot.sessions,
      // 本机宿主 workspaceRegistry 权威置顶列表，供对端探活区分“明确为空”与“旧版未下发”。
      pinnedSessionIds: readLocalPinnedSessionIds(),
    };
  }

  async function buildStateSnapshot() {
    const remotesView = await remotePool.syncRemotes(getEffectiveRemotes());
    const { hostname } = getLocalHostInfo();
    return {
      ok: true,
      self: buildSelfSnapshot(),
      lanPeers: discovery.listPeers(),
      // 设备与手动路径来自云清单，局域网自动发现的临时地址仅在内存运行态叠加（绝不写盘）。
      devices: (() => {
        const list = getEffectiveDevices();
        const layerMap = readCloudManifestLayerMap();
        if (!layerMap.hasOverlay) return list;
        return list.map((device) => (
          layerMap.devices[device.id] ? { ...device, sourceLayer: layerMap.devices[device.id] } : device
        ));
      })(),
      remotes: remotesView,
      menuFavorites: resolveMenuFavorites(hostname),
      machineServiceProfiles: getMachineServiceProfiles(cfg),
      cloudServiceIds: getSharedCloudServiceIds(),
      dshPlugins: getSharedDshPlugins(),
      // 下发当前平台可选的 DSH 模型方案清单供前端动态渲染。
      dshProfiles: getSelectableDshProfiles({ repoRoot: getRepoRoot(), platform: normalizePlatformOs() }),
       localDshPlugins: getLocalDshPluginInventory(),
      machineDshPluginProfiles: getMachineDshPluginProfiles(),
      currentMachineDshPluginIds: getMachineDshPluginIds(hostname),
      currentMachineProfile: getMachineServiceProfile(cfg, hostname),
      privateExtensions: listPrivateExtensionsForClient(),
      // 本机绑定：当前用哪一份云备份、一共几份，换机时靠它挑文件。
      localBinding: localBindingSnapshot(hostname),
      // 本机是否处于锁屏状态。Electron 主进程走 powerMonitor，当前宿主走 Windows 会话标志。
      systemLocked: globalThis.__dshAuSystemLocked === true,
      // 启动自动云同步的异常/冲突/后台插件升级通知，供前端全局弹窗展示。
      startupCloudSyncNotice: globalThis.__dshAuStartupCloudSyncNotice || null,
      // 后台自动云同步完成或冲突暂停的全局 Toast 提示。
      cloudSyncToast: globalThis.__dshAuCloudSyncToast || null,
      // 跨设备新开对话后的短期自动跳转信号（供 Agent Tool 触发后由主控端消费并 ACK）。
      pendingNavigation: sessionHandoff.getPendingNavigation(),
    };
  }

  ctx.inject(['webServer'], (hostCtx) => {
    const server = hostCtx.webServer;
    activeWebServer = server || null;
    if (Number.isInteger(server?.port) && server.port > 0) {
      observedLocalPort = server.port;
      // DSH NEXT 每次启动端口都会变：监控用宿主真实端口，不用 JSON 里登记的旧端口。
      setRuntimeServicePort('dsh_next', server.port);
    }

    void lanBridge.start().then((port) => {
      // 启动标记：把 DSH 重启与断线时间线对齐。
      logNet('bridge.start', { port, localDshPort: observedLocalPort, lanShareEnabled: cfg.lanShareEnabled, deviceId: cfg.localDeviceId || '' });
      discovery.start();
    });
    syncScreenLockConnections(globalThis.__dshAuSystemLocked === true);
    if (!remotePool.isConnectionsSuspended()) void remotePool.probeAll(getProbeableRemotes());
    // 状态追踪随宿主就绪启动：先回放日志恢复未确认状态，再订阅实时事件；重复触发时 start() 自身幂等。
    void statusTracker.start().catch(() => {});

    const localHost = getLocalHostInfo().hostname;
     const localProfile = getMachineServiceProfile(cfg, localHost);
     // 插件重载时也幂等补写开机启动项，修复旧版本留下的空 macOS plist。
     void syncBootStartupEntry(localHost, localProfile, platformOs);

    // 启动时后台静默预热一次服务状态缓存（1 小时有效），保证首次打开工作台弹窗也能秒出真实状态。
    void bgServices.listServices(false);

     // 随 DSH 启动自动拉起当前电脑配置的后台服务（异步非阻塞；关闭 DSH 时绝不关闭这些服务）
    if (process.env.DSH_AU_DISABLE_AUTO_START !== '1') {
      const localHost = getLocalHostInfo().hostname;
     const localProfile = getMachineServiceProfile(cfg, localHost);
      void bgServices.triggerDshAutoStart(localProfile, localHost);
    }

    let maintenanceTick = 0;
    const maintenanceTimer = setInterval(() => {
      void remotePool.probeAll(getProbeableRemotes());
      maintenanceTick += 1;
      // 每 30 秒强制核对一次曾经健康的开机自启服务；manager 内部负责防并发和退避。
      if (maintenanceTick % 2 === 0 && process.env.DSH_AU_DISABLE_AUTO_START !== '1') {
        const latestProfile = getMachineServiceProfile(cfg, localHost);
        void bgServices.reconcileBootRecovery(latestProfile);
      }
    }, 15_000);
    maintenanceTimer.unref?.();

    // 防止热重载或双源并发时重复注册路由导致整个 fiber 抛错崩溃。
    if (typeof globalThis.__dshAuDisposeRoute === 'function') {
      try { globalThis.__dshAuDisposeRoute(); } catch {}
      globalThis.__dshAuDisposeRoute = null;
    }
    if (typeof globalThis.__dshAuDisposeConnectRoute === 'function') {
      try { globalThis.__dshAuDisposeConnectRoute(); } catch {}
      globalThis.__dshAuDisposeConnectRoute = null;
    }
    if (typeof globalThis.__dshAuDisposeEventsRoute === 'function') {
      try { globalThis.__dshAuDisposeEventsRoute(); } catch {}
      globalThis.__dshAuDisposeEventsRoute = null;
    }

    const MAX_SSE_CLIENTS = 32;
    const SSE_HEARTBEAT_MS = 20_000;
    const SSE_BROADCAST_DEBOUNCE_MS = 80;
    const sseClients = new Set();
    let sseBroadcastTimer = null;
    let sseHeartbeatTimer = null;
    const pendingSseReasons = new Set();
    const pendingSseDeviceIds = new Set();

    function removeSseClient(client) {
      if (!sseClients.has(client)) return;
      sseClients.delete(client);
      if (sseClients.size === 0 && sseHeartbeatTimer) {
        clearInterval(sseHeartbeatTimer);
        sseHeartbeatTimer = null;
      }
    }

    function ensureSseHeartbeat() {
      if (sseHeartbeatTimer || sseClients.size === 0) return;
      sseHeartbeatTimer = setInterval(() => {
        for (const client of [...sseClients]) {
          if (client.res.writableEnded || client.res.destroyed) {
            removeSseClient(client);
            continue;
          }
          try {
            client.res.write(': ping\n\n');
          } catch {
            removeSseClient(client);
          }
        }
      }, SSE_HEARTBEAT_MS);
      sseHeartbeatTimer.unref?.();
    }

    function flushSseBroadcast() {
      sseBroadcastTimer = null;
      const reasons = [...pendingSseReasons];
      const changedDeviceIds = [...pendingSseDeviceIds];
      pendingSseReasons.clear();
      pendingSseDeviceIds.clear();
      if (sseClients.size === 0) return;
      const reason = reasons.includes('self') ? 'self' : (reasons.includes('remote') ? 'remote' : 'todo');
      const snap = statusTracker.getSnapshot();
      const frame = `event: state-changed\ndata: ${JSON.stringify({
        reason,
        ts: Date.now(),
        self: {
          status: snap.status,
          statusV2: snap.statusV2,
          runningCount: snap.runningCount,
          waitingCount: snap.waitingCount,
          sessionStatesV2: snap.sessionsV2,
          sessionStateDetails: snap.sessionsDetails,
          sessionStateVersion: snap.sessionStateVersion,
        },
        changedDeviceIds,
      })}\n\n`;
      for (const client of [...sseClients]) {
        if (client.res.writableEnded || client.res.destroyed) {
          removeSseClient(client);
          continue;
        }
        try {
          client.res.write(frame);
        } catch {
          removeSseClient(client);
        }
      }
    }

    notifySseStateChanged = (reason = 'self', deviceId = '') => {
      if (sseClients.size === 0) return;
      if (reason) pendingSseReasons.add(reason);
      if (typeof deviceId === 'string' && deviceId) pendingSseDeviceIds.add(deviceId);
      if (sseBroadcastTimer) return;
      sseBroadcastTimer = setTimeout(flushSseBroadcast, SSE_BROADCAST_DEBOUNCE_MS);
      sseBroadcastTimer.unref?.();
    };
    const unsubscribeTrackerChange = statusTracker.subscribeChange(() => {
      notifySseStateChanged('self');
    });

    let disposeRoute = null;
    let disposeConnectRoute = null;
    let disposeEventsRoute = null;
    try {
      disposeEventsRoute = server.register({
        kind: 'exact',
        path: '/dsh-au/events',
        handler: async (req, res) => {
          const rejection = getConnectionRejection(hostCtx, req) ?? getConnectionRejection(ctx, req);
          if (rejection !== undefined) {
            res.writeHead(rejection, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
            res.end(rejection === 401 ? 'Unauthorized' : 'Forbidden');
            return;
          }
          if (req.method !== 'GET') {
            res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
            res.end('Method Not Allowed');
            return;
          }
          while (sseClients.size >= MAX_SSE_CLIENTS) {
            const oldest = sseClients.values().next().value;
            if (!oldest) break;
            removeSseClient(oldest);
            try { oldest.res.end(); } catch {}
          }
          req.socket?.setKeepAlive?.(true, 15_000);
          req.socket?.setNoDelay?.(true);
          req.socket?.setTimeout?.(0);
          res.socket?.setKeepAlive?.(true, 15_000);
          res.socket?.setNoDelay?.(true);
          res.socket?.setTimeout?.(0);
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-store',
            connection: 'keep-alive',
            'x-accel-buffering': 'no',
          });
          res.flushHeaders?.();
          const client = { req, res };
          sseClients.add(client);
          ensureSseHeartbeat();
          const cleanup = () => removeSseClient(client);
          req.on?.('close', cleanup);
          res.on?.('close', cleanup);
          res.on?.('error', cleanup);
          try {
            res.write('event: ready\ndata: {"ok":true}\n\n');
          } catch {
            cleanup();
          }
        },
      });
      globalThis.__dshAuDisposeEventsRoute = disposeEventsRoute;

      // 外网设备切换为一次同源 POST → 303 直达目标。密码只停留在服务端 Location 响应，永不下发给前端脚本。
      disposeConnectRoute = server.register({
        kind: 'exact',
        path: '/dsh-au/connect',
        handler: async (req, res) => {
          const rejection = getConnectionRejection(hostCtx, req) ?? getConnectionRejection(ctx, req);
          if (rejection !== undefined) {
            res.writeHead(rejection, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
            res.end(rejection === 401 ? 'Unauthorized' : 'Forbidden');
            return;
          }
          if (req.method !== 'POST') {
            res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
            res.end('Method Not Allowed');
            return;
          }
          const body = await readFormBody(req);
          const remoteId = typeof body.routeId === 'string' ? body.routeId : '';
          const remote = getEffectiveRemotes().find((item) => item.id === remoteId);
          if (!remote) {
            res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
            res.end('Unknown DSH-AU remote route');
            return;
          }
          try {
            res.writeHead(303, { location: buildAuthenticatedRemoteUrl(remote), 'cache-control': 'no-store' });
            res.end();
          } catch {
            res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
            res.end('Invalid DSH-AU remote route');
          }
        },
      });
      globalThis.__dshAuDisposeConnectRoute = disposeConnectRoute;

      disposeRoute = server.register({
        kind: 'exact',
        path: '/dsh-au/api',
        handler: async (req, res) => {
        const rejection = getConnectionRejection(hostCtx, req) ?? getConnectionRejection(ctx, req);
        if (rejection !== undefined) {
          sendJson(res, rejection, { ok: false, error: rejection === 401 ? 'Unauthorized' : 'Forbidden' });
          return;
        }
        const sockPort = req.socket?.localPort;
        if (Number.isInteger(sockPort) && sockPort > 0) observedLocalPort = sockPort;

        if (req.method === 'GET') {
          // 远端探活轻量模式：只返回 self 状态与身份，跳过 500KB+ 私人扩展源码读取与代理同步。
          const isStatusProbe = String(req.headers?.['x-dsh-au-scope'] || '').trim().toLowerCase() === 'status'
            || (() => {
              try { return new URL(req.url || '/dsh-au/api', 'http://127.0.0.1').searchParams.get('scope') === 'status'; }
              catch { return false; }
            })();
          if (isStatusProbe) {
            sendJson(res, 200, {
              ok: true,
              self: buildSelfSnapshot(),
            });
            return;
          }
          // 顶层附带客户端 IP 版本（'4' | '6' | ''）
          sendJson(res, 200, {
            ...await buildStateSnapshot(),
            clientIpVersion: resolveRequestIpVersion(req),
          });
          return;
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
          return;
        }
        const body = await readJsonBody(req);
        const action = body.action || 'getState';

        if (action === 'getState') {
          // POST 请求读取状态同样带上 clientIpVersion
          sendJson(res, 200, {
            ...await buildStateSnapshot(),
            clientIpVersion: resolveRequestIpVersion(req),
          });
          return;
        }

        if (action === 'restartDsh') {
          // 客户端 callApi 走 POST；放在 action 声明之后，避免 GET 状态读取触发暂时性死区崩溃。
          if (typeof process.send === 'function') {
            try {
              process.send({ type: 'desktop-action', action: 'restart' });
              sendJson(res, 200, { ok: true, message: '已请求重启 DSH' });
            } catch (err) {
              sendJson(res, 500, { ok: false, error: '发送重启指令失败: ' + err.message });
            }
          } else {
            sendJson(res, 200, { ok: false, error: '当前环境不支持直接重启' });
          }
          return;
        }

        if (action === 'getInitialSessionFocus') {
          // 只返回首次进入的目标 ID；不导航、不确认，也不发送任何会话消息。
          const result = await createInitialSessionFocusResolver({ ctx, statusTracker, remotePool, getConfig: () => cfg })(body);
          sendJson(res, result.ok ? 200 : 502, result);
          return;
        }

        if (action === 'preloadSession') {
          // 只回传与记录脱敏标量状态；会话内容、请求体和原生错误永不进入响应或日志。
          const startedAt = Date.now();
          const result = await sessionPreloadCache.preload(body);
          logNet('session.preload', {
            sessionId: typeof result?.sessionId === 'string' ? result.sessionId.slice(0, 128) : '',
            clientId: typeof body?.clientId === 'string' ? body.clientId.slice(0, 128) : '',
            requestId: typeof body?.requestId === 'string' ? body.requestId.slice(0, 128) : '',
            result: typeof result?.result === 'string' ? result.result.slice(0, 64) : '',
            cursor: Number.isFinite(result?.cursor) ? result.cursor : null,
            elapsedMs: Math.max(0, Date.now() - startedAt),
          });
          sendJson(res, 200, { ok: true, ...result });
          return;
        }

        if (action === 'releaseSessionPreloads') {
          sessionPreloadCache.release(body);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (action === 'cancelSessionPreload') {
          sessionPreloadCache.cancel(body);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (action === 'reportClientEvent') {
          // 写入统一导出日志，同时保留桌面 stdout 兼容；输入字段由同一白名单收敛。
          const { event, data } = recordClientEvent(body);
          console.info(`[dsh-au] client.${event}`, JSON.stringify(data));
          sendJson(res, 200, { ok: true });
          return;
        }

        if (action === 'reportRouteChange') {
          // preference-change 与实际加载回退用 reason 区分；只收白名单 ID/状态。
          recordRouteChange(body);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (action === 'getNetLog') {
          // 导出最近的网络诊断日志，供断线后直接下载分析。
          sendJson(res, 200, { ok: true, path: resolveNetLogPath(), lines: readNetLog(Number(body.limit) || 2000) });
          return;
        }

        if (action === 'getWindowState') {
          sendJson(res, 200, { ok: true, windowState: cfg.windowState });
          return;
        }

        if (action === 'saveWindowState') {
          // 开关与几何分开写入：采样只带 geometry，切换开关只带 enabled，互不覆盖。
          const prevEnabled = cfg.windowState?.enabled === true;
          const prevGeometry = cfg.windowState?.geometry || null;
          const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : prevEnabled;
          const enabledChanged = nextEnabled !== prevEnabled;
          const hasGeometryField = 'geometry' in body;
          const candidateGeometry = hasGeometryField ? normalizeWindowGeometry(body.geometry) : prevGeometry;
          // 忽略 savedAt 比对几何变化；未变时保留原 prevGeometry（不刷新 savedAt）且跳过备份写盘。
          const geometryChanged = hasGeometryField && !isSameWindowGeometry(prevGeometry, candidateGeometry);
          const nextGeometry = geometryChanged ? candidateGeometry : prevGeometry;
          if (enabledChanged || geometryChanged) {
            cfg.windowState = normalizeWindowState({ enabled: nextEnabled, geometry: nextGeometry });
            saveConfig(cfg);
            if (geometryChanged) {
              saveLocalWindowGeometry(cfg.windowState.geometry);
            }
            if (typeof body.enabled === 'boolean' && enabledChanged) {
              scheduleRealtimeOfficialPush();
            }
          }
          sendJson(res, 200, { ok: true, windowState: cfg.windowState });
          return;
        }

        if (action === 'resolveWindowRestore') {
          // 还原决策留在 Host：显示器是否仍在、尺寸如何收敛都在服务端算，前端只负责应用。
          const target = resolveRestoreTarget(cfg.windowState.geometry, body.display);
          sendJson(res, 200, { ok: true, target });
          return;
        }

        if (action === 'maximizeWindow') {
          if (process.platform === 'win32') {
            try {
              const success = maximizeWindowsAppWindow();
              sendJson(res, 200, { ok: true, success });
            } catch (err) {
              sendJson(res, 500, { ok: false, error: err.message });
            }
          } else {
            sendJson(res, 200, { ok: true, skipped: true });
          }
          return;
        }

        if (action === 'getFeatures') {
          cfg = loadConfig();
          const policyError = cfg.features.blockGoalCreation ? goalCreationPolicy.getError() : null;
          // 附带当前本机已发现的侧边栏私人扩展摘要，供设置页渲染独立开关（不下发脚本正文）。
          const sidebarExtensionCatalog = listPrivateExtensionsForClient()
            .filter((ext) => Array.isArray(ext?.surfaces) && ext.surfaces.includes('sidebar'))
            .map((ext) => ({ id: ext.id, title: ext.title, order: ext.order }));
          sendJson(res, 200, {
            ok: true,
            goalCreationError: policyError || '',
            features: cfg.features,
            plainReportProfile: getPlainReportClientProfile({ localProfile: cfg.plainReport }),
            sidebarExtensionCatalog,
            autoContinue: cfg.autoContinue,
            ...(cfg.clientPreferences ? { clientPreferences: cfg.clientPreferences } : {}),
          });
          return;
        }

        if (action === 'saveFeatures') {
          // 只接受布尔值，未带的字段保持原值；同时支持保存浏览器端的移动端抽屉与快捷键偏好供 dsh-au 跨机同步。
          const next = { ...cfg.features };
          if (typeof body.todo === 'boolean') next.todo = body.todo;
          if (typeof body.remoteManagement === 'boolean') next.remoteManagement = body.remoteManagement;
          if (typeof body.fullAccessByDefault === 'boolean') next.fullAccessByDefault = body.fullAccessByDefault;
          if (typeof body.blockGoalCreation === 'boolean') next.blockGoalCreation = body.blockGoalCreation;
          if (typeof body.disconnectRemotesOnLock === 'boolean') next.disconnectRemotesOnLock = body.disconnectRemotesOnLock;
          if (typeof body.sidebarWorkbench === 'boolean') next.sidebarWorkbench = body.sidebarWorkbench;
          if (typeof body.plainReportCard === 'boolean') next.plainReportCard = body.plainReportCard;
          if (typeof body.sessionHandoff === 'boolean') next.sessionHandoff = body.sessionHandoff;
          // 合并本机侧边栏私人扩展开关：仅更新本次传入的扩展 ID，不覆盖其它扩展。
          if (body.sidebarExtensions && typeof body.sidebarExtensions === 'object' && !Array.isArray(body.sidebarExtensions)) {
            next.sidebarExtensions = {
              ...(cfg.features?.sidebarExtensions || {}),
              ...body.sidebarExtensions,
            };
          }
          const features = normalizeFeatures(next);
          const policyError = features.blockGoalCreation ? goalCreationPolicy.getError() : null;
          if (body.blockGoalCreation === true && policyError) {
            sendJson(res, 501, { ok: false, error: policyError, features: cfg.features });
            return;
          }
          cfg.features = features;
          if (body.autoContinue && typeof body.autoContinue === 'object') {
            cfg.autoContinue = normalizeAutoContinue({ ...(cfg.autoContinue || {}), ...body.autoContinue });
          }
          // 支持单机直改汇报卡片标题覆写，空对象或无效标题则清除覆写回退默认
          if (body.plainReport && typeof body.plainReport === 'object' && !Array.isArray(body.plainReport)) {
            const nextPlainReport = normalizePlainReportOverride(body.plainReport);
            if (nextPlainReport) cfg.plainReport = nextPlainReport;
            else delete cfg.plainReport;
          }
          if (body.clientPreferences && typeof body.clientPreferences === 'object') {
            cfg.clientPreferences = {
              ...(cfg.clientPreferences && typeof cfg.clientPreferences === 'object' ? cfg.clientPreferences : {}),
              ...(typeof body.clientPreferences.mobileEnabled === 'boolean'
                ? { mobileEnabled: body.clientPreferences.mobileEnabled }
                : {}),
              ...(body.clientPreferences.shortcutOverrides && typeof body.clientPreferences.shortcutOverrides === 'object'
                ? { shortcutOverrides: body.clientPreferences.shortcutOverrides }
                : {}),
            };
          }
          saveConfig(cfg);
          if (typeof body.disconnectRemotesOnLock === 'boolean') {
            saveMachineSettingsBackup({ disconnectRemotesOnLock: cfg.features.disconnectRemotesOnLock });
          }
          if (body.sidebarExtensions && typeof body.sidebarExtensions === 'object' && !Array.isArray(body.sidebarExtensions)) {
            saveMachineSettingsBackup({ sidebarExtensions: cfg.features.sidebarExtensions });
          }
          if (body.clientPreferences?.shortcutOverrides && typeof body.clientPreferences.shortcutOverrides === 'object') {
            // 快捷键默认单机备份进私人仓库；若已勾选 shortcuts 则通过防抖推送同步至云端共享。
            saveMachinePreferences({ shortcutOverrides: cfg.clientPreferences.shortcutOverrides });
            scheduleRealtimeOfficialPush();
          }
          const sharedFeatureChanged = typeof body.todo === 'boolean'
            || typeof body.remoteManagement === 'boolean'
            || typeof body.fullAccessByDefault === 'boolean'
            || typeof body.blockGoalCreation === 'boolean'
            || typeof body.sidebarWorkbench === 'boolean'
            || typeof body.plainReportCard === 'boolean'
            || typeof body.sessionHandoff === 'boolean'
            || (body.autoContinue && typeof body.autoContinue === 'object')
            || typeof body.clientPreferences?.mobileEnabled === 'boolean';
          if (sharedFeatureChanged) {
            scheduleRealtimeOfficialPush();
          }
          void syncHostDefaultPreset(cfg.features.fullAccessByDefault);
          // 正在锁屏时改开关要立刻断开或恢复，不用等下一次锁屏。
          syncScreenLockConnections(globalThis.__dshAuSystemLocked === true);
          sendJson(res, 200, {
            ok: true,
            goalCreationError: policyError || '',
            features: cfg.features,
            plainReportProfile: getPlainReportClientProfile({ localProfile: cfg.plainReport }),
            autoContinue: cfg.autoContinue,
            ...(cfg.clientPreferences ? { clientPreferences: cfg.clientPreferences } : {}),
          });
          return;
        }

        const buildCloudSyncViewPayload = (targetProfile) => {
          const repoRoot = getRepoRoot();
          return {
            items: buildOfficialSyncItems({ repoRoot, profile: targetProfile }),
            itemsByProfile: buildOfficialSyncItemsByProfile({ repoRoot }),
            pluginItems: buildCloudPluginSyncItems({ repoRoot }),
            preferenceItems: buildPreferenceSyncItems(),
            // 附加当前平台可选方案与完整方案列表，避免前端写死方案选项。
            profileOptions: getSelectableDshProfiles({ repoRoot, platform: normalizePlatformOs() }),
            allProfiles: loadDshProfilesManifest(repoRoot).profiles,
          };
        };

        if (action === 'dismissStartupCloudSyncNotice') {
          setStartupCloudSyncNotice(null);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (action === 'getCloudSyncSettings') {
          cfg = loadConfig();
          const cloudSync = normalizeCloudSyncConfig(cfg.cloudSync);
          const currentHash = computeOfficialSettingsHash(getRepoRoot(), cloudSync.profile, {
            selectedPreferences: cloudSync.selectedPreferences,
          });
          const bindings = loadLocalBindings();
          const overlayInfo = resolveOverlaySyncRepoInfo();
          sendJson(res, 200, {
            ok: true,
            cloudSync: {
              ...cloudSync,
              currentHash,
              inSync: Boolean(cloudSync.lastSyncedHash && cloudSync.lastSyncedHash === currentHash),
              restartRequired: Boolean(globalThis.__dshAuCloudSyncRestartRequired),
              // 新电脑：已有私有仓库但从没同步过，前端据此弹「首次从云端拉取」确认。
              firstSyncPending: Boolean(hasSyncRepo() && !cloudSync.lastSyncedHash),
              startupCloudSyncNotice: globalThis.__dshAuStartupCloudSyncNotice || null,
              cloudSyncToast: globalThis.__dshAuCloudSyncToast || null,
            },
            syncRepoRoot: typeof cfg.syncRepoRoot === 'string' ? cfg.syncRepoRoot : '',
            overlayRepoRoot: typeof cfg.overlayRepoRoot === 'string' ? cfg.overlayRepoRoot : '',
            effectiveOverlayRepoRoot: overlayInfo.overlayRepoRoot || '',
            overlayRepoSource: overlayInfo.source,
            ...buildCloudSyncViewPayload(cloudSync.profile),
            machineId: bindings.machineId,
          });
          return;
        }

        if (action === 'saveCloudSyncSettings') {
          cfg = loadConfig();
          const prev = normalizeCloudSyncConfig(cfg.cloudSync);
          const hasItems = Array.isArray(body.selectedItems);
          const hasPlugins = Array.isArray(body.selectedPlugins);
          const hasPluginConfigs = Array.isArray(body.syncPluginConfigs);
          const hasPreferences = Array.isArray(body.selectedPreferences);
          let next = normalizeCloudSyncConfig({
            ...prev,
            ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
            ...(typeof body.profile === 'string' ? { profile: body.profile } : {}),
            ...(hasItems ? { selectedItems: body.selectedItems, customized: true } : {}),
            ...(hasPlugins ? { selectedPlugins: body.selectedPlugins, pluginsCustomized: true } : {}),
            ...(hasPluginConfigs ? { syncPluginConfigs: body.syncPluginConfigs, pluginsCustomized: true } : {}),
            ...(hasPreferences ? { selectedPreferences: body.selectedPreferences } : {}),
          });
          if (typeof body.syncRepoRoot === 'string') {
            const trimmed = body.syncRepoRoot.trim();
            if (trimmed) cfg.syncRepoRoot = trimmed;
            else delete cfg.syncRepoRoot;
            saveConfig(cfg);
          }
          if (typeof body.overlayRepoRoot === 'string') {
            const trimmed = body.overlayRepoRoot.trim();
            if (trimmed) cfg.overlayRepoRoot = trimmed;
            else delete cfg.overlayRepoRoot;
            saveConfig(cfg);
          }
          const currentHash = computeOfficialSettingsHash(getRepoRoot(), next.profile, {
            selectedPreferences: next.selectedPreferences,
          });
          if (next.enabled && hasSyncRepo() && hasSyncSelectionChanged(prev, next)) {
            const allInSync = areSelectedSyncItemsInSync({
              repoRoot: getRepoRoot(),
              profile: next.profile,
              selectedItems: next.selectedItems,
              selectedPreferences: next.selectedPreferences,
              selectedPlugins: next.selectedPlugins,
            });
            const currentLocalHash = computeLocalOfficialSettingsHash({
              repoRoot: getRepoRoot(),
              selectedItems: next.selectedItems,
              selectedPreferences: next.selectedPreferences,
              selectedPlugins: next.selectedPlugins,
              syncPluginConfigs: next.syncPluginConfigs,
            });
            next = normalizeCloudSyncConfig(resolveSaveCloudSyncState({
              prev,
              next,
              hasSyncRepoReady: true,
              allInSync,
              currentHash,
              currentLocalHash,
            }));
          }
          cfg.cloudSync = next;
          saveConfig(cfg);
          const overlayInfo = resolveOverlaySyncRepoInfo();
          saveMachineSettingsBackup({
            cloudSync: cfg.cloudSync,
            ...(typeof body.syncRepoRoot === 'string' ? { syncRepoRoot: cfg.syncRepoRoot || '' } : {}),
          });
          sendJson(res, 200, {
            ok: true,
            cloudSync: {
              ...next,
              currentHash,
              inSync: Boolean(next.lastSyncedHash && next.lastSyncedHash === currentHash),
              restartRequired: Boolean(globalThis.__dshAuCloudSyncRestartRequired),
              firstSyncPending: Boolean(hasSyncRepo() && !next.lastSyncedHash),
            },
            syncRepoRoot: typeof cfg.syncRepoRoot === 'string' ? cfg.syncRepoRoot : '',
            overlayRepoRoot: typeof cfg.overlayRepoRoot === 'string' ? cfg.overlayRepoRoot : '',
            effectiveOverlayRepoRoot: overlayInfo.overlayRepoRoot || '',
            overlayRepoSource: overlayInfo.source,
            ...buildCloudSyncViewPayload(next.profile),
          });
          return;
        }

        if (action === 'runCloudSyncNow') {
          cfg = loadConfig();
          const prev = normalizeCloudSyncConfig(cfg.cloudSync);
          const singlePluginId = body.singlePluginOnly && typeof body.pluginId === 'string' ? body.pluginId.trim() : '';
          const singleItemId = body.singleItemOnly && typeof body.itemId === 'string' ? body.itemId.trim() : '';
          const singlePreferenceId = body.singlePreferenceOnly && typeof body.preferenceId === 'string' ? body.preferenceId.trim() : '';
          const dshAuPrefsOnly = body.dshAuPrefsOnly === true;
          const isSingleTarget = Boolean(singlePluginId || singleItemId || singlePreferenceId || dshAuPrefsOnly);
          const next = isSingleTarget
            ? prev
            : normalizeCloudSyncConfig({
                ...prev,
                ...(typeof body.profile === 'string' ? { profile: body.profile } : {}),
                ...(Array.isArray(body.selectedItems) ? { selectedItems: body.selectedItems, customized: true } : {}),
                ...(Array.isArray(body.selectedPlugins) ? { selectedPlugins: body.selectedPlugins, pluginsCustomized: true } : {}),
                ...(Array.isArray(body.syncPluginConfigs) ? { syncPluginConfigs: body.syncPluginConfigs, pluginsCustomized: true } : {}),
                ...(Array.isArray(body.selectedPreferences) ? { selectedPreferences: body.selectedPreferences } : {}),
              });
          const runSelectedItems = isSingleTarget ? (singleItemId ? [singleItemId] : []) : next.selectedItems;
          const runSelectedPlugins = isSingleTarget ? (singlePluginId ? [singlePluginId] : []) : next.selectedPlugins;
          const runSyncPluginConfigs = isSingleTarget ? (singlePluginId ? [singlePluginId] : []) : next.syncPluginConfigs;
          const runPreferences = isSingleTarget ? (singlePreferenceId ? [singlePreferenceId] : []) : next.selectedPreferences;
          const targetProfile = typeof body.profile === 'string' ? body.profile : next.profile;
          suppressCloudWatchUntil = Date.now() + 3000;
          let result;
          if (dshAuPrefsOnly) {
            const prefSync = syncOfficialDshAuPreferences({
              repoRoot: getRepoRoot(),
              enabled: true,
              preferences: [],
            });
            const hash = computeOfficialSettingsHash(getRepoRoot(), targetProfile, {
              selectedPreferences: next.selectedPreferences,
            });
            result = prefSync.updated
              ? { ok: true, skipped: false, hash, syncedAt: new Date().toISOString(), restartRequired: false }
              : { ok: false, skipped: false, error: '云端缺少 dsh-au 偏好快照或同步失败', hash, restartRequired: false };
          } else {
            result = await runRestoreScriptForCloudSyncAsync({
              repoRoot: getRepoRoot(),
              profile: targetProfile,
              selectedItems: runSelectedItems,
              selectedPlugins: runSelectedPlugins,
              syncPluginConfigs: runSyncPluginConfigs,
              preferences: runPreferences,
              autoSync: false,
            });
          }
          suppressCloudWatchUntil = Date.now() + 2000;
          if (!result.ok) {
            sendJson(res, 500, { ok: false, error: result.error || '执行云端还原同步失败' });
            return;
          }
          cfg = loadConfig();
          const validPluginIds = new Set(getAllCloudPluginIds());
          const filteredSelectedPlugins = (next.selectedPlugins || []).filter((id) => validPluginIds.has(id));
          const filteredSyncPluginConfigs = (next.syncPluginConfigs || []).filter((id) => validPluginIds.has(id));
          const afterLocalHash = computeLocalOfficialSettingsHash({
            repoRoot: getRepoRoot(),
            selectedItems: next.selectedItems,
            selectedPreferences: next.selectedPreferences,
            selectedPlugins: filteredSelectedPlugins,
            syncPluginConfigs: filteredSyncPluginConfigs,
          });
          const allNowInSync = !isSingleTarget || areSelectedSyncItemsInSync({
            repoRoot: getRepoRoot(),
            profile: next.profile,
            selectedItems: next.selectedItems,
            selectedPreferences: next.selectedPreferences,
            selectedPlugins: filteredSelectedPlugins,
          });
          cfg.cloudSync = normalizeCloudSyncConfig({
            ...next,
            selectedPlugins: filteredSelectedPlugins,
            syncPluginConfigs: filteredSyncPluginConfigs,
            ...(allNowInSync
              ? {
                  lastSyncedHash: result.hash,
                  lastLocalHash: afterLocalHash,
                  lastSyncedAt: result.syncedAt || new Date().toISOString(),
                  conflict: false,
                  conflictReason: '',
                }
              : {}),
          });
          saveConfig(cfg);
          if (!isSingleTarget) {
            saveMachineSettingsBackup({ cloudSync: cfg.cloudSync });
          }
          globalThis.__dshAuCloudSyncRestartRequired = Boolean(result.restartRequired);
          setStartupCloudSyncNotice(null);
          sendJson(res, 200, {
            ok: true,
            skipped: Boolean(result.skipped),
            message: result.skipped ? result.reason : (isSingleTarget ? '已用云端覆盖本机' : '已通过还原脚本同步所选官方设置与云插件，重启 DSH 后生效'),
            restartRequired: Boolean(result.restartRequired),
            cloudSync: {
              ...cfg.cloudSync,
              currentHash: result.hash,
              inSync: allNowInSync,
              restartRequired: Boolean(result.restartRequired),
            },
            ...buildCloudSyncViewPayload(cfg.cloudSync.profile),
          });
          return;
        }

        if (action === 'pushCloudSyncToRepo') {
          cfg = loadConfig();
          const prev = normalizeCloudSyncConfig(cfg.cloudSync);
          const singlePluginId = body.singlePluginOnly && typeof body.pluginId === 'string' ? body.pluginId.trim() : '';
          const singleItemId = body.singleItemOnly && typeof body.itemId === 'string' ? body.itemId.trim() : '';
          const singlePreferenceId = body.singlePreferenceOnly && typeof body.preferenceId === 'string' ? body.preferenceId.trim() : '';
          const dshAuPrefsOnly = body.dshAuPrefsOnly === true;
          const isSingleTarget = Boolean(singlePluginId || singleItemId || singlePreferenceId || dshAuPrefsOnly);
          const next = isSingleTarget
            ? prev
            : normalizeCloudSyncConfig({
                ...prev,
                ...(typeof body.profile === 'string' ? { profile: body.profile } : {}),
                ...(Array.isArray(body.selectedItems) ? { selectedItems: body.selectedItems, customized: true } : {}),
                ...(Array.isArray(body.selectedPlugins) ? { selectedPlugins: body.selectedPlugins, pluginsCustomized: true } : {}),
                ...(Array.isArray(body.syncPluginConfigs) ? { syncPluginConfigs: body.syncPluginConfigs, pluginsCustomized: true } : {}),
                ...(Array.isArray(body.selectedPreferences) ? { selectedPreferences: body.selectedPreferences } : {}),
              });
          const pushSelectedItems = isSingleTarget ? (singleItemId ? [singleItemId] : []) : next.selectedItems;
          const pushSelectedPlugins = isSingleTarget ? (singlePluginId ? [singlePluginId] : []) : next.selectedPlugins;
          const pushSyncPluginConfigs = isSingleTarget ? (singlePluginId ? [singlePluginId] : []) : next.syncPluginConfigs;
          const pushSelectedPreferences = isSingleTarget ? (singlePreferenceId ? [singlePreferenceId] : []) : next.selectedPreferences;
          const pushSyncDshAuPrefs = !isSingleTarget || dshAuPrefsOnly;
          try {
            const pushed = pushLocalOfficialSettingsToRepo({
              repoRoot: getRepoRoot(),
              profile: typeof body.profile === 'string' ? body.profile : next.profile,
              selectedItems: pushSelectedItems,
              selectedPlugins: pushSelectedPlugins,
              syncPluginConfigs: pushSyncPluginConfigs,
              clientPreferences: body.clientPreferences || null,
              selectedPreferences: pushSelectedPreferences,
              syncDshAuPreferences: pushSyncDshAuPrefs,
            });
            const removedPlugins = Array.isArray(pushed.removedPlugins) ? pushed.removedPlugins : [];
            const removedIdSet = new Set(removedPlugins.map((item) => item.id));
            const cleanedNext = removedIdSet.size > 0
              ? {
                  ...next,
                  selectedPlugins: (next.selectedPlugins || []).filter((id) => !removedIdSet.has(id)),
                  syncPluginConfigs: (next.syncPluginConfigs || []).filter((id) => !removedIdSet.has(id)),
                }
              : next;
            const pushedLocalHash = computeLocalOfficialSettingsHash({
              repoRoot: getRepoRoot(),
              selectedItems: cleanedNext.selectedItems,
              selectedPreferences: cleanedNext.selectedPreferences,
              selectedPlugins: cleanedNext.selectedPlugins,
              syncPluginConfigs: cleanedNext.syncPluginConfigs,
            });
            const allNowInSync = !isSingleTarget || areSelectedSyncItemsInSync({
              repoRoot: getRepoRoot(),
              profile: cleanedNext.profile,
              selectedItems: cleanedNext.selectedItems,
              selectedPreferences: cleanedNext.selectedPreferences,
              selectedPlugins: cleanedNext.selectedPlugins,
            });
            cfg.cloudSync = normalizeCloudSyncConfig({
              ...cleanedNext,
              ...(allNowInSync
                ? {
                    lastSyncedHash: pushed.hash,
                    lastLocalHash: pushedLocalHash,
                    lastSyncedAt: new Date().toISOString(),
                    conflict: false,
                    conflictReason: '',
                  }
                : {}),
            });
            saveConfig(cfg);
            if (!isSingleTarget) {
              saveMachineSettingsBackup({ cloudSync: cfg.cloudSync });
            }
            const removedNames = removedPlugins.map((item) => item.id || item.package).filter(Boolean);
            const message = removedNames.length > 0
              ? `已将本机设置推送到云；并从云清单移除已卸载插件: ${removedNames.join('、')}`
              : (isSingleTarget ? '已用本机覆盖云端' : '已将本机勾选的官方设置与插件启用状态/配置回写到云端仓库快照');
            sendJson(res, 200, {
              ok: true,
              message,
              pushed,
              removedPlugins,
              cloudSync: {
                ...cfg.cloudSync,
                currentHash: pushed.hash,
                inSync: allNowInSync,
                restartRequired: Boolean(globalThis.__dshAuCloudSyncRestartRequired),
              },
              ...buildCloudSyncViewPayload(cfg.cloudSync.profile),
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: '回写仓库快照失败: ' + err.message });
          }
          return;
        }

        if (action === 'getModelShortcuts') {
          try {
            const result = readModelShortcuts();
            sendJson(res, 200, {
              ok: true,
              schemaVersion: 1,
              modelShortcuts: result.modelShortcuts,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `读取模型快捷切换配置失败: ${err.message}` });
          }
          return;
        }

        if (action === 'saveModelShortcuts') {
          // 客户端直接提交 enabled/binding/slots；action 等其它请求字段不进入持久化层。
          const allowedRequestFields = new Set(['action', 'enabled', 'binding', 'slots']);
          if (Object.keys(body).some((key) => !allowedRequestFields.has(key))) {
            sendJson(res, 400, { ok: false, error: '保存模型快捷切换配置失败: 请求含有不支持的字段' });
            return;
          }
          const patch = {};
          for (const key of ['enabled', 'binding', 'slots']) {
            if (Object.hasOwn(body, key)) patch[key] = body[key];
          }
          try {
            const result = saveModelShortcuts(patch);
            // 模型快捷槽位默认单机备份进私人仓库；若已勾选 modelShortcuts 则通过防抖推送同步至云端共享。
            saveMachinePreferences({ modelShortcuts: result.modelShortcuts });
            scheduleRealtimeOfficialPush('modelShortcuts');
            sendJson(res, 200, {
              ok: true,
              schemaVersion: 1,
              modelShortcuts: result.modelShortcuts,
            });
          } catch (err) {
            const status = Number.isInteger(err?.status) ? err.status : 500;
            sendJson(res, status, { ok: false, error: `保存模型快捷切换配置失败: ${err.message}` });
          }
          return;
        }

        if (action === 'getFamilyTiers') {
          try {
            const result = readFamilyTiers();
            sendJson(res, 200, {
              ok: true,
              schemaVersion: 1,
              familyTiers: result.familyTiers,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `读取家族三档配置失败: ${err.message}` });
          }
          return;
        }

        if (action === 'saveFamilyTiers') {
          const allowedRequestFields = new Set(['action', 'subagentPolicy', 'defaultChat', 'families']);
          if (Object.keys(body).some((key) => !allowedRequestFields.has(key))) {
            sendJson(res, 400, { ok: false, error: '保存家族三档配置失败: 请求含有不支持的字段' });
            return;
          }
          const patch = {};
          for (const key of ['subagentPolicy', 'defaultChat', 'families']) {
            if (Object.hasOwn(body, key)) patch[key] = body[key];
          }
          try {
            const result = saveFamilyTiers(patch);
            sendJson(res, 200, {
              ok: true,
              schemaVersion: 1,
              familyTiers: result.familyTiers,
              syncResult: result.syncResult,
            });
          } catch (err) {
            const status = Number.isInteger(err?.status) ? err.status : 500;
            sendJson(res, status, { ok: false, error: `保存家族三档配置失败: ${err.message}` });
          }
          return;
        }

        if (action === 'getRemoteModelCatalog') {
          const result = await remoteModelShortcuts.getRemoteModelCatalog({
            deviceId: body.deviceId,
            routeId: body.routeId,
          });
          sendRemoteModelResult(res, result);
          return;
        }

        if (action === 'selectRemoteModel') {
          const result = await remoteModelShortcuts.selectRemoteModel({
            deviceId: body.deviceId,
            routeId: body.routeId,
            sessionId: body.sessionId,
            selection: body.selection,
          });
          sendRemoteModelResult(res, result);
          return;
        }

        if (action === 'listHandoffTargets') {
          const result = await sessionHandoff.listTargets({ cwd: body.cwd });
          sendHandoffResult(res, result);
          return;
        }

        if (action === 'getHandoffModelCatalog') {
          const result = await sessionHandoff.getModelCatalog({
            deviceId: body.deviceId,
            currentProvider: body.currentProvider,
            currentModel: body.currentModel,
          });
          sendHandoffResult(res, result);
          return;
        }

        if (action === 'createAndSendNewSession') {
          const result = await sessionHandoff.createAndSendNewSession(body);
          sendHandoffResult(res, result);
          return;
        }

        if (action === 'ackPendingNavigation') {
          const result = sessionHandoff.ackPendingNavigation(body.navId);
          sendHandoffResult(res, result);
          return;
        }

        if (action === 'setLanPassword') {
          // 设置/修改局域网接入密码：已设置过时必须先验证旧密码。
          const next = typeof body.password === 'string' ? body.password : '';
          if (cfg.lanPasswordHash && !verifyLanPassword(String(body.currentPassword || ''), cfg.lanPasswordHash)) {
            sendJson(res, 400, { ok: false, error: '当前密码不正确' });
            return;
          }
          if (next.length < LAN_PASSWORD_MIN_LENGTH) {
            sendJson(res, 400, { ok: false, error: `新密码至少 ${LAN_PASSWORD_MIN_LENGTH} 位` });
            return;
          }
          cfg.lanPasswordHash = hashLanPassword(next);
          saveConfig(cfg);
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'setLanShare') {
          // 没有密码不允许开启局域网接入，避免回到免密状态。
          if (body.enabled && !cfg.lanPasswordHash) {
            sendJson(res, 400, { ok: false, error: '请先设置局域网接入密码，再开启局域网接入' });
            return;
          }
          cfg.lanShareEnabled = Boolean(body.enabled);
          saveConfig(cfg);
          if (cfg.lanShareEnabled) discovery.broadcastNow();
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'saveDevice') {
          try {
            updateSharedDevice({ id: body.id, name: body.name });
            cfg = loadConfig();
            sendJson(res, 200, await buildStateSnapshot());
          } catch (err) {
            sendJson(res, 400, { ok: false, error: `设备保存失败: ${err.message}` });
          }
          return;
        }
        if (action === 'deleteDevice') {
          try {
            const deleted = deleteSharedDevice(body.deviceId);
            if (cfg.localDeviceId === body.deviceId) {
              cfg.localDeviceId = '';
              saveConfig(cfg);
            }
            cfg = loadConfig();
            sendJson(res, deleted ? 200 : 404, deleted ? await buildStateSnapshot() : { ok: false, error: '设备不存在' });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `设备删除失败: ${err.message}` });
          }
          return;
        }
        if (action === 'setLocalDevice') {
          const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
          if (!getSharedDevices().some((device) => device.id === deviceId)) {
            sendJson(res, 400, { ok: false, error: '本机归属设备不存在' });
            return;
          }
          // 本机归属只写本地配置；局域网地址改为纯运行态公布，不再写盘污染云清单。
          cfg.localDeviceId = deviceId;
          saveConfig(cfg);
          cfg = loadConfig();
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'saveRoute' || action === 'saveRemote') {
          if (body.ephemeral === true || isRuntimeLanRouteId(body.id)) {
            const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
            if (!deviceId || !getSharedDevices().some((device) => device.id === deviceId)) {
              sendJson(res, 400, { ok: false, error: '所属设备不存在' });
              return;
            }
            const nextCreds = { ...(cfg.lanCredentials || {}) };
            const prev = nextCreds[deviceId] || {};
            const username = body.username !== undefined ? String(body.username).trim() : (prev.username || '');
            const password = body.password !== undefined && body.password !== ''
              ? String(body.password)
              : (body.clearPassword ? '' : (prev.password || ''));
            if (username || password) {
              nextCreds[deviceId] = { username, password };
              cfg.lanCredentials = nextCreds;
            } else {
              delete nextCreds[deviceId];
              if (Object.keys(nextCreds).length) cfg.lanCredentials = nextCreds;
              else delete cfg.lanCredentials;
            }
            saveConfig(cfg);
            cfg = loadConfig();
            const runtimeTarget = getEffectiveRemotes().find((route) => route.id === body.id || (route.deviceId === deviceId && route.autoDiscovered));
            if (runtimeTarget && !isLocalProbeTarget(runtimeTarget)) await remotePool.probeAll([runtimeTarget], { force: true });
            sendJson(res, 200, await buildStateSnapshot());
            return;
          }
          const existing = cfg.remotes.find((route) => route.id === body.id);
          const deviceId = typeof body.deviceId === 'string' && body.deviceId
            ? body.deviceId
            : existing?.deviceId;
          const type = body.type || body.transport || existing?.transport;
          if (!deviceId) {
            sendJson(res, 400, { ok: false, error: '请选择路径所属设备' });
            return;
          }
          let saved;
          try {
            saved = updateSharedDeviceRoute(deviceId, {
              id: body.id || existing?.id,
              type,
              url: body.url,
              username: body.username ?? existing?.username ?? '',
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: `路径保存失败: ${err.message}` });
            return;
          }
          cfg = loadConfig();
          const merged = cfg.remotes.find((route) => route.id === saved.route.id);
          if (merged) {
            const password = body.password !== undefined && body.password !== ''
              ? body.password
              : (body.clearPassword ? '' : (existing?.password ?? merged.password));
            const requestedProxy = body.proxyUrl !== undefined
              ? (typeof body.proxyUrl === 'string' ? body.proxyUrl.trim() : '')
              : (existing?.proxyUrl || merged.proxyUrl || '');
            const normalizedLocal = normalizeRemote({ ...merged, proxyUrl: requestedProxy });
            if (requestedProxy && !normalizedLocal?.proxyUrl) {
              sendJson(res, 400, { ok: false, error: 'Clash 代理地址无效：请输入 http://host:port 的 HTTP/mixed-port 地址' });
              return;
            }
            const localIndex = cfg.remotes.findIndex((route) => route.id === merged.id);
            const localRoute = { ...merged, password };
            if (normalizedLocal?.proxyUrl) localRoute.proxyUrl = normalizedLocal.proxyUrl;
            else delete localRoute.proxyUrl;
            cfg.remotes[localIndex] = localRoute;
            saveConfig(cfg);
            cfg = loadConfig();
            const updatedTarget = cfg.remotes.find((route) => route.id === merged.id);
            if (updatedTarget && !isLocalProbeTarget(updatedTarget)) await remotePool.probeAll([updatedTarget], { force: true });
          }
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'deleteRoute' || action === 'deleteRemote') {
          if (isRuntimeLanRouteId(body.id)) {
            const deviceId = typeof body.deviceId === 'string' && body.deviceId
              ? body.deviceId.trim()
              : String(body.id).slice('lan_auto_'.length);
            if (cfg.lanCredentials && deviceId && cfg.lanCredentials[deviceId]) {
              const nextCreds = { ...cfg.lanCredentials };
              delete nextCreds[deviceId];
              if (Object.keys(nextCreds).length) cfg.lanCredentials = nextCreds;
              else delete cfg.lanCredentials;
              saveConfig(cfg);
              cfg = loadConfig();
            }
            await remotePool.probeAll(getProbeableRemotes());
            sendJson(res, 200, await buildStateSnapshot());
            return;
          }
          const existing = cfg.remotes.find((route) => route.id === body.id);
          const deviceId = body.deviceId || existing?.deviceId;
          try {
            const deleted = deviceId && deleteSharedDeviceRoute(deviceId, body.id);
            if (!deleted) {
              sendJson(res, 404, { ok: false, error: '路径不存在' });
              return;
            }
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `路径删除失败: ${err.message}` });
            return;
          }
          cfg.remotes = cfg.remotes.filter((route) => route.id !== body.id);
          saveConfig(cfg);
          cfg = loadConfig();
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'confirmSession') {
          // 统一会话蓝/红灯确认入口：支持本机直接确认与远端设备确认，确认后立即刷新状态快照供顶栏消灯。
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
          const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
          const localDeviceId = runtimeBridge.getLocalDevice().deviceId;
          if (!sessionId) {
            sendJson(res, 400, { ok: false, error: '缺少 sessionId' });
            return;
          }
          let confirmed = false;
          let confirmationState;
          if (!deviceId || deviceId === 'local' || deviceId === cfg.localDeviceId || deviceId === localDeviceId) {
            confirmed = statusTracker.confirm(sessionId, body.expectedEndSeq);
            confirmationState = statusTracker.getSessionState(sessionId);
          } else {
            const result = await runtimeBridge.requestDevice(deviceId, '/dsh-au-todo/api', {
              action: 'confirmSession',
              deviceId: 'local',
              sessionId,
              ...(body.expectedEndSeq !== undefined ? { expectedEndSeq: body.expectedEndSeq } : {}),
            });
            confirmed = result?.ok === true && result.confirmed !== false;
            confirmationState = result?.state;
            await runtimeBridge.refreshDevice(deviceId);
          }
          sendJson(res, 200, { ...await buildStateSnapshot(), ok: confirmed, confirmed,
            ...(confirmationState ? { state: confirmationState } : {}),
          });
          return;
        }
        if (action === 'probeRemote') {
          // 受控远端 iframe 内确认会话后通知宿主立即重探该设备，消除 15 秒轮询延迟。
          const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
          if (deviceId) await runtimeBridge.refreshDevice(deviceId, { force: true });
          else await remotePool.probeAll(getProbeableRemotes(), { force: true });
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'discoverNow') {
          discovery.broadcastNow();
          await discovery.scanSubnet(lanBridge.getPort() || cfg.bridgePort);
          await remotePool.probeAll(getProbeableRemotes(), { force: true });
          sendJson(res, 200, await buildStateSnapshot());
          return;
        }
        if (action === 'getMenuWorkbench') {
          const { hostname } = getLocalHostInfo();
          // 打开工作台属于纯只读操作：禁止自动将本机插件写入云端清单或改写仓库快照文件。
          const services = await bgServices.listServices(Boolean(body.force));
          sendJson(res, 200, {
            ok: true,
            selfHostname: hostname,
            platformOs,
            menuSpec: loadMenuSpec(platformOs),
            runner: menuRunner.getSnapshot(),
            services,
            serviceLogs: bgServices.getLogs(),
            serviceLogsById: bgServices.getLogsById(),
            menuFavorites: resolveMenuFavorites(hostname),
            machineServiceProfiles: getMachineServiceProfiles(cfg),
            privateExtensions: listPrivateExtensionsForClient(),
            currentMachineProfile: getMachineServiceProfile(cfg, hostname),
            cloudServiceIds: getSharedCloudServiceIds(),
            dshPlugins: getSharedDshPlugins(),
            // 下发当前平台可选的 DSH 模型方案清单供工作台动态渲染。
            dshProfiles: getSelectableDshProfiles({ repoRoot: getRepoRoot(), platform: normalizePlatformOs() }),
       localDshPlugins: getLocalDshPluginInventory(),
            machineDshPluginProfiles: getMachineDshPluginProfiles(),
            currentMachineDshPluginIds: getMachineDshPluginIds(hostname),
            localBinding: localBindingSnapshot(hostname),
            // 接入包：云包 + 本机包 + 内置项的同一份视图，前端只消费这一份。
          });
          return;
        }
        if (action === 'extAction') {
          const reqAbort = new AbortController();
          req.on('close', () => {
            if (!res.writableEnded) reqAbort.abort(new Error('客户端已取消请求'));
          });
          const result = await invokePrivateExtensionAction(
            body.extId,
            body.subAction,
            body.payload && typeof body.payload === 'object' ? body.payload : {},
            {
              ctx,
              cfg,
              platformOs: normalizePlatformOs(),
              getLocalHostInfo,
              fromPreviewBridge: Boolean(body.fromPreviewBridge),
              signal: reqAbort.signal,
              llm: injectedHostLlm,
              getModelCatalog: (opts = {}) => sessionHandoff.getModelCatalog({ deviceId: 'local', ...(opts || {}) }),
            },
          );
          sendJson(res, result?.ok === false && result?.status ? result.status : 200, result);
          return;
        }
        if (action === 'openExtNativeSession') {
          const result = await syncExtSessionToNativeDsh(ctx, {
            extId: body.extId,
            itemId: body.itemId,
            title: body.title || '',
            cwd: body.cwd || '',
            entries: Array.isArray(body.entries) ? body.entries : null,
            preferCache: body.preferCache === true,
            modelSelection: body.modelSelection && typeof body.modelSelection === 'object' ? body.modelSelection : null,
          });
          sendJson(res, result?.ok ? 200 : 400, result);
          return;
        }
        /**
         * 切换当前使用的云备份：只改 local/active.json 指针，不动任何备份内容。
         * 切到别的电脑的备份只影响本机显示，不会去改那台电脑的任何开关。
         */
        if (action === 'switchLocalBinding') {
          const localHost = getLocalHostInfo().hostname;
          const switched = switchActiveBinding(body.machineId);
          if (!switched.ok) {
            sendJson(res, 400, { ok: false, error: `切换云备份失败: ${switched.reason}` });
            return;
          }
          bgServices.refreshRecoveryScope();
          await bgServices.waitForRecoveryMaintenanceIdle();
          const services = await bgServices.listServices(Boolean(body.force));
          sendJson(res, 200, {
            ok: true,
            machineId: switched.machineId,
            services,
            menuFavorites: resolveMenuFavorites(localHost),
            localBinding: localBindingSnapshot(localHost),
          });
          return;
        }
        if (action === 'saveMenuFavorites') {
          const localHost = getLocalHostInfo().hostname;
          if (Array.isArray(body.favorites)) {
            // 顺手刷新插件名单：收藏和插件同属「这台电脑的本机事实」，一次写盘完成。
            const saved = saveMenuFavorites(body.favorites, localHost, { plugins: getMachineDshPluginIds(localHost) });
            // 写本机绑定失败（例如目录只读）才回落到旧配置，保证这次点击不白点。
            if (!saved.ok) {
              cfg.menuFavorites = normalizeMenuFavorites(body.favorites);
              saveConfig(cfg);
            }
          }
          sendJson(res, 200, { ok: true, menuFavorites: resolveMenuFavorites(localHost) });
          return;
        }
        // Git 工作区监控（Alt+4）：默认扫描本机；若显式传入远端 deviceId 则经安全通道转发至对应机器，绝不回退本机。
        if (action === 'getGitWatchStatus') {
          const localDeviceId = runtimeBridge.getLocalDevice().deviceId;
          if (isRemoteGitWatchTarget(body.deviceId, { localDeviceId, cfgLocalDeviceId: cfg.localDeviceId })) {
            const result = await remoteGitWatch.getRemoteGitWatchStatus({
              deviceId: body.deviceId,
              routeId: body.routeId,
            });
            sendJson(res, result?.ok ? 200 : (result?.status || 502), result);
            return;
          }
          const dirs = normalizeGitWatchDirs(cfg.gitWatchDirs);
          const result = await scanGitWatchDirs(dirs, { extraIgnoreDirs: cfg.gitWatchIgnoreDirs });
          sendJson(res, 200, {
            ...result,
            actions: listGitWatchActionsForClient({}, { localActions: cfg.gitWatchActions }),
          });
          return;
        }
        if (action === 'saveGitWatchDirs') {
          const localDeviceId = runtimeBridge.getLocalDevice().deviceId;
          if (isRemoteGitWatchTarget(body.deviceId, { localDeviceId, cfgLocalDeviceId: cfg.localDeviceId })) {
            const result = await remoteGitWatch.saveRemoteGitWatchDirs({
              deviceId: body.deviceId,
              routeId: body.routeId,
              dirs: body.dirs,
            });
            sendJson(res, result?.ok ? 200 : (result?.status || 502), result);
            return;
          }
          if (!Array.isArray(body.dirs)) {
            sendJson(res, 400, { ok: false, error: 'dirs 必须为目录路径数组' });
            return;
          }
          const dirs = normalizeGitWatchDirs(body.dirs);
          cfg.gitWatchDirs = dirs;
          saveConfig(cfg);
          try {
            saveMachineSettingsBackup({ gitWatchDirs: dirs });
          } catch { /* 无同步仓库或单机备份写盘失败时，不影响本机配置生效 */ }
          const result = await scanGitWatchDirs(dirs, { extraIgnoreDirs: cfg.gitWatchIgnoreDirs });
          sendJson(res, 200, {
            ...result,
            actions: listGitWatchActionsForClient({}, { localActions: cfg.gitWatchActions }),
          });
          return;
        }
        if (action === 'runGitWatchAction') {
          const localDeviceId = runtimeBridge.getLocalDevice().deviceId;
          if (isRemoteGitWatchTarget(body.deviceId, { localDeviceId, cfgLocalDeviceId: cfg.localDeviceId })) {
            sendJson(res, 400, { ok: false, error: '独立终端动作仅支持在本机执行' });
            return;
          }
          const result = runGitWatchActionById(body.actionId, {}, { localActions: cfg.gitWatchActions });
          sendJson(res, result?.ok === false && result?.status ? result.status : 200, result);
          return;
        }
        if (action === 'runMenuCommand') {
          const out = menuRunner.executeCommand(body.code, body.params || {});
          sendJson(res, 200, { ...out, runner: menuRunner.getSnapshot() });
          return;
        }
        if (action === 'sendMenuStdin') {
          const out = menuRunner.sendStdin(body.input);
          sendJson(res, 200, { ...out, runner: menuRunner.getSnapshot() });
          return;
        }
        if (action === 'openMenuInTerminal') {
          const out = menuRunner.openInTerminal(body.code, body.params || {});
          sendJson(res, 200, { ...out, runner: menuRunner.getSnapshot() });
          return;
        }
        if (action === 'clearMenuLogs') {
          menuRunner.clearLogs(body.code);
          sendJson(res, 200, { ok: true, runner: menuRunner.getSnapshot() });
          return;
        }
        if (action === 'controlBackgroundService' || (body.serviceId && ['start', 'stop', 'restart'].includes(action))) {
          const serviceAction = body.serviceAction || (['start', 'stop', 'restart'].includes(action) ? action : body.action);
          const out = await bgServices.controlService(body.serviceId, serviceAction, {
            pid: body.pid,
            device: body.device,
            // 只有真实 UI/API 操作才抑制看门狗；自启与恢复使用各自来源。
            source: 'user',
          });
          // 启动成功后把 state.json 的 enabled 置为 true；只对已登记在本机绑定 JSON 的服务生效，
          // 未登记的服务不会因为启动一次就被接入本机。
          if (out.ok && (serviceAction === 'start' || serviceAction === 'restart')) {
            const localHost = getLocalHostInfo().hostname;
            const current = getMachineServiceProfile(cfg, localHost);
            if (!current.enabled.includes(body.serviceId)) {
              const desired = { ...current, enabled: [...current.enabled, body.serviceId] };
              updateMachineServiceProfile(cfg, localHost, desired);
              cfg = loadConfig();
            }
          }
          mirrorLocalBindingState(getLocalHostInfo().hostname);
          const services = await bgServices.listServices(true);
          sendJson(res, 200, {
            ...out,
            services,
            currentMachineProfile: getMachineServiceProfile(cfg, getLocalHostInfo().hostname),
            serviceLogs: bgServices.getLogs(),
            serviceLogsById: bgServices.getLogsById(),
          });          return;
        }
        if (action === 'runServiceDoctor') {
          const serviceId = body.serviceId || '';
          // 生命周期探针会临时 stop；暂停该服务自愈，避免并发巡检把它抢先拉起。
          const releaseRecovery = serviceId ? bgServices.suspendRecovery(serviceId) : () => {};
          try {
            if (serviceId) await bgServices.waitForRecoveryIdle(serviceId);
            const report = await runLocalServicesDoctor({
              hostname: body.hostname || getLocalHostInfo().hostname,
              serviceId,
              probeLifecycle: Boolean(body.probeLifecycle),
            });
            sendJson(res, 200, report);
          } finally {
            releaseRecovery();
          }
          return;
        }
        if (action === 'toggleCloudServiceOnCurrentMachine') {
          const localHost = getLocalHostInfo().hostname;
          const serviceId = String(body.serviceId || '').trim();
          const cloudDefinition = readCloudManifest().manifest.services?.[serviceId];
          if (!cloudDefinition) {
            sendJson(res, 400, { ok: false, error: `云清单没有服务定义：${serviceId || '(未指定)'}` });
            return;
          }
          const currentBinding = loadLocalBindings(localHost);
          const currentProfile = getMachineServiceProfile(cfg, localHost);
          const connecting = !Object.hasOwn(currentBinding.services || {}, serviceId);
          // 接入时先按端口只读识别这台电脑实际运行的文件；失败就保留云定义，绝不猜路径。
          const detectedPath = connecting ? await detectLocalServicePathByPort(cloudDefinition.port) : '';
          const localDefinition = cloudDefinitionToLocalBinding({
            ...cloudDefinition,
            ...(detectedPath ? { scriptPath: detectedPath } : {}),
          });
          // 再换算成本机事实：路径展开到本机，macOS 专属的 launcher 只在 macOS 保留。
          const changed = setLocalBindingService(
            serviceId,
            connecting ? localDefinition : null,
            localHost,
          );
          if (!changed.ok) {
            sendJson(res, 400, { ok: false, error: `本机接入保存失败: ${changed.reason}` });
            return;
          }
          const profile = updateMachineServiceProfile(cfg, localHost, {
            ...currentProfile,
            enabled: connecting
              ? [...currentProfile.enabled, serviceId]
              : currentProfile.enabled.filter((id) => id !== serviceId),
          });
          // 补上 cloud 标记：这条服务来自云清单。
          mirrorLocalBindingState(localHost);
          const services = await bgServices.listServices(true);
          sendJson(res, 200, {
            ok: true,
            serviceId,
            connected: connecting,
            services,
            currentMachineProfile: profile,
            machineServiceProfiles: getMachineServiceProfiles(cfg),
            cloudServiceIds: getSharedCloudServiceIds(),
            localBinding: localBindingSnapshot(localHost),
          });
          return;
        }
        if (action === 'saveMachineServiceProfile') {
          const localHost = getLocalHostInfo().hostname;
          const targetHost = (body.hostname || localHost || 'default').trim();
          const current = getMachineServiceProfile(cfg, targetHost);
          const desired = {
            enabled: body.profile?.enabled !== undefined ? body.profile.enabled : current.enabled,
            autoStartOnBoot: body.profile?.autoStartOnBoot !== undefined ? body.profile.autoStartOnBoot : current.autoStartOnBoot,
            autoStartOnDsh: body.profile?.autoStartOnDsh !== undefined ? body.profile.autoStartOnDsh : current.autoStartOnDsh,
          };
          const singleFlag = Object.hasOwn(body, 'serviceId');
          const updated = singleFlag
            ? updateMachineServiceFlag(cfg, targetHost, body.serviceId, body.field, body.value)
            : updateMachineServiceProfile(cfg, targetHost, desired);
          cfg = loadConfig();
          // 单项开关等待启动项同步，并分别返回“已保存”和“已应用”；旧整表接口保留后台同步。
          // macOS cloudflared 同样等待结果，缺管理员权限必须当场提示。
          let bootSync = null;
          if (targetHost.toLocaleLowerCase() === localHost.toLocaleLowerCase()) {
            if (singleFlag || (platformOs === 'darwin' && updated.enabled.includes('cloudflared'))) {
              // 开关保存与启动项落地分开回报：不能把同步失败藏在后台，仍向用户宣称已生效。
              bootSync = await syncBootStartupEntry(targetHost, updated, platformOs);
            } else {
              setTimeout(() => {
                Promise.resolve(syncBootStartupEntry(targetHost, updated, platformOs)).catch(() => {});
              }, 0);
            }
          }
          mirrorLocalBindingState(targetHost);
          sendJson(res, 200, {
            ok: true,
            hostname: targetHost,
            profile: updated,
            bootSync,
            cloudServiceIds: getSharedCloudServiceIds(),
            localStateLists: localStateLists(targetHost),
            machineServiceProfiles: getMachineServiceProfiles(cfg),
            currentMachineProfile: getMachineServiceProfile(cfg, localHost),
          });
          return;
        }
        if (action === 'removeCloudService') {
          // 只删云清单登记：本机注册、服务目录和正在运行的进程都不动。
          const localHost = getLocalHostInfo().hostname || 'default';
          try {
            // 云清单里删掉服务定义即取消「已上云」，本机接入与进程不动。
            const removed = removeCloudService(body.serviceId);
            const updated = updateMachineServiceProfile(cfg, localHost, getMachineServiceProfile(cfg, localHost));
            cfg = loadConfig();
            // 删登记同样只改云清单：启动项同步放后台，别让按钮等它。
            setTimeout(() => {
              Promise.resolve(syncBootStartupEntry(localHost, updated, platformOs)).catch(() => {});
            }, 0);
            mirrorLocalBindingState(localHost);
            const layerMap = readCloudManifestLayerMap();
            sendJson(res, 200, {
              ok: true,
              serviceId: removed.serviceId,
              hostname: localHost,
              profile: updated,
              cloudServiceIds: getSharedCloudServiceIds(),
              ...(layerMap.hasOverlay ? { cloudServiceLayers: layerMap.services } : {}),
              cloudManifestPath: removed.filePath,
              localStateLists: localStateLists(localHost),
              machineServiceProfiles: getMachineServiceProfiles(cfg),
              currentMachineProfile: getMachineServiceProfile(cfg, localHost),
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: `删除云服务失败: ${err.message}` });
          }
          return;
        }
        if (action === 'promoteLocalServiceToCloud') {
          const localHost = getLocalHostInfo().hostname || 'default';
          try {
            const promoted = promoteLocalServiceToCloud(body.serviceId, localHost);
            const updated = updateMachineServiceProfile(cfg, localHost, promoted.profile);
            cfg = loadConfig();
            setTimeout(() => {
              Promise.resolve(syncBootStartupEntry(localHost, updated, platformOs)).catch(() => {});
            }, 0);
            mirrorLocalBindingState(localHost);
            // 同步到云 = 把这条服务的字段写进云清单。
            // 路径类字段只有落在本仓库内才填相对路径，其余留空，别的电脑才用得上。
            const catalogEntry = (await bgServices.listServices(false))
              .find((item) => item.id === promoted.serviceId);
            const cloudWritten = upsertCloudService(
              catalogEntry || { id: promoted.serviceId },
              promoted.serviceId,
            );
            const layerMap = readCloudManifestLayerMap();
            sendJson(res, 200, {
              ok: true,
              serviceId: promoted.serviceId,
              hostname: localHost,
              profile: updated,
              cloudServiceIds: getSharedCloudServiceIds(),
              ...(layerMap.hasOverlay ? { cloudServiceLayers: layerMap.services } : {}),
              cloudManifestPath: cloudWritten.filePath,
              localStateLists: localStateLists(localHost),
              machineServiceProfiles: getMachineServiceProfiles(cfg),
              currentMachineProfile: getMachineServiceProfile(cfg, localHost),
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: `服务同步到云失败: ${err.message}` });
          }
          return;
        }
        if (action === 'promoteLocalDshPluginToCloud') {
          try {
            const localHost = getLocalHostInfo().hostname;
            const packageName = typeof body.package === 'string' ? body.package : '';
            // 同步到云 = 先把「这个插件」的 patch 配置块存成仓库快照，再登记云清单；
            // 快照是唯一配置来源：必须先完整写入并校验，失败时绝不更新或清空云清单的 snapshot。
            const bundle = writeLocalPluginBundle(packageName);
            const plugin = promoteLocalDshPluginToCloud(packageName, localHost, { snapshotDir: bundle.dir });
            updateMachinePlugins(getMachineDshPluginIds(localHost), localHost, {
              bundleOrder: readLocalDshBundleOrder('desktop'),
            });
            sendJson(res, 200, {
              ok: true,
              plugin,
              bundle,
              dshPlugins: getSharedDshPlugins(),
              localDshPlugins: getLocalDshPluginInventory(),
              machineDshPluginProfiles: getMachineDshPluginProfiles(),
              currentMachineDshPluginIds: getMachineDshPluginIds(localHost),
              localBinding: localBindingSnapshot(localHost),
              restartRequired: true,
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: `插件同步到云失败: ${err.message}` });
          }
          return;
        }
        if (action === 'previewRestoreMachinePlugins' || action === 'restoreMachinePlugins') {
          const localHost = getLocalHostInfo().hostname || 'default';
          const requestedMachineId = typeof body.machineId === 'string' ? body.machineId.trim() : '';
          const listed = listMachineBindings(localHost);
          const currentBindings = loadLocalBindings(localHost);
          const matchedMachine = requestedMachineId
            ? listed.items.find((item) => item.machineId === requestedMachineId)
            : listed.items.find((item) => item.active) || null;
          const targetMachineId = requestedMachineId
            ? (matchedMachine?.machineId || requestedMachineId)
            : '';
          const sharedPlugins = getSharedDshPlugins();
          // 一键还原到本地默认直接以云端公共清单（manifest.cloud.json）中的全部云插件为准；仅当显式传入 machineId 时才按机器名单过滤。
          const targetPluginIds = (requestedMachineId && matchedMachine?.plugins?.length)
            ? matchedMachine.plugins
            : sharedPlugins.map((item) => item.id);
          const targetBundleOrder = matchedMachine?.pluginBundleOrder?.length
            ? matchedMachine.pluginBundleOrder
            : (currentBindings.pluginBundleOrder || []);
          const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');

          if (action === 'previewRestoreMachinePlugins') {
            try {
              const preview = previewPluginRestore({
                dshHome,
                profile: 'desktop',
                dshProfile: typeof body.dshProfile === 'string' ? body.dshProfile : '',
                plugins: sharedPlugins,
                selectedIds: targetPluginIds,
                bundleOrder: targetBundleOrder,
                requireSnapshots: true,
              });
              if (!preview.ok) {
                sendJson(res, 500, { ...preview, ok: false, error: `生成恢复预览失败: ${preview.error}` });
                return;
              }
              sendJson(res, 200, {
                ok: true,
                machineId: targetMachineId,
                preview,
              });
            } catch (err) {
              sendJson(res, 500, { ok: false, error: `生成恢复预览失败: ${err.message}` });
            }
            return;
          }

          try {
            const sync = await syncDshPlugins({
              dshHome,
              profile: 'desktop',
              dshProfile: typeof body.dshProfile === 'string' ? body.dshProfile : '',
              machineName: localHost,
              plugins: sharedPlugins,
              selectedIds: targetPluginIds,
              bundleOrder: targetBundleOrder,
              requireSnapshots: true,
            });
            if (!sync.ok) {
              sendJson(res, 500, {
                ...sync,
                ok: false,
                error: `按备份恢复插件失败: ${sync.error}`,
                results: sync.results || [],
                errors: sync.errors || [],
              });
              return;
            }
            const currentIds = getMachineDshPluginIds(localHost);
            updateMachinePlugins(currentIds, localHost, { bundleOrder: targetBundleOrder });
            sendJson(res, 200, {
              ...sync,
              ok: true,
              machineId: targetMachineId,
              results: sync.results || [],
              errors: sync.errors || [],
              partialFailure: Boolean(sync.partialFailure),
              restartRequired: Boolean(sync.restartRequired),
              dshPlugins: getSharedDshPlugins(),
              localDshPlugins: getLocalDshPluginInventory(),
              machineDshPluginProfiles: getMachineDshPluginProfiles(),
              currentMachineDshPluginIds: currentIds,
              localBinding: localBindingSnapshot(localHost),
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `按备份恢复插件失败: ${err.message}` });
          }
          return;
        }
        if (action === 'removeCloudDshPlugin') {
          // 从云清单删除：摘定义、清各电脑名单引用、删仓库里的配置快照目录；不卸载本机插件。
          try {
            const removed = removeCloudDshPlugin(body.pluginId);
            sendJson(res, 200, {
              ok: true,
              plugin: removed.plugin,
              removedDefinition: removed.removedDefinition,
              removedBundle: removed.removedBundle,
              cloudManifestPath: removed.cloudManifestPath,
              dshPlugins: getSharedDshPlugins(),
              localDshPlugins: getLocalDshPluginInventory(),
              machineDshPluginProfiles: getMachineDshPluginProfiles(),
              restartRequired: false,
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: `删除云插件失败: ${err.message}` });
          }
          return;
        }
        if (action === 'runPluginsDoctor') {
          const report = await runPluginsDoctor({ dshHome: process.env.DSH_HOME || join(homedir(), '.dsh') });
          // 体检失败也是有效诊断结果，不把完整报告丢成一个通用 HTTP 错误。
          sendJson(res, 200, { ok: true, report });
          return;
        }
        if (action === 'syncCloudPluginToCurrentMachine') {
          const localHost = getLocalHostInfo().hostname;
          const pluginId = typeof body.pluginId === 'string' ? body.pluginId : '';
          const plugin = getSharedDshPlugins().find((item) => item.id === pluginId);
          if (!plugin) {
            sendJson(res, 400, { ok: false, error: '该插件不在项目云清单中' });
            return;
          }
          try {
            // 接入只应用当前插件的云快照，不能让其它云插件的安装/版本问题阻断它。
            const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
            const sync = await applySingleDshPluginState({
              dshHome,
              profile: 'desktop',
              dshProfile: typeof body.dshProfile === 'string' ? body.dshProfile : '',
              machineName: localHost,
              plugins: getSharedDshPlugins(),
              pluginId,
              enabled: true,
              requireSnapshots: true,
            });
            if (!sync.ok) {
              sendJson(res, 500, { ...sync, ok: false, error: `插件接入失败: ${sync.error}`, results: sync.results || [] });
              return;
            }
            // 单插件应用后再读取最终启用名单，保留其它已接入插件。
            const selectedIds = getMachineDshPluginIds(localHost);
            updateMachinePlugins(selectedIds, localHost);
            sendJson(res, 200, {
              ...sync,
              ok: true,
              plugin,
              results: sync.results,
              dshPlugins: getSharedDshPlugins(),
              localDshPlugins: getLocalDshPluginInventory(),
              machineDshPluginProfiles: getMachineDshPluginProfiles(),
              currentMachineDshPluginIds: selectedIds,
              restartRequired: sync.restartRequired,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `同步到当前电脑失败: ${err.message}` });
          }
          return;
        }
        if (action === 'unlinkCloudPluginFromCurrentMachine') {
          const localHost = getLocalHostInfo().hostname || 'default';
          const pluginId = typeof body.pluginId === 'string' ? body.pluginId : '';
          const plugin = getSharedDshPlugins().find((item) => item.id === pluginId);
          if (!plugin) {
            sendJson(res, 400, { ok: false, error: '该插件不在项目云清单中' });
            return;
          }
          try {
            // 取消接入只停用当前目标，不能借机安装或升级名单里的其它云插件。
            const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
            const sync = await applySingleDshPluginState({
              dshHome,
              profile: 'desktop',
              machineName: localHost,
              plugins: getSharedDshPlugins(),
              pluginId,
              enabled: false,
              requireSnapshots: true,
            });
            if (!sync.ok) {
              sendJson(res, 500, { ...sync, ok: false, error: `插件取消接入失败: ${sync.error}`, results: sync.results || [] });
              return;
            }
            // 跳过的取消操作没有改变 Profile，不能额外摘掉备份中的插件 ID。
            const selectedIds = getMachineDshPluginIds(localHost);
            updateMachinePlugins(selectedIds, localHost);
            sendJson(res, 200, {
              ...sync,
              ok: true,
              plugin,
              dshPlugins: getSharedDshPlugins(),
              localDshPlugins: getLocalDshPluginInventory(),
              machineDshPluginProfiles: getMachineDshPluginProfiles(),
              // 客户端立刻用最终名单重绘，不能等可能较慢的工作台刷新。
              currentMachineDshPluginIds: selectedIds,
              restartRequired: sync.restartRequired,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `插件取消接入失败: ${err.message}` });
          }
          return;
        }
        if (action === 'saveMachineDshPluginProfile') {
          const localHost = getLocalHostInfo().hostname || 'default';
          const requestedHost = (body.hostname || localHost).trim();
          if (requestedHost.toLocaleLowerCase() !== localHost.toLocaleLowerCase()) {
            sendJson(res, 403, { ok: false, error: '云插件接入只能由目标电脑本机管理' });
            return;
          }
          try {
            // 本机自主管理：勾选结果直接应用到本机 DSH Profile，不再写跨机器名单。
            const selectedIds = (Array.isArray(body.pluginIds) ? body.pluginIds : [])
              .filter((id) => typeof id === 'string');
            const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
            const sync = await syncDshPlugins({
              dshHome,
              profile: 'desktop',
              dshProfile: typeof body.dshProfile === 'string' ? body.dshProfile : '',
              machineName: localHost,
              plugins: getSharedDshPlugins(),
              selectedIds,
              requireSnapshots: true,
            });
            if (!sync.ok) {
              sendJson(res, 500, { ...sync, ok: false, error: `插件应用失败: ${sync.error}`, results: sync.results || [] });
              return;
            }
            // 部分失败或跳过时，备份记录读最终事实，不能把未应用的勾选写成成功。
            const currentIds = getMachineDshPluginIds(localHost);
            updateMachinePlugins(currentIds, localHost);
            sendJson(res, 200, {
              ...sync,
              ok: true,
              hostname: localHost,
              dshPluginIds: currentIds,
              machineDshPluginProfiles: getMachineDshPluginProfiles(),
              currentMachineDshPluginIds: currentIds,
              restartRequired: sync.restartRequired,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: `插件配置应用失败: ${err.message}` });
          }
          return;
        }

        // 未匹配任何 action 时的兜底返回
        sendJson(res, 200, {
          ...await buildStateSnapshot(),
          clientIpVersion: resolveRequestIpVersion(req),
        });
      },
    });
      globalThis.__dshAuDisposeRoute = disposeRoute;
    } catch {}

    // 待办面板的服务端路由随 dsh-au 一起注册；关闭开关时该路径回 404。
    const disposeTodoRoutes = registerTodoRoutes({
      server,
      bridge: runtimeBridge,
      isEnabled: () => cfg.features.todo,
      isFullAccessByDefault: () => Boolean(cfg.features?.fullAccessByDefault),
      checkRequest: (req) => getConnectionRejection(hostCtx, req) ?? getConnectionRejection(ctx, req),
      onMutated(_action, body) {
        notifySseStateChanged('todo', typeof body?.deviceId === 'string' ? body.deviceId : '');
      },
    });

    hostCtx.effect(() => () => {
      clearInterval(maintenanceTimer);
      if (sseBroadcastTimer) {
        clearTimeout(sseBroadcastTimer);
        sseBroadcastTimer = null;
      }
      if (sseHeartbeatTimer) {
        clearInterval(sseHeartbeatTimer);
        sseHeartbeatTimer = null;
      }
      pendingSseReasons.clear();
      pendingSseDeviceIds.clear();
      try { unsubscribeTrackerChange?.(); } catch {}
      for (const client of [...sseClients]) {
        sseClients.delete(client);
        try { client.res.end(); } catch {}
      }
      notifySseStateChanged = () => {};
      void bgServices.disposeRecovery();
      disposeTodoRoutes();
      if (typeof disposeRoute === 'function') {
        try { disposeRoute(); } catch {}
        if (globalThis.__dshAuDisposeRoute === disposeRoute) {
          globalThis.__dshAuDisposeRoute = null;
        }
      }
      if (typeof disposeConnectRoute === 'function') {
        try { disposeConnectRoute(); } catch {}
        if (globalThis.__dshAuDisposeConnectRoute === disposeConnectRoute) {
          globalThis.__dshAuDisposeConnectRoute = null;
        }
      }
      if (typeof disposeEventsRoute === 'function') {
        try { disposeEventsRoute(); } catch {}
        if (globalThis.__dshAuDisposeEventsRoute === disposeEventsRoute) {
          globalThis.__dshAuDisposeEventsRoute = null;
        }
      }
      discovery.stop();
      lanBridge.stop();
      remotePool.stopAll();
      if (activeWebServer === server) activeWebServer = null;
      destroyUpstreamAgents();
      statusTracker.dispose();
      sessionPreloadCache.dispose();
      if (globalThis.__dshAuBridge === runtimeBridge) delete globalThis.__dshAuBridge;
      if (globalThis.__dshAuNotifyScreenLock === syncScreenLockConnections) delete globalThis.__dshAuNotifyScreenLock;
      if (globalThis[HOST_APPLY_LOCK]) delete globalThis[HOST_APPLY_LOCK];
    }, 'dsh-au: lifecycle');
  });
}
