    // 待办面板（原 dsh-au-todo 客户端）。包进 IIFE 隔离同名标识；协议名与存储键保持不变。
    const todoClient = (() => {
      'use strict';
      const React = require('react');
      const ReactDOM = require('react-dom');
      const h = React.createElement;
      const { useCallback, useEffect, useRef, useState } = React;
      let NativeStateDot = null;
      try {
        const uiPrimitives = require('@deepseek-ai/dsh-client-ui-primitives');
        NativeStateDot = uiPrimitives?.StateDot || null;
      } catch {}

      const SELECT_SESSION_MESSAGE = 'dsh-au-todo:select-session';
      const REMOTE_SESSIONS_META_MESSAGE = 'dsh-au-todo:remote-sessions-meta';
      const DEVICE_SELECT_EVENT = 'dsh-au:select-device';
      const RECENT_STATE_CHANGED_EVENT = 'dsh-au:recent-state-changed';
      const CONTROLLED_FRAME_PREFIX = 'dsh-au-controlled:';
      const CLIENT_LOCK = '__dshAuTodoClientApplyActive';
      const RECENT_COLLAPSED_KEY = 'dsh-au.recent-group-collapsed-v1';
      const RECENT_REVIEWING_COLLAPSED_KEY = 'dsh-au.recent-reviewing-collapsed-v1';
      const RECENT_ROOT_ATTR = 'data-dsh-au-recent-group';
      const RECENT_SELECTED_ATTR = 'data-dsh-au-recent-selected';
      // 动态活跃区默认展示条数与「展开其余」步长，与 DSH 原生侧栏 5 条/组保持一致。
      const RECENT_DYNAMIC_LIMIT = 5;
      const RECENT_DYNAMIC_STEP = 5;
      const RECENT_POLL_INTERVAL_MS = 6000;
      const RECENT_SSE_POLL_INTERVAL_MS = 20000;
      // 略大于服务端 20s 慢设备 SWR 窗口，确保远端写操作后的旧快照/慢补刷无法把乐观态打回原形。
      const RECENT_OPTIMISTIC_OVERRIDE_TTL_MS = 25000;
      const remoteSessionMetaCache = new Map();
      const locallyConfirmedRemoteSessions = new Map();
      // 完成状态由最近分组和全局快捷键共享；旧列表与旧探针不能把刚移出的会话补回来。
      const completedTodoSessions = new Map();
      // 统一乐观覆写层（pinned / priority / reviewing / note）：叠在所有 getState/SSE/14a 快照之上，直到服务端确认一致或明确失败回滚。
      const pendingRecentOverrides = new Map();
      let todoCompletionRevision = 0;
      let todoMutationEpoch = 0;
      let authoritativeTodoDeviceIds = new Set();
      const todoCompletionKey = (card) => `${card.deviceId}:${card.sessionId}`;
      const pendingRemoteSelections = new Map();
      let openWorkspaceSession = null;
      let suppressAutoScrollUntil = 0;
      let recentCollapsed = (() => {
        try { return localStorage.getItem(RECENT_COLLAPSED_KEY) === '1'; } catch { return false; }
      })();
      const recentCollapsedListeners = new Set();
      let recentReviewingCollapsed = (() => {
        try { return localStorage.getItem(RECENT_REVIEWING_COLLAPSED_KEY) === '1'; } catch { return false; }
      })();
      const recentReviewingCollapsedListeners = new Set();
      let recentFocusSeq = 0;
      const recentFocusListeners = new Set();
      const recentRevealListeners = new Set();

      /** 统一复用右下角全局 Toast，不再另渲染宿主原生居中 Toast。 */
      function showTodoCycleNotice(text, status = 'info') {
        showGlobalToast({ message: text, status });
      }

      /** 持久化侧栏「最近」分组折叠状态，并通知订阅组件同步展开/收起。 */
      function setRecentCollapsed(next) {
        const collapsed = Boolean(next);
        if (recentCollapsed === collapsed) return;
        recentCollapsed = collapsed;
        try { localStorage.setItem(RECENT_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch {}
        for (const listener of [...recentCollapsedListeners]) listener(collapsed);
      }

      function useRecentCollapsed() {
        const [collapsed, setCollapsed] = useState(recentCollapsed);
        useEffect(() => {
          recentCollapsedListeners.add(setCollapsed);
          return () => recentCollapsedListeners.delete(setCollapsed);
        }, []);
        return [collapsed, setRecentCollapsed];
      }

      /** 切换「最近」分组折叠/展开，并触发滚到侧栏顶部与视觉聚焦。 */
      function toggleRecentGroupCollapsedAndFocus() {
        setRecentCollapsed(!recentCollapsed);
        recentFocusSeq += 1;
        for (const listener of [...recentFocusListeners]) listener(recentFocusSeq);
      }

      function RecentClockIcon() {
        return h(AuManagedIcon, { id: 'auTimer', size: 14 });
      }

      function RecentChevronIcon() {
        return h(AuManagedIcon, { id: 'navChevronRight', size: 10 });
      }

      function RecentPinIcon({ size = 11 } = {}) {
        return h(AuManagedIcon, { id: 'actionPin', size });
      }

      function RecentExportIcon({ size = 12 } = {}) {
        return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'tray', d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
          h('polyline', { key: 'arrow', points: '7 10 12 15 17 10' }),
          h('line', { key: 'stem', x1: 12, y1: 15, x2: 12, y2: 3 }),
        ]);
      }

      function RecentCheckIcon() {
        return h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('polyline', { key: 'c', points: '20 6 9 17 4 12' }),
        ]);
      }

      function RecentPlusIcon() {
        return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'a', d: 'M12 5v14M5 12h14' }),
        ]);
      }

      function RecentEditIcon() {
        return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'a', d: 'M12 20h9' }),
          h('path', { key: 'b', d: 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z' }),
        ]);
      }

      function RecentReviewIcon({ size = 13 } = {}) {
        return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'a', d: 'M9 11l3 3L22 4' }),
          h('path', { key: 'b', d: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' }),
        ]);
      }

      function RecentNoteIcon({ size = 12 } = {}) {
        return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'a', d: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' }),
          h('polyline', { key: 'b', points: '14 3 14 9 20 9' }),
          h('line', { key: 'c', x1: 8, y1: 13, x2: 16, y2: 13 }),
          h('line', { key: 'd', x1: 8, y1: 17, x2: 13, y2: 17 }),
        ]);
      }

      /** 持久化「待验收」子分区折叠状态，并通知监听组件同步展开/折叠。 */
      function setRecentReviewingCollapsed(next) {
        const collapsed = Boolean(next);
        if (recentReviewingCollapsed === collapsed) return;
        recentReviewingCollapsed = collapsed;
        try { localStorage.setItem(RECENT_REVIEWING_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch {}
        for (const listener of [...recentReviewingCollapsedListeners]) listener(collapsed);
      }

      function useRecentReviewingCollapsed() {
        const [collapsed, setCollapsed] = useState(recentReviewingCollapsed);
        useEffect(() => {
          recentReviewingCollapsedListeners.add(setCollapsed);
          return () => recentReviewingCollapsedListeners.delete(setCollapsed);
        }, []);
        return [collapsed, setRecentReviewingCollapsed];
      }

      let recentHostCtx = null;

      function normalizeRecentDirKey(rawPath) {
        return String(rawPath || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      }

      function isRealWorkspaceIdValue(workspaceId) {
        if (typeof workspaceId !== 'string') return false;
        const trimmed = workspaceId.trim();
        if (!trimmed) return false;
        return trimmed !== 'default' && trimmed !== 'default-workspace' && !trimmed.startsWith('cwd:') && !trimmed.startsWith('ws:');
      }

      /** 按「最近」条目对应的设备与工作区/目录新开空白对话（支持本机与远端设备）。 */
      async function startNewSessionForRecentCard(card, { isLocal, ctx = recentHostCtx } = {}) {
        if (!card) return { ok: false, error: '缺少对话信息' };
        const rwHelpers = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient.helpers : null;
        const cardLocal = typeof isLocal === 'boolean' ? isLocal : isLocalCard(card, globalLocalDeviceId);
        const cardCwd = typeof card.cwd === 'string' ? card.cwd.trim() : '';
        const cardWsId = typeof card.workspaceId === 'string' ? card.workspaceId.trim() : '';

        if (!cardLocal) {
          const rwStore = rwHelpers?.store;
          const nativeEntry = card.sessionId ? rwStore?.nativeSessionById?.get?.(card.sessionId) : null;
          let targetWs = nativeEntry?.ws || null;
          if (!targetWs && typeof rwHelpers?.rebuildNativeRemoteRegistry === 'function') {
            const visible = rwHelpers.rebuildNativeRemoteRegistry()?.visible || [];
            const normCwd = normalizeRecentDirKey(cardCwd);
            targetWs = visible.find((w) => w?.deviceId === card.deviceId && (
              (isRealWorkspaceIdValue(cardWsId) && w.workspaceId === cardWsId)
              || (normCwd && normalizeRecentDirKey(w.path) === normCwd)
            )) || visible.find((w) => w?.deviceId === card.deviceId && card.workspace && w.title === card.workspace) || null;
          }
          if (!targetWs) {
            targetWs = {
              deviceId: card.deviceId,
              deviceName: card.deviceName || card.deviceId || '远程设备',
              workspaceId: isRealWorkspaceIdValue(cardWsId) ? cardWsId : 'default',
              path: cardCwd,
              title: card.workspace || workspaceNameFromCwd(cardCwd) || '默认工作区',
              sessions: [],
            };
          }
          if (typeof rwHelpers?.activateRemoteWorkspace === 'function') {
            rwHelpers.activateRemoteWorkspace(targetWs, { createNew: true });
            return { ok: true, isLocal: false, workspace: targetWs };
          }
          return { ok: false, error: '远端工作区控制器未就绪' };
        }

        // 本机对话：优先匹配真实 workspaceId / 会话归属工作区 / 同目录工作区，再调用原生 uiWorkspace.startSession
        const hostCtx = ctx || rwHelpers?.store?.hostCtx || null;
        const uiWorkspace = safeReadCtxService(hostCtx, 'uiWorkspace');
        const workspacesSvc = safeReadCtxService(hostCtx, 'workspaces') || uiWorkspace?.workspaces || null;
        const sessionsSvc = safeReadCtxService(hostCtx, 'sessions') || uiWorkspace?.sessions || null;
        const wsList = workspacesSvc?.list || workspacesSvc || null;
        const rawWsSnap = (typeof wsList?.__dshAuOrigGetSnapshot === 'function'
          ? wsList.__dshAuOrigGetSnapshot()
          : wsList?.getSnapshot?.()) || {};
        const localWsItems = (Array.isArray(rawWsSnap?.items) ? rawWsSnap.items : []).filter(
          (w) => w && !w.__dshAuRemote && !w.__dshAuExtWorkspace && !String(w.workspaceId || '').startsWith('dsh-au-')
        );
        const sessSnap = (typeof sessionsSvc?.list?.__dshAuOrigGetSnapshot === 'function'
          ? sessionsSvc.list.__dshAuOrigGetSnapshot()
          : sessionsSvc?.list?.getSnapshot?.()) || {};
        const sessRow = card.sessionId ? sessSnap?.byId?.[card.sessionId] : null;
        const effectiveCwd = cardCwd || String(sessRow?.cwd || sessRow?.projections?.values?.workingDirectory || '').trim();
        const normCwd = normalizeRecentDirKey(effectiveCwd);

        let targetWsId = '';
        const wsIdOf = (w) => String(w?.workspaceId || w?.id || '').trim();
        const matchedWs = (isRealWorkspaceIdValue(cardWsId) && localWsItems.find((w) => wsIdOf(w) === cardWsId))
          || (card.sessionId && localWsItems.find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(card.sessionId)))
          || (normCwd && localWsItems.find((w) => normalizeRecentDirKey(w.path || w.cwd) === normCwd))
          || null;
        if (matchedWs) {
          targetWsId = wsIdOf(matchedWs);
        } else if (isRealWorkspaceIdValue(cardWsId)) {
          targetWsId = cardWsId;
        } else if (effectiveCwd && typeof workspacesSvc?.create === 'function') {
          try {
            const createdWs = await workspacesSvc.create({ path: effectiveCwd });
            const resolved = String(createdWs?.workspaceId || createdWs?.id || createdWs?.workspace?.workspaceId || createdWs?.workspace?.id || '').trim();
            if (isRealWorkspaceIdValue(resolved)) targetWsId = resolved;
          } catch {}
        }

        window.dispatchEvent?.(new CustomEvent(DEVICE_SELECT_EVENT, { detail: { deviceId: 'local', reason: 'recent-new-session' } }));
        if (targetWsId && typeof uiWorkspace?.startSession === 'function') {
          uiWorkspace.startSession(targetWsId);
          return { ok: true, isLocal: true, workspaceId: targetWsId, cwd: effectiveCwd };
        }
        if (effectiveCwd && typeof sessionsSvc?.create === 'function') {
          try {
            const created = await sessionsSvc.create({ cwd: effectiveCwd });
            const newSid = created?.sessionId || created?.id || created?.value?.sessionId || '';
            if (newSid) {
              openNativeSession(newSid);
              return { ok: true, isLocal: true, sessionId: newSid, cwd: effectiveCwd };
            }
          } catch {}
        }
        if (typeof uiWorkspace?.startSession === 'function') {
          uiWorkspace.startSession();
          return { ok: true, isLocal: true, cwd: effectiveCwd };
        }
        return { ok: false, error: '当前页面未就绪新建对话服务' };
      }

      /** 对齐 DSH 原生会话重命名链路：本机走 sessions.using(...).rename，远端同步受控端与服务端 RPC。 */
      async function renameRecentSession(card, nextTitle, { isLocal, ctx = recentHostCtx } = {}) {
        if (!card?.sessionId) return { ok: false, error: '缺少对话 ID' };
        const cleanTitle = String(nextTitle || '').trim();
        if (!cleanTitle) return { ok: false, error: '对话名称不能为空' };
        const prevTitle = String(card.title || '').trim();
        if (cleanTitle === prevTitle) return { ok: true, unchanged: true, title: cleanTitle };

        const rwHelpers = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient.helpers : null;
        const cardLocal = typeof isLocal === 'boolean' ? isLocal : isLocalCard(card, globalLocalDeviceId);

        if (!cardLocal) {
          const rwStore = rwHelpers?.store;
          const nativeEntry = rwStore?.nativeSessionById?.get?.(card.sessionId);
          const targetWs = nativeEntry?.ws || {
            deviceId: card.deviceId,
            deviceName: card.deviceName || card.deviceId || '远程设备',
            workspaceId: card.workspaceId || 'default',
            path: card.cwd || '',
            title: card.workspace || '默认工作区',
          };
          rwStore?.sessionTitleOverrides?.set?.(card.sessionId, cleanTitle);
          rwHelpers?.notifyStoreListeners?.();
          const prevMeta = remoteSessionMetaCache.get(card.sessionId);
          remoteSessionMetaCache.set(card.sessionId, {
            sessionId: card.sessionId,
            title: cleanTitle,
            summary: prevMeta?.summary || card.summary || '',
            workspace: prevMeta?.workspace || card.workspace || '',
            updatedAt: Number(card.updatedAt) || Date.now(),
          });
          try {
            if (typeof rwHelpers?.executeRemoteEntityActionOnPeer === 'function') {
              rwHelpers.executeRemoteEntityActionOnPeer(targetWs, {
                entityAction: 'renameSession',
                sessionId: card.sessionId,
                title: cleanTitle,
              });
            } else {
              const res = await callApi('remoteEntityAction', {
                deviceId: card.deviceId,
                entityAction: 'renameSession',
                sessionId: card.sessionId,
                title: cleanTitle,
              });
              if (res?.ok === false) throw new Error(res.error || '远端重命名失败');
            }
            return { ok: true, isLocal: false, title: cleanTitle };
          } catch (error) {
            if (prevTitle) rwStore?.sessionTitleOverrides?.set?.(card.sessionId, prevTitle);
            else rwStore?.sessionTitleOverrides?.delete?.(card.sessionId);
            rwHelpers?.notifyStoreListeners?.();
            return { ok: false, error: error?.message || '远端重命名失败' };
          }
        }

        // 本机会话：对齐 DSH 原生 WorkspaceBrowser 的 sessions.using(id, { source: 'workspaceOperation' }, ...)
        const hostCtx = ctx || rwHelpers?.store?.hostCtx || null;
        const uiWorkspace = hostCtx?.get?.('uiWorkspace') || hostCtx?.uiWorkspace || null;
        const sessionsSvc = hostCtx?.get?.('sessions') || hostCtx?.sessions || uiWorkspace?.sessions || null;
        try {
          if (typeof sessionsSvc?.using === 'function') {
            const res = await sessionsSvc.using(
              card.sessionId,
              { source: 'workspaceOperation' },
              (reference) => reference?.binding?.session?.rename?.(cleanTitle),
            );
            if (res && res.ok === false) {
              throw new Error(res?.error?.message || res?.error || '重命名失败');
            }
            return { ok: true, isLocal: true, title: cleanTitle };
          }
          if (typeof sessionsSvc?.binding === 'function') {
            const liveSess = sessionsSvc.binding(card.sessionId)?.session;
            if (typeof liveSess?.rename === 'function') {
              const res = await liveSess.rename(cleanTitle);
              if (res && res.ok === false) throw new Error(res?.error?.message || res?.error || '重命名失败');
              return { ok: true, isLocal: true, title: cleanTitle };
            }
          }
          if (typeof sessionsSvc?.rename === 'function') {
            const res = await sessionsSvc.rename(card.sessionId, cleanTitle);
            if (res && res.ok === false) throw new Error(res?.error?.message || res?.error || '重命名失败');
            return { ok: true, isLocal: true, title: cleanTitle };
          }
          return { ok: false, error: '当前页面未就绪会话重命名服务' };
        } catch (error) {
          return { ok: false, error: error?.message || '重命名失败' };
        }
      }

      // 几何居中的 24x24 刷新图标，圆心定位于 (12, 12)，半径 8，避免图标偏向按钮右下角
      function TodoRefreshIcon() {
        return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'arc', d: 'M20 12a8 8 0 1 1-2.34-5.66' }),
          h('path', { key: 'arrow', d: 'M20 4v4.5h-4.5' }),
        ]);
      }

      /** 从 DSH 官方 sessions.list 读取当前选中会话（优先 snap.current，回退唯一 mainView 引用），不依赖任何侧栏 DOM 属性。 */
      function selectedSessionSource(sessions) {
        const list = sessions?.list;
        const getSnapshot = () => {
          const snap = list?.getSnapshot?.() || {};
          if (typeof snap.current === 'string' && snap.current) return snap.current;
          const rows = Object.values(snap.byId || {});
          const matched = rows.find((row) => (row?.retainedBy?.mainView ?? 0) > 0);
          return matched?.id || matched?.sessionId || '';
        };
        return {
          getSnapshot,
          get: getSnapshot,
          subscribe(listener) {
            if (typeof list?.subscribe !== 'function') return () => {};
            return list.subscribe((arg) => {
              const next = typeof arg === 'string' && arg ? arg : getSnapshot();
              listener(next);
            });
          },
        };
      }

      function isControlledFrame() {
        try {
          if (window.top && window.top !== window) return true;
        } catch {
          return true;
        }
        return typeof window.name === 'string' && window.name.startsWith(CONTROLLED_FRAME_PREFIX);
      }

      function ensureStyles() {
        // 侧栏「最近」分组样式已统一收敛到 02-styles.js，避免重复注入硬编码深色浮动面板样式。
      }

      /** 同源 API 失败必须显式抛出，避免公网入口路由异常被误呈现为“空列表”。 */
      async function callApi(action, payload = {}) {
        // 复用并发中的 getState 请求，避免多模块重复发起网络与磁盘扫描
        if (action === 'getState' && typeof window !== 'undefined' && window.__dshAuTodoGetStateInFlight) {
          return window.__dshAuTodoGetStateInFlight;
        }

        const requestPromise = (async () => {
          const response = await fetch('/dsh-au-todo/api', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
          });
          let data;
          try { data = await response.json(); } catch { throw new Error(`接口返回了非 JSON 内容（HTTP ${response.status}）`); }
          if (!response.ok || data?.ok === false) throw new Error(data?.error || `接口请求失败（HTTP ${response.status}）`);
          if (action === 'getState' && typeof window !== 'undefined') {
            // 缓存最新待办数据并广播事件，供 14-todo 与 14a-remote-workspaces 共享，无重复请求
            window.__dshAuLastTodoStateData = data;
            if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
              window.dispatchEvent(new CustomEvent('dsh-au:todo-state-data', { detail: data }));
            }
          }
          return data;
        })();

        if (action === 'getState' && typeof window !== 'undefined') {
          window.__dshAuTodoGetStateInFlight = requestPromise;
          try {
            return await requestPromise;
          } finally {
            if (window.__dshAuTodoGetStateInFlight === requestPromise) {
              window.__dshAuTodoGetStateInFlight = null;
            }
          }
        }

        return requestPromise;
      }

      function formatCompactRecentTime(timestamp) {
        const seconds = Math.max(0, Math.floor((Date.now() - Number(timestamp || Date.now())) / 1000));
        if (seconds < 60) return '刚刚';
        if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
        if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
        return `${Math.floor(seconds / 86400)}d`;
      }

      const TODO_RECENT_WINDOW_MS = 48 * 60 * 60 * 1000;
      const RECENT_HIGH_PRIORITIES = new Set(['P0', 'P1', 'P2']);

      function normalizeRecentPriority(priority) {
        return RECENT_HIGH_PRIORITIES.has(priority) ? priority : '';
      }

      function isPinnedOrHighPriority(card) {
        return Boolean(card && (card.pinned === true || normalizeRecentPriority(card.priority)));
      }

      function isActiveCardStatus(status) {
        return status === 'busy' || status === 'running' || status === 'waiting' || status === 'error' || status === 'done';
      }

      /** 将「最近分组」卡片状态映射为 DSH 原生 StateDot 的 state 与中文提示；空闲态返回 null 不显示灯。 */
      function resolveRecentNativeStatusDot(status) {
        if (status === 'busy' || status === 'running') return { state: 'ongoing', label: '运行中' };
        if (status === 'done') return { state: 'done', label: '已完成未读' };
        if (status === 'waiting') return { state: 'warning', label: '等待处理' };
        if (status === 'error') return { state: 'error', label: '执行报错' };
        return null;
      }

      /** 计算点击「展开其余」后的下一批动态可见条数（每次按步长递增，直到覆盖全部）。 */
      function getNextRecentDynamicLimit(currentLimit, totalCount, step = RECENT_DYNAMIC_STEP, baseLimit = RECENT_DYNAMIC_LIMIT) {
        const safeBase = Math.max(1, Number(baseLimit) || RECENT_DYNAMIC_LIMIT);
        const safeStep = Math.max(1, Number(step) || RECENT_DYNAMIC_STEP);
        const safeCurrent = Math.max(safeBase, Number(currentLimit) || safeBase);
        const safeTotal = Math.max(0, Number(totalCount) || 0);
        if (safeCurrent >= safeTotal) return safeCurrent;
        return Math.min(safeTotal, safeCurrent + safeStep);
      }

      /** 外部定位某条动态对话时，仅将可见条数按步长向上抬升到刚好覆盖该条，不一次性全铺开。 */
      function getRevealRecentDynamicLimit(currentLimit, targetIndex, step = RECENT_DYNAMIC_STEP, baseLimit = RECENT_DYNAMIC_LIMIT) {
        const safeBase = Math.max(1, Number(baseLimit) || RECENT_DYNAMIC_LIMIT);
        const safeStep = Math.max(1, Number(step) || RECENT_DYNAMIC_STEP);
        const safeCurrent = Math.max(safeBase, Number(currentLimit) || safeBase);
        if (!Number.isInteger(targetIndex) || targetIndex < 0) return safeCurrent;
        const required = targetIndex + 1;
        if (required <= safeCurrent) return safeCurrent;
        const batches = Math.ceil((required - safeBase) / safeStep);
        return safeBase + batches * safeStep;
      }

      function todoTimestamp(value) {
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (typeof value === 'string' && value.trim()) {
          const numeric = Number(value);
          if (Number.isFinite(numeric)) return numeric;
          const parsed = Date.parse(value);
          if (Number.isFinite(parsed)) return parsed;
        }
        return NaN;
      }

      function isRecentTodoCard(card, now = Date.now()) {
        const updatedAt = todoTimestamp(card?.updatedAt);
        return Number.isFinite(updatedAt) && updatedAt >= now - TODO_RECENT_WINDOW_MS && updatedAt <= now;
      }

      /** 固定、P0–P2 高优、待验收或运行/待确认/未读/报错状态免疫 48h 退场，仅普通空闲对话在超 48h 后自动移出。 */
      function isEligibleRecentCard(card, now = Date.now()) {
        if (!card) return false;
        if (isPinnedOrHighPriority(card) || card.reviewing === true || isActiveCardStatus(card.status)) return true;
        return isRecentTodoCard(card, now);
      }

      function todoStatusRank(card) {
        const status = card?.status || 'idle';
        if (status === 'error') return 0;
        if (status === 'waiting') return 1;
        if (status === 'done') return 2;
        if (status === 'busy' || status === 'running') return 3;
        return 4;
      }

      /** 客户端对实时补齐的卡片再次限时，并立即剔除已隐藏空闲卡或已完成卡，防止变回绿灯后残留在列表上。 */
      function isHiddenIdleCard(card) {
        return card?.hidden === true && (!card.status || card.status === 'idle');
      }

      /** 三层分组：固定/高优区、独立可折叠「待验收」区、动态活跃区。 */
      function partitionRecentCards(cards, now = Date.now()) {
        const prioRank = { P0: 0, P1: 1, P2: 2 };
        const valid = (Array.isArray(cards) ? cards : []).filter(
          (card) => card && !isHiddenIdleCard(card) && !completedTodoSessions.has(todoCompletionKey(card)) && isEligibleRecentCard(card, now)
        );
        const pinnedCards = [];
        const reviewingCards = [];
        const dynamicCards = [];
        for (const card of valid) {
          if (card.reviewing === true) reviewingCards.push(card);
          else if (isPinnedOrHighPriority(card)) pinnedCards.push(card);
          else dynamicCards.push(card);
        }
        const comparePriorityThenTime = (left, right) => {
          const lp = prioRank[normalizeRecentPriority(left.priority)] ?? 3;
          const rp = prioRank[normalizeRecentPriority(right.priority)] ?? 3;
          return (lp - rp)
            || (Number(right.pinned === true) - Number(left.pinned === true))
            || (todoStatusRank(left) - todoStatusRank(right))
            || (Number(right.updatedAt || 0) - Number(left.updatedAt || 0));
        };
        pinnedCards.sort(comparePriorityThenTime);
        reviewingCards.sort(comparePriorityThenTime);
        dynamicCards.sort((left, right) =>
          (todoStatusRank(left) - todoStatusRank(right))
          || (Number(right.updatedAt || 0) - Number(left.updatedAt || 0))
        );
        return { pinnedCards, reviewingCards, dynamicCards };
      }

      function sortCardsForDisplay(cards) {
        const { pinnedCards, reviewingCards, dynamicCards } = partitionRecentCards(cards);
        return [...pinnedCards, ...reviewingCards, ...dynamicCards];
      }

      function areRecentCardsEqual(prev, next) {
        if (prev === next) return true;
        if (!Array.isArray(prev) || !Array.isArray(next)) return false;
        if (prev.length !== next.length) return false;
        for (let i = 0; i < prev.length; i += 1) {
          const a = prev[i];
          const b = next[i];
          if (a === b) continue;
          if (!a || !b) return false;
          if (
            (a.deviceId || '') !== (b.deviceId || '')
            || (a.sessionId || '') !== (b.sessionId || '')
            || (a.title || '') !== (b.title || '')
            || (a.status || 'idle') !== (b.status || 'idle')
            || Boolean(a.pinned) !== Boolean(b.pinned)
            || Boolean(a.reviewing) !== Boolean(b.reviewing)
            || (a.priority || '') !== (b.priority || '')
            || (a.note || '') !== (b.note || '')
            || Boolean(a.stale) !== Boolean(b.stale)
            || (a.workspace || '') !== (b.workspace || '')
            || Math.floor(Number(a.updatedAt || 0) / 60000) !== Math.floor(Number(b.updatedAt || 0) / 60000)
            || (Array.isArray(a.todos) ? a.todos.length : 0) !== (Array.isArray(b.todos) ? b.todos.length : 0)
          ) {
            return false;
          }
        }
        return true;
      }

      function commitGlobalCachedCards(nextCards, { notify = true } = {}) {
        if (areRecentCardsEqual(globalCachedCards, nextCards)) {
          return false;
        }
        globalCachedCards = nextCards;
        if (notify) notifyRecentStateChanged();
        return true;
      }

      /** 优先调用 DSH 官方 uiWorkspace.openSession；返回可观察结果以避免导航静默失败。 */
      function openNativeSession(sessionId, slotOpenSession = null) {
        if (typeof sessionId !== 'string' || !sessionId) {
          return { ok: false, error: '缺少目标会话 ID' };
        }
        const invokeOpen = typeof slotOpenSession === 'function' ? slotOpenSession : openWorkspaceSession;
        if (typeof invokeOpen === 'function') {
          try {
            invokeOpen(sessionId);
            return { ok: true };
          } catch (error) {
            console.warn('[dsh-au-todo] uiWorkspace.openSession threw:', error);
            return { ok: false, error: `打开会话失败：${error?.message || String(error)}` };
          }
        }
        console.warn('[dsh-au-todo] uiWorkspace.openSession is unavailable for session:', sessionId);
        return { ok: false, error: '当前页面未就绪 uiWorkspace.openSession 导航服务，请刷新或重启 DSH' };
      }

      /** 将草稿文本写入 DSH 原生会话草稿存储键，保留已有其他字段，打开会话时自动预填进输入框且不发送。 */
      function writeConversationDraftToLocalStorage(sessionId, draftText, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
        const sid = typeof sessionId === 'string' ? sessionId.trim() : '';
        if (!sid || typeof draftText !== 'string' || !storage || typeof storage.setItem !== 'function') return false;
        const storageKey = `dsh.conversation.${sid}`;
        let nextPayload = { draft: draftText };
        try {
          const raw = typeof storage.getItem === 'function' ? storage.getItem(storageKey) : null;
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              nextPayload = { ...parsed, draft: draftText };
            }
          }
        } catch {}
        try {
          storage.setItem(storageKey, JSON.stringify(nextPayload));
          return true;
        } catch {
          return false;
        }
      }

      /** 复制导出日志路径到剪贴板，优先 Clipboard API 并优雅回退，绝不抛错阻断主流程。 */
      async function copyExportPathToClipboard(filePath) {
        const text = typeof filePath === 'string' ? filePath : '';
        if (!text) return false;
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            return true;
          }
        } catch {}
        try {
          if (typeof fallbackCopyText === 'function' && fallbackCopyText(text)) return true;
        } catch {}
        try {
          if (typeof document !== 'undefined' && document.body && typeof document.createElement === 'function') {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            ta.style.pointerEvents = 'none';
            document.body.appendChild(ta);
            ta.select();
            const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
            ta.remove();
            return Boolean(ok);
          }
        } catch {}
        return false;
      }

      /** 判断卡片是否属于当前宿主本机，防止本机 instanceId 被误走远程 iframe 分支。 */
      function isLocalCard(card, localDeviceId) {
        if (!card) return false;
        if (card.isLocal === true || card.deviceId === 'local' || !card.deviceId) return true;
        return Boolean(localDeviceId && card.deviceId === localDeviceId);
      }

      function workspaceNameFromCwd(cwd) {
        if (typeof cwd !== 'string' || !cwd.trim()) return '';
        const parts = cwd.trim().replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
        return parts[parts.length - 1] || '';
      }

      function summaryTextFromTurnOutline(turnOutline) {
        if (!Array.isArray(turnOutline) || !turnOutline.length) return '';
        for (let i = turnOutline.length - 1; i >= 0; i -= 1) {
          const turn = turnOutline[i];
          const text = String(turn?.response || turn?.prompt || '').replace(/\s+/g, ' ').trim();
          if (text) return text.slice(0, 220);
        }
        return '';
      }

      function extractControlledSessionsMeta(sessions) {
        try {
          const rows = Object.values(sessions?.list?.getSnapshot?.()?.byId || {});
          const result = [];
          for (const row of rows) {
            const sessionId = row?.id || row?.sessionId;
            if (typeof sessionId !== 'string' || !sessionId || /^0000e870-/i.test(sessionId) || row?.origin === 'subagent' || row?.blank) continue;
            const values = row?.projections?.values || {};
            const title = (typeof values.title === 'string' && values.title.trim())
              || (typeof row?.title === 'string' && row.title.trim())
              || '';
            const cwd = row?.cwd || values.workingDirectory || '';
            const workspace = workspaceNameFromCwd(cwd);
            const summary = summaryTextFromTurnOutline(values.turnOutline);
            const updatedAt = Number(values.sessionListMetadata?.lastPromptAt || row?.updatedAt || 0);
            if (title || summary || workspace) {
              result.push({ sessionId, title, summary, workspace, updatedAt });
            }
          }
          return result;
        } catch {
          return [];
        }
      }

      /** 仅当所属设备返回用户本人发新消息或手动追加待办解除 hidden 标记后，才恢复已完成卡片；后台插件续跑或灯色波动不恢复。 */
      function applyTodoCompletionState(data) {
        const explicitAuthority = Array.isArray(data.authoritativeDeviceIds);
        const ownerCards = new Map(data.cards.filter((card) => card.todoStateSource !== 'native')
          .map((card) => [todoCompletionKey(card), card]));
        // 兼容未发布来源列表的旧宿主：本机卡或仍带隐藏标记的卡可核实归属，不能信任兜底补出的时间。
        authoritativeTodoDeviceIds = new Set(explicitAuthority ? data.authoritativeDeviceIds
          : [...ownerCards.values()].filter((card) => card.hidden === true || isLocalCard(card, data.localDeviceId)).map((card) => card.deviceId));
        for (const [key, completed] of completedTodoSessions) {
          if (completed.pending) continue;
          const current = ownerCards.get(key);
          if (!current) continue;
          if (!authoritativeTodoDeviceIds.has(completed.deviceId) && explicitAuthority) continue;
          const baseline = Number(completed.hiddenAt || completed.lastUserMessageAt || completed.updatedAt || 0);
          const hasNewUserMessage = Number(current.lastUserMessageAt) > baseline;
          const hasNewTodo = Array.isArray(current.todos)
            && current.todos.some((todo) => Number(todo?.createdAt) > baseline);
          if (hasNewUserMessage || hasNewTodo) {
            completedTodoSessions.delete(key);
          }
        }
        const effectiveLocalId = (typeof data.localDeviceId === 'string' && data.localDeviceId) || globalLocalDeviceId || '';
        const visible = data.cards.filter((card) => !isHiddenIdleCard(card) && !completedTodoSessions.has(todoCompletionKey(card)));
        return applyRecentOptimisticOverrides(visible, { localDeviceId: effectiveLocalId });
      }

      function recentOverrideKey(deviceId, sessionId, localDeviceId = globalLocalDeviceId) {
        const sid = typeof sessionId === 'string' ? sessionId.trim() : '';
        if (!sid) return '';
        const cleanDev = typeof deviceId === 'string' ? deviceId.trim() : '';
        const isLocal = !cleanDev || cleanDev === 'local' || (localDeviceId && cleanDev === localDeviceId);
        return `${isLocal ? 'local' : cleanDev}:${sid}`;
      }

      function setRecentOptimisticOverride(deviceId, sessionId, fields = {}, { fallbackCard = null, localDeviceId = globalLocalDeviceId, now = Date.now() } = {}) {
        const key = recentOverrideKey(deviceId, sessionId, localDeviceId);
        if (!key || !fields || typeof fields !== 'object') return 0;
        todoMutationEpoch += 1;
        const prev = pendingRecentOverrides.get(key);
        const nextFields = { ...(prev?.fields || {}), ...fields };
        pendingRecentOverrides.set(key, {
          fields: nextFields,
          fallbackCard: fallbackCard || prev?.fallbackCard || null,
          pending: true,
          epoch: todoMutationEpoch,
          expiresAt: now + RECENT_OPTIMISTIC_OVERRIDE_TTL_MS,
        });
        return todoMutationEpoch;
      }

      function settleRecentOptimisticOverride(deviceId, sessionId, tokenEpoch, { ok = true, localDeviceId = globalLocalDeviceId, now = Date.now() } = {}) {
        const key = recentOverrideKey(deviceId, sessionId, localDeviceId);
        if (!key) return;
        const entry = pendingRecentOverrides.get(key);
        if (!entry || entry.epoch !== tokenEpoch) return;
        if (!ok) {
          pendingRecentOverrides.delete(key);
          return;
        }
        entry.pending = false;
        entry.expiresAt = now + RECENT_OPTIMISTIC_OVERRIDE_TTL_MS;
      }

      function clearRecentOptimisticOverrides() {
        pendingRecentOverrides.clear();
      }

      function isOverrideFieldMatched(card, field, expected) {
        if (field === 'pinned') return (card?.pinned === true) === (expected === true);
        if (field === 'reviewing') return (card?.reviewing === true) === (expected === true);
        if (field === 'priority') return String(card?.priority || 'P4') === String(expected || 'P4');
        if (field === 'note') return String(card?.note || '') === String(expected || '');
        if (field === 'hidden') return (card?.hidden === true) === (expected === true);
        return card?.[field] === expected;
      }

      /** 将未对账完成的本地乐观修改统一叠回服务端快照；服务端确认一致且请求已结束时自动释放覆写。 */
      function applyRecentOptimisticOverrides(rawCards, { localDeviceId = globalLocalDeviceId, now = Date.now() } = {}) {
        const list = Array.isArray(rawCards) ? rawCards : [];
        if (pendingRecentOverrides.size === 0) return list;
        for (const [key, entry] of [...pendingRecentOverrides.entries()]) {
          if (!entry || entry.expiresAt <= now) pendingRecentOverrides.delete(key);
        }
        if (pendingRecentOverrides.size === 0) return list;
        const seenKeys = new Set();
        const merged = list.map((card) => {
          if (!card?.sessionId) return card;
          const key = recentOverrideKey(card.isLocal ? 'local' : card.deviceId, card.sessionId, localDeviceId);
          const entry = key ? pendingRecentOverrides.get(key) : null;
          if (!entry) return card;
          seenKeys.add(key);
          const allMatched = Object.entries(entry.fields).every(([field, expected]) => isOverrideFieldMatched(card, field, expected));
          if (!entry.pending && allMatched) {
            pendingRecentOverrides.delete(key);
            return card;
          }
          const forceVisible = entry.fields.pinned === true
            || entry.fields.reviewing === true
            || Boolean(normalizeRecentPriority(entry.fields.priority));
          return { ...card, ...entry.fields, ...(forceVisible ? { hidden: false } : {}) };
        });
        // 首次固定/标注远端老对话或远端瞬时超时缺卡时，用保留的 fallbackCard 稳住置顶区，避免整条闪没。
        for (const [key, entry] of pendingRecentOverrides.entries()) {
          if (seenKeys.has(key) || !entry?.fallbackCard) continue;
          const forceVisible = entry.fields.pinned === true
            || entry.fields.reviewing === true
            || Boolean(normalizeRecentPriority(entry.fields.priority));
          if (forceVisible) {
            merged.push({ ...entry.fallbackCard, ...entry.fields, hidden: false });
          }
        }
        return merged;
      }

      /**
       * 用顶栏 `/dsh-au/api` 的实时 `sessionStatesV2` 对账并补齐跨设备卡片：
       * 即使宿主服务端尚未重启或远端活跃会话排在旧接口 50 条之外，也能立即亮灯并支持 F11 轮流跳转。
       */
      function reconcileCardsWithAuSnap(rawCards, snap, localDeviceId) {
        const list = (Array.isArray(rawCards) ? rawCards : [])
          .filter((card) => card && !isHiddenIdleCard(card) && !completedTodoSessions.has(todoCompletionKey(card)));
        for (const card of list) {
          if (card?.sessionId && card.title && !String(card.title).endsWith('待处理对话')) {
            remoteSessionMetaCache.set(card.sessionId, {
              sessionId: card.sessionId,
              title: card.title,
              summary: card.summary || '',
              workspace: card.workspace || '',
              updatedAt: Number(card.updatedAt) || Date.now(),
            });
          }
        }
        const auSnap = snap || (typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null);
        if (!auSnap || typeof auSnap !== 'object') return list;

        const now = Date.now();
        for (const [k, ts] of locallyConfirmedRemoteSessions.entries()) {
          if (now - ts > 8000) locallyConfirmedRemoteSessions.delete(k);
        }

        const selfId = auSnap.self?.deviceId || localDeviceId || '';
        const localLights = new Map();
        if (auSnap.self?.sessionStatesV2 && typeof auSnap.self.sessionStatesV2 === 'object') {
          for (const [sid, light] of Object.entries(auSnap.self.sessionStatesV2)) {
            if (typeof light === 'string') localLights.set(sid, light);
          }
        }
        if (Array.isArray(auSnap.self?.sessions)) {
          for (const item of auSnap.self.sessions) {
            const sid = item?.id || item?.sessionId;
            const light = item?.statusV2 || item?.status;
            if (sid && typeof light === 'string') localLights.set(sid, light);
          }
        }

        const lightPriority = { error: 5, waiting: 4, done: 3, busy: 2, running: 2, idle: 1 };
        const remoteDevices = new Map();
        const deviceDefs = Array.isArray(auSnap.devices) ? auSnap.devices : [];
        for (const remote of Array.isArray(auSnap.remotes) ? auSnap.remotes : []) {
          if (!remote || remote.online === false) continue;
          const devId = remote.deviceId || remote.id;
          if (!devId || devId === 'local' || (selfId && devId === selfId) || (localDeviceId && devId === localDeviceId)) continue;
          const def = deviceDefs.find((d) => d.id === devId);
          const devName = def?.name || remote.name || devId;
          let entry = remoteDevices.get(devId);
          if (!entry) {
            entry = { deviceId: devId, deviceName: devName, lights: new Map(), fromSidebar: new Set() };
            remoteDevices.set(devId, entry);
          }
          if (remote.sessionStatesV2 && typeof remote.sessionStatesV2 === 'object') {
            for (const [sid, light] of Object.entries(remote.sessionStatesV2)) {
              if (typeof sid !== 'string' || typeof light !== 'string') continue;
              const prev = entry.lights.get(sid);
              if (!prev || (lightPriority[light] || 0) > (lightPriority[prev] || 0)) {
                entry.lights.set(sid, light);
              }
            }
          }
        }

        // 复用左侧边栏已融合的实时远端会话状态（含受控 iframe 实时推送的 completionUnread 绿点与 waiting/error/done 状态）
        try {
          remoteWorkspacesClient?.helpers?.rebuildNativeRemoteRegistry?.();
          const rwStore = remoteWorkspacesClient?.helpers?.store;
          if (rwStore?.nativeSessionById instanceof Map) {
            for (const [sid, entry] of rwStore.nativeSessionById.entries()) {
              const s = entry?.session;
              const ws = entry?.ws;
              const devId = ws?.deviceId;
              if (!sid || !devId || !s) continue;
              // 缓存远端会话元数据（标题、摘要、工作区等），以便合成卡片时显示真实标题
              if (s.title && !String(s.title).endsWith('待处理对话')) {
                remoteSessionMetaCache.set(sid, {
                  sessionId: sid,
                  title: s.title,
                  summary: s.summary || '',
                  workspace: s.workspace || ws.workspaceName || ws.title || '',
                  updatedAt: Number(s.updatedAt) || now,
                });
              }
              const liveLight = (s.status === 'error' || s.status === 'waiting' || s.status === 'done' || s.status === 'busy')
                ? s.status
                : (s.completionUnread ? 'done' : 'idle');
              // 仅当实时灯色有效，且（不是服务端过时列表 || 是已完成/等待/错误状态 || 明确标记未读）时采纳
              if (liveLight !== 'idle' && (!entry.session?.fromServer || liveLight === 'done' || liveLight === 'waiting' || liveLight === 'error' || s.completionUnread)) {
                let devEntry = remoteDevices.get(devId);
                if (!devEntry) {
                  devEntry = { deviceId: devId, deviceName: ws.deviceName || devId, lights: new Map(), fromSidebar: new Set() };
                  remoteDevices.set(devId, devEntry);
                }
                if ((lightPriority[liveLight] || 0) >= (lightPriority[devEntry.lights.get(sid)] || 0)) {
                  devEntry.lights.set(sid, liveLight);
                }
                // 来自受控 iframe 实时推送（非服务端旧列表）或有未读完成标记的会话，记录到 fromSidebar
                if (!s.fromServer || s.completionUnread) {
                  devEntry.fromSidebar?.add(sid);
                }
              }
            }
          }
        } catch {}

        const updated = list.map((card) => {
          if (!card?.sessionId) return card;
          if (isLocalCard(card, localDeviceId || selfId)) {
            const localLight = localLights.get(card.sessionId);
            if (localLight === 'idle' && (card.status === 'done' || card.status === 'error' || card.status === 'busy' || card.status === 'waiting')) {
              return { ...card, status: 'idle' };
            }
            // 允许从 idle 或 busy/running/waiting 正常流转到最新灯色（如 busy 跑完变成 done/waiting/error）
            if (localLight && localLight !== 'idle' && localLight !== card.status) {
              return { ...card, status: localLight };
            }
            return card;
          }
          const confirmKey = `${card.deviceId}:${card.sessionId}`;
          if (locallyConfirmedRemoteSessions.has(confirmKey) && (card.status === 'done' || card.status === 'error')) {
            return { ...card, status: 'idle' };
          }
          const remoteEntry = remoteDevices.get(card.deviceId);
          const remoteLight = remoteEntry?.lights.get(card.sessionId);
          if (locallyConfirmedRemoteSessions.has(confirmKey) && (remoteLight === 'done' || remoteLight === 'error')) {
            return { ...card, status: 'idle' };
          }
          if (remoteLight === 'idle' && (card.status === 'busy' || card.status === 'waiting')) {
            return { ...card, status: 'idle' };
          }
          // 允许从 idle 或 busy/running/waiting 正常流转到最新远端灯色（解决 busy 会话完成后卡在 busy 不被快捷键识别的问题）
          if (remoteLight && remoteLight !== 'idle' && remoteLight !== card.status) {
            return { ...card, status: remoteLight };
          }
          return card;
        }).filter((card) => !isHiddenIdleCard(card));

        const presentIds = new Set(updated.map((card) => card?.sessionId).filter(Boolean));
        // 本机会话补齐：当未拉取到本机权威待办列表时（例如面板未展开过仅靠快照对账），
        // 若快照检测到本机有待处理状态且未在列表中，合成并补齐本机待处理卡片
        for (const [sessionId, light] of localLights.entries()) {
          if (!light || light === 'idle' || presentIds.has(sessionId)) continue;
          const confirmKey = `${selfId || 'local'}:${sessionId}`;
          const localKey = `local:${sessionId}`;
          if (!authoritativeTodoDeviceIds.has(selfId) && !completedTodoSessions.has(confirmKey) && !completedTodoSessions.has(localKey)) {
            presentIds.add(sessionId);
            const meta = remoteSessionMetaCache.get(sessionId)
              || remoteWorkspacesClient?.helpers?.store?.nativeSessionById?.get?.(sessionId)?.session;
            const updatedAt = Number(meta?.updatedAt) || now;
            updated.push({
              deviceId: selfId || 'local',
              deviceName: auSnap.self?.hostname || '本机',
              sessionId,
              title: meta?.title || '本机待处理对话',
              summary: meta?.summary || '检测到待处理状态，点击或按快捷键直接跳转',
              workspace: meta?.workspace || '本机',
              updatedAt,
              priority: 'P4',
              sortOrder: -updatedAt,
              todos: [],
              pinned: false,
              hidden: false,
              status: light,
              isLocal: true,
            });
          }
        }

        for (const [devId, entry] of remoteDevices.entries()) {
          for (const [sessionId, light] of entry.lights.entries()) {
            if (!light || light === 'idle' || presentIds.has(sessionId)) continue;
            const confirmKey = `${devId}:${sessionId}`;
            // 所属设备已经返回完整待办列表时，缺席可能是完成隐藏，不能用旧探针灯色猜测补卡；
            // 但若侧边栏受控 iframe 实时明确报告了该会话（entry.fromSidebar）且未被本地完成隐藏，则允许合成补齐。
            if (completedTodoSessions.has(confirmKey)) continue;
            if (authoritativeTodoDeviceIds.has(devId) && !entry.fromSidebar?.has(sessionId)) continue;
            if (locallyConfirmedRemoteSessions.has(confirmKey) && (light === 'done' || light === 'error')) continue;
            presentIds.add(sessionId);
            const meta = remoteSessionMetaCache.get(sessionId)
              || remoteWorkspacesClient?.helpers?.store?.nativeSessionById?.get?.(sessionId)?.session;
            const updatedAt = Number(meta?.updatedAt) || now;
            updated.push({
              deviceId: devId,
              deviceName: entry.deviceName,
              sessionId,
              title: meta?.title || `${entry.deviceName} 待处理对话`,
              summary: meta?.summary || '远端设备检测到待处理状态，点击或按快捷键直接跳转',
              workspace: meta?.workspace || entry.deviceName,
              updatedAt,
              priority: 'P4',
              sortOrder: -updatedAt,
              todos: [],
              pinned: false,
              hidden: false,
              status: light,
              isLocal: false,
            });
          }
        }
        return updated;
      }

      let lastConfirmedSelectionKey = '';
      const lastConfirmedNativeEnds = new Map();
      const pendingNativeConfirmationEnds = new Map();

      /** Capture the event's completed end, never fill an old click's missing watermark from a later poll. */
      function observeNativeSessionCompletion(sessionId, self = window.__dshAuLastStateSnap?.self) {
        const row = Array.isArray(self?.sessions) ? self.sessions.find((item) => (item?.id || item?.sessionId) === sessionId) : null;
        // Controlled frames have no outer shell; their poll already owns the same backend details cache.
        const detail = self?.sessionStateDetails?.[sessionId] || (isControlledFrame() ? controlledSessionStateDetails.get(sessionId) : null) || row;
        const versioned = self?.sessionStateVersion >= 1 || Boolean(self?.sessionStateDetails)
          || (isControlledFrame() && controlledBackendStateVersion >= 1)
          || Number.isSafeInteger(detail?.stateSeq) || Number.isSafeInteger(detail?.endSeq);
        let status = String(detail?.statusV2 || detail?.status || self?.sessionStatesV2?.[sessionId] || '').toLowerCase();
        const nativeMap = readControlledRawStatusMap(controlledClientCtx);
        const nativeSt = nativeMap instanceof Map ? nativeMap.get(sessionId) : nativeMap?.[sessionId];
        if (nativeSt?.running === true) status = 'busy';
        else if (nativeSt?.pendingInteraction) status = 'waiting';
        const completed = status === 'done' || status === 'error';
        const endSeq = completed && Number.isSafeInteger(detail?.endSeq) && detail.endSeq >= 0
          && Number.isSafeInteger(detail?.stateSeq) && detail.endSeq <= detail.stateSeq
          && Number(detail?.ackedSeq ?? -1) < detail.endSeq
          && detail.endSeq > (controlledNativeTurnFloor.get(sessionId) ?? -1)
          && (!hasControlledStateVersion(nativeSt) || nativeSt.endSeq === detail.endSeq)
          ? detail.endSeq : undefined;
        return { versioned, status, endSeq };
      }

      function confirmLocalSessionNow(sessionId, { force = false, observed = observeNativeSessionCompletion(sessionId) } = {}) {
        if (typeof sessionId !== 'string' || !sessionId || /^(busy|running|waiting)$/.test(observed.status)) return;
        // New peers require the exact observed completed end; legacy peers keep their existing API shape.
        if (observed.versioned && !Number.isSafeInteger(observed.endSeq)) return;
        const now = Date.now();
        const key = `${sessionId}:${Math.floor(now / 1200)}`;
        if (observed.versioned) {
          if ((lastConfirmedNativeEnds.get(sessionId) ?? -1) >= observed.endSeq
            || pendingNativeConfirmationEnds.get(sessionId) === observed.endSeq) return;
          pendingNativeConfirmationEnds.set(sessionId, observed.endSeq);
        } else if (!force && lastConfirmedSelectionKey === key) return;
        lastConfirmedSelectionKey = key;
        const watermark = observed.versioned ? { expectedEndSeq: observed.endSeq } : {};
        let published = false;
        const publishConfirmed = (result) => {
          const accepted = observed.versioned ? result?.ok === true && result?.confirmed === true
            : result && result.ok !== false && result.confirmed !== false;
          if (!accepted || published) return;
          published = true;
          if (observed.versioned) {
            // An older response cannot overwrite or publish after a newer completed end was confirmed.
            if ((lastConfirmedNativeEnds.get(sessionId) ?? -1) >= observed.endSeq) return;
            lastConfirmedNativeEnds.set(sessionId, observed.endSeq);
            if (lastConfirmedNativeEnds.size > 200) lastConfirmedNativeEnds.delete(lastConfirmedNativeEnds.keys().next().value);
          }
          if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('dsh-au:refresh-state'));
          }
          if (isControlledFrame()) {
            try {
              window.top?.postMessage({ source: 'dsh-au', type: 'remote-session-confirmed', sessionId,
                ...(observed.versioned ? { endSeq: observed.endSeq } : {}),
              }, '*');
            } catch {}
          }
        };
        const primary = fetch('/dsh-au/api', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'confirmSession', sessionId, ...watermark }),
        }).then((response) => response.ok ? response.json() : null).catch(() => null);
        const todo = callApi('confirmSession', { deviceId: 'local', sessionId, ...watermark }).catch(() => null);
        // Either API's real confirmation is enough. If both fail, release only this attempt so a new click retries its captured end.
        void Promise.all([primary.then(publishConfirmed), todo.then(publishConfirmed)]).then(() => {
          if (observed.versioned && pendingNativeConfirmationEnds.get(sessionId) === observed.endSeq) pendingNativeConfirmationEnds.delete(sessionId);
        });
      }

      /** 被控远端 iframe 不渲染第二面板，只接收外层经过 dsh-au 的安全设备切换后发来的选会话消息，并向顶层同步会话摘要。 */
      function installControlledSessionBridge(sessions) {
        const publishMeta = () => {
          const items = extractControlledSessionsMeta(sessions);
          if (!items.length) return;
          try {
            window.top?.postMessage({ source: 'dsh-au-todo', type: REMOTE_SESSIONS_META_MESSAGE, sessions: items }, '*');
          } catch {}
        };
        publishMeta();
        let metaTimer = null;
        const unsubscribe = typeof sessions?.list?.subscribe === 'function'
          ? sessions.list.subscribe(() => {
              if (metaTimer) return;
              metaTimer = window.setTimeout(() => {
                metaTimer = null;
                publishMeta();
              }, 1200);
            })
          : null;
        const onMessage = (event) => {
          if (event.data?.source === 'dsh-au' && event.data?.type === 'frame-probe') {
            publishMeta();
            return;
          }
          if (event.data?.source !== 'dsh-au-todo' || event.data?.type !== SELECT_SESSION_MESSAGE) return;
          if (typeof event.data.sessionId !== 'string') return;
          if (typeof event.data.deviceId === 'string' && event.data.deviceId
            && typeof window.name === 'string' && window.name.startsWith(CONTROLLED_FRAME_PREFIX)
            && window.name !== `${CONTROLLED_FRAME_PREFIX}${event.data.deviceId}`) {
            return;
          }
          if (typeof event.data.draftText === 'string' && event.data.draftText && event.data.sessionId) {
            writeConversationDraftToLocalStorage(event.data.sessionId, event.data.draftText);
          }
          openNativeSession(event.data.sessionId);
          confirmLocalSessionNow(event.data.sessionId, { force: true });
        };
        window.addEventListener('message', onMessage);
        return () => {
          if (metaTimer) window.clearTimeout(metaTimer);
          try { unsubscribe?.(); } catch {}
          window.removeEventListener('message', onMessage);
        };
      }

      /**
       * 无论跨设备 Todo 面板是否展开、也无论当前窗口是外层页还是被控远端 iframe：
       * 1) 用户在左侧栏切换会话（selectedSession 变化）；
       * 2) 用户点击左侧栏中已处于选中态的当前会话，或在当前主对话区点击/按键交互；
       * 3) 用户正停留在某个活跃交互中的对话，该对话完成本轮输出变成 done/error；
       * 都立即触发本机 confirmSession，消除残留蓝灯。
       */
      function installNativeSessionConfirmBridge(sessions) {
        const currentSession = selectedSessionSource(sessions);
        if (!currentSession || typeof currentSession.subscribe !== 'function') return () => {};
        let prev = typeof currentSession.get === 'function' ? (currentSession.get() || '') : '';
        let interactedSessionId = '';
        let interactedCompletion = null;
        const isLocalViewVisible = () => (
          typeof document === 'undefined' || (document.visibilityState !== 'hidden'
            && (typeof document.hasFocus !== 'function' || document.hasFocus())
            && !document.documentElement?.hasAttribute('data-dsh-au-remote-active'))
        );
        const confirmInteraction = (sessionId, force = false) => {
          const observed = observeNativeSessionCompletion(sessionId);
          interactedSessionId = sessionId;
          interactedCompletion = observed.versioned && Number.isSafeInteger(observed.endSeq) ? observed : null;
          confirmLocalSessionNow(sessionId, { force, observed });
        };
        const unsubscribe = currentSession.subscribe((next) => {
          const nextSessionId = typeof next === 'string' ? next : '';
          if (prev !== nextSessionId) {
            interactedSessionId = '';
            interactedCompletion = null;
            // A background/preheated mainView retention is not a user opening the completed conversation.
            if (nextSessionId && isLocalViewVisible()) {
              confirmInteraction(nextSessionId, true);
              if (!isControlledFrame() && Date.now() > suppressAutoScrollUntil) {
                // 命中「最近」分组时滚动到顶部最近条目；不在「最近」里则保持原位与底部默认选中，不再强行拉滚底部树。
                revealSessionInRecentGroup(nextSessionId, { deviceId: globalLocalDeviceId || 'local', expand: true });
              }
            }
          }
          prev = nextSessionId;
        });
        const onPointerDown = (event) => {
          if (!isLocalViewVisible() || event?.isTrusted === false) return;
          const target = event?.target;
          if (!(target instanceof Element)) return;
          if (target.closest('.dsh-au-top-wrap, .dsh-au-floating-wrap, .dsh-au-todo-dock, .dsh-au-mask')) return;
          const currentId = typeof currentSession.get === 'function' ? (currentSession.get() || '') : prev;
          if (!currentId) return;
          const inSidebar = Boolean(target.closest('[data-slot="sidebar"], aside, nav, [role="navigation"]'));
          const inMain = Boolean(target.closest('[data-slot="main"], main, [data-composer-seat], [data-slot^="conversation"], textarea, [contenteditable="true"]'));
          if (inSidebar || inMain) {
            confirmInteraction(currentId);
          }
        };
        const onKeyDown = (event) => {
          if (!isLocalViewVisible() || event?.isTrusted === false) return;
          if (findShortcutAction(event)) return;
          const target = event?.target;
          if (target instanceof Element && target.closest('.dsh-au-todo-dock, .dsh-au-mask')) return;
          const currentId = typeof currentSession.get === 'function' ? (currentSession.get() || '') : prev;
          if (!currentId) return;
          confirmInteraction(currentId);
        };
        const onSelfState = (event) => {
          if (!isLocalViewVisible()) return;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          const currentId = typeof currentSession.get === 'function' ? (currentSession.get() || '') : prev;
          if (!currentId) return;
          const sessionsList = event?.detail?.sessions;
          if (!Array.isArray(sessionsList)) return;
          const item = sessionsList.find((session) => session?.id === currentId);
          if (!item) return;
          const observed = observeNativeSessionCompletion(currentId, event.detail);
          if (observed.versioned) {
            // Never retroactively give a previous busy/hidden click the newly arrived completed end.
            if (Number.isSafeInteger(observed.endSeq) && interactedSessionId === currentId && interactedCompletion?.endSeq === observed.endSeq) {
              confirmLocalSessionNow(currentId, { force: true, observed: interactedCompletion });
            }
            return;
          }
          const status = item.statusV2 || item.status;
          if (status === 'busy' || status === 'running' || status === 'waiting') {
            interactedSessionId = currentId;
            return;
          }
          if ((status === 'done' || status === 'error') && interactedSessionId === currentId) {
            confirmLocalSessionNow(currentId, { force: true, observed });
          }
        };
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('focusin', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('input', onKeyDown, true);
        window.addEventListener('dsh-au:self-state', onSelfState);
        return () => {
          try { unsubscribe?.(); } catch {}
          window.removeEventListener('pointerdown', onPointerDown, true);
          window.removeEventListener('focusin', onPointerDown, true);
          window.removeEventListener('keydown', onKeyDown, true);
          window.removeEventListener('input', onKeyDown, true);
          window.removeEventListener('dsh-au:self-state', onSelfState);
        };
      }

      /** 全局跨设备会话缓存与待处理游标（供快捷键秒切最新未读/待处理对话，完全独立于 Todo 面板开闭）。 */
      let globalCachedCards = [];
      let globalLocalDeviceId = '';
      let globalCycleCursor = -1;
      let globalCardsFetchedOnce = false;

      /** 同步卡片选中状态至远程工作区 store 与左侧栏：优先滚到顶部「最近」分组条目并选中，未命中时才回退旧底部滚动。 */
      function syncSidebarSelectionFromTodo(card, isLocal, { scrollSidebar = true } = {}) {
        if (!card?.sessionId) return;
        const rwHelpers = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient.helpers : null;
        const store = rwHelpers?.store;
        const targetDeviceId = isLocal ? (globalLocalDeviceId || 'local') : (card.deviceId || '');
        // 只要目标在「最近」分组中（含 Ctrl+Delete 快捷键切换），统一滚向顶部「最近」并禁用底部工作区滚动
        const revealedInRecent = revealSessionInRecentGroup(card.sessionId, {
          deviceId: targetDeviceId,
          expand: scrollSidebar,
          skipScroll: !scrollSidebar,
        });
        const shouldSkipBottomScroll = !scrollSidebar || revealedInRecent;
        if (shouldSkipBottomScroll) {
          suppressAutoScrollUntil = Date.now() + 900;
        }
        if (isLocal) {
          if (store && store.activeDeviceId) {
            store.activeDeviceId = null;
            rwHelpers.notifyStoreListeners?.();
          }
          if (!shouldSkipBottomScroll) {
            rwHelpers?.scrollSidebarToSession?.(card.sessionId, { isLocal: true, workspaceId: card.workspaceId || '' });
          }
          return;
        }
        if (typeof rwHelpers?.syncExternalRemoteSelection === 'function') {
          rwHelpers.syncExternalRemoteSelection(card, document, { skipScroll: shouldSkipBottomScroll });
        }
      }

      function dispatchDeviceAndSessionGlobal(card, { localDeviceId = globalLocalDeviceId, openSession = openWorkspaceSession, scrollSidebar = true } = {}) {
        const markVisited = (devId) => {
          if (typeof window === 'undefined') return;
          const set = window[INITIAL_FOCUS_VISITS_KEY] instanceof Set
            ? window[INITIAL_FOCUS_VISITS_KEY]
            : (window[INITIAL_FOCUS_VISITS_KEY] = new Set());
          set.add(devId);
        };
        const effectiveLocalId = localDeviceId || globalLocalDeviceId;
        const isLocal = isLocalCard(card, effectiveLocalId);
        if (!isLocal) {
          markVisited(card.deviceId);
          const selectDetail = {
            deviceId: card.deviceId,
            sessionId: card.sessionId || '',
            workspaceId: card.workspaceId || '',
            sessionTitle: card.title || '',
            reason: 'recent-session',
          };
          window.dispatchEvent(new CustomEvent(DEVICE_SELECT_EVENT, { detail: selectDetail }));
          if (selectDetail.handledExternally) {
            const rwHelpers = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient.helpers : null;
            if (rwHelpers?.store && rwHelpers.store.activeDeviceId) {
              rwHelpers.store.activeDeviceId = null;
              rwHelpers.notifyStoreListeners?.();
            }
            return;
          }
          // 非外部接管（常规控制端 iframe 模式）：同步侧边栏与远端 store 状态
          syncSidebarSelectionFromTodo(card, isLocal, { scrollSidebar });
          // syncSidebarSelectionFromTodo 已通过 sendOrQueueRemoteCommand 发送带 commandId/selectionSeq 的可靠指令；
          // 若此处再盲发无序号的 select-session 定时器，会反复把受控端正在异步打开的导航打断为 superseded。
          if (typeof remoteWorkspacesClient?.helpers?.syncExternalRemoteSelection === 'function') {
            return;
          }
          const message = { source: 'dsh-au-todo', type: SELECT_SESSION_MESSAGE, sessionId: card.sessionId, deviceId: card.deviceId };
          pendingRemoteSelections.set(card.deviceId, { message, expiresAt: Date.now() + 15000 });
          const getTargetFrames = () => {
            if (typeof document?.querySelectorAll !== 'function') return [];
            const exact = document.querySelectorAll(`iframe[name="${CONTROLLED_FRAME_PREFIX}${card.deviceId}"]`);
            if (exact.length) return exact;
            return document.querySelectorAll('iframe[name^="dsh-au-controlled:"], .dsh-au-stage iframe');
          };
          const notifyFrame = () => {
            for (const frame of getTargetFrames()) {
              frame.contentWindow?.postMessage(message, '*');
            }
          };
          notifyFrame();
          window.setTimeout?.(() => {
            notifyFrame();
            for (const frame of getTargetFrames()) {
              frame.addEventListener?.('load', () => {
                frame.contentWindow?.postMessage(message, '*');
                window.setTimeout?.(() => frame.contentWindow?.postMessage(message, '*'), 250);
                window.setTimeout?.(() => frame.contentWindow?.postMessage(message, '*'), 900);
                window.setTimeout?.(() => frame.contentWindow?.postMessage(message, '*'), 2200);
              }, { once: true });
            }
          }, 80);
          for (const delay of [350, 1100, 2200, 4000, 6500]) {
            window.setTimeout?.(notifyFrame, delay);
          }
          return;
        }
        // 同步侧边栏与远端 store 状态
        syncSidebarSelectionFromTodo(card, isLocal, { scrollSidebar });
        markVisited('local');
        window.dispatchEvent(new CustomEvent(DEVICE_SELECT_EVENT, { detail: { deviceId: 'local', reason: 'todo-open-local' } }));
        openNativeSession(card.sessionId, openSession);
      }

      async function navigateToCardGlobal(card, { confirm = true, localDeviceId = globalLocalDeviceId, openSession = openWorkspaceSession, scrollSidebar = true } = {}) {
        if (!card?.sessionId) return;
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('dsh-au:todo-card-navigated', { detail: { card } }));
        }
        dispatchDeviceAndSessionGlobal(card, { localDeviceId, openSession, scrollSidebar });
        if (confirm && (card.status === 'done' || card.status === 'error')) {
          const effectiveLocalId = localDeviceId || globalLocalDeviceId;
          if (!isLocalCard(card, effectiveLocalId)) {
            locallyConfirmedRemoteSessions.set(`${card.deviceId}:${card.sessionId}`, Date.now());
          }
          // 乐观将该会话在全局缓存中标为 idle，避免网络确认期间再次按键重复命中同一会话
          const optimistic = sortCardsForDisplay(globalCachedCards.map((item) =>
            item.deviceId === card.deviceId && item.sessionId === card.sessionId
              ? { ...item, status: 'idle' }
              : item));
          commitGlobalCachedCards(optimistic);
          try {
            await callApi('confirmSession', { deviceId: card.deviceId, sessionId: card.sessionId });
            if (!window?.__dshAuSseConnected && typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
              window.dispatchEvent(new CustomEvent('dsh-au:refresh-state'));
            }
          } catch {}
        }
      }

      /** 静默预热或拉取最新的全局会话列表（即使面板从未展开过）。 */
      async function syncGlobalCards() {
        const completionRevision = todoCompletionRevision;
        try {
          let auSnap = typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null;
          const [data, fetchedSnap] = await Promise.all([
            callApi('getState'),
            !auSnap
              ? fetch('/dsh-au/api', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ action: 'getState' }),
                }).then((r) => r.json()).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (completionRevision !== todoCompletionRevision) return globalCachedCards;
          if (fetchedSnap?.ok && typeof window !== 'undefined') {
            window.__dshAuLastStateSnap = fetchedSnap;
            auSnap = fetchedSnap;
          }
          if (Array.isArray(data.cards)) {
            if (typeof data.localDeviceId === 'string' && data.localDeviceId) {
              globalLocalDeviceId = data.localDeviceId;
            }
            const nextCards = sortCardsForDisplay(reconcileCardsWithAuSnap(applyTodoCompletionState(data), auSnap, globalLocalDeviceId));
            commitGlobalCachedCards(nextCards, { notify: false });
            globalCardsFetchedOnce = true;
          }
        } catch {}
        return globalCachedCards;
      }

      /**
       * 轮流跳转待处理/未读会话（Ctrl+Delete 全局核心入口）：
       * 完全独立于 Todo 面板生命周期，面板未展开或功能未开启时同样秒级响应。
       */
      async function cycleWaitingSessionGlobal(openSession = openWorkspaceSession) {
        if (typeof window !== 'undefined' && window.__dshAuLastStateSnap) {
          const auSnap = window.__dshAuLastStateSnap;
          if (auSnap?.self?.deviceId && !globalLocalDeviceId) {
            globalLocalDeviceId = auSnap.self.deviceId;
          }
          globalCachedCards = sortCardsForDisplay(reconcileCardsWithAuSnap(globalCachedCards, auSnap, globalLocalDeviceId));
        }
        let pool = globalCachedCards.filter((card) => card.status === 'done' || card.status === 'error' || card.status === 'waiting');
        if (!pool.length && !globalCardsFetchedOnce) {
          // 按下瞬间 0ms 立即给出反馈，避免首次拉取期间用户感觉按键无响应
          showTodoCycleNotice('正在检查未读对话...');
          const fresh = await syncGlobalCards();
          pool = fresh.filter((card) => card.status === 'done' || card.status === 'error' || card.status === 'waiting');
        }
        if (!pool.length) {
          showTodoCycleNotice(globalCardsFetchedOnce ? '当前没有待确认的对话' : '暂时无法读取对话状态，请稍后重试');
          return false;
        }
        globalCycleCursor = (globalCycleCursor + 1) % pool.length;
        const target = pool[globalCycleCursor];
        const targetTitle = typeof target?.title === 'string' && target.title.trim() && !target.title.endsWith('待处理对话')
          ? `：${target.title.trim()}`
          : '';
        showTodoCycleNotice(`正在切换到下一个未读对话${targetTitle}...`);
        await navigateToCardGlobal(target, { confirm: true, openSession });
        return true;
      }

      /** 常驻安装全局待处理会话快捷键轮流跳转服务。 */
      function installGlobalWaitingSessionCycleService(ctx) {
        const onKeyDown = (event) => {
          if (event.defaultPrevented || findShortcutAction(event) !== 'todo.cycle') return;
          event.preventDefault();
          void cycleWaitingSessionGlobal();
        };

        const onCycleEvent = () => {
          void cycleWaitingSessionGlobal();
        };

        // 仅在最近分组展开或此前已拉取过时才触发网络刷新，避免后台静默扫盘
        const onRefreshState = () => {
          if (!recentCollapsed || globalCardsFetchedOnce) {
            void syncGlobalCards();
          }
        };

        // 收到设备状态快照时，仅纯内存对账更新卡片，零网络/磁盘 IO 开销
        const onSelfStateForGlobal = (event) => {
          const auSnap = event?.detail?._auSnap || (typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null);
          if (auSnap?.self?.deviceId && !globalLocalDeviceId) globalLocalDeviceId = auSnap.self.deviceId;
          if (auSnap) {
            const nextCards = sortCardsForDisplay(reconcileCardsWithAuSnap(globalCachedCards, auSnap, globalLocalDeviceId));
            commitGlobalCachedCards(nextCards);
          }
        };

        // 监听其他模块发起的 Todo 状态拉取结果，保持全局卡片缓存同步
        const onTodoStateData = (event) => {
          const data = event?.detail;
          if (data && Array.isArray(data.cards)) {
            if (typeof data.localDeviceId === 'string' && data.localDeviceId) {
              globalLocalDeviceId = data.localDeviceId;
            }
            const auSnap = typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null;
            const nextCards = sortCardsForDisplay(reconcileCardsWithAuSnap(applyTodoCompletionState(data), auSnap, globalLocalDeviceId));
            globalCardsFetchedOnce = true;
            commitGlobalCachedCards(nextCards);
          }
        };

        // 挂载时若已有其他模块拉取好的待办数据或顶栏状态快照，立即初始化进内存，确保首次按键也无需等待网络
        if (typeof window !== 'undefined' && window.__dshAuLastTodoStateData) {
          onTodoStateData({ detail: window.__dshAuLastTodoStateData });
        } else if (typeof window !== 'undefined' && window.__dshAuLastStateSnap) {
          onSelfStateForGlobal({ detail: { _auSnap: window.__dshAuLastStateSnap } });
        }

        // 订阅侧边栏 store 变更监听器：受控 iframe 收到完成快照并亮绿点时，毫秒级同步更新内存中的全局卡片缓存
        const onSidebarStoreChange = () => {
          const auSnap = typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null;
          const nextCards = sortCardsForDisplay(reconcileCardsWithAuSnap(globalCachedCards, auSnap, globalLocalDeviceId));
          commitGlobalCachedCards(nextCards);
        };
        remoteWorkspacesClient?.helpers?.store?.listeners?.add?.(onSidebarStoreChange);

        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener(TODO_CYCLE_EVENT, onCycleEvent);
        window.addEventListener('dsh-au:refresh-state', onRefreshState);
        window.addEventListener('dsh-au:self-state', onSelfStateForGlobal);
        window.addEventListener('dsh-au:todo-state-data', onTodoStateData);

        return () => {
          remoteWorkspacesClient?.helpers?.store?.listeners?.delete?.(onSidebarStoreChange);
          window.removeEventListener('keydown', onKeyDown, true);
          window.removeEventListener(TODO_CYCLE_EVENT, onCycleEvent);
          window.removeEventListener('dsh-au:refresh-state', onRefreshState);
          window.removeEventListener('dsh-au:self-state', onSelfStateForGlobal);
          window.removeEventListener('dsh-au:todo-state-data', onTodoStateData);
        };
      }

      /** 复用侧栏的真实远端选中状态，先将连接路由 ID 归到设备，避免仍高亮后台保留的本机会话。 */
      function readTodoRemoteSelection() {
        const store = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient?.helpers?.store : null;
        if (!store) return { deviceId: '', sessionId: '' };
        const activeId = store.activeDeviceId;
        if (!activeId || activeId === 'local' || activeId === store.localDeviceId) return { deviceId: '', sessionId: '' };
        const device = (store.devices || []).find((item) => item.id === activeId || item.deviceId === activeId
          || item.selectedRoute?.id === activeId || item.routes?.some((route) => route.id === activeId));
        const deviceId = device?.deviceId || device?.id || activeId;
        const sessionId = store.selectedSessionByDevice?.get?.(deviceId) || store.selectedSessionByDevice?.get?.(activeId)
          || store.controlledSnapshots?.get?.(deviceId)?.currentSessionId || store.controlledSnapshots?.get?.(activeId)?.currentSessionId || '';
        return { deviceId, sessionId };
      }

      const recentStateListeners = new Set();

      /** 广播「最近」状态变更，同步左侧顶部列表与底部会话行的一键固定按钮高亮。 */
      function notifyRecentStateChanged() {
        for (const listener of [...recentStateListeners]) {
          try { listener(globalCachedCards); } catch {}
        }
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent(RECENT_STATE_CHANGED_EVENT, { detail: { cards: globalCachedCards } }));
        }
      }

      /** 判断某设备会话当前是否已「固定到最近」。 */
      function isSessionPinnedToRecent(deviceId, sessionId) {
        if (!sessionId) return false;
        const targetLocal = !deviceId || deviceId === 'local' || (globalLocalDeviceId && deviceId === globalLocalDeviceId);
        return globalCachedCards.some((card) =>
          card?.sessionId === sessionId
          && card.pinned === true
          && (targetLocal ? isLocalCard(card, globalLocalDeviceId) : card.deviceId === deviceId)
        );
      }

      /** 从底部原生会话行或顶部条目一键切换「固定到最近」，乐观生效并同步后端。 */
      async function togglePinSessionToRecent(meta) {
        if (!meta?.sessionId) return { ok: false, error: '缺少 sessionId' };
        const effectiveLocalId = globalLocalDeviceId || window.__dshAuLastStateSnap?.self?.deviceId || 'local';
        const isLocal = meta.isLocal === true || !meta.deviceId || meta.deviceId === 'local' || meta.deviceId === effectiveLocalId;
        const targetDeviceId = isLocal ? effectiveLocalId : meta.deviceId;
        const nextPinned = !isSessionPinnedToRecent(targetDeviceId, meta.sessionId);
        const key = `${targetDeviceId}:${meta.sessionId}`;
        if (nextPinned) {
          completedTodoSessions.delete(key);
          completedTodoSessions.delete(`local:${meta.sessionId}`);
        }
        todoCompletionRevision += 1;
        let found = false;
        let matchedCard = null;
        const nextList = globalCachedCards.map((item) => {
          const same = item.sessionId === meta.sessionId && (isLocal ? isLocalCard(item, effectiveLocalId) : item.deviceId === targetDeviceId);
          if (!same) return item;
          found = true;
          matchedCard = { ...item, pinned: nextPinned, hidden: false };
          return matchedCard;
        });
        if (!found && nextPinned) {
          matchedCard = {
            deviceId: targetDeviceId,
            deviceName: meta.deviceName || (isLocal ? '本机' : targetDeviceId),
            sessionId: meta.sessionId,
            title: meta.title || '未命名对话',
            summary: '',
            workspace: meta.workspace || '默认工作区',
            updatedAt: Number(meta.updatedAt) || Date.now(),
            priority: 'P4',
            sortOrder: -(Number(meta.updatedAt) || Date.now()),
            todos: [],
            pinned: true,
            hidden: false,
            status: meta.status || 'idle',
            isLocal,
          };
          nextList.push(matchedCard);
        }
        const overrideEpoch = setRecentOptimisticOverride(
          isLocal ? 'local' : targetDeviceId,
          meta.sessionId,
          { pinned: nextPinned, ...(nextPinned ? { hidden: false } : {}) },
          { fallbackCard: matchedCard, localDeviceId: effectiveLocalId },
        );
        globalCachedCards = sortCardsForDisplay(nextList);
        notifyRecentStateChanged();
        try {
          const res = await callApi('setPinned', { deviceId: isLocal ? 'local' : targetDeviceId, sessionId: meta.sessionId, pinned: nextPinned });
          const ok = res?.ok !== false;
          settleRecentOptimisticOverride(isLocal ? 'local' : targetDeviceId, meta.sessionId, overrideEpoch, { ok, localDeviceId: effectiveLocalId });
          // SSE 已连通时由后端推送自然触发单路对账，避免重复并发 getState；未连通或失败时立刻拉取对齐。
          if (!ok || !(typeof window !== 'undefined' && window.__dshAuSseConnected === true)) {
            void syncGlobalCards().then(() => notifyRecentStateChanged());
          }
          return res;
        } catch (error) {
          settleRecentOptimisticOverride(isLocal ? 'local' : targetDeviceId, meta.sessionId, overrideEpoch, { ok: false, localDeviceId: effectiveLocalId });
          void syncGlobalCards().then(() => notifyRecentStateChanged());
          return { ok: false, error: error?.message || '固定状态保存失败' };
        }
      }

      /** 同步根元素标记：当顶部「最近」分组已高亮当前对话时，仅从视觉层压制底部原生工作区树的重复选中底色。 */
      function syncDocumentRecentSelectedAttr(active, doc = typeof document !== 'undefined' ? document : null) {
        const root = doc?.documentElement;
        if (!root) return;
        if (active) root.setAttribute?.(RECENT_SELECTED_ATTR, 'true');
        else root.removeAttribute?.(RECENT_SELECTED_ATTR);
      }

      /** 判断指定会话当前是否位于侧栏「最近」分组中（开关关闭或已被移出时返回 false）。 */
      function findSessionInRecentGroup(sessionId, deviceId = '', cardsSource = globalCachedCards) {
        if (!sessionId) return null;
        const todoEnabled = typeof featuresStore === 'undefined'
          || !featuresStore?.snapshot?.loaded
          || featuresStore.snapshot.todo === true;
        if (!todoEnabled) return null;
        const { pinnedCards, reviewingCards, dynamicCards } = partitionRecentCards(cardsSource);
        const matchesDevice = (card) => {
          if (!deviceId) return true;
          const targetLocal = deviceId === 'local' || (globalLocalDeviceId && deviceId === globalLocalDeviceId);
          return targetLocal ? isLocalCard(card, globalLocalDeviceId) : card.deviceId === deviceId;
        };
        const pinnedIdx = pinnedCards.findIndex((card) => card.sessionId === sessionId && matchesDevice(card));
        if (pinnedIdx >= 0) return { card: pinnedCards[pinnedIdx], inReviewing: false, inDynamicOverflow: false, dynamicIndex: -1 };
        const reviewIdx = reviewingCards.findIndex((card) => card.sessionId === sessionId && matchesDevice(card));
        if (reviewIdx >= 0) return { card: reviewingCards[reviewIdx], inReviewing: true, inDynamicOverflow: false, dynamicIndex: -1 };
        const dynIdx = dynamicCards.findIndex((card) => card.sessionId === sessionId && matchesDevice(card));
        if (dynIdx >= 0) return { card: dynamicCards[dynIdx], inReviewing: false, inDynamicOverflow: dynIdx >= RECENT_DYNAMIC_LIMIT, dynamicIndex: dynIdx };
        return null;
      }

      function isSessionInRecentGroup(sessionId, deviceId = '', cardsSource = globalCachedCards) {
        return Boolean(findSessionInRecentGroup(sessionId, deviceId, cardsSource));
      }

      /** 若目标会话位于「最近」分组中，则自动展开（含待验收子区）并平滑滚动到顶部对应条目，返回 true；否则返回 false。 */
      function revealSessionInRecentGroup(sessionId, { deviceId = '', expand = true, skipScroll = false, doc = typeof document !== 'undefined' ? document : null } = {}) {
        const matched = findSessionInRecentGroup(sessionId, deviceId);
        if (!matched) return false;
        if (expand && recentCollapsed) {
          setRecentCollapsed(false);
        }
        if (expand && matched.inReviewing && recentReviewingCollapsed) {
          setRecentReviewingCollapsed(false);
        }
        // 用户原地点击「最近分组」条目时卡片本就在视口中，跳过 DOM 查询与 scrollIntoView 防同步重排卡顿。
        if (skipScroll) {
          return true;
        }
        const payload = {
          sessionId: matched.card.sessionId,
          deviceId: matched.card.deviceId || '',
          expandOverflow: Boolean(expand && matched.inDynamicOverflow),
          dynamicIndex: expand ? matched.dynamicIndex : -1,
        };
        for (const listener of [...recentRevealListeners]) {
          try { listener(payload); } catch {}
        }
        const scrollToRecentRow = () => {
          if (!doc?.querySelector) return false;
          const recentRoot = doc.querySelector(`div.dsh-au-recent-root[${RECENT_ROOT_ATTR}="1"]`);
          if (!recentRoot || recentRoot.hasAttribute?.('hidden')) return false;
          const rows = Array.from(recentRoot.querySelectorAll?.('.dsh-au-recent-item') || []);
          const targetRow = rows.find((el) => el.getAttribute?.('data-recent-session-id') === matched.card.sessionId) || null;
          if (targetRow && typeof targetRow.scrollIntoView === 'function') {
            try { targetRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { try { targetRow.scrollIntoView(); } catch {} }
            return true;
          }
          const scroller = recentRoot.closest?.('[class*="_treeBody"]') || recentRoot.parentElement;
          if (scroller && typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: 0, behavior: 'smooth' });
            return true;
          }
          if (scroller) {
            scroller.scrollTop = 0;
            return true;
          }
          return false;
        };
        if (typeof window?.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => {
            if (!scrollToRecentRow() && typeof window?.setTimeout === 'function') {
              window.setTimeout(scrollToRecentRow, 80);
            }
          });
        } else {
          scrollToRecentRow();
        }
        return true;
      }

      /** 查找或创建位于原生工作区树正上方的独立挂载节点，绝不侵入 div[role="tree"] 或使用 data-row-key。 */
      function ensureSidebarRecentMountNode(doc = typeof document !== 'undefined' ? document : null) {
        if (!doc?.querySelector) return null;
        const treeContainer = remoteWorkspacesClient?.helpers?.findNativeWorkspaceTreeContainer?.(doc)
          || doc.querySelector('[class*="_treeBody"] div[role="tree"][class*="_list"]:not([class*="_searchTree"])')
          || doc.querySelector('aside[data-slot="sidebar"] [data-slot="sidebar.workspaces"] div[role="tree"]:not([class*="_searchTree"])');
        const parent = treeContainer?.parentElement;
        if (!treeContainer || !parent) return null;
        let mountNode = parent.querySelector(`:scope > div.dsh-au-recent-root[${RECENT_ROOT_ATTR}="1"]`)
          || doc.querySelector(`div.dsh-au-recent-root[${RECENT_ROOT_ATTR}="1"]`);
        if (!mountNode && typeof doc.createElement === 'function') {
          mountNode = doc.createElement('div');
          mountNode.className = 'dsh-au-recent-root';
          mountNode.setAttribute(RECENT_ROOT_ATTR, '1');
        }
        if (mountNode && (mountNode.parentElement !== parent || mountNode.nextElementSibling !== treeContainer)) {
          parent.insertBefore(mountNode, treeContainer);
        }
        const searchTree = parent.querySelector('[class*="_searchTree"]');
        const searchActive = Boolean(searchTree && searchTree.offsetParent !== null);
        if (mountNode) {
          if (searchActive) mountNode.setAttribute('hidden', '');
          else mountNode.removeAttribute('hidden');
        }
        return mountNode;
      }

      /** 侧栏「最近」分组内的紧凑双行对话条目，支持双击标题重命名、备注角标/行内备注、悬停快捷操作与右键菜单。 */
      function SidebarRecentItemImpl({
        card, selected, isLocal, prioOpen, editing, editingDraft, renaming,
        noteOpen, noteDraft, savingNote,
        onTogglePrioOpen, onOpen, onContextMenu, onStartRename, onChangeRenameDraft, onCommitRename, onCancelRename,
        onOpenNote, onChangeNoteDraft, onSaveNote, onCancelNote,
        onSetPriority, onTogglePinned, onToggleReviewing, onComplete,
      }) {
        const prio = normalizeRecentPriority(card.priority);
        const noteText = typeof card.note === 'string' ? card.note.trim() : '';
        const isStale = card.stale === true;
        const status = card.status || 'idle';
        const statusDot = resolveRecentNativeStatusDot(status);
        const transport = isLocal ? '' : resolveDeviceConnectionTransport(card.deviceId);
        const deviceLabel = isLocal ? '本机' : (card.deviceName || card.deviceId || '远端');
        const deviceTitle = transport ? `${deviceLabel}（${transport}）` : deviceLabel;
        const workspaceLabel = card.workspace || '默认工作区';
        return h('div', {
          className: 'dsh-au-recent-item',
          role: 'button',
          tabIndex: editing ? -1 : 0,
          'data-recent-session-id': card.sessionId || '',
          'data-recent-device-id': card.deviceId || '',
          'data-selected': String(selected),
          'data-status': status,
          'data-pinned': String(card.pinned === true),
          'data-reviewing': String(card.reviewing === true),
          'data-has-note': String(Boolean(noteText)),
          'data-stale': isStale ? 'true' : undefined,
          'data-prio-open': String(prioOpen),
          'data-note-open': String(Boolean(noteOpen)),
          'data-editing': String(Boolean(editing)),
          'aria-current': selected ? 'page' : undefined,
          title: editing ? undefined : `${card.title || '未命名对话'}\n${workspaceLabel} · ${deviceTitle}${isStale ? '\n弱网缓存 · 同步中' : ''}${noteText ? `\n备注：${noteText}` : ''}`,
          onClick: () => { if (!editing) onOpen(card); },
          onContextMenu: (ev) => {
            if (editing) return;
            ev.preventDefault();
            ev.stopPropagation();
            onContextMenu?.(card, isLocal, ev);
          },
          onKeyDown: (ev) => {
            if (editing) return;
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              onOpen(card);
            }
          },
        }, [
          h('div', { key: 'top', className: 'dsh-au-recent-top' }, [
            // 复用 DSH 原生 StateDot（加载转圈 / 未读绿灯 / 待处理黄灯 / 报错红灯），未导出时自动走同色兜底圆点
            statusDot ? h('span', {
              key: 'dot',
              className: 'dsh-au-recent-status',
              'data-status-state': statusDot.state,
              title: statusDot.label,
              'aria-label': statusDot.label,
            }, NativeStateDot
              ? h(NativeStateDot, { state: statusDot.state })
              : h('span', { className: 'dsh-au-recent-dot-fallback', 'data-state': statusDot.state, 'aria-hidden': true })) : null,
            prio ? h('button', {
              key: 'prio', type: 'button', className: 'dsh-au-recent-prio', 'data-priority': prio,
              title: `当前优先级 ${prio}，点击调整`,
              onClick: (ev) => { ev.stopPropagation(); onTogglePrioOpen(); },
            }, prio) : null,
            card.pinned === true ? h('span', { key: 'pin-mark', className: 'dsh-au-recent-pin-mark', title: '已固定到最近' }, h(RecentPinIcon, { size: 10 })) : null,
            editing
              ? h('input', {
                  key: 'rename-input',
                  type: 'text',
                  className: 'dsh-au-recent-rename-input',
                  value: editingDraft ?? '',
                  disabled: Boolean(renaming),
                  'aria-label': '重命名对话',
                  ref: (node) => {
                    if (node && node.dataset?.dshAuFocused !== '1') {
                      if (node.dataset) node.dataset.dshAuFocused = '1';
                      node.focus?.();
                      node.select?.();
                    }
                  },
                  onClick: (ev) => ev.stopPropagation(),
                  onDoubleClick: (ev) => ev.stopPropagation(),
                  onPointerDown: (ev) => ev.stopPropagation(),
                  onChange: (ev) => onChangeRenameDraft?.(ev.target.value),
                  onBlur: () => { if (!renaming) onCommitRename?.(card, isLocal); },
                  onKeyDown: (ev) => {
                    ev.stopPropagation();
                    if (ev.nativeEvent?.isComposing || ev.isComposing || ev.keyCode === 229) return;
                    if (ev.key === 'Enter') {
                      ev.preventDefault();
                      onCommitRename?.(card, isLocal);
                    } else if (ev.key === 'Escape') {
                      ev.preventDefault();
                      onCancelRename?.();
                    }
                  },
                })
              : h('span', {
                  key: 'title',
                  className: 'dsh-au-recent-title',
                  title: `${card.title || '未命名对话'}（双击重命名）`,
                  onDoubleClick: (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    onStartRename?.(card);
                  },
                }, card.title || '未命名对话'),
            !editing && noteText ? h('button', {
              key: 'note-badge',
              type: 'button',
              className: 'dsh-au-recent-note-badge',
              title: `备注：${noteText}（点击编辑）`,
              'aria-label': `备注：${noteText}`,
              onClick: (ev) => {
                ev.stopPropagation();
                onOpenNote?.(card);
              },
            }, [
              h(RecentNoteIcon, { key: 'ni', size: 10 }),
              h('span', { key: 'nt' }, '注'),
            ]) : null,
            !editing ? h('span', { key: 'time', className: 'dsh-au-recent-time' }, formatCompactRecentTime(card.updatedAt)) : null,
          ]),
          h('div', { key: 'sub', className: 'dsh-au-recent-sub' }, [
            h('span', { key: 'ws', className: 'dsh-au-recent-workspace', title: workspaceLabel }, workspaceLabel),
            h('span', { key: 'sep', className: 'dsh-au-recent-sep', 'aria-hidden': true }, '·'),
            h('span', { key: 'dev', className: 'dsh-au-recent-device', 'data-remote': String(!isLocal), title: isStale ? `${deviceTitle} · 弱网缓存 · 同步中` : deviceTitle },
              !isLocal
                ? [h(RemoteMonitorIcon, { key: 'ico' }), h('span', { key: 'txt' }, deviceLabel)]
                : deviceLabel),
            h('span', { key: 'actions', className: 'dsh-au-recent-actions', onClick: (ev) => ev.stopPropagation() }, [
              h('button', {
                key: 'act-pin', type: 'button', className: 'dsh-au-recent-action-btn',
                'data-active': String(card.pinned === true),
                title: card.pinned ? '取消固定' : '固定到最近', 'aria-label': card.pinned ? '取消固定' : '固定到最近',
                onClick: (ev) => onTogglePinned(card, ev),
              }, h(RecentPinIcon, { size: 11 })),
              h('button', {
                key: 'act-review', type: 'button', className: 'dsh-au-recent-action-btn is-review',
                'data-active': String(card.reviewing === true),
                title: card.reviewing ? '取消待验收' : '标注为待验收', 'aria-label': card.reviewing ? '取消待验收' : '标注为待验收',
                onClick: (ev) => onToggleReviewing(card, ev),
              }, h(RecentReviewIcon, { size: 11 })),
              h('button', {
                key: 'act-note', type: 'button', className: 'dsh-au-recent-action-btn is-note',
                'data-active': String(Boolean(noteText) || Boolean(noteOpen)),
                title: noteText ? '编辑备注' : '添加备注', 'aria-label': noteText ? '编辑备注' : '添加备注',
                onClick: (ev) => { ev.stopPropagation(); onOpenNote?.(card); },
              }, h(RecentNoteIcon, { size: 11 })),
              h('button', {
                key: 'act-done', type: 'button', className: 'dsh-au-recent-action-btn is-remove',
                title: '从最近移出（下次发新消息自动恢复）', 'aria-label': '从最近移出',
                onClick: (ev) => onComplete(card, ev),
              }, h(RecentCheckIcon)),
            ]),
          ]),
          prioOpen ? h('div', { key: 'prio-pop', className: 'dsh-au-recent-prio-popover', onClick: (ev) => ev.stopPropagation() },
            [
              { val: 'P0', label: 'P0' },
              { val: 'P1', label: 'P1' },
              { val: 'P2', label: 'P2' },
              { val: '', label: '清除' },
            ].map((opt) => h('button', {
              key: opt.val || 'none', type: 'button', className: 'dsh-au-recent-prio-opt',
              'data-priority': opt.val, 'data-active': String(prio === opt.val),
              onClick: (ev) => { ev.stopPropagation(); onSetPriority(card, opt.val || 'P4'); },
            }, opt.label))
          ) : null,
          noteOpen ? h('div', {
            key: 'note-editor',
            className: 'dsh-au-recent-note-editor',
            onClick: (ev) => ev.stopPropagation(),
            onPointerDown: (ev) => ev.stopPropagation(),
          }, [
            h('input', {
              key: 'note-input',
              type: 'text',
              className: 'dsh-au-recent-note-input',
              value: noteDraft ?? '',
              disabled: Boolean(savingNote),
              maxLength: 500,
              placeholder: '输入对话备注，Enter 保存',
              'aria-label': '编辑对话备注',
              ref: (node) => {
                if (node && node.dataset?.dshAuNoteFocused !== '1') {
                  if (node.dataset) node.dataset.dshAuNoteFocused = '1';
                  node.focus?.();
                  node.select?.();
                }
              },
              onChange: (ev) => onChangeNoteDraft?.(ev.target.value),
              onKeyDown: (ev) => {
                ev.stopPropagation();
                if (ev.nativeEvent?.isComposing || ev.isComposing || ev.keyCode === 229) return;
                if (ev.key === 'Enter') {
                  ev.preventDefault();
                  onSaveNote?.(card, noteDraft ?? '');
                } else if (ev.key === 'Escape') {
                  ev.preventDefault();
                  onCancelNote?.();
                }
              },
            }),
            h('div', { key: 'note-btns', className: 'dsh-au-recent-note-editor-actions' }, [
              h('button', {
                key: 'save', type: 'button', className: 'dsh-au-recent-note-btn is-primary',
                disabled: Boolean(savingNote),
                onClick: (ev) => { ev.stopPropagation(); onSaveNote?.(card, noteDraft ?? ''); },
              }, '保存'),
              noteText ? h('button', {
                key: 'clear', type: 'button', className: 'dsh-au-recent-note-btn',
                disabled: Boolean(savingNote),
                onClick: (ev) => { ev.stopPropagation(); onSaveNote?.(card, ''); },
              }, '清除') : null,
              h('button', {
                key: 'cancel', type: 'button', className: 'dsh-au-recent-note-btn',
                disabled: Boolean(savingNote),
                onClick: (ev) => { ev.stopPropagation(); onCancelNote?.(); },
              }, '取消'),
            ]),
          ]) : null,
        ]);
      }

      function areSidebarRecentItemPropsEqual(prev, next) {
        if (prev === next) return true;
        if (!prev || !next) return false;
        return Boolean(prev.selected) === Boolean(next.selected)
          && Boolean(prev.isLocal) === Boolean(next.isLocal)
          && Boolean(prev.prioOpen) === Boolean(next.prioOpen)
          && Boolean(prev.editing) === Boolean(next.editing)
          && (!prev.editing || prev.editingDraft === next.editingDraft)
          && Boolean(prev.renaming) === Boolean(next.renaming)
          && Boolean(prev.noteOpen) === Boolean(next.noteOpen)
          && (!prev.noteOpen || prev.noteDraft === next.noteDraft)
          && Boolean(prev.savingNote) === Boolean(next.savingNote)
          && areRecentCardsEqual([prev.card], [next.card]);
      }

      const SidebarRecentItem = typeof React.memo === 'function'
        ? React.memo(SidebarRecentItemImpl, areSidebarRecentItemPropsEqual)
        : SidebarRecentItemImpl;

      /** 侧边工作区顶部常驻「最近」置顶分组：双层排序、悬停快捷操作、原地切换不滚跳。 */
      function SidebarRecentSection({ openSession, useSelectedSession = () => '' }) {
        const [collapsed, setCollapsed] = useRecentCollapsed();
        const [reviewingCollapsed, setReviewingCollapsed] = useRecentReviewingCollapsed();
        const [dynamicVisibleLimit, setDynamicVisibleLimit] = useState(RECENT_DYNAMIC_LIMIT);
        const [focusFlash, setFocusFlash] = useState(false);
        const [openPrioKey, setOpenPrioKey] = useState('');
        const [exportingKey, setExportingKey] = useState('');
        const [editingKey, setEditingKey] = useState('');
        const [editingDraft, setEditingDraft] = useState('');
        const [renamingKey, setRenamingKey] = useState('');
        const [noteKey, setNoteKey] = useState('');
        const [noteDraft, setNoteDraft] = useState('');
        const [savingNoteKey, setSavingNoteKey] = useState('');
        const [contextMenu, setContextMenu] = useState(null);
        const renameSettledRef = useRef(false);
        const selectedSessionId = useSelectedSession((sessionId) => sessionId) || '';
        const [remoteSelection, setRemoteSelection] = useState(readTodoRemoteSelection);
        const [cards, setCards] = useState(() => globalCachedCards);
        const [localDeviceId, setLocalDeviceId] = useState(() => globalLocalDeviceId);
        const [notice, setNotice] = useState('');
        const [loading, setLoading] = useState(() => !globalCardsFetchedOnce);
        const toggleBtnRef = useRef(null);
        const sectionRef = useRef(null);
        const refreshInFlightRef = useRef(false);
        const refreshPendingRef = useRef(false);
        const previousNativeSelectionId = useRef(null);
        const pendingNativeSelectionId = useRef('');
        const lastSelfDigestRef = useRef('');
        const cardKey = (card) => `${card.deviceId}:${card.sessionId}`;
        const setCardsIfChanged = useCallback((updater) => {
          setCards((cur) => {
            const next = typeof updater === 'function' ? updater(cur) : updater;
            return areRecentCardsEqual(cur, next) ? cur : next;
          });
        }, []);

        useEffect(() => {
          const store = remoteWorkspacesClient?.helpers?.store;
          if (!store?.listeners) return undefined;
          const syncSelection = () => {
            const next = readTodoRemoteSelection();
            setRemoteSelection((cur) => (cur.deviceId === next.deviceId && cur.sessionId === next.sessionId ? cur : next));
          };
          store.listeners.add(syncSelection);
          syncSelection();
          return () => store.listeners.delete(syncSelection);
        }, []);

        useEffect(() => {
          const onRecentState = (nextCards) => {
            if (Array.isArray(nextCards)) setCardsIfChanged(nextCards);
            if (globalLocalDeviceId) setLocalDeviceId(globalLocalDeviceId);
            if (globalCardsFetchedOnce) setLoading(false);
          };
          recentStateListeners.add(onRecentState);
          return () => recentStateListeners.delete(onRecentState);
        }, [setCardsIfChanged]);

        // 响应 Shift+\ 快捷键：滚到侧栏顶部、聚焦分组头并闪烁一次视觉高亮
        useEffect(() => {
          let flashTimer = null;
          const onFocusTrigger = () => {
            window.requestAnimationFrame(() => {
              const sec = sectionRef.current;
              const scroller = sec?.closest?.('[class*="_treeBody"]') || sec?.parentElement?.parentElement;
              if (scroller && typeof scroller.scrollTo === 'function') {
                scroller.scrollTo({ top: 0, behavior: 'smooth' });
              } else if (scroller) {
                scroller.scrollTop = 0;
              }
              toggleBtnRef.current?.focus?.({ preventScroll: false });
              setFocusFlash(true);
              if (flashTimer) window.clearTimeout(flashTimer);
              flashTimer = window.setTimeout(() => setFocusFlash(false), 900);
            });
          };
          recentFocusListeners.add(onFocusTrigger);
          return () => {
            recentFocusListeners.delete(onFocusTrigger);
            if (flashTimer) window.clearTimeout(flashTimer);
          };
        }, []);

        const refresh = useCallback(async () => {
          if (refreshInFlightRef.current) {
            // 单飞期间收到新的 SSE/操作刷新信号时标记待补刷，当前请求结束后立即再拉一轮，不再直接丢弃。
            refreshPendingRef.current = true;
            return;
          }
          refreshInFlightRef.current = true;
          const completionRevision = todoCompletionRevision;
          try {
            let auSnap = typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null;
            const [data, fetchedSnap] = await Promise.all([
              callApi('getState'),
              !auSnap
                ? fetch('/dsh-au/api', {
                    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'getState' }),
                  }).then((r) => r.json()).catch(() => null)
                : Promise.resolve(null),
            ]);
            if (completionRevision !== todoCompletionRevision) return;
            if (fetchedSnap?.ok && typeof window !== 'undefined') {
              window.__dshAuLastStateSnap = fetchedSnap;
              auSnap = fetchedSnap;
            }
            if (Array.isArray(data.cards)) {
              const effectiveLocalId = (typeof data.localDeviceId === 'string' && data.localDeviceId) || localDeviceId;
              if (effectiveLocalId) {
                globalLocalDeviceId = effectiveLocalId;
                setLocalDeviceId(effectiveLocalId);
              }
              const nextCards = sortCardsForDisplay(reconcileCardsWithAuSnap(applyTodoCompletionState(data), auSnap, effectiveLocalId));
              const changed = commitGlobalCachedCards(nextCards);
              globalCardsFetchedOnce = true;
              if (changed) setCardsIfChanged(nextCards);
              setNotice((cur) => (cur.startsWith('最近对话加载失败：') ? '' : cur));
            }
          } catch (error) {
            console.warn('[dsh-au-recent] getState failed:', error);
            setNotice(`最近对话加载失败：${error?.message || '未知错误'}`);
          } finally {
            setLoading(false);
            refreshInFlightRef.current = false;
            if (refreshPendingRef.current) {
              refreshPendingRef.current = false;
              void refresh();
            }
          }
        }, [localDeviceId, setCardsIfChanged]);

        // 展开时首次拉取 + 低频 6s 兜底轮询；折叠时停止定时扫盘，仅保留纯内存状态对账
        useEffect(() => {
          let timer = null;
          let sseDebounceTimer = null;
          const schedulePollTimer = () => {
            if (timer) {
              clearInterval(timer);
              timer = null;
            }
            if (collapsed) return;
            const intervalMs = (typeof window !== 'undefined' && window.__dshAuSseConnected === true)
              ? RECENT_SSE_POLL_INTERVAL_MS
              : RECENT_POLL_INTERVAL_MS;
            timer = setInterval(() => {
              if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
                void refresh();
              }
            }, intervalMs);
          };
          if (!collapsed) {
            void refresh();
            schedulePollTimer();
          }
          const onSseConnectionChange = () => {
            schedulePollTimer();
          };
          const onSseStateChanged = () => {
            if (collapsed) return;
            if (sseDebounceTimer) clearTimeout(sseDebounceTimer);
            sseDebounceTimer = setTimeout(() => {
              sseDebounceTimer = null;
              if (!collapsed) void refresh();
            }, 150);
          };
          const onNetworkWake = () => {
            if (collapsed) return;
            if (sseDebounceTimer) {
              clearTimeout(sseDebounceTimer);
              sseDebounceTimer = null;
            }
            void refresh();
          };
          const onSelfStateChange = (event) => {
            const detail = event?.detail || {};
            const auSnap = detail._auSnap || (typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null);
            if (collapsed) {
              if (auSnap) {
                setCardsIfChanged((cur) => (cur.length ? sortCardsForDisplay(reconcileCardsWithAuSnap(cur, auSnap, localDeviceId)) : cur));
              }
              return;
            }
            const selfPart = Array.isArray(detail.sessions)
              ? detail.sessions.map((s) => `${s?.id}:${s?.statusV2 || s?.status}`).join('|')
              : String(detail.statusV2 || '');
            const remotePart = Array.isArray(auSnap?.remotes)
              ? auSnap.remotes.map((r) => `${r?.id}:${r?.statusV2 || r?.status}:${JSON.stringify(r?.sessionStatesV2 || {})}`).join('|')
              : '';
            const digest = `${selfPart}##${remotePart}`;
            if (digest && digest !== lastSelfDigestRef.current) {
              lastSelfDigestRef.current = digest;
              if (auSnap) {
                setCardsIfChanged((cur) => sortCardsForDisplay(reconcileCardsWithAuSnap(cur, auSnap, localDeviceId)));
              }
              if (!detail.fromSse) void refresh();
            }
          };
          const onRemoteMetaMessage = (event) => {
            if (event.data?.source === 'dsh-au' && event.data?.type === 'frame-ready') {
              const now = Date.now();
              for (const [devId, pending] of pendingRemoteSelections.entries()) {
                if (now > pending.expiresAt) { pendingRemoteSelections.delete(devId); continue; }
                const targetFrame = document.querySelector(`iframe[name="${CONTROLLED_FRAME_PREFIX}${devId}"]`);
                if (targetFrame?.contentWindow === event.source) {
                  try { event.source.postMessage(pending.message, '*'); } catch {}
                }
              }
              return;
            }
            if (event.data?.source !== 'dsh-au-todo' || event.data?.type !== REMOTE_SESSIONS_META_MESSAGE) return;
            if (!Array.isArray(event.data.sessions)) return;
            let updatedMeta = false;
            for (const item of event.data.sessions) {
              if (!item?.sessionId || !item.title) continue;
              const prev = remoteSessionMetaCache.get(item.sessionId);
              if (!prev || prev.title !== item.title || prev.summary !== item.summary) {
                remoteSessionMetaCache.set(item.sessionId, item);
                updatedMeta = true;
              }
            }
            if (updatedMeta) {
              const auSnap = typeof window !== 'undefined' ? window.__dshAuLastStateSnap : null;
              setCardsIfChanged((cur) => sortCardsForDisplay(reconcileCardsWithAuSnap(cur, auSnap, localDeviceId)));
            }
          };
          const onTodoCardNavigated = (event) => {
            const navCard = event?.detail?.card;
            if (!navCard?.sessionId) return;
            if (navCard.status === 'done' || navCard.status === 'error') {
              setCardsIfChanged((cur) => sortCardsForDisplay(cur.map((item) =>
                item.deviceId === navCard.deviceId && item.sessionId === navCard.sessionId ? { ...item, status: 'idle' } : item)));
            }
          };
          window.addEventListener('dsh-au:self-state', onSelfStateChange);
          window.addEventListener('message', onRemoteMetaMessage);
          window.addEventListener('dsh-au:todo-card-navigated', onTodoCardNavigated);
          window.addEventListener('dsh-au:sse-connection-change', onSseConnectionChange);
          window.addEventListener('dsh-au:sse-state-changed', onSseStateChanged);
          window.addEventListener('dsh-au:network-wake', onNetworkWake);
          return () => {
            if (timer) clearInterval(timer);
            if (sseDebounceTimer) clearTimeout(sseDebounceTimer);
            window.removeEventListener('dsh-au:self-state', onSelfStateChange);
            window.removeEventListener('message', onRemoteMetaMessage);
            window.removeEventListener('dsh-au:todo-card-navigated', onTodoCardNavigated);
            window.removeEventListener('dsh-au:sse-connection-change', onSseConnectionChange);
            window.removeEventListener('dsh-au:sse-state-changed', onSseStateChanged);
            window.removeEventListener('dsh-au:network-wake', onNetworkWake);
          };
        }, [collapsed, localDeviceId, refresh, setCardsIfChanged]);

        // 原生侧栏切换本机会话时同步确认消除未读灯色
        useEffect(() => {
          const previous = previousNativeSelectionId.current;
          previousNativeSelectionId.current = selectedSessionId;
          if (previous === null) return;
          if (previous !== selectedSessionId) pendingNativeSelectionId.current = selectedSessionId;
          const sessionId = pendingNativeSelectionId.current;
          if (!sessionId) return;
          const card = cards.find((item) => isLocalCard(item, localDeviceId) && item.sessionId === sessionId);
          if (!card) return;
          pendingNativeSelectionId.current = '';
          if (card.hidden === true || completedTodoSessions.has(todoCompletionKey(card))) {
            setCards((cur) => sortCardsForDisplay(cur.filter((item) => item.sessionId !== sessionId)));
            if (card.status === 'done' || card.status === 'error') {
              void callApi('confirmSession', { deviceId: card.deviceId, sessionId }).catch(() => {});
            }
            return;
          }
          if (card.status !== 'done' && card.status !== 'error') return;
          setCards((cur) => sortCardsForDisplay(cur.map((item) =>
            isLocalCard(item, localDeviceId) && item.sessionId === sessionId ? { ...item, status: 'idle' } : item)));
          void callApi('confirmSession', { deviceId: card.deviceId, sessionId }).then(() => { void refresh(); }).catch(() => {});
        }, [cards, localDeviceId, refresh, selectedSessionId]);

        // 在「最近」区点击对话：原地切换本机或远端会话，禁止触发左侧栏向底部工作区滚跳
        const openCard = useCallback((card) => {
          setOpenPrioKey('');
          void navigateToCardGlobal(card, { confirm: true, localDeviceId, openSession, scrollSidebar: false });
        }, [localDeviceId, openSession]);

        const updatePriority = async (card, priority) => {
          setOpenPrioKey('');
          const key = todoCompletionKey(card);
          if (normalizeRecentPriority(priority)) {
            completedTodoSessions.delete(key);
          }
          todoCompletionRevision += 1;
          const overrideEpoch = setRecentOptimisticOverride(
            card.isLocal ? 'local' : card.deviceId,
            card.sessionId,
            { priority, ...(normalizeRecentPriority(priority) ? { hidden: false } : {}) },
            { fallbackCard: card, localDeviceId },
          );
          const nextList = sortCardsForDisplay(cards.map((item) =>
            item.deviceId === card.deviceId && item.sessionId === card.sessionId ? { ...item, priority, hidden: false } : item));
          globalCachedCards = nextList;
          setCards(nextList);
          notifyRecentStateChanged();
          try {
            const result = await callApi('setPriority', { deviceId: card.deviceId, sessionId: card.sessionId, priority });
            const ok = result?.ok !== false;
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok, localDeviceId });
            if (!ok) await refresh();
          } catch (error) {
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok: false, localDeviceId });
            setNotice(error?.message || '优先级保存失败');
            await refresh();
          }
        };

        const togglePinned = async (card, event) => {
          event?.stopPropagation?.();
          const pinned = card.pinned !== true;
          const key = todoCompletionKey(card);
          if (pinned) {
            completedTodoSessions.delete(key);
          }
          todoCompletionRevision += 1;
          const overrideEpoch = setRecentOptimisticOverride(
            card.isLocal ? 'local' : card.deviceId,
            card.sessionId,
            { pinned, ...(pinned ? { hidden: false } : {}) },
            { fallbackCard: card, localDeviceId },
          );
          const nextList = sortCardsForDisplay(cards.map((item) =>
            item.deviceId === card.deviceId && item.sessionId === card.sessionId ? { ...item, pinned, hidden: false } : item));
          globalCachedCards = nextList;
          setCards(nextList);
          notifyRecentStateChanged();
          try {
            const result = await callApi('setPinned', { deviceId: card.deviceId, sessionId: card.sessionId, pinned });
            const ok = result?.ok !== false;
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok, localDeviceId });
            if (!ok) {
              setNotice(result?.error || '固定状态保存失败');
              await refresh();
              return;
            }
            setNotice('');
          } catch (error) {
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok: false, localDeviceId });
            setNotice(error?.message || '固定状态保存失败');
            await refresh();
          }
        };

        const toggleReviewing = async (card, event) => {
          event?.stopPropagation?.();
          const reviewing = card.reviewing !== true;
          const key = todoCompletionKey(card);
          if (reviewing) {
            completedTodoSessions.delete(key);
          }
          todoCompletionRevision += 1;
          const overrideEpoch = setRecentOptimisticOverride(
            card.isLocal ? 'local' : card.deviceId,
            card.sessionId,
            { reviewing, ...(reviewing ? { hidden: false } : {}) },
            { fallbackCard: card, localDeviceId },
          );
          const nextList = sortCardsForDisplay(cards.map((item) =>
            item.deviceId === card.deviceId && item.sessionId === card.sessionId ? { ...item, reviewing, hidden: false } : item));
          globalCachedCards = nextList;
          setCards(nextList);
          notifyRecentStateChanged();
          try {
            const result = await callApi('setReviewing', { deviceId: card.deviceId, sessionId: card.sessionId, reviewing });
            const ok = result?.ok !== false;
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok, localDeviceId });
            if (!ok) {
              setNotice(result?.error || '待验收状态保存失败');
              await refresh();
              return;
            }
            setNotice('');
          } catch (error) {
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok: false, localDeviceId });
            setNotice(error?.message || '待验收状态保存失败');
            await refresh();
          }
        };

        const openNoteEditor = (card) => {
          if (!card?.sessionId) return;
          const key = cardKey(card);
          setContextMenu(null);
          setOpenPrioKey('');
          if (noteKey === key) {
            setNoteKey('');
            setNoteDraft('');
            return;
          }
          setNoteKey(key);
          setNoteDraft(typeof card.note === 'string' ? card.note : '');
        };

        const cancelNoteEditor = () => {
          setNoteKey('');
          setNoteDraft('');
        };

        const saveNoteCard = async (card, rawNote) => {
          if (!card?.sessionId) return;
          const key = cardKey(card);
          const cleanNote = String(rawNote || '').trim().slice(0, 500);
          const prevNote = typeof card.note === 'string' ? card.note : '';
          setNoteKey('');
          setNoteDraft('');
          if (cleanNote === prevNote) return;
          const patchNote = (val) => {
            const updater = (list) => list.map((item) => (cardKey(item) === key ? { ...item, note: val } : item));
            globalCachedCards = updater(globalCachedCards);
            setCards((cur) => updater(cur));
            notifyRecentStateChanged();
          };
          setSavingNoteKey(key);
          todoCompletionRevision += 1;
          const overrideEpoch = setRecentOptimisticOverride(
            card.isLocal ? 'local' : card.deviceId,
            card.sessionId,
            { note: cleanNote },
            { fallbackCard: card, localDeviceId },
          );
          patchNote(cleanNote);
          try {
            const result = await callApi('setNote', { deviceId: card.deviceId, sessionId: card.sessionId, note: cleanNote });
            if (result?.ok === false) throw new Error(result.error || '备注保存失败');
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok: true, localDeviceId });
            setNotice('');
          } catch (error) {
            settleRecentOptimisticOverride(card.isLocal ? 'local' : card.deviceId, card.sessionId, overrideEpoch, { ok: false, localDeviceId });
            patchNote(prevNote);
            setNotice(error?.message || '备注保存失败');
            await refresh();
          } finally {
            setSavingNoteKey((cur) => (cur === key ? '' : cur));
          }
        };

        const exportAndContinueCard = async (card, isLocal, event) => {
          event?.stopPropagation?.();
          if (!card?.sessionId) return;
          const key = cardKey(card);
          if (exportingKey === key) return;
          const cardLocal = typeof isLocal === 'boolean' ? isLocal : isLocalCard(card, localDeviceId);
          setExportingKey(key);
          setOpenPrioKey('');
          setNotice('');
          showTodoCycleNotice('正在导出日志并准备新对话…');
          try {
            const result = await callApi('exportAndContinueSession', {
              deviceId: cardLocal ? 'local' : card.deviceId,
              sessionId: card.sessionId,
              workspaceId: card.workspaceId || '',
              cwd: card.cwd || '',
            });
            const { exportPath, newSessionId, draftText, modelWarning } = result || {};
            await copyExportPathToClipboard(exportPath || '');
            if (!newSessionId) throw new Error(result?.error || '未返回新对话 ID');
            const finalDraft = draftText || `请先读取以下历史会话日志压缩包，基于其中的完整上下文继续后续工作：\n${exportPath || ''}\n先告诉我目标，和预期执行的步骤，以及下一步是什么`;
            if (cardLocal) {
              writeConversationDraftToLocalStorage(newSessionId, finalDraft);
              window.dispatchEvent?.(new CustomEvent(DEVICE_SELECT_EVENT, { detail: { deviceId: 'local', reason: 'recent-export-continue' } }));
              const hostCtx = recentHostCtx || remoteWorkspacesClient?.helpers?.store?.hostCtx || null;
              const sessionsSvc = hostCtx?.get?.('sessions') || hostCtx?.sessions || null;
              if (typeof sessionsSvc?.refresh === 'function') {
                try { await sessionsSvc.refresh(); } catch {}
              }
              openNativeSession(newSessionId, openSession);
              window.dispatchEvent?.(new CustomEvent('dsh-au:refresh-state'));
              void refresh();
            } else {
              const selectDetail = {
                deviceId: card.deviceId,
                sessionId: newSessionId,
                workspaceId: card.workspaceId || '',
                sessionTitle: card.title || '',
                reason: 'recent-session',
              };
              window.dispatchEvent?.(new CustomEvent(DEVICE_SELECT_EVENT, { detail: selectDetail }));
              if (!selectDetail.handledExternally) {
                remoteWorkspacesClient?.helpers?.syncExternalRemoteSelection?.(
                  { deviceId: card.deviceId, sessionId: newSessionId },
                  document,
                  { skipScroll: true, draftText: finalDraft },
                );
              }
            }
            showTodoCycleNotice(
              modelWarning ? `已导出并复制路径，新对话已填入提示词（${modelWarning}）` : '已导出日志并复制路径，新对话已就绪',
              modelWarning ? 'warn' : 'ok',
            );
          } catch (error) {
            showTodoCycleNotice(`导出日志失败：${error?.message || '未知错误'}`, 'error');
          } finally {
            setExportingKey((cur) => (cur === key ? '' : cur));
          }
        };

        const completeCard = async (card, event) => {
          event.stopPropagation();
          setOpenPrioKey('');
          const key = todoCompletionKey(card);
          const baselineAt = Math.max(Number(card.lastUserMessageAt) || 0, Number(card.updatedAt) || 0);
          const completed = {
            deviceId: card.deviceId, stateSeq: card.stateSeq, updatedAt: card.updatedAt,
            lastUserMessageAt: Number(card.lastUserMessageAt) || 0,
            hiddenAt: baselineAt > 0 ? baselineAt : Date.now(), pending: true,
          };
          completedTodoSessions.set(key, completed);
          todoCompletionRevision += 1;
          const filtered = cards.filter((item) => todoCompletionKey(item) !== key);
          setCards(filtered);
          globalCachedCards = globalCachedCards.filter((item) => todoCompletionKey(item) !== key);
          notifyRecentStateChanged();
          setNotice('');
          try {
            const result = await callApi('hideSession', {
              deviceId: card.deviceId, sessionId: card.sessionId,
              expectedEndSeq: Number.isSafeInteger(card.endSeq) && card.endSeq >= 0 ? card.endSeq : undefined,
              ...(Number.isFinite(card.lastUserMessageAt) ? { lastUserMessageAt: card.lastUserMessageAt } : {}),
              ...(Number.isFinite(card.updatedAt) ? { updatedAt: card.updatedAt } : {}),
            });
            if (!result?.ok) throw new Error(result?.error || '移出状态保存失败');
            completed.pending = false;
            if (result.confirmed === true && result.state?.status === 'idle' && Number.isSafeInteger(result.state.endSeq) && result.state.endSeq >= 0) {
              completed.stateSeq = Math.max(Number.isSafeInteger(completed.stateSeq) ? completed.stateSeq : -1, result.state.endSeq);
            }
            todoCompletionRevision += 1;
            window.dispatchEvent?.(new CustomEvent('dsh-au:refresh-state'));
          } catch (error) {
            if (completedTodoSessions.get(key) !== completed) return;
            completedTodoSessions.delete(key);
            todoCompletionRevision += 1;
            const restore = (cur) => sortCardsForDisplay(cur.some((item) => todoCompletionKey(item) === key) ? cur : [...cur, card]);
            setCards(restore);
            globalCachedCards = restore(globalCachedCards);
            notifyRecentStateChanged();
            setNotice(error?.message || '移出失败，会话仍在列表中');
            await refresh();
          }
        };

        const rwStore = remoteWorkspacesClient?.helpers?.store;
        const { pinnedCards, reviewingCards, dynamicCards } = partitionRecentCards(cards);
        const recentVisiblePool = [...pinnedCards, ...reviewingCards, ...dynamicCards];
        const selectedCard = recentVisiblePool.find((card) => (remoteSelection.deviceId
          ? card.sessionId === remoteSelection.sessionId && (card.deviceId === remoteSelection.deviceId || card.deviceId === rwStore?.activeDeviceId || !isLocalCard(card, localDeviceId))
          : isLocalCard(card, localDeviceId) && card.sessionId === selectedSessionId));
        const selectedCardKey = selectedCard ? cardKey(selectedCard) : '';
        const prevSelectedKeyRef = useRef(null);

        // 响应外部滚动聚焦指令（如底部点击、快捷键切换）：目标在折叠区时按 5 条步长展开到刚好覆盖该条
        useEffect(() => {
          const onReveal = (payload) => {
            if (Number.isInteger(payload?.dynamicIndex) && payload.dynamicIndex >= 0) {
              setDynamicVisibleLimit((cur) => getRevealRecentDynamicLimit(cur, payload.dynamicIndex));
            } else if (payload?.expandOverflow) {
              setDynamicVisibleLimit((cur) => getNextRecentDynamicLimit(cur, cur + RECENT_DYNAMIC_STEP));
            }
          };
          recentRevealListeners.add(onReveal);
          return () => recentRevealListeners.delete(onReveal);
        }, []);

        // 顶部「最近」处于展开态且命中当前对话时，压制底部工作区树的重复选中底色；未命中/折叠/卸载时自动还原
        useEffect(() => {
          const active = !collapsed && Boolean(selectedCardKey);
          syncDocumentRecentSelectedAttr(active);
          return () => syncDocumentRecentSelectedAttr(false);
        }, [collapsed, selectedCardKey]);

        // 选中对话发生切换且命中「最近」分组时，自动展开并平滑滚动到顶部对应条目
        useEffect(() => {
          const prevKey = prevSelectedKeyRef.current;
          prevSelectedKeyRef.current = selectedCardKey;
          if (prevKey === null || !selectedCardKey || prevKey === selectedCardKey || !selectedCard) return;
          if (Date.now() <= suppressAutoScrollUntil) return;
          revealSessionInRecentGroup(selectedCard.sessionId, { deviceId: selectedCard.deviceId, expand: true });
        }, [selectedCardKey]);

        const totalCount = pinnedCards.length + reviewingCards.length + dynamicCards.length;
        const effectiveDynamicLimit = Math.max(RECENT_DYNAMIC_LIMIT, dynamicVisibleLimit);
        const visibleDynamic = dynamicCards.slice(0, effectiveDynamicLimit);
        const hiddenDynamicCount = Math.max(0, dynamicCards.length - visibleDynamic.length);
        // 只要动态区已展开超过默认 5 条，无论是否全部展开，都允许一键收回到默认 5 条。
        const canCollapseDynamic = effectiveDynamicLimit > RECENT_DYNAMIC_LIMIT && dynamicCards.length > RECENT_DYNAMIC_LIMIT;

        // 菜单打开时：点击外部、按 Esc、滚动或改变窗口大小时自动关闭
        useEffect(() => {
          if (!contextMenu) return undefined;
          const onPointerDown = (ev) => {
            if (ev?.target?.closest?.('.dsh-au-recent-ctx-menu')) return;
            setContextMenu(null);
          };
          const onKeyDown = (ev) => {
            if (ev?.key === 'Escape') setContextMenu(null);
          };
          const close = () => setContextMenu(null);
          window.addEventListener('pointerdown', onPointerDown, true);
          window.addEventListener('keydown', onKeyDown, true);
          window.addEventListener('resize', close);
          window.addEventListener('blur', close);
          window.addEventListener('scroll', close, true);
          return () => {
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('resize', close);
            window.removeEventListener('blur', close);
            window.removeEventListener('scroll', close, true);
          };
        }, [contextMenu]);

        const startRenameCard = (card) => {
          if (!card?.sessionId) return;
          renameSettledRef.current = false;
          setContextMenu(null);
          setOpenPrioKey('');
          setEditingKey(cardKey(card));
          setEditingDraft(String(card.title || '').trim());
        };

        const cancelRenameCard = () => {
          renameSettledRef.current = true;
          setEditingKey('');
          setEditingDraft('');
        };

        const commitRenameCard = async (card, isLocal) => {
          if (renameSettledRef.current) return;
          renameSettledRef.current = true;
          const key = cardKey(card);
          const cleanTitle = String(editingDraft || '').trim();
          const prevTitle = String(card.title || '').trim();
          setEditingKey('');
          setEditingDraft('');
          if (!cleanTitle || cleanTitle === prevTitle) return;

          // 乐观更新顶部「最近」展示，失败时自动回滚
          const applyLocalTitle = (titleVal) => {
            const patch = (list) => list.map((item) => (cardKey(item) === key ? { ...item, title: titleVal } : item));
            globalCachedCards = patch(globalCachedCards);
            setCards((cur) => patch(cur));
            notifyRecentStateChanged();
          };
          setRenamingKey(key);
          applyLocalTitle(cleanTitle);
          try {
            const result = await renameRecentSession(card, cleanTitle, { isLocal });
            if (!result?.ok) throw new Error(result?.error || '重命名失败');
            setNotice('');
            window.dispatchEvent?.(new CustomEvent('dsh-au:refresh-state'));
          } catch (error) {
            applyLocalTitle(prevTitle || '未命名对话');
            showTodoCycleNotice(`重命名失败：${error?.message || '未知错误'}`, 'error');
          } finally {
            setRenamingKey((cur) => (cur === key ? '' : cur));
          }
        };

        const openContextMenu = (card, isLocal, ev) => {
          setOpenPrioKey('');
          setContextMenu({
            card,
            isLocal,
            x: Math.round(Number(ev?.clientX) || 120),
            y: Math.round(Number(ev?.clientY) || 120),
          });
        };

        const startNewInCardDir = async (card, isLocal) => {
          setContextMenu(null);
          const result = await startNewSessionForRecentCard(card, { isLocal });
          if (!result?.ok) {
            setNotice(result?.error || '新建对话失败');
          } else {
            setNotice('');
          }
        };

        const renderContextMenu = () => {
          if (!contextMenu || typeof document === 'undefined' || typeof ReactDOM?.createPortal !== 'function') return null;
          const { card, isLocal, x, y } = contextMenu;
          const liveCard = recentVisiblePool.find((c) => cardKey(c) === cardKey(card)) || card;
          const prio = normalizeRecentPriority(liveCard.priority);
          const dirLabel = liveCard.workspace || workspaceNameFromCwd(liveCard.cwd || '') || '默认工作区';
          const dirTitle = liveCard.cwd ? `${dirLabel}（${liveCard.cwd}）` : dirLabel;
          const estHeight = 338;
          const vw = Number(window.innerWidth) || 1200;
          const vh = Number(window.innerHeight) || 800;
          const below = y + estHeight <= vh - 8;
          const style = {
            '--dsh-au-row-menu-top': below ? `${Math.max(8, y)}px` : 'auto',
            '--dsh-au-row-menu-bottom': below ? 'auto' : `${Math.max(8, vh - y)}px`,
            '--dsh-au-row-menu-left': `${Math.max(8, Math.min(x, vw - 228))}px`,
          };
          return ReactDOM.createPortal(
            h('div', {
              className: 'dsh-au-ext-row-menu dsh-au-recent-ctx-menu',
              role: 'menu',
              'aria-label': '最近对话操作菜单',
              style,
              onContextMenu: (ev) => ev.preventDefault(),
            }, [
              h('button', {
                key: 'new-session', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                title: `在目录 ${dirTitle} 新开对话`,
                onClick: (ev) => { ev.stopPropagation(); void startNewInCardDir(liveCard, isLocal); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentPlusIcon)),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label dsh-au-recent-ctx-new-label' }, [
                  h('span', { key: 't' }, '开新对话'),
                  h('span', { key: 'd', className: 'dsh-au-recent-ctx-dir' }, dirLabel),
                ]),
              ]),
              h('button', {
                key: 'export-continue', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                disabled: exportingKey === cardKey(liveCard),
                title: '导出日志压缩包、复制路径并新开对话填入续接提示词',
                onClick: (ev) => { ev.stopPropagation(); setContextMenu(null); void exportAndContinueCard(liveCard, isLocal, ev); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentExportIcon, { size: 14 })),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label dsh-au-recent-ctx-new-label' }, [
                  h('span', { key: 't' }, '导出日志并续接'),
                  h('span', { key: 'd', className: 'dsh-au-recent-ctx-dir' }, '复制路径'),
                ]),
              ]),
              h('div', { key: 'sep1', className: 'dsh-au-ext-row-menu-sep', role: 'separator' }),
              h('button', {
                key: 'rename', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                onClick: (ev) => { ev.stopPropagation(); startRenameCard(liveCard); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentEditIcon)),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label' }, '重命名'),
              ]),
              h('button', {
                key: 'pin', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                onClick: (ev) => { setContextMenu(null); void togglePinned(liveCard, ev); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentPinIcon, { size: 14 })),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label' }, liveCard.pinned ? '取消固定' : '固定到最近'),
              ]),
              h('button', {
                key: 'reviewing', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                onClick: (ev) => { setContextMenu(null); void toggleReviewing(liveCard, ev); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentReviewIcon, { size: 14 })),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label' }, liveCard.reviewing ? '取消待验收' : '标注为待验收'),
              ]),
              h('button', {
                key: 'note', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                onClick: (ev) => { ev.stopPropagation(); openNoteEditor(liveCard); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentNoteIcon, { size: 14 })),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label dsh-au-recent-ctx-new-label' }, [
                  h('span', { key: 't' }, liveCard.note ? '编辑备注' : '添加备注'),
                  liveCard.note ? h('span', { key: 'd', className: 'dsh-au-recent-ctx-dir' }, '已备注') : null,
                ]),
              ]),
              h('div', { key: 'prio-row', className: 'dsh-au-recent-ctx-prio-row', role: 'group', 'aria-label': '设置优先级' }, [
                h('span', { key: 'lbl', className: 'dsh-au-recent-ctx-prio-label' }, '优先级'),
                ...[
                  { val: 'P0', label: 'P0' },
                  { val: 'P1', label: 'P1' },
                  { val: 'P2', label: 'P2' },
                  { val: '', label: '清除' },
                ].map((opt) => h('button', {
                  key: opt.val || 'none', type: 'button', className: 'dsh-au-recent-prio-opt',
                  'data-priority': opt.val, 'data-active': String(prio === opt.val),
                  onClick: (ev) => { ev.stopPropagation(); setContextMenu(null); void updatePriority(liveCard, opt.val || 'P4'); },
                }, opt.label)),
              ]),
              h('div', { key: 'sep2', className: 'dsh-au-ext-row-menu-sep', role: 'separator' }),
              h('button', {
                key: 'remove', type: 'button', role: 'menuitem',
                className: 'dsh-au-ext-row-menu-item',
                onClick: (ev) => { setContextMenu(null); void completeCard(liveCard, ev); },
              }, [
                h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(RecentCheckIcon)),
                h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label' }, '从「最近」移出'),
              ]),
            ]),
            document.body,
          );
        };

        const renderRow = (card) => {
          const key = cardKey(card);
          return h(SidebarRecentItem, {
            key, card, selected: key === selectedCardKey, isLocal: isLocalCard(card, localDeviceId),
            prioOpen: openPrioKey === key,
            editing: editingKey === key,
            editingDraft: editingKey === key ? editingDraft : '',
            renaming: renamingKey === key,
            noteOpen: noteKey === key,
            noteDraft: noteKey === key ? noteDraft : '',
            savingNote: savingNoteKey === key,
            onTogglePrioOpen: () => { setNoteKey(''); setOpenPrioKey((cur) => (cur === key ? '' : key)); },
            onOpen: (c) => { setContextMenu(null); void openCard(c); },
            onContextMenu: openContextMenu,
            onStartRename: startRenameCard,
            onChangeRenameDraft: setEditingDraft,
            onCommitRename: (c, localFlag) => { void commitRenameCard(c, localFlag); },
            onCancelRename: cancelRenameCard,
            onOpenNote: openNoteEditor,
            onChangeNoteDraft: setNoteDraft,
            onSaveNote: (c, text) => { void saveNoteCard(c, text); },
            onCancelNote: cancelNoteEditor,
            onSetPriority: (c, p) => { void updatePriority(c, p); },
            onTogglePinned: (c, ev) => { void togglePinned(c, ev); },
            onToggleReviewing: (c, ev) => { void toggleReviewing(c, ev); },
            onComplete: (c, ev) => { void completeCard(c, ev); },
          });
        };

        return h('section', {
          ref: sectionRef, className: 'dsh-au-recent-section',
          'data-focus-flash': String(focusFlash), 'aria-label': '最近对话分组',
        }, [
          h('div', { key: 'head', className: 'dsh-au-recent-header' }, [
            h('button', {
              key: 'toggle', ref: toggleBtnRef, type: 'button', className: 'dsh-au-recent-toggle',
              'aria-expanded': String(!collapsed),
              onClick: () => setCollapsed(!collapsed),
              title: collapsed ? '展开「最近」分组（Shift+\\）' : '折叠「最近」分组（Shift+\\）',
            }, [
              h('span', { key: 'chev', className: 'dsh-au-recent-chevron' }, h(RecentChevronIcon)),
              h('span', { key: 'icon', className: 'dsh-au-recent-icon' }, h(RecentClockIcon)),
              h('span', { key: 'lbl', className: 'dsh-au-recent-heading' }, '最近'),
              totalCount > 0 ? h('span', { key: 'cnt', className: 'dsh-au-recent-count' }, String(totalCount)) : null,
            ]),
            h('button', {
              key: 'refresh', type: 'button', className: 'dsh-au-recent-refresh',
              title: '刷新最近对话', 'aria-label': '刷新最近对话',
              onClick: (ev) => { ev.stopPropagation(); void refresh(); },
            }, h(TodoRefreshIcon)),
          ]),
          !collapsed && notice ? h('div', { key: 'notice', className: 'dsh-au-recent-notice', role: 'status' }, notice) : null,
          !collapsed ? h('div', { key: 'list', className: 'dsh-au-recent-list' },
            totalCount > 0 ? [
              ...pinnedCards.map(renderRow),
              reviewingCards.length > 0 ? h('div', { key: 'reviewing-group', className: 'dsh-au-recent-review-group' }, [
                h('button', {
                  key: 'reviewing-head',
                  type: 'button',
                  className: 'dsh-au-recent-review-header',
                  'aria-expanded': String(!reviewingCollapsed),
                  onClick: () => setReviewingCollapsed(!reviewingCollapsed),
                  title: reviewingCollapsed ? '展开「待验收」分区' : '折叠「待验收」分区',
                }, [
                  h('span', { key: 'chev', className: 'dsh-au-recent-review-chevron' }, h(RecentChevronIcon)),
                  h('span', { key: 'ico', className: 'dsh-au-recent-review-icon' }, h(RecentReviewIcon, { size: 12 })),
                  h('span', { key: 'lbl', className: 'dsh-au-recent-review-label' }, '待验收'),
                  h('span', { key: 'cnt', className: 'dsh-au-recent-review-count' }, String(reviewingCards.length)),
                ]),
                !reviewingCollapsed ? h('div', { key: 'reviewing-list', className: 'dsh-au-recent-review-list' }, reviewingCards.map(renderRow)) : null,
              ]) : null,
              (pinnedCards.length > 0 || reviewingCards.length > 0) && visibleDynamic.length > 0
                ? h('div', { key: 'divider', className: 'dsh-au-recent-divider', role: 'separator' })
                : null,
              ...visibleDynamic.map(renderRow),
              (hiddenDynamicCount > 0 || canCollapseDynamic)
                ? h('div', { key: 'more-row', className: 'dsh-au-recent-more-row' }, [
                    hiddenDynamicCount > 0
                      ? h('button', {
                          key: 'more',
                          type: 'button',
                          className: 'dsh-au-recent-more-btn',
                          onClick: () => setDynamicVisibleLimit((cur) => getNextRecentDynamicLimit(cur, dynamicCards.length)),
                        }, `展开其余 ${hiddenDynamicCount} 条`)
                      : null,
                    canCollapseDynamic
                      ? h('button', {
                          key: 'less',
                          type: 'button',
                          className: `dsh-au-recent-more-btn${hiddenDynamicCount > 0 ? ' is-collapse-inline' : ''}`,
                          title: `收起多余对话，只保留前 ${RECENT_DYNAMIC_LIMIT} 条`,
                          onClick: () => setDynamicVisibleLimit(RECENT_DYNAMIC_LIMIT),
                        }, hiddenDynamicCount > 0 ? '收起' : '收起多余对话')
                      : null,
                  ])
                : null,
            ] : (loading
              ? h('div', { className: 'dsh-au-recent-loading', role: 'status' }, '正在加载最近对话…')
              : h('div', { className: 'dsh-au-recent-empty' }, '暂无近期活跃或固定对话'))
          ) : null,
          renderContextMenu(),
        ]);
      }

      /** 通过 Portal 将「最近」置顶分组挂载到左侧原生工作区树正上方，并监听 DOM 变化自动自愈。 */
      function SidebarRecentPortal(props) {
        const [mountNode, setMountNode] = useState(() => ensureSidebarRecentMountNode());
        useEffect(() => {
          let rafId = 0;
          const syncMount = () => {
            rafId = 0;
            const node = ensureSidebarRecentMountNode();
            setMountNode((prev) => (prev === node ? prev : node));
          };
          const scheduleSync = () => {
            if (!rafId) rafId = window.requestAnimationFrame(syncMount);
          };
          syncMount();
          notifyRecentStateChanged();
          const observer = typeof MutationObserver === 'function' ? new MutationObserver(scheduleSync) : null;
          const observeRoot = document.querySelector('aside[data-slot="sidebar"], [class*="_sidebarCol"]') || document.body;
          if (observer && observeRoot) {
            observer.observe(observeRoot, { childList: true, subtree: true });
          }
          const rwStore = remoteWorkspacesClient?.helpers?.store;
          rwStore?.listeners?.add?.(scheduleSync);
          return () => {
            if (rafId) window.cancelAnimationFrame(rafId);
            observer?.disconnect();
            rwStore?.listeners?.delete?.(scheduleSync);
            const stale = document.querySelector(`div.dsh-au-recent-root[${RECENT_ROOT_ATTR}="1"]`);
            stale?.remove?.();
            notifyRecentStateChanged();
          };
        }, []);
        if (!mountNode || typeof ReactDOM?.createPortal !== 'function') return null;
        return ReactDOM.createPortal(h(SidebarRecentSection, props), mountNode);
      }

      function apply(ctx) {
        // 外部插件经 Context.get('uiWorkspace') 或直接属性读取宿主会话导航服务。
        const resolveOpenSession = () => {
          const uiWorkspace = ctx.get?.('uiWorkspace') || ctx.uiWorkspace;
          return typeof uiWorkspace?.openSession === 'function'
            ? uiWorkspace.openSession.bind(uiWorkspace)
            : null;
        };
        openWorkspaceSession = resolveOpenSession();
        recentHostCtx = ctx;
        if (!openWorkspaceSession) console.warn('[dsh-au-todo] uiWorkspace.openSession is unavailable at apply time');
        ctx.effect(() => () => {
          openWorkspaceSession = null;
          if (recentHostCtx === ctx) recentHostCtx = null;
        }, 'dsh-au-todo: ui workspace bridge');
        const sessions = ctx.get?.('sessions') || ctx.sessions;
        const currentSession = selectedSessionSource(sessions);
        ctx.effect(() => installNativeSessionConfirmBridge(sessions), 'dsh-au-todo: native session confirm bridge');
        if (isControlledFrame()) {
          ctx.effect(() => installControlledSessionBridge(sessions), 'dsh-au-todo: controlled session bridge');
          return;
        }
        if (window[CLIENT_LOCK]) return;
        window[CLIENT_LOCK] = true;
        ctx.effect(() => () => { if (window[CLIENT_LOCK]) delete window[CLIENT_LOCK]; }, 'dsh-au-todo: singleton');
        ctx.effect(() => ensureStyles(), 'dsh-au-todo: styles');
        // 折叠 / 展开侧栏「最近」分组并自动滚顶聚焦：快捷键（默认 Shift+\）与受控 iframe 转发事件共用同一入口。
        ctx.effect(() => {
          const toggleIfEnabled = () => {
            if (!(featuresStore.snapshot.loaded && featuresStore.snapshot.todo)) return false;
            toggleRecentGroupCollapsedAndFocus();
            return true;
          };
          const onKeyDown = (event) => {
            if (event.defaultPrevented || findShortcutAction(event) !== 'todo.toggle') return;
            if (toggleIfEnabled()) event.preventDefault();
          };
          const onToggleEvent = () => { toggleIfEnabled(); };
          window.addEventListener('keydown', onKeyDown, true);
          window.addEventListener(TODO_TOGGLE_EVENT, onToggleEvent);
          return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener(TODO_TOGGLE_EVENT, onToggleEvent);
          };
        }, 'dsh-au-todo: toggle shortcut');
        // 全局常驻快捷键监听：轮流跳转待处理/未读对话（默认 Ctrl+Delete），独立于最近分组折叠状态
        ctx.effect(() => installGlobalWaitingSessionCycleService(ctx), 'dsh-au-todo: global waiting session cycle');
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-au-todo-dock',
          order: 40,
          inject: () => ({
            hooks: { selectedSession: currentSession },
            openSession: (target) => {
              const fn = resolveOpenSession();
              if (!fn) throw new Error('uiWorkspace.openSession 未就绪');
              fn(target);
            },
          }),
        }, TodoDock));
      }

      /** 功能开关关闭（或尚未读到开关）时不渲染侧栏「最近」分组；Ctrl+Delete 提示统一由右下角全局 Toast 承接。 */
      function TodoDock(props) {
        const features = useFeatures();
        return features.loaded && features.todo ? h(SidebarRecentPortal, props) : null;
      }

      return {
        inject: ['slots', 'uiWorkspace', 'sessions'],
        apply,
        helpers: {
          cycleWaitingSessionGlobal,
          syncGlobalCards,
          areRecentCardsEqual,
          getGlobalCachedCards: () => globalCachedCards,
          normalizeRecentPriority,
          isPinnedOrHighPriority,
          isEligibleRecentCard,
          partitionRecentCards,
          resolveRecentNativeStatusDot,
          getNextRecentDynamicLimit,
          getRevealRecentDynamicLimit,
          RECENT_DYNAMIC_LIMIT,
          RECENT_DYNAMIC_STEP,
          isSessionPinnedToRecent,
          togglePinSessionToRecent,
          setRecentOptimisticOverride,
          settleRecentOptimisticOverride,
          applyRecentOptimisticOverrides,
          clearRecentOptimisticOverrides,
          toggleRecentGroupCollapsedAndFocus,
          setRecentReviewingCollapsed,
          ensureSidebarRecentMountNode,
          isSessionInRecentGroup,
          revealSessionInRecentGroup,
          startNewSessionForRecentCard,
          renameRecentSession,
          writeConversationDraftToLocalStorage,
          dispatchDeviceAndSessionGlobal,
          navigateToCardGlobal,
        },
      };
    })();
