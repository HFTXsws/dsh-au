    function resolveDevicePillStatus(device, { preloading = false } = {}) {
      const base = device?.status || 'unknown';
      // 允许在线但状态尚在首轮探活/临时 unknown 的设备在预加载时亮起青色闪烁灯，仍不覆盖 busy/waiting/error/offline/needs_auth。
      if (preloading && (base === 'idle' || base === 'done' || (base === 'unknown' && device?.online !== false))) return 'preloading';
      return base;
    }
    // END resolveDevicePillStatus

    function resolveDisconnectRemotesOnLock(snap) {
      return (snap?.self?.features?.disconnectRemotesOnLock ?? snap?.features?.disconnectRemotesOnLock) === true;
    }
    // END resolveDisconnectRemotesOnLock

    // 回环地址判定：空字符串、localhost、127.0.0.1、::1、[::1]（忽略大小写和首尾空格）判定为本机回环地址
    function isLoopbackHostname(hostname) {
      const host = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
      if (!host) return true;
      return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    }
    // END isLoopbackHostname

    // 悬浮胶囊 IP 协议角标计算：仅在窄屏/手机端且非本机回环访问时，根据后端 clientIpVersion 决定返回 '4' | '6' | ''
    function resolveFloatingCapsuleIpBadge({ compactMobile, hostname, clientIpVersion } = {}) {
      if (!compactMobile) return '';
      if (isLoopbackHostname(hostname)) return '';
      const version = typeof clientIpVersion === 'string' ? clientIpVersion.trim() : '';
      if (version === '4' || version === '6') return version;
      return '';
    }
    // END resolveFloatingCapsuleIpBadge

    const CLOUD_SYNC_TOAST_MAX_AGE_MS = 30_000;
    const CLOUD_SYNC_TOAST_DURATION_OK_MS = 4000;
    const CLOUD_SYNC_TOAST_DURATION_WARN_MS = 6000;
    const SHELL_POLL_INTERVAL_MS = 4000;
    const SHELL_SSE_POLL_INTERVAL_MS = 15000;
    const SSE_BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000, 20000];
    const SSE_STABLE_RESET_MS = 10000;
    const SSE_DEBOUNCE_REFRESH_MS = 150;
    const NETWORK_WAKE_THROTTLE_MS = 2000;

    /**
     * 共享 SSE（/dsh-au/events）+ 网络唤醒（online / visibilitychange / focus）+ 双向平滑降级轮询控制器。
     * 在无 EventSource 的旧环境或单测环境下静默退化为纯轮询。
     */
    function createShellSseAndWakeController({
      win = typeof window !== 'undefined' ? window : null,
      doc = typeof document !== 'undefined' ? document : null,
      EventSourceCtor = typeof EventSource === 'function' ? EventSource : null,
      fetchFn = typeof fetch === 'function' ? fetch : null,
      now = () => Date.now(),
      random = () => Math.random(),
      setTimer = (fn, ms) => (typeof window !== 'undefined' && typeof window.setTimeout === 'function' ? window.setTimeout(fn, ms) : setTimeout(fn, ms)),
      clearTimer = (id) => (typeof window !== 'undefined' && typeof window.clearTimeout === 'function' ? window.clearTimeout(id) : clearTimeout(id)),
      setIntervalFn = (fn, ms) => (typeof window !== 'undefined' && typeof window.setInterval === 'function' ? window.setInterval(fn, ms) : setInterval(fn, ms)),
      clearIntervalFn = (id) => (typeof window !== 'undefined' && typeof window.clearInterval === 'function' ? window.clearInterval(id) : clearInterval(id)),
      onRefresh = () => {},
      onSelfPatch = () => {},
    } = {}) {
      let alive = true;
      let unsupported = false;
      let es = null;
      let everOpened = false;
      let connectedAt = 0;
      let reconnectAttempt = 0;
      let reconnectTimer = null;
      let stableTimer = null;
      let debounceTimer = null;
      let pollTimer = null;
      let lastWakeAt = 0;
      let sseConnected = false;

      const dispatchWinEvent = (type, detail) => {
        if (!win || typeof win.dispatchEvent !== 'function') return;
        try {
          if (typeof CustomEvent === 'function') {
            win.dispatchEvent(new CustomEvent(type, { detail }));
          } else {
            win.dispatchEvent({ type, detail });
          }
        } catch {}
      };

      const resetPollTimer = () => {
        if (pollTimer !== null) {
          clearIntervalFn(pollTimer);
          pollTimer = null;
        }
        if (!alive) return;
        const intervalMs = sseConnected ? SHELL_SSE_POLL_INTERVAL_MS : SHELL_POLL_INTERVAL_MS;
        pollTimer = setIntervalFn(() => {
          if (alive) onRefresh();
        }, intervalMs);
      };

      const setSseConnected = (next) => {
        const normalized = Boolean(next);
        if (win) win.__dshAuSseConnected = normalized;
        if (sseConnected === normalized) return;
        sseConnected = normalized;
        dispatchWinEvent('dsh-au:sse-connection-change', { connected: normalized });
        resetPollTimer();
      };

      const clearTimers = () => {
        if (reconnectTimer !== null) { clearTimer(reconnectTimer); reconnectTimer = null; }
        if (stableTimer !== null) { clearTimer(stableTimer); stableTimer = null; }
        if (debounceTimer !== null) { clearTimer(debounceTimer); debounceTimer = null; }
      };

      const closeSource = () => {
        if (!es) return;
        const current = es;
        es = null;
        try { current.close?.(); } catch {}
      };

      const scheduleDebouncedRefresh = () => {
        if (!alive) return;
        if (debounceTimer !== null) clearTimer(debounceTimer);
        debounceTimer = setTimer(() => {
          debounceTimer = null;
          if (alive) onRefresh();
        }, SSE_DEBOUNCE_REFRESH_MS);
      };

      const handleStateChangedData = (rawData) => {
        if (!alive) return;
        let payload = null;
        if (typeof rawData === 'string') {
          try { payload = rawData ? JSON.parse(rawData) : null; } catch { return; }
        } else if (rawData && typeof rawData === 'object') {
          payload = rawData;
        }
        if (!payload || typeof payload !== 'object') return;
        if (payload.unsupported === true || payload.error === 'unsupported') {
          unsupported = true;
          closeSource();
          clearTimers();
          setSseConnected(false);
          return;
        }
        if (payload.self && typeof payload.self === 'object') {
          onSelfPatch(payload.self);
        }
        dispatchWinEvent('dsh-au:sse-state-changed', payload);
        scheduleDebouncedRefresh();
      };

      const probeUnsupportedOnFailure = async () => {
        if (!alive || unsupported || typeof fetchFn !== 'function') return false;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        try {
          const res = await fetchFn('/dsh-au/events', {
            method: 'GET',
            cache: 'no-store',
            ...(controller ? { signal: controller.signal } : {}),
          });
          try { controller?.abort?.(); } catch {}
          if (res && (res.status === 404 || res.status === 410 || res.status === 501)) {
            unsupported = true;
            clearTimers();
            closeSource();
            setSseConnected(false);
            return true;
          }
        } catch {
          try { controller?.abort?.(); } catch {}
        }
        return false;
      };

      const scheduleReconnect = () => {
        if (!alive || unsupported || reconnectTimer !== null || typeof EventSourceCtor !== 'function') return;
        const idx = Math.min(reconnectAttempt, SSE_BACKOFF_DELAYS_MS.length - 1);
        const baseDelay = SSE_BACKOFF_DELAYS_MS[idx];
        reconnectAttempt += 1;
        const rand = Math.max(0, Math.min(1, Number(random()) || 0));
        const delay = Math.max(100, Math.round(baseDelay * (0.85 + rand * 0.3)));
        reconnectTimer = setTimer(() => {
          reconnectTimer = null;
          connectSse();
        }, delay);
      };

      function connectSse() {
        if (!alive || unsupported || typeof EventSourceCtor !== 'function' || es) return;
        let source;
        try {
          source = new EventSourceCtor('/dsh-au/events');
        } catch {
          scheduleReconnect();
          return;
        }
        es = source;
        let sourceOpened = false;
        const onOpen = () => {
          if (!alive || es !== source) return;
          sourceOpened = true;
          everOpened = true;
          connectedAt = now();
          setSseConnected(true);
          if (stableTimer !== null) clearTimer(stableTimer);
          stableTimer = setTimer(() => {
            stableTimer = null;
            if (alive && es === source && sseConnected) {
              reconnectAttempt = 0;
            }
          }, SSE_STABLE_RESET_MS);
        };
        const onStateEvent = (event) => {
          if (!alive || es !== source) return;
          handleStateChangedData(event?.data);
        };
        const onGenericMessage = (event) => {
          if (!alive || es !== source) return;
          if (typeof event?.data === 'string') {
            try {
              const parsed = JSON.parse(event.data);
              if (parsed?.type === 'state-changed' || parsed?.self) handleStateChangedData(parsed);
            } catch {}
          }
        };
        const onUnsupported = () => {
          if (!alive || es !== source) return;
          unsupported = true;
          closeSource();
          clearTimers();
          setSseConnected(false);
        };
        const onError = (errEvent) => {
          if (!alive || es !== source) return;
          if (stableTimer !== null) { clearTimer(stableTimer); stableTimer = null; }
          if (connectedAt > 0 && now() - connectedAt >= SSE_STABLE_RESET_MS) {
            reconnectAttempt = 0;
          }
          connectedAt = 0;
          closeSource();
          setSseConnected(false);
          if (errEvent?.status === 404 || errEvent?.status === 410 || errEvent?.status === 501) {
            unsupported = true;
            clearTimers();
            return;
          }
          if (!sourceOpened && !everOpened) {
            void probeUnsupportedOnFailure().then((isUnsupported) => {
              if (!isUnsupported) scheduleReconnect();
            });
            return;
          }
          scheduleReconnect();
        };
        source.onopen = onOpen;
        source.onmessage = onGenericMessage;
        source.onerror = onError;
        if (typeof source.addEventListener === 'function') {
          source.addEventListener('state-changed', onStateEvent);
          source.addEventListener('unsupported', onUnsupported);
        }
      }

      const triggerWake = (reason = 'wake') => {
        if (!alive) return false;
        if (reason === 'visibilitychange' && doc && doc.visibilityState === 'hidden') return false;
        const ts = now();
        const minGap = reason === 'online' ? 200 : NETWORK_WAKE_THROTTLE_MS;
        if (lastWakeAt > 0 && ts - lastWakeAt < minGap) return false;
        lastWakeAt = ts;
        if (reconnectTimer !== null) {
          clearTimer(reconnectTimer);
          reconnectTimer = null;
        }
        reconnectAttempt = 0;
        if (!unsupported && typeof EventSourceCtor === 'function' && !es) {
          connectSse();
        }
        dispatchWinEvent('dsh-au:network-wake', { reason, at: ts });
        onRefresh();
        return true;
      };

      const onOnline = () => { triggerWake('online'); };
      const onFocus = () => { triggerWake('focus'); };
      const onVisibility = () => {
        if (!doc || doc.visibilityState === 'visible') triggerWake('visibilitychange');
      };
      const onRefreshEvent = () => { if (alive) onRefresh(); };

      if (win) win.__dshAuSseConnected = false;
      resetPollTimer();
      connectSse();
      win?.addEventListener?.('online', onOnline);
      win?.addEventListener?.('focus', onFocus);
      win?.addEventListener?.('visibilitychange', onVisibility);
      if (doc && doc !== win) doc.addEventListener?.('visibilitychange', onVisibility);
      win?.addEventListener?.('dsh-au:refresh-state', onRefreshEvent);

      return {
        triggerWake,
        isConnected: () => sseConnected,
        isUnsupported: () => unsupported,
        getReconnectAttempt: () => reconnectAttempt,
        dispose() {
          if (!alive) return;
          alive = false;
          clearTimers();
          if (pollTimer !== null) { clearIntervalFn(pollTimer); pollTimer = null; }
          closeSource();
          sseConnected = false;
          if (win) win.__dshAuSseConnected = false;
          win?.removeEventListener?.('online', onOnline);
          win?.removeEventListener?.('focus', onFocus);
          win?.removeEventListener?.('visibilitychange', onVisibility);
          if (doc && doc !== win) doc.removeEventListener?.('visibilitychange', onVisibility);
          win?.removeEventListener?.('dsh-au:refresh-state', onRefreshEvent);
        },
      };
    }
    // END createShellSseAndWakeController

    // 全局云同步 Toast 判定：去重、30 秒新鲜度过滤与不同状态自动关闭时长计算
    function resolveCloudSyncToastDecision(toast, lastSeenId, nowMs = Date.now()) {
      if (!toast || typeof toast !== 'object') return { action: 'ignore', nextLastSeenId: lastSeenId };
      const id = typeof toast.id === 'string' ? toast.id : String(toast.id ?? '');
      if (!id || id === lastSeenId) return { action: 'ignore', nextLastSeenId: lastSeenId };
      const createdAtMs = toast.createdAt != null && toast.createdAt !== ''
        ? (typeof toast.createdAt === 'number' ? toast.createdAt : Date.parse(toast.createdAt))
        : NaN;
      if (Number.isFinite(createdAtMs) && (nowMs - createdAtMs) > CLOUD_SYNC_TOAST_MAX_AGE_MS) {
        return { action: 'skip_stale', nextLastSeenId: id };
      }
      const status = toast.status === 'warn' ? 'warn' : 'ok';
      const durationMs = status === 'warn'
        ? CLOUD_SYNC_TOAST_DURATION_WARN_MS
        : CLOUD_SYNC_TOAST_DURATION_OK_MS;
      return {
        action: 'show',
        nextLastSeenId: id,
        toast,
        status,
        durationMs,
      };
    }
    // END resolveCloudSyncToastDecision

    function planScreenLockRemoteFrames({
      enabled,
      wasEnabled,
      wasLocked,
      isLocked,
      openedIds,
      activeId,
      suspended,
      readyIds,
      liveIds,
    } = {}) {
      // 开关关闭时不记住、不恢复，页面保持调用方的原样。
      if (enabled !== true) return { mode: 'keep', suspended: null };

      const openIds = (Array.isArray(openedIds) ? openedIds : []).filter((id) => typeof id === 'string' && id);
      const saved = suspended?.pending === true ? suspended : null;
      const lockingNow = isLocked === true && wasLocked !== true;
      const enableWhileLocked = isLocked === true && wasEnabled !== true && saved === null;
      if ((lockingNow || enableWhileLocked) && saved === null) {
        return {
          mode: 'suspend',
          suspended: {
            ids: openIds,
            activeId: typeof activeId === 'string' && activeId ? activeId : null,
            pending: true,
          },
        };
      }
      if (isLocked === true || saved === null) return { mode: 'keep', suspended: saved };

      const ready = new Set(Array.isArray(readyIds) ? readyIds : []);
      const live = new Set(Array.isArray(liveIds) ? liveIds : []);
      const knowLive = live.size > 0;
      const restoreIds = [];
      const waitingIds = [];
      for (const id of saved.ids || []) {
        if (typeof id !== 'string' || !id) continue;
        // 设备已经从列表消失就不再等；还没重新连上的继续等。
        if (knowLive && !live.has(id)) continue;
        if (ready.has(id)) restoreIds.push(id);
        else waitingIds.push(id);
      }
      if (restoreIds.length === 0) {
        if (waitingIds.length === 0) return { mode: 'keep', suspended: null };
        return {
          mode: 'wait',
          suspended: { ids: waitingIds, activeId: saved.activeId || null, pending: true },
        };
      }
      return {
        mode: 'restore',
        ids: restoreIds,
        activeId: saved.activeId && restoreIds.includes(saved.activeId) ? saved.activeId : null,
        suspended: waitingIds.length
          ? { ids: waitingIds, activeId: saved.activeId || null, pending: true }
          : null,
      };
    }
    // END planScreenLockRemoteFrames

    const EXT_SIDEBAR_MOUNT_CLASS = 'dsh-au-ext-sidebar-root';
    const EXT_SIDEBAR_MOUNT_ATTR = 'data-dsh-au-ext-sidebar';

    function findSidebarWorkspaceTreeContainerForExt(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc?.querySelector) return null;
      return (
        doc.querySelector('[class*="_sidebarCol"] [class*="_treeBody"] div[role="tree"][class*="_list"]:not([class*="_searchTree"])')
        || doc.querySelector('[class*="_regionArea"] [class*="_treeBody"] div[role="tree"][class*="_list"]:not([class*="_searchTree"])')
        || doc.querySelector('[class*="_treeBody"] div[role="tree"][class*="_list"]:not([class*="_searchTree"])')
        || doc.querySelector('aside[data-slot="sidebar"] [data-slot="sidebar.workspaces"] div[role="tree"][class*="_list"]:not([class*="_searchTree"])')
        || doc.querySelector('aside[data-slot="sidebar"] [data-slot="sidebar.workspaces"] div[role="tree"]:not([class*="_searchTree"])')
        || doc.querySelector('div[role="tree"][class*="_list"]:not([class*="_searchTree"])')
      );
    }

    function ensureSidebarExtensionsMountNode(doc = typeof document !== 'undefined' ? document : null) {
      const treeContainer = findSidebarWorkspaceTreeContainerForExt(doc);
      if (!treeContainer || typeof doc?.createElement !== 'function') return null;
      let mountNode = treeContainer.querySelector(`:scope > div.${EXT_SIDEBAR_MOUNT_CLASS}[${EXT_SIDEBAR_MOUNT_ATTR}="1"]`)
        || doc.querySelector(`div.${EXT_SIDEBAR_MOUNT_CLASS}[${EXT_SIDEBAR_MOUNT_ATTR}="1"]`);
      if (!mountNode) {
        mountNode = doc.createElement('div');
        mountNode.className = EXT_SIDEBAR_MOUNT_CLASS;
        mountNode.setAttribute(EXT_SIDEBAR_MOUNT_ATTR, '1');
        if (mountNode.style) mountNode.style.order = '99998';
      }
      if (mountNode.parentElement !== treeContainer) {
        treeContainer.appendChild(mountNode);
      }
      return mountNode;
    }

    function scrollNativeConversationToBottom(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc?.querySelectorAll) return;
      const run = () => {
        const scrollers = doc.querySelectorAll('[data-conversation-scroll], [data-conversation-scroll] [class*="_scroll"], [class*="_scrollBody"]');
        for (const el of scrollers) {
          if (el && typeof el.scrollHeight === 'number' && el.scrollHeight > 0) {
            el.scrollTop = el.scrollHeight;
          }
        }
      };
      run();
      if (typeof setTimeout === 'function') {
        setTimeout(run, 80);
        setTimeout(run, 260);
      }
    }

    function sanitizeExtIconSvg(rawSvg) {
      if (typeof rawSvg !== 'string') return '';
      const trimmed = rawSvg.trim();
      if (!trimmed || !/^<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed)) return '';
      if (/<script\b|javascript:|on\w+\s*=|<foreignObject\b/i.test(trimmed)) return '';
      return trimmed;
    }

    function formatExtSidebarRelativeTime(timestamp, now = Date.now()) {
      const ts = Number(timestamp || 0);
      if (!Number.isFinite(ts) || ts <= 0) return '';
      const seconds = Math.max(0, Math.floor((now - ts) / 1000));
      if (seconds < 60) return '刚刚';
      if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
      if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
      if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)}d`;
      const d = new Date(ts);
      return `${d.getMonth() + 1}/${d.getDate()}`;
    }

    function readExtSidebarExpanded(storageKey, fallback) {
      try {
        if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return fallback;
        const raw = localStorage.getItem(storageKey);
        if (raw === '1' || raw === 'true') return true;
        if (raw === '0' || raw === 'false') return false;
      } catch {}
      return fallback;
    }

    function writeExtSidebarExpanded(storageKey, expanded) {
      try {
        if (typeof localStorage === 'undefined' || typeof localStorage.setItem !== 'function') return;
        localStorage.setItem(storageKey, expanded ? '1' : '0');
      } catch {}
    }

    function readExtSidebarGroupsMap(storageKey) {
      try {
        if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return {};
        const raw = localStorage.getItem(storageKey);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    }

    function writeExtSidebarGroupsMap(storageKey, map) {
      try {
        if (typeof localStorage === 'undefined' || typeof localStorage.setItem !== 'function') return;
        localStorage.setItem(storageKey, JSON.stringify(map || {}));
      } catch {}
    }

    // 通用原生侧边栏线性 SVG 图标集（12~14px）
    function ExtSidebarIcon({ name, size = 13 }) {
      const common = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.9,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      };
      switch (name) {
        case 'chevron':
          return h('svg', { ...common, width: 12, height: 12, strokeWidth: 2.1 }, [
            h('polyline', { key: 'p', points: '9 6 15 12 9 18' }),
          ]);
        case 'folderClosed':
          return h('svg', { ...common, width: 14, height: 14, strokeWidth: 1.8 }, [
            h('path', { key: 'p', d: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h4.38a1.5 1.5 0 0 1 1.14.52L11.5 7.5H19.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-12Z' }),
          ]);
        case 'folderOpen':
          return h('svg', { ...common, width: 14, height: 14, strokeWidth: 1.8 }, [
            h('path', { key: 'a', d: 'M3 18.5V6.5A1.5 1.5 0 0 1 4.5 5h4.38a1.5 1.5 0 0 1 1.14.52L11.5 7.5H19.5A1.5 1.5 0 0 1 21 9v2' }),
            h('path', { key: 'b', d: 'M3 18.5 5.2 11h16.3l-2.2 7.5a1.5 1.5 0 0 1-1.44 1H4.44A1.5 1.5 0 0 1 3 18.5Z' }),
          ]);
        case 'plus':
          return h('svg', common, [
            h('line', { key: 'v', x1: 12, y1: 5, x2: 12, y2: 19 }),
            h('line', { key: 'h', x1: 5, y1: 12, x2: 19, y2: 12 }),
          ]);
        case 'refresh':
          return h('svg', common, [
            h('path', { key: 'a', d: 'M21 12a9 9 0 1 1-2.64-6.36' }),
            h('polyline', { key: 'b', points: '21 3 21 9 15 9' }),
          ]);
        case 'more':
          return h('svg', { ...common, fill: 'currentColor', stroke: 'none' }, [
            h('circle', { key: 'a', cx: 5, cy: 12, r: 1.7 }),
            h('circle', { key: 'b', cx: 12, cy: 12, r: 1.7 }),
            h('circle', { key: 'c', cx: 19, cy: 12, r: 1.7 }),
          ]);
        case 'fork':
          return h('svg', common, [
            h('circle', { key: 'a', cx: 6, cy: 12, r: 2.2 }),
            h('circle', { key: 'b', cx: 18, cy: 6, r: 2.2 }),
            h('circle', { key: 'c', cx: 18, cy: 18, r: 2.2 }),
            h('path', { key: 'd', d: 'M8.1 11l7.8-4M8.1 13l7.8 4' }),
          ]);
        case 'lock':
          return h('svg', common, [
            h('rect', { key: 'r', x: 5, y: 11, width: 14, height: 10, rx: 2 }),
            h('path', { key: 'p', d: 'M8 11V7a4 4 0 0 1 8 0v4' }),
          ]);
        case 'unlock':
          return h('svg', common, [
            h('rect', { key: 'r', x: 5, y: 11, width: 14, height: 10, rx: 2 }),
            h('path', { key: 'p', d: 'M8 11V7a4 4 0 0 1 7.8-1.2' }),
          ]);
        case 'settings':
          return h('svg', common, [
            h('circle', { key: 'c', cx: 12, cy: 12, r: 3 }),
            h('path', { key: 'p', d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z' }),
          ]);
        default:
          return h('svg', { ...common, width: 14, height: 14 }, [
            h('rect', { key: 'a', x: 4, y: 4, width: 7, height: 7, rx: 1.5 }),
            h('rect', { key: 'b', x: 13, y: 4, width: 7, height: 7, rx: 1.5 }),
            h('rect', { key: 'c', x: 4, y: 13, width: 7, height: 7, rx: 1.5 }),
            h('rect', { key: 'd', x: 13, y: 13, width: 7, height: 7, rx: 1.5 }),
          ]);
      }
    }

    /**
     * 数据驱动的原生侧边栏扩展树渲染器（sidebarTree）：
     * 直接复用 DSH 侧边栏分组头、文件夹行与会话行 DOM/样式，支持折叠持久化、超出截断与选中项自动展开。
     */
    function NativeExtensionSidebarTree({ ext, tree, active, activeStageItem, activeNativeSession, openNativeSession }) {
      const extId = ext?.id || 'ext';
      const topStorageKey = `dsh-au.ext-sidebar.${extId}.expanded`;
      const groupsStorageKey = `dsh-au.ext-sidebar.${extId}.groups`;
      const defaultTopExpanded = tree?.defaultExpanded !== false;

      const [topExpanded, setTopExpanded] = useState(() => readExtSidebarExpanded(topStorageKey, defaultTopExpanded));
      const [groupExpandedMap, setGroupExpandedMap] = useState(() => readExtSidebarGroupsMap(groupsStorageKey));
      const [expandedMoreMap, setExpandedMoreMap] = useState({});
      // 条目「…」更多菜单：{ key, items, rect }；同一时间只开一个
      const [openRowMenu, setOpenRowMenu] = useState(null);

      // 点菜单外、按 Esc、滚动或改变窗口大小时关闭（与 DSH 原生会话菜单一致）
      useEffect(() => {
        if (!openRowMenu) return undefined;
        const close = () => setOpenRowMenu(null);
        const onPointer = (event) => {
          if (event.target?.closest?.('.dsh-au-ext-row-menu, .dsh-au-ext-row-more')) return;
          close();
        };
        const onKey = (event) => { if (event.key === 'Escape') close(); };
        document.addEventListener('pointerdown', onPointer, true);
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', close);
        document.addEventListener('scroll', close, true);
        return () => {
          document.removeEventListener('pointerdown', onPointer, true);
          document.removeEventListener('keydown', onKey, true);
          window.removeEventListener('resize', close);
          document.removeEventListener('scroll', close, true);
        };
      }, [openRowMenu]);

      const safeSvg = useMemo(() => sanitizeExtIconSvg(ext?.iconSvg), [ext?.iconSvg]);
      const groups = Array.isArray(tree?.groups) ? tree.groups : [];
      const flatItems = Array.isArray(tree?.items) ? tree.items : [];

      const isItemSelected = useCallback((item) => {
        if (!item) return false;
        if (typeof item.selected === 'boolean') return item.selected;
        return Boolean(
          (activeNativeSession?.extId === extId && activeNativeSession?.itemId === item.id)
          || (active && activeStageItem === item.id)
        );
      }, [active, activeNativeSession, activeStageItem, extId]);

      // 当被选中的会话位于折叠分组或截断区时，自动展开对应层级以确保可见
      const selectedSignature = useMemo(() => {
        for (const group of groups) {
          const items = Array.isArray(group?.items) ? group.items : [];
          const idx = items.findIndex((it) => isItemSelected(it));
          if (idx >= 0) {
            const limit = Number.isFinite(Number(group?.defaultVisibleCount)) && Number(group.defaultVisibleCount) > 0
              ? Math.floor(Number(group.defaultVisibleCount))
              : 5;
            return `g:${group.id}:${items[idx]?.id || idx}:${idx >= limit ? 1 : 0}`;
          }
        }
        const flatIdx = flatItems.findIndex((it) => isItemSelected(it));
        if (flatIdx >= 0) {
          const limit = Number.isFinite(Number(tree?.defaultVisibleCount)) && Number(tree.defaultVisibleCount) > 0
            ? Math.floor(Number(tree.defaultVisibleCount))
            : 5;
          return `f:${flatItems[flatIdx]?.id || flatIdx}:${flatIdx >= limit ? 1 : 0}`;
        }
        return '';
      }, [flatItems, groups, isItemSelected, tree?.defaultVisibleCount]);

      // 记录上一次选中签名：首次挂载（页面刷新或初始渲染）不覆盖用户已折叠的分组状态，
      // 仅在挂载后用户主动切换导致 selectedSignature 变更（由旧值变为新的非空值）时自动展开定位。
      const prevSelectedSignatureRef = useRef(selectedSignature);
      useEffect(() => {
        const prevSig = prevSelectedSignatureRef.current;
        prevSelectedSignatureRef.current = selectedSignature;
        if (!selectedSignature || prevSig === selectedSignature) return;
        const parts = selectedSignature.split(':');
        const kind = parts[0];
        const needsMore = parts[parts.length - 1] === '1';
        setTopExpanded((prev) => {
          if (prev) return prev;
          writeExtSidebarExpanded(topStorageKey, true);
          return true;
        });
        if (kind === 'g') {
          const groupId = parts.slice(1, -2).join(':');
          if (groupId) {
            setGroupExpandedMap((prev) => {
              if (prev[groupId] === true) return prev;
              const next = { ...prev, [groupId]: true };
              writeExtSidebarGroupsMap(groupsStorageKey, next);
              return next;
            });
            if (needsMore) {
              const moreKey = `group:${groupId}`;
              setExpandedMoreMap((prev) => (prev[moreKey] ? prev : { ...prev, [moreKey]: true }));
            }
          }
        } else if (kind === 'f' && needsMore) {
          setExpandedMoreMap((prev) => (prev.__root__ ? prev : { ...prev, __root__: true }));
        }
      }, [groupsStorageKey, selectedSignature, topStorageKey]);

      const toggleTopExpanded = useCallback(() => {
        const next = !topExpanded;
        setTopExpanded(next);
        writeExtSidebarExpanded(topStorageKey, next);
        if (groups.length > 0) {
          setGroupExpandedMap((prev) => {
            const nextMap = { ...prev };
            groups.forEach((group, gIdx) => {
              if (!group) return;
              const groupId = String(group.id || gIdx);
              if (!next) {
                // 折叠顶级分组时，同步折叠其下所有二级分组并持久化
                nextMap[groupId] = false;
              } else {
                // 展开顶级分组时，仅自动展开存在运行/等待中会话的二级分组，其余保持折叠
                const groupItems = Array.isArray(group.items) ? group.items : [];
                const hasRunning = groupItems.some((it) => {
                  const st = typeof it?.status === 'string' ? it.status.trim().toLowerCase() : '';
                  return st === 'busy' || st === 'running' || st === 'waiting';
                });
                nextMap[groupId] = hasRunning;
              }
            });
            writeExtSidebarGroupsMap(groupsStorageKey, nextMap);
            return nextMap;
          });
        }
      }, [groups, groupsStorageKey, topExpanded, topStorageKey]);

      const toggleGroupExpanded = useCallback((groupId, currentExpanded) => {
        setGroupExpandedMap((prev) => {
          const next = { ...prev, [groupId]: !currentExpanded };
          writeExtSidebarGroupsMap(groupsStorageKey, next);
          return next;
        });
      }, [groupsStorageKey]);

      const toggleMore = useCallback((scopeKey) => {
        setExpandedMoreMap((prev) => ({ ...prev, [scopeKey]: !prev[scopeKey] }));
      }, []);

      const renderSessionRow = (item, idx, keyPrefix) => {
        if (!item) return null;
        const selected = isItemSelected(item);
        const status = typeof item.status === 'string' ? item.status.trim().toLowerCase() : 'idle';
        const showDot = status === 'busy' || status === 'running' || status === 'waiting' || status === 'error';
        const timeText = formatExtSidebarRelativeTime(item.updatedAt);
        const rowTitle = item.subtitle ? `${item.title} · ${item.subtitle}` : (item.title || '');
        const menuItems = Array.isArray(item.menu) ? item.menu.filter((mi) => mi && (mi.label || mi.id)) : [];
        const menuKey = `${keyPrefix}:${item.id || idx}`;
        const menuOpen = openRowMenu?.key === menuKey;
        return h('div', {
          key: `${keyPrefix}:${item.id || idx}`,
          role: 'treeitem',
          'aria-selected': selected,
          className: `dsh-au-remote-session-row${selected ? ' selected' : ''}${menuItems.length > 0 ? ' has-menu' : ''}${menuOpen ? ' menu-open' : ''}`,
          title: rowTitle,
          onClick: (event) => {
            event.stopPropagation();
            if (typeof item.onClick === 'function') {
              item.onClick();
            } else if (typeof openNativeSession === 'function') {
              openNativeSession(item.id, { title: item.title });
            }
          },
        }, [
          h('span', { key: 'leading', className: 'dsh-au-remote-session-leading' },
            showDot
              ? h('span', { className: `dsh-au-remote-session-dot ${status}`, title: status })
              : null),
          h('span', { key: 'title', className: 'dsh-au-remote-session-title' }, item.title || item.id || ''),
          timeText ? h('span', { key: 'time', className: 'dsh-au-remote-session-time' }, timeText) : null,
          // 扩展给条目声明了 menu 时，行尾显示「…」按钮，点开与 DSH 原生会话菜单同款的菜单
          menuItems.length > 0
            ? h('button', {
                key: 'more',
                type: 'button',
                className: `dsh-au-ext-row-more${menuOpen ? ' open' : ''}`,
                title: '更多',
                'aria-label': '更多',
                'aria-haspopup': 'menu',
                'aria-expanded': menuOpen,
                onClick: (event) => {
                  event.stopPropagation();
                  if (menuOpen) { setOpenRowMenu(null); return; }
                  const rect = event.currentTarget.getBoundingClientRect();
                  setOpenRowMenu({ key: menuKey, items: menuItems, rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right } });
                },
              }, h(ExtSidebarIcon, { name: 'more', size: 14 }))
            : null,
        ]);
      };

      // 条目更多菜单：挂到 body 上避免被侧边栏滚动区裁切；默认在按钮下方右对齐，放不下时翻到上方
      const renderRowMenu = () => {
        if (!openRowMenu || typeof document === 'undefined') return null;
        const { rect, items } = openRowMenu;
        const estHeight = items.length * 34 + 10;
        const below = rect.bottom + 4 + estHeight <= window.innerHeight - 8;
        // 固定定位写在样式类里，这里只传坐标变量
        const style = {
          '--dsh-au-row-menu-top': below ? `${rect.bottom + 4}px` : 'auto',
          '--dsh-au-row-menu-bottom': below ? 'auto' : `${Math.max(8, window.innerHeight - rect.top + 4)}px`,
          '--dsh-au-row-menu-left': `${Math.max(8, Math.min(rect.right - 200, window.innerWidth - 208))}px`,
        };
        return ReactDOM.createPortal(
          h('div', { className: 'dsh-au-ext-row-menu', role: 'menu', style }, items.map((mi, idx) => [
            mi.separatorBefore && idx > 0 ? h('div', { key: `sep:${mi.id || idx}`, className: 'dsh-au-ext-row-menu-sep', role: 'separator' }) : null,
            h('button', {
              key: mi.id || idx,
              type: 'button',
              role: 'menuitem',
              className: `dsh-au-ext-row-menu-item${mi.danger ? ' danger' : ''}`,
              disabled: Boolean(mi.disabled),
              onClick: (event) => {
                event.stopPropagation();
                setOpenRowMenu(null);
                if (!mi.disabled && typeof mi.onClick === 'function') mi.onClick();
              },
            }, [
              mi.icon ? h('span', { key: 'i', className: 'dsh-au-ext-row-menu-icon' }, h(ExtSidebarIcon, { name: mi.icon, size: 15 })) : null,
              h('span', { key: 'l', className: 'dsh-au-ext-row-menu-label' }, mi.label || mi.id || ''),
            ]),
          ])),
          document.body,
        );
      };

      const headerActions = Array.isArray(tree?.headerActions) ? tree.headerActions : [];
      const hasBadge = tree?.badge !== undefined && tree?.badge !== null && tree?.badge !== '';
      const actionRow = tree?.actionRow && typeof tree.actionRow === 'object' && tree.actionRow.label
        ? tree.actionRow
        : null;
      const flatLimit = Number.isFinite(Number(tree?.defaultVisibleCount)) && Number(tree.defaultVisibleCount) > 0
        ? Math.floor(Number(tree.defaultVisibleCount))
        : 5;
      const flatShowAll = Boolean(expandedMoreMap.__root__);
      const visibleFlatItems = flatShowAll ? flatItems : flatItems.slice(0, flatLimit);
      const hiddenFlatCount = Math.max(0, flatItems.length - visibleFlatItems.length);
      const showEmpty = !actionRow && groups.length === 0 && flatItems.length === 0 && Boolean(tree?.emptyText);

      return h('div', {
        className: 'dsh-au-ext-sidebar-wrap',
        'data-ext-sidebar-id': extId,
      }, [
        h('div', {
          key: 'header',
          className: 'dsh-au-ws-device-group-wrap',
        }, [
          h('button', {
            key: 'toggle',
            type: 'button',
            className: 'dsh-au-ws-device-group',
            'aria-expanded': topExpanded,
            onClick: toggleTopExpanded,
          }, [
            h('span', { key: 'chev', className: 'dsh-au-ws-device-group-chevron' },
              h(ExtSidebarIcon, { name: 'chevron', size: 12 })),
            h('span', { key: 'icon', className: 'dsh-au-ws-device-group-icon' },
              safeSvg
                ? h('span', {
                    style: { display: 'inline-flex', width: '14px', height: '14px', alignItems: 'center', justifyContent: 'center' },
                    dangerouslySetInnerHTML: { __html: safeSvg },
                  })
                : h(ExtSidebarIcon, { name: 'defaultExt', size: 14 })),
            h('span', { key: 'label', className: 'dsh-au-ws-device-group-label' },
              tree?.title || ext?.title || extId),
            hasBadge
              ? h('span', { key: 'badge', className: 'dsh-au-ws-device-group-count' }, String(tree.badge))
              : null,
          ]),
          headerActions.length > 0
            ? h('div', {
                key: 'actions',
                className: 'dsh-au-ws-device-group-actions',
                onClick: (event) => event.stopPropagation(),
              }, headerActions.map((act, idx) => h('button', {
                key: act?.id || idx,
                type: 'button',
                className: 'dsh-au-ws-device-group-action-btn',
                title: act?.title || '',
                'aria-label': act?.title || act?.id || '',
                disabled: Boolean(act?.disabled),
                onClick: (event) => {
                  event.stopPropagation();
                  if (!act?.disabled && typeof act?.onClick === 'function') act.onClick();
                },
              }, h(ExtSidebarIcon, { name: act?.icon, size: 13 }))))
            : null,
        ]),
        topExpanded
          ? h(React.Fragment, { key: 'body' }, [
              actionRow
                ? h('button', {
                    key: 'action-row',
                    type: 'button',
                    className: 'dsh-au-ext-action-row',
                    title: actionRow.title || actionRow.label,
                    onClick: (event) => {
                      event.stopPropagation();
                      if (typeof actionRow.onClick === 'function') actionRow.onClick();
                    },
                  }, [
                    h('span', { key: 'icon', className: 'dsh-au-ext-action-row-icon' },
                      h(ExtSidebarIcon, { name: actionRow.icon || 'lock', size: 13 })),
                    h('span', { key: 'label', className: 'dsh-au-ext-action-row-label' }, actionRow.label),
                  ])
                : null,
              groups.length > 0
                ? groups.map((group, gIdx) => {
                    if (!group) return null;
                    const groupId = String(group.id || gIdx);
                    const groupExpanded = typeof groupExpandedMap[groupId] === 'boolean'
                      ? groupExpandedMap[groupId]
                      : (group.defaultExpanded !== false);
                    const groupItems = Array.isArray(group.items) ? group.items : [];
                    const isGroupActive = groupItems.some((it) => isItemSelected(it));
                    const hasRunning = groupItems.some((it) => it?.status === 'busy' || it?.status === 'running' || it?.status === 'waiting');
                    const groupActions = Array.isArray(group.actions) ? group.actions : [];
                    const groupLimit = Number.isFinite(Number(group.defaultVisibleCount)) && Number(group.defaultVisibleCount) > 0
                      ? Math.floor(Number(group.defaultVisibleCount))
                      : 5;
                    const moreKey = `group:${groupId}`;
                    const showAll = Boolean(expandedMoreMap[moreKey]);
                    const visibleItems = showAll ? groupItems : groupItems.slice(0, groupLimit);
                    const hiddenCount = Math.max(0, groupItems.length - visibleItems.length);

                    return h('div', {
                      key: `group:${groupId}`,
                      className: 'dsh-au-remote-ws-item dsh-au-ws-grouped-item',
                    }, [
                      h('div', {
                        key: 'row',
                        role: 'treeitem',
                        'aria-expanded': groupExpanded,
                        className: `dsh-au-remote-ws-row${groupExpanded ? ' expanded' : ''}${isGroupActive ? ' active' : ''}`,
                        title: group.subtitle ? `${group.title} (${group.subtitle})` : (group.title || groupId),
                        onClick: () => toggleGroupExpanded(groupId, groupExpanded),
                      }, [
                        h('span', {
                          key: 'leading',
                          className: `dsh-au-remote-ws-leading${isGroupActive || hasRunning ? ' highlight' : ''}`,
                        }, [
                          h('span', { key: 'folder', className: 'dsh-au-remote-ws-folder-icon' },
                            h(ExtSidebarIcon, { name: groupExpanded ? 'folderOpen' : 'folderClosed', size: 14 })),
                          h('span', { key: 'chevron', className: `dsh-au-remote-ws-chevron-icon${groupExpanded ? ' expanded' : ''}` },
                            h(ExtSidebarIcon, { name: 'chevron', size: 12 })),
                        ]),
                        h('div', { key: 'main', className: 'dsh-au-remote-ws-main' }, [
                          h('span', { key: 'title', className: 'dsh-au-remote-ws-title' }, group.title || groupId),
                        ]),
                        groupActions.length > 0
                          ? h('div', {
                              key: 'actions',
                              className: 'dsh-au-remote-ws-actions',
                              onClick: (event) => event.stopPropagation(),
                            }, groupActions.map((act, aIdx) => h('button', {
                              key: act?.id || aIdx,
                              type: 'button',
                              className: 'dsh-au-remote-ws-action-btn',
                              title: act?.title || '',
                              'aria-label': act?.title || act?.id || '',
                              disabled: Boolean(act?.disabled),
                              onClick: (event) => {
                                event.stopPropagation();
                                if (!act?.disabled && typeof act?.onClick === 'function') act.onClick();
                              },
                            }, h(ExtSidebarIcon, { name: act?.icon, size: 13 }))))
                          : null,
                      ]),
                      groupExpanded && groupItems.length > 0
                        ? h('div', { key: 'items', className: 'dsh-au-remote-session-list', role: 'group' }, [
                            ...visibleItems.map((item, iIdx) => renderSessionRow(item, iIdx, `g:${groupId}`)),
                            groupItems.length > groupLimit
                              ? h('button', {
                                  key: 'more',
                                  type: 'button',
                                  className: 'dsh-au-ext-more-btn',
                                  onClick: (event) => {
                                    event.stopPropagation();
                                    toggleMore(moreKey);
                                  },
                                }, showAll ? '收起' : `展开其余 ${hiddenCount} 个会话`)
                              : null,
                          ])
                        : null,
                    ]);
                  })
                : null,
              flatItems.length > 0
                ? h('div', { key: 'flat-items', className: 'dsh-au-remote-session-list', role: 'group' }, [
                    ...visibleFlatItems.map((item, iIdx) => renderSessionRow(item, iIdx, 'flat')),
                    flatItems.length > flatLimit
                      ? h('button', {
                          key: 'flat-more',
                          type: 'button',
                          className: 'dsh-au-ext-more-btn',
                          onClick: (event) => {
                            event.stopPropagation();
                            toggleMore('__root__');
                          },
                        }, flatShowAll ? '收起' : `展开其余 ${hiddenFlatCount} 个会话`)
                      : null,
                  ])
                : null,
              showEmpty
                ? h('div', { key: 'empty', className: 'dsh-au-ext-empty-hint' }, tree.emptyText)
                : null,
            ])
          : null,
        h(React.Fragment, { key: 'row-menu' }, renderRowMenu()),
      ]);
    }

    /**
     * 私人仓库侧边栏扩展运行器：与工作台共享同一编译契约，同时向扩展注入
     * selectStageItem / openNativeSession / clearStage / activeStageItem / activeNativeSession，
     * 使侧边栏分组树既支持直接调起 DSH 100% 原生对话页，也保留扩展独立舞台兜底。
     */
    function PrivateSidebarExtensionRunner({ ext, active, activeStageItem, activeNativeSession, onSelectStage, onOpenNativeSession, onClearStage, parentSeq, runtimesRef, onExtUpdate, mountNode, stageTarget, showExtStage }) {
      const cacheRef = useRef({ script: null, compiled: null });
      const rawClientScript = typeof ext?.clientScript === 'string' ? ext.clientScript : '';
      if (cacheRef.current.script !== rawClientScript) {
        cacheRef.current = {
          script: rawClientScript,
          compiled: rawClientScript.trim() ? compilePrivateExtension(rawClientScript) : null,
        };
      }
      const compiled = cacheRef.current.compiled;
      const callExt = useCallback(
        (subAction, payload = {}) => callApi('extAction', { extId: ext.id, subAction, payload }),
        [ext.id]
      );
      const selectStageItem = useCallback(
        (itemId = '') => onSelectStage(ext.id, itemId),
        [ext.id, onSelectStage]
      );
      const openNativeSession = useCallback(
        (itemId = '', meta = {}) => (
          typeof onOpenNativeSession === 'function'
            ? onOpenNativeSession(ext.id, itemId, meta)
            : onSelectStage(ext.id, itemId)
        ),
        [ext.id, onOpenNativeSession, onSelectStage]
      );
      const runtime = compiled
        ? compiled.useExtension({
            id: ext.id,
            title: ext.title,
            iconSvg: ext.iconSvg || '',
            active,
            activeStageItem,
            activeNativeSession,
            selectStageItem,
            openNativeSession,
            clearStage: onClearStage,
            callExt,
          })
        : null;
      runtimesRef.current[ext.id] = runtime;
      useEffect(() => () => { delete runtimesRef.current[ext.id]; }, [ext.id, runtimesRef]);

      // 侧边栏节点：工作区形态（sidebarMode === 'workspaces'）由 14a 注入 DSH 原生侧边栏，这里跳过底部扩展区避免重复渲染
      const hasCustomSidebar = typeof runtime?.renderSidebar === 'function';
      const hasSidebarTree = Boolean(runtime?.sidebarTree && typeof runtime.sidebarTree === 'object');
      const sidebarPortal = ext?.sidebarMode === 'workspaces'
        ? null
        : (mountNode && typeof ReactDOM?.createPortal === 'function' && (hasCustomSidebar || hasSidebarTree)
          ? ReactDOM.createPortal(
              hasCustomSidebar
                ? h(React.Fragment, { key: `sb-ext-${ext.id}` }, runtime.renderSidebar())
                : h(NativeExtensionSidebarTree, {
                    key: `sb-ext-${ext.id}`,
                    ext,
                    tree: runtime.sidebarTree,
                    active,
                    activeStageItem,
                    activeNativeSession,
                    openNativeSession,
                  }),
              mountNode
            )
          : null);

      // 主舞台节点：当前扩展处于激活且允许展示时，直接在 Runner 同步渲染并通过 Portal 挂载到舞台宿主，彻底消除 useEffect 跨组件异步延迟导致输入法候选框被重置
      const stagePortal = active && showExtStage && stageTarget && typeof ReactDOM?.createPortal === 'function'
        ? ReactDOM.createPortal(
            h(
              'div',
              { key: `ext-stage-${ext.id}`, className: 'dsh-au-ext-stage-container', style: { width: '100%', height: '100%', overflow: 'hidden' } },
              typeof runtime?.renderStage === 'function'
                ? runtime.renderStage({
                    itemId: activeStageItem || '',
                    selectStageItem,
                    clearStage: onClearStage,
                  })
                : (typeof runtime?.renderCenter === 'function' ? runtime.renderCenter() : null)
            ),
            stageTarget
          )
        : null;

      return h(React.Fragment, null, sidebarPortal, stagePortal);
    }

    function PrivateSidebarExtensionsHost({ extensions, activeExtStage, activeNativeSession, showExtStage, stageHost, onSelectStage, onOpenNativeSession, onClearStage, onStageUpdate, runtimesRef }) {
      const [mountNode, setMountNode] = useState(() => ensureSidebarExtensionsMountNode());
      const parentSeqRef = useRef(0);
      parentSeqRef.current += 1;
      const [, setLocalTick] = useState(0);
      const handleExtUpdate = useCallback(() => {
        setLocalTick((t) => t + 1);
        onStageUpdate();
      }, [onStageUpdate]);

      useEffect(() => {
        const syncMount = () => {
          const node = ensureSidebarExtensionsMountNode();
          setMountNode((prev) => {
            if (prev !== node && node && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
              window.dispatchEvent(new CustomEvent('dsh-au:sidebar-ext-mounted'));
            }
            return prev === node ? prev : node;
          });
          if (node && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('dsh-au:sidebar-ext-mounted'));
          }
        };
        syncMount();
        const observer = typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body
          ? new MutationObserver(syncMount)
          : null;
        observer?.observe(document.body, { childList: true, subtree: true });
        const timer = typeof window !== 'undefined' && typeof window.setInterval === 'function'
          ? window.setInterval(syncMount, 1500)
          : null;
        return () => {
          observer?.disconnect();
          if (timer && typeof window !== 'undefined' && typeof window.clearInterval === 'function') {
            window.clearInterval(timer);
          }
          if (typeof document !== 'undefined') {
            const old = document.querySelector(`div.${EXT_SIDEBAR_MOUNT_CLASS}[${EXT_SIDEBAR_MOUNT_ATTR}="1"]`);
            old?.remove?.();
          }
        };
      }, []);

      // 优先挂载到 AuFleetShell 主舞台内部预留的 slot 容器，降级回退到 .dsh-au-stage 或 stageHost
      const stageTarget = stageHost ? (stageHost.querySelector('#dsh-au-ext-stage-slot') || stageHost.querySelector('.dsh-au-stage') || stageHost) : null;

      return h(
        React.Fragment,
        null,
        extensions.map((ext) => ext.styleText ? h('style', { key: `sb-ext-style-${ext.id}` }, ext.styleText) : null),
        extensions.map((ext) => h(PrivateSidebarExtensionRunner, {
          key: `sb-ext-runner-${ext.id}`,
          ext,
          active: activeExtStage?.extId === ext.id,
          activeStageItem: activeExtStage?.extId === ext.id ? (activeExtStage.itemId || '') : '',
          activeNativeSession,
          onSelectStage,
          onOpenNativeSession,
          onClearStage,
          parentSeq: parentSeqRef.current,
          runtimesRef,
          onExtUpdate: handleExtUpdate,
          mountNode,
          stageTarget,
          showExtStage,
        }))
      );
    }

    /**
     * 私人弹窗扩展错误边界：隔离任何第三方/私人扩展渲染异常，防止崩溃冒泡卸载整个 dsh-au 壳层。
     * 测试环境下的极简 mock React 可能不含 React.Component，此时自动降级为无包装直通。
     */
    const PrivateModalErrorBoundary = typeof React.Component === 'function'
      ? class PrivateModalErrorBoundary extends React.Component {
          constructor(props) {
            super(props);
            this.state = { error: null, retryKey: 0 };
          }

          static getDerivedStateFromError(error) {
            return { error };
          }

          componentDidCatch(error) {
            if (typeof console !== 'undefined' && typeof console.error === 'function') {
              console.error('[dsh-au] 私人弹窗扩展渲染崩溃:', error);
            }
          }

          render() {
            const { error, retryKey } = this.state;
            const { extTitle, onClose, children } = this.props;
            if (!error) return h(React.Fragment, { key: retryKey }, children);
            return h(
              'div',
              { style: { padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' } },
              h('h3', { style: { margin: 0 } }, `${extTitle || '扩展弹窗'}渲染出错`),
              h(
                'div',
                { className: 'au-callout is-danger', style: { wordBreak: 'break-word' } },
                String(error?.message || error || '未知渲染错误')
              ),
              h(
                'div',
                { style: { display: 'flex', gap: '8px' } },
                h('button', {
                  type: 'button',
                  className: 'au-btn au-btn-primary',
                  onClick: () => this.setState((prev) => ({ error: null, retryKey: prev.retryKey + 1 })),
                }, '重试渲染'),
                typeof onClose === 'function'
                  ? h('button', { type: 'button', className: 'au-btn au-btn-secondary', onClick: onClose }, '关闭弹窗')
                  : null
              )
            );
          }
        }
      : ({ children }) => children;

    function PrivateModalExtensionBody({ ext, onClose }) {
      const compiled = useMemo(() => compilePrivateExtension(ext?.clientScript), [ext?.clientScript]);
      const [activeItem, setActiveItem] = useState('');
      const callExt = useCallback(
        (subAction, payload = {}) => callApi('extAction', { extId: ext.id, subAction, payload }),
        [ext.id]
      );
      const selectStageItem = useCallback((itemId = '') => setActiveItem(String(itemId || '')), []);
      const hostBridge = useMemo(() => ({
        SessionModelPicker: typeof sessionPickerUi !== 'undefined' ? sessionPickerUi.SessionModelPicker : null,
        SessionLoadingBox: typeof sessionPickerUi !== 'undefined' ? sessionPickerUi.SessionLoadingBox : null,
        normalizeCatalogSimple: typeof sessionPickerUi !== 'undefined' ? sessionPickerUi.normalizeCatalogSimple : null,
        resolveModelEfforts: typeof sessionPickerUi !== 'undefined' ? sessionPickerUi.resolveModelEfforts : null,
        inferModelVendor: typeof sessionPickerUi !== 'undefined' ? sessionPickerUi.inferModelVendor : null,
      }), []);
      const runtime = compiled
        ? compiled.useExtension({
            id: ext.id,
            title: ext.title,
            active: true,
            activeStageItem: activeItem,
            selectStageItem,
            clearStage: onClose,
            onClose,
            callExt,
            host: hostBridge,
          })
        : null;
      return typeof runtime?.renderModal === 'function'
        ? runtime.renderModal({ itemId: activeItem, selectStageItem, onClose })
        : typeof runtime?.renderStage === 'function'
          ? runtime.renderStage({ itemId: activeItem, selectStageItem, clearStage: onClose })
          : typeof runtime?.renderCenter === 'function'
            ? runtime.renderCenter()
            : h('div', { style: { padding: '24px' } }, '扩展未提供弹窗视图');
    }

    /**
     * 私人仓库独立大弹窗扩展容器：支持 surfaces 含 'modal' 的扩展通过 Alt+5 / 顶栏快捷按钮触发，
     * 复用与工作台/侧边栏相同的 compilePrivateExtension 契约，并在内部自维护子视图选中状态与错误隔离。
     */
    function PrivateModalExtensionDialog({ ext, onClose }) {
      return h(
        'div',
        {
          className: 'dsh-au-modal-mask',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': ext?.title || '扩展弹窗',
          onClick: (event) => {
            if (event.target === event.currentTarget) onClose();
          },
        },
        ext?.styleText ? h('style', { key: `modal-ext-style-${ext.id}` }, ext.styleText) : null,
        h(
          'div',
          { className: 'dsh-au-ext-modal' },
          h(
            PrivateModalErrorBoundary,
            { extTitle: ext?.title, onClose },
            h(PrivateModalExtensionBody, { ext, onClose })
          )
        )
      );
    }

    /**
     * 常驻壳层：设备栏插入中心列顶部，远程 iframe 插入 shell.overlay。
     * 两处都是 root 作用域，因此切换本机对话与其它主面板时不会卸载 iframe。
     */
    /** 独立执行「打开设置弹窗并切换到 DSH AU 标签页」，避免被 selectPanel(null) 的 effect 清理打断。 */
    let dshAuSettingsOpenSeq = 0;
    function openDshAuSettingsDialog() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return;
      const seq = ++dshAuSettingsOpenSeq;
      const findAuTab = () => {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        for (const dialog of dialogs) {
          const buttons = dialog.querySelectorAll('button, [role="tab"]');
          for (const btn of buttons) {
            const label = (btn.textContent || '').trim();
            if (label === 'dsh-au' || label === 'DSH AU') return btn;
          }
        }
        return null;
      };
      // 账号插件接管 settings.launcher 后，点击左下角按钮会先弹出包含「设置」的菜单，需要再点一次「设置」才打开设置弹窗。
      const findSettingsMenuItem = () => {
        const menus = document.querySelectorAll('[role="menu"]');
        for (const menu of menus) {
          const items = menu.querySelectorAll('[role="menuitem"], button');
          for (const item of items) {
            const text = (item.textContent || '').trim();
            if (text === '设置' || text.startsWith('设置') || text === 'Settings' || text.startsWith('Settings')) {
              return item;
            }
          }
        }
        return null;
      };
      const existingTab = findAuTab();
      if (existingTab) {
        existingTab.click();
        return;
      }
      let menuClicked = false;
      const existingMenuItem = findSettingsMenuItem();
      if (existingMenuItem) {
        menuClicked = true;
        existingMenuItem.click();
      } else {
        const trigger = document.querySelector('[data-slot="sidebar.settings"] button[aria-haspopup]')
          || document.querySelector('[data-slot="sidebar.settings"] button');
        if (trigger && typeof trigger.click === 'function') {
          trigger.click();
        }
      }
      let attempts = 0;
      const trySelect = () => {
        if (seq !== dshAuSettingsOpenSeq) return;
        const tab = findAuTab();
        if (tab) {
          tab.click();
          return;
        }
        if (!menuClicked) {
          const menuItem = findSettingsMenuItem();
          if (menuItem) {
            menuClicked = true;
            menuItem.click();
          }
        }
        attempts += 1;
        if (attempts < 40) window.setTimeout(trySelect, 16);
      };
      window.setTimeout(trySelect, 0);
    }

    /** 过滤本机已启用的工作区形态私人扩展清单，供 14a 原生侧边栏桥接层使用。 */
    function buildVisibleWorkspaceExtensionDescriptors(extensions, sidebarExtFlags = {}) {
      const list = Array.isArray(extensions) ? extensions : [];
      const flags = sidebarExtFlags && typeof sidebarExtFlags === 'object' ? sidebarExtFlags : {};
      return list
        .filter((ext) => ext?.sidebarMode === 'workspaces'
          && ext?.id
          && (!Array.isArray(ext.surfaces) || ext.surfaces.includes('sidebar'))
          && flags[ext.id] !== false)
        .map((ext) => ({
          id: ext.id,
          title: ext.title || ext.id,
          order: Number.isFinite(Number(ext.order)) ? Number(ext.order) : 50,
          iconSvg: ext.iconSvg || '',
          sidebarMode: 'workspaces',
        }));
    }

    /** 同步过滤后的工作区扩展清单到 window 与 14a；仅在签名变化或显式强制时派发事件。 */
    function syncWorkspaceExtensionDescriptors(extensions, sidebarExtFlags = {}, { forceDispatch = false } = {}) {
      const wsExts = buildVisibleWorkspaceExtensionDescriptors(extensions, sidebarExtFlags);
      if (typeof window === 'undefined') return wsExts;
      const nextSig = JSON.stringify(wsExts.map((ext) => [ext.id, ext.order, ext.title, ext.iconSvg]));
      const prevSig = window.__dshAuWorkspaceExtensionsSig;
      window.__dshAuWorkspaceExtensions = wsExts;
      window.__dshAuWorkspaceExtensionsSig = nextSig;
      if (forceDispatch || prevSig !== nextSig) {
        try {
          window.dispatchEvent(new CustomEvent('dsh-au:private-extensions-updated', { detail: wsExts }));
        } catch {}
      }
      return wsExts;
    }

    /** 检测当前 DSH 原生主输入区是否存在未发送草稿或附件，防止后台静默同步强切会话清空用户输入。 */
    function hasActiveNativeComposerDraft(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc || typeof doc.querySelector !== 'function') return false;
      const seat = doc.querySelector('[data-composer-seat]');
      if (!seat || typeof seat.querySelectorAll !== 'function') return false;
      const textareas = seat.querySelectorAll('textarea');
      for (const ta of textareas) {
        if (typeof ta?.value === 'string' && ta.value.replace(/[\u200B-\u200D\uFEFF\s]+/g, '').length > 0) {
          return true;
        }
      }
      const editables = seat.querySelectorAll('[contenteditable="true"], [role="textbox"]');
      for (const el of editables) {
        const raw = typeof el?.textContent === 'string' ? el.textContent : '';
        if (raw.replace(/[\u200B-\u200D\uFEFF\s]+/g, '').length > 0) {
          return true;
        }
      }
      if (seat.querySelector?.('img, [data-attachment-id]')) {
        return true;
      }
      return false;
    }

    const HOST_OPEN_SESSION_EVENT = 'dsh-au:host-open-session';
    const HOST_OPEN_SESSION_TTL_MS = 15000;
    const HOST_OPEN_SESSION_POLL_MS = 120;

    function createHostOpenSessionController() {
      let ctxBindings = null;
      let shellBindings = null;
      let pendingSlot = null;
      let retryTimer = 0;
      let lastConsumedHash = '';
      let installedWin = null;

      const clearRetryTimer = () => {
        if (!retryTimer) return;
        const cancel = typeof window !== 'undefined' && typeof window.clearTimeout === 'function'
          ? window.clearTimeout.bind(window)
          : clearTimeout;
        try { cancel(retryTimer); } catch {}
        retryTimer = 0;
      };

      const markLocalVisited = () => {
        if (typeof window !== 'undefined' && typeof INITIAL_FOCUS_VISITS_KEY === 'string') {
          const visits = window[INITIAL_FOCUS_VISITS_KEY] instanceof Set
            ? window[INITIAL_FOCUS_VISITS_KEY]
            : (window[INITIAL_FOCUS_VISITS_KEY] = new Set());
          visits.add('local');
        }
        try { shellBindings?.suppressInitialFocus?.('local'); } catch {}
      };

      const collapseOnMobile = () => {
        const isMobile = typeof shellBindings?.isMobile === 'function'
          ? shellBindings.isMobile()
          : (typeof window !== 'undefined' && typeof isMobileTopbarViewport === 'function'
              ? isMobileTopbarViewport(window.innerWidth, window)
              : false);
        if (!isMobile) return;
        const collapse = shellBindings?.collapseSidebar || ctxBindings?.collapseSidebar;
        if (typeof collapse === 'function') {
          try { collapse(); } catch {}
        }
      };

      const switchToLocalIfNeeded = (sessionId) => {
        try {
          const rwStore = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient?.helpers?.store : null;
          if (rwStore && rwStore.activeDeviceId) {
            rwStore.activeDeviceId = null;
            remoteWorkspacesClient?.helpers?.notifyStoreListeners?.();
          }
        } catch {}
        if (shellBindings?.hasActiveOverlay?.() && typeof shellBindings?.selectLocal === 'function') {
          try {
            shellBindings.selectLocal({ preserveTopbar: true, reason: 'host-open-session', sessionId });
          } catch {}
        }
      };

      const tryOpenNow = (sessionId) => {
        const openFn = shellBindings?.openLocalSession || ctxBindings?.openLocalSession;
        if (typeof openFn !== 'function') return false;
        try {
          return openFn(sessionId) !== false;
        } catch {
          return false;
        }
      };

      const scheduleRetry = () => {
        clearRetryTimer();
        if (!pendingSlot) return;
        if (Date.now() >= pendingSlot.expiresAt) {
          pendingSlot = null;
          return;
        }
        const schedule = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
          ? window.setTimeout.bind(window)
          : setTimeout;
        retryTimer = schedule(() => {
          retryTimer = 0;
          flushPending();
        }, HOST_OPEN_SESSION_POLL_MS);
      };

      function flushPending() {
        if (!pendingSlot) {
          clearRetryTimer();
          return false;
        }
        if (Date.now() >= pendingSlot.expiresAt) {
          pendingSlot = null;
          clearRetryTimer();
          return false;
        }
        const sid = pendingSlot.sessionId;
        markLocalVisited();
        switchToLocalIfNeeded(sid);
        if (tryOpenNow(sid)) {
          pendingSlot = null;
          clearRetryTimer();
          collapseOnMobile();
          return true;
        }
        scheduleRetry();
        return false;
      }

      function open(sessionId, _options = {}) {
        if (typeof sessionId !== 'string') return false;
        const cleanSid = sessionId.trim();
        if (!cleanSid) return false;

        markLocalVisited();
        switchToLocalIfNeeded(cleanSid);
        if (tryOpenNow(cleanSid)) {
          pendingSlot = null;
          clearRetryTimer();
          collapseOnMobile();
          return true;
        }

        pendingSlot = {
          sessionId: cleanSid,
          expiresAt: Date.now() + HOST_OPEN_SESSION_TTL_MS,
        };
        scheduleRetry();
        return true;
      }

      const onHostOpenEvent = (event) => {
        open(event?.detail?.sessionId, event?.detail || {});
      };

      const onReadyEvent = () => {
        flushPending();
      };

      const ensureWindowBridge = () => {
        if (typeof window === 'undefined') return;
        window.__dshAuOpenLocalSession = open;
        if (installedWin !== window && typeof window.addEventListener === 'function') {
          installedWin = window;
          window.addEventListener(HOST_OPEN_SESSION_EVENT, onHostOpenEvent);
          window.addEventListener('dsh-au:ui-workspace-ready', onReadyEvent);
          window.addEventListener('dsh-au:self-state', onReadyEvent);
        }
      };

      const teardownWindowBridgeIfIdle = () => {
        if (ctxBindings || shellBindings) return;
        clearRetryTimer();
        pendingSlot = null;
        if (installedWin && typeof installedWin.removeEventListener === 'function') {
          installedWin.removeEventListener(HOST_OPEN_SESSION_EVENT, onHostOpenEvent);
          installedWin.removeEventListener('dsh-au:ui-workspace-ready', onReadyEvent);
          installedWin.removeEventListener('dsh-au:self-state', onReadyEvent);
        }
        installedWin = null;
      };

      const consumeLocationHash = () => {
        if (typeof window === 'undefined') return false;
        const loc = window.location;
        if (!loc) return false;
        let rawHash = '';
        if (typeof loc.hash === 'string' && loc.hash) {
          rawHash = loc.hash;
        } else if (typeof loc.href === 'string' && loc.href) {
          try { rawHash = new URL(loc.href).hash; } catch { rawHash = ''; }
        }
        if (!rawHash) {
          lastConsumedHash = '';
          return false;
        }
        if (rawHash === lastConsumedHash) return false;
        const { sessionId, cleanedHash } = parseSessionFromHash(rawHash);
        if (!sessionId) {
          lastConsumedHash = '';
          return false;
        }
        lastConsumedHash = rawHash;
        try {
          if (typeof window.history?.replaceState === 'function') {
            let nextUrl = `${loc.pathname || '/'}${loc.search || ''}${cleanedHash}`;
            if (typeof loc.href === 'string' && loc.href) {
              const parsed = new URL(loc.href);
              parsed.hash = cleanedHash;
              nextUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`;
            }
            window.history.replaceState(window.history?.state ?? null, '', nextUrl);
          }
        } catch {}
        return open(sessionId, { source: 'url-hash' });
      };

      return {
        open,
        flushPending,
        consumeLocationHash,
        attachCtx(bindings) {
          ctxBindings = bindings;
          ensureWindowBridge();
          consumeLocationHash();
          flushPending();
          return () => {
            if (ctxBindings === bindings) ctxBindings = null;
            teardownWindowBridgeIfIdle();
          };
        },
        attachShell(bindings) {
          shellBindings = bindings;
          ensureWindowBridge();
          consumeLocationHash();
          flushPending();
          return () => {
            if (shellBindings === bindings) shellBindings = null;
            teardownWindowBridgeIfIdle();
          };
        },
      };
    }

    const hostOpenSessionController = createHostOpenSessionController();

    function AuFleetShell({ selectPanel, collapseSidebar, expandSidebar, toggleSidebar, usePanelInfo, openLocalSession, openBridgedLocalSession, readLocalSessionId, readLocalSessionModel }) {
      const doToggleSidebar = useCallback(() => {
        if (typeof toggleSidebar === 'function') {
          toggleSidebar();
        } else if (document.querySelector('[data-sidebar-collapsed]')) {
          expandSidebar();
        } else {
          collapseSidebar();
        }
      }, [toggleSidebar, expandSidebar, collapseSidebar]);
      const toggleSidebarRef = useRef(doToggleSidebar);
      toggleSidebarRef.current = doToggleSidebar;
      const selectPanelRef = useRef(selectPanel);
      selectPanelRef.current = selectPanel;
      const [state, setState] = useState({ self: null, devices: [], lanPeers: [], remotes: [], clientIpVersion: '' });
      const [activeId, setActiveId] = useState(null);
      const [openedIds, setOpenedIds] = useState([]);
      // 首次选中时锁定已选通路；后续探测更新不能让正在保活的 iframe 自动跳转重载。
      const [openedRouteUrls, setOpenedRouteUrls] = useState({});
      // 手机外网切换将认证跳转定向到该 iframe，而非离开带有返回入口的控制端页面。
      const [directFrameRoutes, setDirectFrameRoutes] = useState({});
      const directFrameNavigationsRef = useRef(new Set());
      // 记录每台设备上一次“当前优选”通路，仅用于诊断日志判断是否发生切换。
      const lastSelectedRoutesRef = useRef(new Map());
      const lastOpenedProbeRef = useRef(new Map());
      const [reloadSeq, setReloadSeq] = useState({});
      const [loadedMap, setLoadedMap] = useState({});
      // 当前通路加载失败（iframe 报错或超时）时按优选顺序换下一条，全部试完才判定不可用。
      const [failedLoadDevices, setFailedLoadDevices] = useState({});
      const loadAttemptsRef = useRef(new Map());
      const openedRouteIdsRef = useRef(new Map());
      const openedReasonsRef = useRef(new Map());
      const advanceFailedRouteRef = useRef(null);
      const initialFocusControllerRef = useRef(null);
      const initialFocusCallbacksRef = useRef({ openLocalSession, openBridgedLocalSession, readLocalSessionId, readLocalSessionModel });
      initialFocusCallbacksRef.current = { openLocalSession, openBridgedLocalSession, readLocalSessionId, readLocalSessionModel };
      useEffect(() => {
        const controller = createInitialSessionFocusController({
          openLocalSession: (id) => {
            const open = initialFocusCallbacksRef.current.openLocalSession;
            return typeof open === 'function' ? open(id) : false;
          },
          readLocalSessionId: () => initialFocusCallbacksRef.current.readLocalSessionId?.() || '',
        });
        initialFocusControllerRef.current = controller;
        return () => {
          controller.dispose();
          if (initialFocusControllerRef.current === controller) initialFocusControllerRef.current = null;
        };
      }, []);
      const [editingRemote, setEditingRemote] = useState(null);
       const [editingDevice, setEditingDevice] = useState(null);
      const [remoteManager, setRemoteManager] = useState(false);
      const [workbenchTab, setWorkbenchTab] = useState(null);
      const [scanning, setScanning] = useState(false);
      const [topbarCollapsed, setTopbarCollapsed] = useState(readTopbarCollapsedPreference);
      const [compactMobile, setCompactMobile] = useState(() => (
        typeof window !== 'undefined' && isMobileTopbarViewport(window.innerWidth, window)
      ));
      const [dshSidebarCollapsed, setDshSidebarCollapsed] = useState(() => (
        typeof document !== 'undefined' && Boolean(document.querySelector('[data-sidebar-collapsed]'))
      ));
      const [floatingCapsulePosition, setFloatingCapsulePosition] = useState(readFloatingCapsulePosition);
      const dragRef = useRef(null);
      const suppressCapsuleClickRef = useRef(false);
      const [hosts, setHosts] = useState(null);
      const [hostMountAttempt, setHostMountAttempt] = useState(0);
      const [stageRect, setStageRect] = useState(null);
      const [stageTransition, setStageTransition] = useState(null);
      const stageTransitionTimerRef = useRef(null);
      const pendingPreloadIdsRef = useRef([]);
      const openedIdsRef = useRef([]);
      const activeIdRef = useRef(null);
      // 锁屏前打开的远程页面；解锁并重新连上后再放回来。
      const suspendedRemoteFramesRef = useRef(null);
      const wasLockedForRemotesRef = useRef(false);
      const wasDisconnectOnLockRef = useRef(false);
      const disconnectOnLockRef = useRef(false);
      // 远端工作区计划按最近活动顺序刷新；revision 只用于让事件驱动的队列重新评估。
      const [preloadPlanRevision, setPreloadPlanRevision] = useState(0);
      const [preloadingSessionsByDevice, setPreloadingSessionsByDevice] = useState({});
      const [sidebarExtensions, setSidebarExtensions] = useState([]);
      const [activeExtStage, setActiveExtStage] = useState(null);
      const [activeNativeSession, setActiveNativeSession] = useState(null);
      const sidebarExtRuntimesRef = useRef({});
      const [, setSidebarExtTick] = useState(0);
      // 放在已有 useState 声明末尾，保持壳层单测的 state 槽位索引稳定。
      const [gitWatchOpen, setGitWatchOpen] = useState(false);
      const triggerSidebarExtRender = useCallback(() => setSidebarExtTick((n) => n + 1), []);
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
        const onMessage = (event) => {
          const data = event?.data;
          if (!data || data.source !== 'dsh-au' || typeof data.type !== 'string') return;
          if (!data.type.startsWith('dsh-au:session-preload-')) return;
          const deviceId = typeof data.deviceId === 'string' ? data.deviceId.trim() : '';
          if (!deviceId) return;
          const kind = data.type.slice('dsh-au:session-preload-'.length);
          const isRunning = kind === 'stage' && data.result === 'loading';
          const isDone = kind === 'ready' || kind === 'skipped' || kind === 'unsupported' || kind === 'error' || kind === 'cancelled'
            || (kind === 'stage' && data.result && data.result !== 'loading');
          if (!isRunning && !isDone) return;
          setPreloadingSessionsByDevice((prev) => {
            const current = Boolean(prev[deviceId]);
            if (isRunning && current) return prev;
            if (isDone && !current) return prev;
            if (isRunning) return { ...prev, [deviceId]: true };
            const next = { ...prev };
            delete next[deviceId];
            return next;
          });
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
      }, []);
      const clearStageTransition = useCallback(() => {
        if (stageTransitionTimerRef.current) {
          window.clearTimeout(stageTransitionTimerRef.current);
          stageTransitionTimerRef.current = null;
        }
        setStageTransition(null);
      }, []);
      useEffect(() => () => {
        if (stageTransitionTimerRef.current) {
          window.clearTimeout(stageTransitionTimerRef.current);
          stageTransitionTimerRef.current = null;
        }
      }, []);
      // 复用桌面工具栏作为手机端纵向展开区，不维护第二套操作入口。
      const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
      // 启动自动云同步的全局弹窗状态；追加在所有既有 useState 之后，保持旧 Hook 索引稳定。
      const [startupCloudSyncNotice, setStartupCloudSyncNotice] = useState(null);
      const [dismissedCloudSyncNoticeId, setDismissedCloudSyncNoticeId] = useState('');
      const [cloudSyncNoticeBusy, setCloudSyncNoticeBusy] = useState(false);
      const [cloudSyncNoticeFeedback, setCloudSyncNoticeFeedback] = useState('');
      const [cloudSyncToast, setCloudSyncToast] = useState(null);
      const [gitWatchTarget, setGitWatchTarget] = useState(null);
      // 外部扩展原生会话首次打开加载过渡态，追加在既有 useState 末尾以保持 Hook 索引稳定
      const [extNativeLoading, setExtNativeLoading] = useState(null);
      const extNativeOpenSeqRef = useRef(0);
      const extNativeLoadingTimerRef = useRef(null);
      const clearExtNativeLoading = useCallback(() => {
        if (extNativeLoadingTimerRef.current) {
          const cancel = typeof window !== 'undefined' && typeof window.clearTimeout === 'function'
            ? window.clearTimeout.bind(window)
            : clearTimeout;
          cancel(extNativeLoadingTimerRef.current);
          extNativeLoadingTimerRef.current = null;
        }
        setExtNativeLoading(null);
      }, []);
      useEffect(() => () => {
        if (extNativeLoadingTimerRef.current) {
          const cancel = typeof window !== 'undefined' && typeof window.clearTimeout === 'function'
            ? window.clearTimeout.bind(window)
            : clearTimeout;
          cancel(extNativeLoadingTimerRef.current);
          extNativeLoadingTimerRef.current = null;
        }
      }, []);
      const gitWatchOpenRef = useRef(false);
      gitWatchOpenRef.current = gitWatchOpen;
      const mobileToolsButtonRef = useRef(null);
      const auTheme = useAuTheme();
      const [themeMenuOpen, setThemeMenuOpen] = useState(false);
      const [themeMenuPos, setThemeMenuPos] = useState({ top: 48, right: 12 });
      // 独立大弹窗扩展状态：追加在所有既有 useState 之后，保持既有壳层单测 Hook 索引稳定。
      const [modalExtensions, setModalExtensions] = useState([]);
      const [activeModalExtId, setActiveModalExtId] = useState('');
      const [frameStagesByKey, setFrameStagesByKey] = useState({});
      const [slowLoadFrameKey, setSlowLoadFrameKey] = useState('');
      const [frameRecoveryPromptByDevice, setFrameRecoveryPromptByDevice] = useState({});
      const [busToast, setBusToast] = useState(getGlobalToastSnapshot);
      const [dismissedWeakNetByDevice, setDismissedWeakNetByDevice] = useState({});
      const modalExtensionsRef = useRef([]);
      modalExtensionsRef.current = modalExtensions;
      const activeModalExtIdRef = useRef('');
      activeModalExtIdRef.current = activeModalExtId;
      const failedLoadDevicesRef = useRef({});
      failedLoadDevicesRef.current = failedLoadDevices;
      const devicesRef = useRef([]);
      const autoRetryCooldownRef = useRef(new Map());
      const prevDeviceStatesForRecoveryRef = useRef(new Map());
      const routeJitterWindowRef = useRef(new Map());
      const crashReloadWindowRef = useRef(new Map());
      const healthProbeTimersRef = useRef(new Map());
      const pendingHealthProbesRef = useRef(new Map());
      const healthProbeSeqRef = useRef(0);
      const scheduleLoadedFrameHealthCheckRef = useRef(null);
      const handleControlledSlotCrashRef = useRef(null);
      const themeButtonRef = useRef(null);
      const themeMenuRef = useRef(null);
      const lastSeenCloudSyncToastIdRef = useRef('');
      const cloudSyncToastTimerRef = useRef(null);
      const clearCloudSyncToastTimer = useCallback(() => {
        if (cloudSyncToastTimerRef.current) {
          const cancel = typeof window !== 'undefined' && typeof window.clearTimeout === 'function'
            ? window.clearTimeout.bind(window)
            : clearTimeout;
          cancel(cloudSyncToastTimerRef.current);
          cloudSyncToastTimerRef.current = null;
        }
      }, []);
      useEffect(() => () => {
        clearCloudSyncToastTimer();
        for (const timer of healthProbeTimersRef.current.values()) {
          window.clearTimeout(timer);
        }
        healthProbeTimersRef.current.clear();
        pendingHealthProbesRef.current.clear();
      }, [clearCloudSyncToastTimer]);
      useEffect(() => {
        const unsubscribe = subscribeGlobalToast((next) => {
          if (next) {
            clearCloudSyncToastTimer();
            setCloudSyncToast(null);
          }
          setBusToast(next);
        });
        setBusToast(getGlobalToastSnapshot());
        return unsubscribe;
      }, [clearCloudSyncToastTimer]);
      const showShellNoticeToast = useCallback((title, message, status = 'warn') => {
        clearCloudSyncToastTimer();
        setCloudSyncToast(null);
        showGlobalToast({ title, message, status, durationMs: 4500 });
      }, [clearCloudSyncToastTimer]);
      useEffect(() => {
        if (topbarCollapsed || !compactMobile) setMobileToolsOpen(false);
        if (topbarCollapsed) setThemeMenuOpen(false);
      }, [topbarCollapsed, compactMobile]);
      useEffect(() => {
        if (!themeMenuOpen || typeof window === 'undefined' || typeof document === 'undefined') return undefined;
        const updatePos = () => {
          const btn = themeButtonRef.current;
          const vw = Math.max(window.innerWidth || 0, 320);
          if (btn && typeof btn.getBoundingClientRect === 'function') {
            const rect = btn.getBoundingClientRect();
            const top = Math.max(8, Math.round(rect.bottom + 6));
            const right = Math.max(8, Math.round(vw - rect.right));
            setThemeMenuPos({ top, right });
          } else {
            setThemeMenuPos({ top: 48, right: 12 });
          }
        };
        updatePos();
        const onPointerDown = (event) => {
          const target = event.target;
          if (themeMenuRef.current?.contains?.(target) || themeButtonRef.current?.contains?.(target)) return;
          setThemeMenuOpen(false);
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setThemeMenuOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('resize', updatePos);
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true);
          window.removeEventListener('keydown', onKeyDown, true);
          window.removeEventListener('resize', updatePos);
        };
      }, [themeMenuOpen]);
      const activePanelId = usePanelInfo((info) => info.activePanelId);
      const sidebarLeadingInset = IS_MACOS && dshSidebarCollapsed
        ? MACOS_SIDEBAR_COLLAPSED_LEADING_INSET
        : 0;

      const applySnap = useCallback((snap) => {
        if (!snap || !snap.ok) return snap;
        // 顺手把顶栏轮询到的本机绑定、插件、收藏等同步进工作台缓存，避免首次开窗白屏。
        seedWorkbenchSnapshotFromState(snap);
        if (Array.isArray(snap.privateExtensions)) {
          const sbExts = snap.privateExtensions.filter((ext) => Array.isArray(ext?.surfaces) && ext.surfaces.includes('sidebar'));
          setSidebarExtensions((prev) => (prev.length === 0 && sbExts.length === 0 ? prev : sbExts));
          const mdExts = snap.privateExtensions.filter((ext) => Array.isArray(ext?.surfaces) && ext.surfaces.includes('modal'));
          setModalExtensions((prev) => (prev.length === 0 && mdExts.length === 0 ? prev : mdExts));
          // 把已启用的工作区形态扩展清单同步给 14a 原生工作区侧边栏桥接层（遵守本机 sidebarExtensions 开关）
          const liveFlags = (typeof featuresStore !== 'undefined' && featuresStore?.snapshot?.loaded)
            ? (featuresStore.snapshot.sidebarExtensions || {})
            : (snap.self?.features?.sidebarExtensions || {});
          syncWorkspaceExtensionDescriptors(sbExts, liveFlags, { forceDispatch: true });
        }
        const nextDeviceIds = new Set((snap.devices || []).map((device) => device.id));
        setStartupCloudSyncNotice(snap.startupCloudSyncNotice || null);
        if (snap.cloudSyncToast) {
          const decision = resolveCloudSyncToastDecision(
            snap.cloudSyncToast,
            lastSeenCloudSyncToastIdRef.current,
          );
          if (decision.action === 'skip_stale') {
            lastSeenCloudSyncToastIdRef.current = decision.nextLastSeenId;
          } else if (decision.action === 'show') {
            lastSeenCloudSyncToastIdRef.current = decision.nextLastSeenId;
            clearCloudSyncToastTimer();
            dismissGlobalToast();
            setCloudSyncToast(decision.toast);
            const schedule = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
              ? window.setTimeout.bind(window)
              : setTimeout;
            cloudSyncToastTimerRef.current = schedule(() => {
              cloudSyncToastTimerRef.current = null;
              setCloudSyncToast(null);
            }, decision.durationMs);
          }
        }
        setState({
          self: snap.self,
          devices: snap.devices || [],
          lanPeers: snap.lanPeers || [],
          remotes: snap.remotes || [],
          // 保存服务端返回的客户端 IP 协议版本（'6' | '4' | ''）
          clientIpVersion: typeof snap.clientIpVersion === 'string' ? snap.clientIpVersion : '',
        });
        // 默认留在本机；若手动设备被删除才回到本机对话。
        setActiveId((current) => {
          if (!current || nextDeviceIds.has(current)) return current;
          // 这条路径不经过 selectLocal，单独留痕，否则“自动切回本机”在日志里无记录。
          reportClientEvent('select-local', 'local', { reason: 'device-removed', fromDeviceId: current, recordCount: nextDeviceIds.size });
          return null;
        });
        // 设备删除时释放页面与已锁定地址；短暂离线不会进入这条清理通路。
        setOpenedIds((old) => old.filter((id) => nextDeviceIds.has(id)));
        const retainDevices = (old) => Object.fromEntries(Object.entries(old).filter(([id]) => nextDeviceIds.has(id)));
        setOpenedRouteUrls(retainDevices);
        setDirectFrameRoutes(retainDevices);
        for (const id of openedRouteIdsRef.current.keys()) {
          if (nextDeviceIds.has(id)) continue;
          openedRouteIdsRef.current.delete(id);
          openedReasonsRef.current.delete(id);
          loadAttemptsRef.current.delete(id);
        }
        let stateChanged = true;
        let stateDigest = '';
        if (typeof window !== 'undefined') {
          window.__dshAuLastStateSnap = snap;
          disconnectOnLockRef.current = resolveDisconnectRemotesOnLock(snap);
          // 同步锁屏状态，供同步 poll 守卫使用。
          const wasLocked = window.__dshAuSystemLocked === true;
          const isLocked = snap.systemLocked === true;
          window.__dshAuSystemLocked = isLocked;
          if (!wasLocked && isLocked) {
            // eslint-disable-next-line no-console
            console.info('[dsh-au] client: systemLocked=true received from server');
          } else if (wasLocked && !isLocked) {
            // eslint-disable-next-line no-console
            console.info('[dsh-au] client: systemLocked=false received from server');
          }
          // 计算跨设备会话状态的轻量级指纹，让重型监听器能够依据状态变更选择性跳过
          const self = snap.self || {};
          const selfPart = `${self.deviceId || ''}:${self.statusV2 || self.status || ''}:${self.stateVersion || self.sessionStateVersion || ''}:${JSON.stringify(self.sessionStatesV2 || {})}`;
          const remotePart = Array.isArray(snap.remotes)
            ? snap.remotes.map((remote) => `${remote?.id || remote?.deviceId || ''}:${Boolean(remote?.online)}:${remote?.statusV2 || remote?.status || ''}:${JSON.stringify(remote?.sessionStatesV2 || {})}`).join('|')
            : '';
          stateDigest = `${selfPart}##${remotePart}`;
          const prevDigest = window.__dshAuLastSelfStateDigest;
          stateChanged = prevDigest === undefined || stateDigest !== prevDigest;
          window.__dshAuLastSelfStateDigest = stateDigest;
        }
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('dsh-au:self-state', {
            detail: {
              ...(snap.self || {}),
              _auSnap: snap,
              stateChanged,
              stateDigest,
            },
          }));
        }
        if (snap?.pendingNavigation && typeof sessionHandoffClient?.consumePendingNavigation === 'function') {
          sessionHandoffClient.consumePendingNavigation(snap.pendingNavigation, {
            localDeviceId: snap?.self?.deviceId || 'local',
            openLocalSession,
            openBridgedLocalSession,
          });
        }
        return snap;
      }, [clearCloudSyncToastTimer, openLocalSession, openBridgedLocalSession]);

      // 折叠偏好仅属于当前浏览器，不影响其它设备或 dsh-au 服务端配置。
      useEffect(() => {
        try { localStorage.setItem(TOPBAR_COLLAPSED_STORAGE_KEY, String(topbarCollapsed)); } catch {}
      }, [topbarCollapsed]);
      // DSH 侧栏由宿主 layout 控制；监听其稳定 data 属性，区分它与 dsh-au 自己的胶囊折叠。
      useEffect(() => {
        const root = document.documentElement;
        if (!root || typeof MutationObserver === 'undefined') return undefined;
        const syncSidebarState = () => setDshSidebarCollapsed(Boolean(document.querySelector('[data-sidebar-collapsed]')));
        syncSidebarState();
        const observer = new MutationObserver(syncSidebarState);
        observer.observe(root, { subtree: true, attributes: true, attributeFilter: ['data-sidebar-collapsed'] });
        return () => observer.disconnect();
      }, []);
      useEffect(() => {
        ensureStyles(sidebarLeadingInset);
      }, [sidebarLeadingInset]);
      useEffect(() => {
        try { localStorage.setItem(FLOATING_CAPSULE_STORAGE_KEY, JSON.stringify(floatingCapsulePosition)); } catch {}
      }, [floatingCapsulePosition]);

      // 手机端首次或窗口转为触摸窄屏时收起为悬浮胶囊；展开后可从菜单访问工具。
       useEffect(() => {
         let lastWidth = null;
         let lastMobile = null;
         let rafId = 0;
         const syncMobileTopbar = () => {
           rafId = 0;
           const width = window.innerWidth;
           const mobile = isMobileTopbarViewport(width, window);
           if (width === lastWidth && mobile === lastMobile) return;
           lastWidth = width;
           if (mobile === lastMobile) return;
           lastMobile = mobile;
           setCompactMobile((prev) => (prev === mobile ? prev : mobile));
           if (mobile) setTopbarCollapsed((prev) => (prev ? prev : true));
         };
         const refreshMobileTopbar = () => {
           const width = window.innerWidth;
           const mobile = isMobileTopbarViewport(width, window);
           if (width === lastWidth && mobile === lastMobile) return;
           if (rafId) return;
           if (typeof window.requestAnimationFrame === 'function') {
             rafId = window.requestAnimationFrame(syncMobileTopbar);
           } else {
             syncMobileTopbar();
           }
         };
         syncMobileTopbar();
         window.addEventListener('resize', refreshMobileTopbar);
         return () => {
           if (rafId && typeof window.cancelAnimationFrame === 'function') {
             window.cancelAnimationFrame(rafId);
             rafId = 0;
           }
           window.removeEventListener('resize', refreshMobileTopbar);
         };
       }, []);

       // 创建两个受插件管理的 Portal host：顶部栏进入中心列，舞台留在常驻 overlay。
      useEffect(() => {
        const mainSlot = document.querySelector('[data-slot="main"]');
        const centerColumn = mainSlot?.parentElement;
        const overlay = document.querySelector('[data-shell-overlay]');
        if (!mainSlot || !centerColumn || !overlay) {
          // 远端页面的 layout 可能在插件后提交；短暂重试而非永久放弃顶部栏/悬浮入口。
          const retry = window.setTimeout(() => setHostMountAttempt((attempt) => attempt + 1), 120);
          return () => window.clearTimeout(retry);
        }

        const topHost = document.createElement('div');
        topHost.id = TOP_HOST_ID;
        topHost.dataset.dshAuHost = 'top';
        centerColumn.insertBefore(topHost, mainSlot);

        const stageHost = document.createElement('div');
        stageHost.id = STAGE_HOST_ID;
        stageHost.dataset.dshAuHost = 'stage';
        overlay.appendChild(stageHost);

        setHosts({ topHost, stageHost, centerColumn });
        return () => {
          topHost.remove();
          stageHost.remove();
        };
      }, [hostMountAttempt]);

      // 以中心列及顶部栏的实际几何计算 overlay 舞台，窗口缩放时仍严丝合缝。
      useEffect(() => {
        if (!hosts) return undefined;
        let frame = 0;
        const updateRect = () => {
          frame = 0;
          const column = hosts.centerColumn.getBoundingClientRect();
          const bar = hosts.topHost.getBoundingClientRect();
          const top = Math.max(column.top, bar.bottom);
          const height = Math.max(0, column.bottom - top);
          setStageRect({ left: column.left, top, width: column.width, height });
        };
        const schedule = () => {
          if (!frame) frame = requestAnimationFrame(updateRect);
        };
        const observer = new ResizeObserver(schedule);
        observer.observe(hosts.centerColumn);
        observer.observe(hosts.topHost);
        window.addEventListener('resize', schedule);
        schedule();
        return () => {
          observer.disconnect();
          window.removeEventListener('resize', schedule);
          if (frame) cancelAnimationFrame(frame);
        };
      }, [hosts]);

      // 点击侧边栏「DSH AU」入口时：保持当前主界面不变，打开 DSH 设置弹窗并切换到 DSH AU 标签页。
      // 点击设置、插件市场等其他主面板时，切回本机视图，避免远端舞台遮盖主面板内容。
      useEffect(() => {
        if (activePanelId === PANEL_ID) {
          selectPanel(null);
          openDshAuSettingsDialog();
          return;
        }
        if (activePanelId && (activeId || activeExtStage)) {
          clearStageTransition();
          setActiveId(null);
          setActiveExtStage(null);
        }
      }, [activePanelId, activeId, activeExtStage, clearStageTransition, selectPanel]);

      // 确保当前选中的设备标签始终加入保活挂载集合，并在 html 根节点标记远端/扩展舞台激活态供本机移动端插件隐藏悬浮按钮。
      useEffect(() => {
        if (!activeId && !activeExtStage) {
          if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.removeAttribute('data-dsh-au-remote-active');
          }
          return undefined;
        }
        if (activeId) {
          setOpenedIds((old) => (old.includes(activeId) ? old : [...old, activeId]));
        }
        if (typeof document !== 'undefined' && document.documentElement) {
          document.documentElement.setAttribute('data-dsh-au-remote-active', 'true');
        }
        return () => {
          if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.removeAttribute('data-dsh-au-remote-active');
          }
        };
      }, [activeId, activeExtStage]);

      useEffect(() => {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('dsh-au:active-ext-stage-change', { detail: { activeExtStage } }));
        }
      }, [activeExtStage]);

      useEffect(() => {
        // 首次挂载也带上当前 inset，避免后续轮询初始化把 macOS 避让宽度冲掉。
        ensureStyles(sidebarLeadingInset);
        let alive = true;
        const refreshNow = () => {
          callApi('getState').then((snap) => { if (alive) applySnap(snap); }).catch(() => {});
        };
        refreshNow();
        // 页面加载后静默预取一次工作台缓存（菜单与服务名单），后续首次点开弹窗直接秒开。
        callApi('getMenuWorkbench', { force: false }).then((wbSnap) => {
          if (alive && wbSnap?.ok) cachedWorkbenchSnapshot = wbSnap;
        }).catch(() => {});
        const sseController = createShellSseAndWakeController({
          onRefresh: refreshNow,
          onSelfPatch: (selfPatch) => {
            if (!alive || !selfPatch || typeof selfPatch !== 'object') return;
            let mergedSelf = selfPatch;
            setState((prev) => {
              mergedSelf = { ...(prev?.self || {}), ...selfPatch };
              return { ...prev, self: mergedSelf };
            });
            let nextSnap = null;
            if (typeof window !== 'undefined') {
              const prevSnap = window.__dshAuLastStateSnap && typeof window.__dshAuLastStateSnap === 'object'
                ? window.__dshAuLastStateSnap
                : {};
              mergedSelf = { ...(prevSnap.self || {}), ...selfPatch };
              nextSnap = { ...prevSnap, self: mergedSelf };
              window.__dshAuLastStateSnap = nextSnap;
            }
            if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
              window.dispatchEvent(new CustomEvent('dsh-au:self-state', {
                detail: {
                  ...mergedSelf,
                  _auSnap: nextSnap || { self: mergedSelf, remotes: [] },
                  stateChanged: true,
                  fromSse: true,
                },
              }));
            }
          },
        });
        return () => {
          alive = false;
          sseController.dispose();
        };
      }, [applySnap]);

      // 设备归属来自手动账本；远端身份与局域网扫描不参与设备创建或归并。
      const accessRoute = resolveCurrentAccessRoute(state.remotes, window.location.href);
      setPreferredDeviceRoutes(lastSelectedRoutesRef.current);
      const allDevices = buildManualDeviceViews(state.self, state.devices, state.remotes, accessRoute.transport);
      const devices = allDevices.filter((device) => !isSelfDevice(device, state.self));
      devicesRef.current = devices;
      if (typeof window !== 'undefined') {
        window.__dshAuAllDevices = allDevices;
        window.__dshAuDevices = devices;
      }
      const activeDeviceBroadcastSignature = `${activeId || ''}::${devices.map((device) => [
        device?.id || '',
        device?.name || '',
        device?.status || '',
        device?.online !== false ? '1' : '0',
        device?.runningCount || 0,
        device?.targetUrl || '',
        device?.useDirectNavigation ? '1' : '0',
        device?.selectedRoute?.id || '',
        device?.selectedRoute?.transport || device?.selectedRoute?.kind || '',
        device?.selectedRoute?.status || '',
        device?.selectedRoute?.online !== false ? '1' : '0',
        device?.selectedRoute?.probeCompleted === true ? '1' : '0',
        device?.selectedRoute?.knownIdentity?.instanceId || device?.selectedRoute?.knownIdentity?.hostname || '',
      ].join(':')).join('|')}`;
      // 仅在激活设备或设备摘要实质变化时广播，避免 Shell 无关重画反复触发侧栏全量刷新与预加载死循环。
      useEffect(() => {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('dsh-au:active-device-change', { detail: { activeId: activeId || null, devices: devicesRef.current } }));
        }
      }, [activeDeviceBroadcastSignature]);
      const accessAlias = resolveAccessLabel(state.remotes, window.location.href);
      const localLabel = accessRoute.name || accessAlias || '本机';
      const localBadge = accessRoute.badge || (accessAlias ? '内网穿透' : (state.self?.hostname || '本机直连'));
      const isDevicePreloading = (deviceId) => {
        if (!deviceId || deviceId === 'local') return false;
        const framePreloading = openedIds.includes(deviceId)
          && openedReasonsRef.current.get(deviceId) === 'preload'
          && !directFrameRoutes[deviceId]
          && !loadedMap[`${deviceId}_${reloadSeq[deviceId] || 0}`]
          && !failedLoadDevices[deviceId];
        return framePreloading || Boolean(preloadingSessionsByDevice[deviceId]);
      };
      const statusItems = [
        { id: 'local', name: localLabel, status: state.self?.statusV2 || state.self?.status || 'idle', runningCount: state.self?.runningCount || 0 },
        ...devices.map((device) => ({
          id: device.id,
          name: device.name,
          status: resolveDevicePillStatus(device, { preloading: isDevicePreloading(device.id) }),
          runningCount: device.runningCount || 0,
        })),
      ];
      // 选路诊断：每台设备的优选通路变化时上报一条，附带当时各路径状态，便于对照“为什么切过去”。
      const routeSignature = devices.map((device) => `${device.id}:${device.selectedRoute?.id || ''}`).join('|');
      useEffect(() => {
        const last = lastSelectedRoutesRef.current;
        const jitterMap = routeJitterWindowRef.current;
        const nowMs = Date.now();
        for (const device of devices) {
          const nextRouteId = device.selectedRoute?.id || '';
          if (!last.has(device.id)) { last.set(device.id, nextRouteId); continue; }
          const prevRouteId = last.get(device.id);
          if (prevRouteId === nextRouteId) continue;
          last.set(device.id, nextRouteId);
          let jitterEntry = jitterMap.get(device.id);
          if (!jitterEntry || nowMs - jitterEntry.windowStartedAt >= 16000) {
            jitterEntry = { windowStartedAt: nowMs, count: 0 };
          } else {
            jitterEntry.count += 1;
          }
          jitterMap.set(device.id, jitterEntry);
          if (jitterEntry.count > 3) continue;
          reportRouteChange({
            deviceId: device.id,
            fromRouteId: prevRouteId,
            toRouteId: nextRouteId,
            reason: 'preference-change',
            routeId: openedRouteIdsRef.current.get(device.id) || '',
            accessTransport: accessRoute.transport,
            jitterSuppressedCount: jitterEntry.count,
            routes: (device.routes || []).map((route) => ({ id: route.id, transport: route.transport || route.kind, status: route.status, online: route.online })),
          });
        }
        // 仅在优选结果签名变化时运行，常规 4 秒轮询不会重复上报。
      }, [routeSignature]);
      const openedProbeSignature = openedIds.map((id) => {
        const routeId = openedRouteIdsRef.current.get(id) || '';
        const route = devices.find((device) => device.id === id)?.routes.find((item) => item.id === routeId);
        return `${id}:${routeId}:${route?.online}:${route?.status}`;
      }).join('|');
      useEffect(() => {
        for (const id of openedIds) {
          const routeId = openedRouteIdsRef.current.get(id) || '';
          const route = devices.find((device) => device.id === id)?.routes.find((item) => item.id === routeId);
          if (!route) continue;
          const ready = isRouteReady(route);
          const key = `${id}:${routeId}`;
          const previous = lastOpenedProbeRef.current.get(key);
          lastOpenedProbeRef.current.set(key, ready);
          if (previous === undefined || previous === ready) continue;
          reportClientEvent(ready ? 'iframe-probe-recovered' : 'iframe-probe-offline', id, {
            routeId, frameId: `${CLIENT_INSTANCE_ID}:${id}_${reloadSeq[id] || 0}`,
            reason: ready ? 'probe-recovered' : 'probe-offline', result: 'frame-preserved',
          });
          if (ready) {
            const fk = `${id}_${reloadSeq[id] || 0}`;
            if (loadedMap[fk]) {
              scheduleLoadedFrameHealthCheckRef.current?.(id, routeId, fk);
            }
          } else {
            const prevTimer = healthProbeTimersRef.current.get(id);
            if (prevTimer) {
              window.clearTimeout(prevTimer);
              healthProbeTimersRef.current.delete(id);
            }
          }
        }
      }, [openedProbeSignature]);
      const activeDev = devices.find((device) => device.id === activeId) || null;
      const activeFrameKey = activeDev ? `${activeDev.id}_${reloadSeq[activeDev.id] || 0}` : '';
      // 探活失败只改变状态灯，不遮掉已加载的会话，也不卸载其页面。
      const activeNeedsCredentials = Boolean(activeDev && !loadedMap[activeFrameKey] && activeDev.status === 'needs_auth');
      const activeUnavailable = Boolean(activeDev && !loadedMap[activeFrameKey] && (activeDev.status === 'offline' || failedLoadDevices[activeDev.id]));
      const activeLoading = Boolean(activeDev && !activeNeedsCredentials && !activeUnavailable && !loadedMap[activeFrameKey]);
      const activeOpenedRouteId = activeDev ? (openedRouteIdsRef.current.get(activeDev.id) || '') : '';
      const activeOpenedRoute = activeDev
        ? ((activeDev.routes || []).find((route) => route.id === activeOpenedRouteId) || activeDev.selectedRoute)
        : null;
      const activeLoadedWeakNet = Boolean(activeDev && loadedMap[activeFrameKey]
        && (activeDev.status === 'offline' || (activeOpenedRoute && !isRouteReady(activeOpenedRoute))));
      const activeRecoveryPrompt = activeDev ? (frameRecoveryPromptByDevice[activeDev.id] || null) : null;
      useEffect(() => {
        if (!activeDev || activeLoadedWeakNet) return;
        setDismissedWeakNetByDevice((previous) => {
          if (!previous[activeDev.id]) return previous;
          const next = { ...previous };
          delete next[activeDev.id];
          return next;
        });
      }, [activeDev?.id, activeLoadedWeakNet]);
      const lanOn = state.self?.lanShareEnabled !== false;
      const activeExtRuntime = activeExtStage ? sidebarExtRuntimesRef.current[activeExtStage.extId] : null;
      const showExtStage = activeExtStage !== null && activeDev === null && stageRect !== null && (!activePanelId || activePanelId === PANEL_ID);
      const showExtNativeLoading = extNativeLoading !== null && activeDev === null && activeExtStage === null && stageRect !== null && (!activePanelId || activePanelId === PANEL_ID);
      const showStage = (activeDev !== null || activeExtStage !== null || showExtNativeLoading) && stageRect !== null && (!activePanelId || activePanelId === PANEL_ID);
      useEffect(() => {
        if (!hosts || !state.self || (activeId && !activeDev)) return;
        const frame = activeId
          ? [...hosts.stageHost.querySelectorAll('iframe')].find((item) => item.name === `${CONTROLLED_FRAME_NAME_PREFIX}${activeId}`) || null
          : null;
        // 首次进入只定位一次；预加载本身不选会话，后续设备切换和轮询只更新守卫。
        initialFocusControllerRef.current?.update({
          deviceId: activeId || 'local',
          routeId: activeId ? openedRouteIdsRef.current.get(activeId) || '' : '',
          frameKey: activeFrameKey, frame,
          loaded: activeId ? Boolean(loadedMap[activeFrameKey]) : true,
          allowed: !activePanelId && !remoteManager && !workbenchTab && !gitWatchOpen && !activeModalExtId && !editingDevice && !editingRemote,
        });
      });

      // 选模目标来自当前可见舞台，不能拿后台 iframe 或本机保留会话代替远端。
      useEffect(() => {
        const frame = activeId && hosts?.stageHost
          ? [...hosts.stageHost.querySelectorAll('iframe')].find((item) => item.name === `${CONTROLLED_FRAME_NAME_PREFIX}${activeId}`) || null
          : null;
        updateModelShortcutTarget({ deviceId: activeId || 'local', frame,
          routeId: activeId ? openedRouteIdsRef.current.get(activeId) || '' : '',
          allowed: !activePanelId && !remoteManager && !workbenchTab && !gitWatchOpen && !activeModalExtId && !editingDevice && !editingRemote
            && (!activeId || Boolean(loadedMap[activeFrameKey] && frame)),
        });
      });
      useEffect(() => () => updateModelShortcutTarget({ deviceId: 'local', frame: null, allowed: false }), []);

      openedIdsRef.current = openedIds;
      activeIdRef.current = activeId;

      const clearFailedLoad = useCallback((deviceId) => {
        setFailedLoadDevices((previous) => {
          if (!previous[deviceId]) return previous;
          const next = { ...previous };
          delete next[deviceId];
          return next;
        });
      }, []);

      useEffect(() => {
        if (!activeLoading || !activeFrameKey || typeof window === 'undefined' || typeof window.setTimeout !== 'function') {
          setSlowLoadFrameKey('');
          return undefined;
        }
        setSlowLoadFrameKey((prev) => (prev === activeFrameKey ? prev : ''));
        const timer = window.setTimeout(() => {
          setSlowLoadFrameKey(activeFrameKey);
        }, 4000);
        return () => window.clearTimeout(timer);
      }, [activeLoading, activeFrameKey]);

      const retryFailedDeviceSilently = useCallback((device, reason) => {
        if (!device?.id || !device.selectedRoute?.id || !device.targetUrl) return false;
        if (device.status === 'offline' || device.status === 'needs_auth') return false;
        const nowMs = Date.now();
        const lastAt = autoRetryCooldownRef.current.get(device.id) || 0;
        if (nowMs - lastAt < 10000) return false;
        autoRetryCooldownRef.current.set(device.id, nowMs);
        loadAttemptsRef.current.delete(device.id);
        clearFailedLoad(device.id);
        refreshDeviceFrameRef.current?.(device, reason, device.selectedRoute);
        return true;
      }, [clearFailedLoad]);

      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
        const onNetworkWake = () => {
          const failed = failedLoadDevicesRef.current || {};
          for (const deviceId of Object.keys(failed)) {
            if (!failed[deviceId]) continue;
            const dev = (devicesRef.current || []).find((item) => item.id === deviceId);
            if (dev) retryFailedDeviceSilently(dev, 'network-wake-retry');
          }
        };
        window.addEventListener('dsh-au:network-wake', onNetworkWake);
        return () => window.removeEventListener('dsh-au:network-wake', onNetworkWake);
      }, [retryFailedDeviceSilently]);

      const recoverySignature = devices.map((d) => `${d.id}:${d.status}:${Boolean(d.targetUrl)}`).join('|');
      useEffect(() => {
        const prevMap = prevDeviceStatesForRecoveryRef.current;
        const failed = failedLoadDevicesRef.current || {};
        for (const dev of devices) {
          const prev = prevMap.get(dev.id);
          const isReadyNow = dev.status !== 'offline' && dev.status !== 'needs_auth' && Boolean(dev.targetUrl);
          prevMap.set(dev.id, { status: dev.status, hasTargetUrl: Boolean(dev.targetUrl) });
          if (!failed[dev.id] || !prev) continue;
          const wasUnavailable = prev.status === 'offline' || !prev.hasTargetUrl;
          if (wasUnavailable && isReadyNow) {
            retryFailedDeviceSilently(dev, 'probe-online-retry');
          }
        }
      }, [recoverySignature, retryFailedDeviceSilently]);

      const remoteReconnectSignature = [
        typeof window !== 'undefined' && window.__dshAuSystemLocked === true ? 'locked' : 'open',
        disconnectOnLockRef.current ? 'on' : 'off',
        devices.map((device) => `${device.id}:${device.targetUrl ? 'ready' : 'wait'}`).join('|'),
      ].join('::');
      useEffect(() => {
        const isLocked = typeof window !== 'undefined' && window.__dshAuSystemLocked === true;
        const readyIds = devices.filter((device) => device?.id && device.targetUrl).map((device) => device.id);
        const plan = planScreenLockRemoteFrames({
          enabled: disconnectOnLockRef.current === true,
          wasEnabled: wasDisconnectOnLockRef.current,
          wasLocked: wasLockedForRemotesRef.current,
          isLocked,
          openedIds: openedIdsRef.current,
          activeId: activeIdRef.current,
          suspended: suspendedRemoteFramesRef.current,
          readyIds,
          liveIds: devices.map((device) => device.id),
        });
        wasDisconnectOnLockRef.current = disconnectOnLockRef.current === true;
        wasLockedForRemotesRef.current = isLocked;
        suspendedRemoteFramesRef.current = plan.suspended;
        if (plan.mode === 'suspend') {
          // 先卸掉远程页面，等解锁后的新代理地址再挂回来，避免沿用已经关掉的旧端口。
          setOpenedIds((old) => (old.length === 0 ? old : []));
          setActiveId((current) => {
            if (!plan.suspended.ids.includes(current)) return current;
            // 锁屏断开远端同样绕过 selectLocal，补一条来源日志。
            reportClientEvent('select-local', 'local', { reason: 'screen-lock-suspend', fromDeviceId: current || '' });
            return null;
          });
          setOpenedRouteUrls((old) => {
            if (!plan.suspended.ids.some((id) => old[id])) return old;
            const next = { ...old };
            for (const id of plan.suspended.ids) delete next[id];
            return next;
          });
          return;
        }
        if (plan.mode !== 'restore') return;
        for (const id of plan.ids) {
          const device = devices.find((item) => item.id === id);
          const routeId = device?.selectedRoute?.id || '';
          if (routeId) openedRouteIdsRef.current.set(id, routeId);
          if (!openedReasonsRef.current.get(id)) openedReasonsRef.current.set(id, 'lock-restore');
          clearFailedLoad(id);
        }
        setOpenedIds((old) => {
          const missing = plan.ids.filter((id) => !old.includes(id));
          return missing.length === 0 ? old : [...old, ...missing];
        });
        setOpenedRouteUrls((old) => {
          const next = { ...old };
          let changed = false;
          for (const id of plan.ids) {
            const targetUrl = devices.find((item) => item.id === id)?.targetUrl;
            if (targetUrl && next[id] !== targetUrl) {
              next[id] = targetUrl;
              changed = true;
            }
          }
          return changed ? next : old;
        });
        // 用户解锁后已经点了别的设备时，不把画面抢回去。
        if (plan.activeId) setActiveId((current) => current || plan.activeId);
      }, [clearFailedLoad, remoteReconnectSignature]);

      const advanceFailedRoute = useCallback((deviceId, failedRouteId = '', reason = 'load-error', failedFrameKey = '') => {
        const device = devices.find((item) => item.id === deviceId);
        const currentFrameKey = `${deviceId}_${reloadSeq[deviceId] || 0}`;
        // 已销毁页面的迟到错误不得误切当前新页面的路线。
        if (!device || (failedFrameKey && failedFrameKey !== currentFrameKey)) return false;
        const attempts = new Set(loadAttemptsRef.current.get(deviceId) || []);
        const currentRouteId = failedRouteId || openedRouteIdsRef.current.get(deviceId) || '';
        if (currentRouteId) attempts.add(currentRouteId);
        const candidates = (device.routes || []).filter((route) =>
          route.type !== 'local' && isRouteReady(route) && !attempts.has(route.id)
          && getRouteTargetUrl(route, device.useDirectNavigation));
        const nextRoute = selectRouteForCurrentAccess(candidates, accessRoute.transport);
        if (!nextRoute) {
          loadAttemptsRef.current.set(deviceId, attempts);
          setFailedLoadDevices((previous) => ({ ...previous, [deviceId]: true }));
          reportClientEvent('iframe-unavailable', deviceId, { frameId: `${CLIENT_INSTANCE_ID}:${currentFrameKey}`, routeId: currentRouteId, reason, result: 'routes-exhausted' });
          return false;
        }
        attempts.add(nextRoute.id);
        loadAttemptsRef.current.set(deviceId, attempts);
        openedRouteIdsRef.current.set(deviceId, nextRoute.id);
        openedReasonsRef.current.set(deviceId, reason);
        clearFailedLoad(deviceId);
        setOpenedRouteUrls((previous) => ({ ...previous, [deviceId]: getRouteTargetUrl(nextRoute, device.useDirectNavigation) }));
        if (device.useDirectNavigation && accessRoute.transport === 'local') setDirectFrameRoutes((previous) => ({ ...previous, [deviceId]: nextRoute.id }));
        setReloadSeq((previous) => ({ ...previous, [deviceId]: (previous[deviceId] || 0) + 1 }));
        reportClientEvent('iframe-reload', deviceId, { frameId: `${CLIENT_INSTANCE_ID}:${currentFrameKey}`, routeId: nextRoute.id, fromRouteId: currentRouteId, reason });
        reportRouteChange({
          deviceId, reason,
          frameId: `${CLIENT_INSTANCE_ID}:${currentFrameKey}`,
          fromRouteId: currentRouteId,
          toRouteId: nextRoute.id,
          accessTransport: accessRoute.transport,
          routes: (device.routes || []).map((route) => ({ id: route.id, transport: route.transport || route.kind, status: route.status, online: route.online })),
        });
        return true;
      }, [accessRoute.transport, clearFailedLoad, devices, reloadSeq]);
      advanceFailedRouteRef.current = advanceFailedRoute;
      const onFrameLoaded = useCallback((frameKey, loaded, deviceId) => {
        if (loaded && frameKey !== `${deviceId}_${reloadSeq[deviceId] || 0}`) return;
        setLoadedMap((previous) => {
          if (loaded) return previous[frameKey] ? previous : { ...previous, [frameKey]: true };
          if (!previous[frameKey]) return previous;
          const next = { ...previous };
          delete next[frameKey];
          return next;
        });
        if (loaded) {
           clearFailedLoad(deviceId);
           setFrameRecoveryPromptByDevice((previous) => {
             if (!previous[deviceId]) return previous;
             const next = { ...previous };
             delete next[deviceId];
             return next;
           });
           // 旧版远端可能在插件握手前已完成 document load，显式通知 14a coordinator。
           if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
             window.dispatchEvent(new CustomEvent('dsh-au:remote-frame-loaded', { detail: { deviceId, frameKey } }));
           }
         }
      }, [clearFailedLoad, reloadSeq]);
      const onFrameFailure = useCallback((deviceId, routeId, reason, frameKey) => {
        advanceFailedRouteRef.current?.(deviceId, routeId, reason, frameKey);
         // Failure/timeout releases the single hidden inflight slot for the next queued device.
         setPreloadPlanRevision((revision) => revision + 1);
      }, []);
      const onFrameStageChange = useCallback((frameKey, stage) => {
        if (!frameKey) return;
        setFrameStagesByKey((previous) => {
          if (stage === 'unmounted') {
            if (!(frameKey in previous)) return previous;
            const next = { ...previous };
            delete next[frameKey];
            return next;
          }
          return previous[frameKey] === stage ? previous : { ...previous, [frameKey]: stage };
        });
      }, []);
      const refreshDeviceFrame = useCallback((device, reason = 'manual-refresh', route = device.selectedRoute) => {
        // 手机保留既有认证接力的刷新路线；桌面显式刷新才采用最新优选。
        if (reason === 'manual-refresh' && directFrameRoutes[device.id]) {
          route = device.routes.find((item) => item.id === directFrameRoutes[device.id]) || route;
        }
        if (!route?.id) return;
        const targetUrl = getRouteTargetUrl(route, device.useDirectNavigation);
        if (!targetUrl) return;
        const frameKey = `${device.id}_${reloadSeq[device.id] || 0}`;
        const prevHealthTimer = healthProbeTimersRef.current.get(device.id);
        if (prevHealthTimer) {
          window.clearTimeout(prevHealthTimer);
          healthProbeTimersRef.current.delete(device.id);
        }
        if (reason === 'manual-refresh') {
          crashReloadWindowRef.current.delete(device.id);
        }
        setFrameRecoveryPromptByDevice((previous) => {
          if (!previous[device.id]) return previous;
          const next = { ...previous };
          delete next[device.id];
          return next;
        });
        loadAttemptsRef.current.set(device.id, new Set([route.id]));
        const fromRouteId = openedRouteIdsRef.current.get(device.id) || '';
        openedRouteIdsRef.current.set(device.id, route.id);
        openedReasonsRef.current.set(device.id, reason);
        clearFailedLoad(device.id);
        onFrameLoaded(frameKey, false, device.id);
        setOpenedRouteUrls((old) => ({ ...old, [device.id]: targetUrl }));
        if (directFrameRoutes[device.id]) setDirectFrameRoutes((old) => ({ ...old, [device.id]: route.id }));
        setReloadSeq((old) => ({ ...old, [device.id]: (old[device.id] || 0) + 1 }));
        reportClientEvent('iframe-reload', device.id, { frameId: `${CLIENT_INSTANCE_ID}:${frameKey}`, routeId: route.id, fromRouteId, reason });
      }, [clearFailedLoad, directFrameRoutes, onFrameLoaded, reloadSeq]);

      const activeDevRef = useRef(activeDev);
      activeDevRef.current = activeDev;
      const refreshDeviceFrameRef = useRef(refreshDeviceFrame);
      refreshDeviceFrameRef.current = refreshDeviceFrame;

      // 收到受控远端主对话区崩溃上报后：30 秒内最多自动静默重载 2 次并切回原对话，超限改显右下角常驻可操作 Toast。
      const handleControlledSlotCrash = useCallback((deviceId, slot = '', sessionId = '') => {
        if (!deviceId) return false;
        const prevTimer = healthProbeTimersRef.current.get(deviceId);
        if (prevTimer) {
          window.clearTimeout(prevTimer);
          healthProbeTimersRef.current.delete(deviceId);
        }
        const dev = (devicesRef.current || []).find((item) => item.id === deviceId);
        if (!dev) return false;
        const nowMs = Date.now();
        const recent = (crashReloadWindowRef.current.get(deviceId) || []).filter((ts) => nowMs - ts < 30000);
        const attempt = recent.length + 1;
        if (recent.length >= 2) {
          crashReloadWindowRef.current.set(deviceId, recent);
          reportClientEvent('iframe-slot-crashed', deviceId, {
            stage: slot || 'unknown',
            reason: 'reload-limit-reached',
            result: 'prompt-manual-reload',
            attempt,
          });
          setFrameRecoveryPromptByDevice((previous) => ({
            ...previous,
            [deviceId]: { reason: 'crash-limit', label: '远端对话区异常 · 点击重载画面' },
          }));
          return false;
        }
        recent.push(nowMs);
        crashReloadWindowRef.current.set(deviceId, recent);
        reportClientEvent('iframe-slot-crashed', deviceId, {
          stage: slot || 'unknown',
          reason: 'auto-reload',
          result: 'reloading',
          attempt,
        });
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('dsh-au:restore-remote-session-after-reload', {
            detail: { deviceId, sessionId: typeof sessionId === 'string' ? sessionId : '' },
          }));
        }
        refreshDeviceFrameRef.current?.(dev, 'slot-crash-recovery');
        return true;
      }, []);
      handleControlledSlotCrashRef.current = handleControlledSlotCrash;

      // 已加载远端经历 502/断连后恢复在线时发健康探针：已升级端秒报健康或自愈重载，未升级老远端 3 秒无回执则弹右下角常驻可操作 Toast 不误清草稿。
      const scheduleLoadedFrameHealthCheck = useCallback((deviceId, routeId = '', frameKey = '') => {
        if (!deviceId || !hosts?.stageHost) return;
        const frameName = `${CONTROLLED_FRAME_NAME_PREFIX}${deviceId}`;
        const frame = [...hosts.stageHost.querySelectorAll('iframe')].find((item) => item.name === frameName);
        if (!frame?.contentWindow) return;
        const prevTimer = healthProbeTimersRef.current.get(deviceId);
        if (prevTimer) window.clearTimeout(prevTimer);
        const probeId = `health-${++healthProbeSeqRef.current}`;
        const frameId = frameKey ? `${CLIENT_INSTANCE_ID}:${frameKey}` : '';
        pendingHealthProbesRef.current.set(probeId, { deviceId, frameKey });
        try {
          frame.contentWindow.postMessage({
            source: 'dsh-au',
            type: 'dsh-au:frame-health-probe',
            probeId,
            frameId,
          }, '*');
        } catch {
          pendingHealthProbesRef.current.delete(probeId);
          return;
        }
        const timer = window.setTimeout(() => {
          healthProbeTimersRef.current.delete(deviceId);
          if (!pendingHealthProbesRef.current.has(probeId)) return;
          pendingHealthProbesRef.current.delete(probeId);
          reportClientEvent('iframe-slot-crashed', deviceId, {
            routeId,
            frameId,
            stage: 'health-probe-timeout',
            reason: 'unconfirmed-reconnect',
            result: 'prompt-manual-reload',
          });
          setFrameRecoveryPromptByDevice((previous) => ({
            ...previous,
            [deviceId]: { reason: 'unconfirmed-reconnect', label: '远端刚重连 · 点击刷新画面' },
          }));
        }, 3000);
        healthProbeTimersRef.current.set(deviceId, timer);
      }, [hosts]);
      scheduleLoadedFrameHealthCheckRef.current = scheduleLoadedFrameHealthCheck;

      const triggerDshReload = useCallback(() => {
        if (typeof window !== 'undefined') {
          if (window.desktopNext?.command) {
            window.desktopNext.command({ type: 'reload' }).catch(() => {
              window.location.reload();
            });
          } else {
            window.location.reload();
          }
        }
      }, []);

      const triggerDshRestart = useCallback(() => {
        if (typeof window !== 'undefined') {
          if (window.desktopNext?.command) {
            window.desktopNext.command({ type: 'restart-app' }).catch(() => {
              callApi('restartDsh').catch(() => {});
            });
          } else {
            callApi('restartDsh').catch(() => {});
          }
        }
      }, []);

      // reason 标明是谁让画面回到本机（顶栏点击、快捷键、设备移除、外部事件等），用于排查“自动切回本机”。
      const selectLocal = useCallback(({ preserveTopbar = false, preservePanel = false, reason = 'show-local', trigger = '', sessionId = '', knownRemote, recordCount } = {}) => {
        reportClientEvent('select-local', 'local', {
          fromRouteId: openedRouteIdsRef.current.get(activeId) || '',
          reason,
          trigger,
          sessionId,
          knownRemote,
          recordCount,
          fromDeviceId: activeId || (activeExtStage ? `ext:${activeExtStage.extId}` : ''),
        });
        clearStageTransition();
        if (reason !== 'ext-native-session') {
          extNativeOpenSeqRef.current += 1;
          clearExtNativeLoading();
        }
        setActiveId(null);
        setActiveExtStage(null);
        if (reason !== 'ext-native-session') setActiveNativeSession(null);
        if (!preserveTopbar) setTopbarCollapsed(false);
        // 返回本机对话时恢复本机导航；仅在收起状态调用，避免误反向折叠。
        expandSidebar();
        if (!preservePanel) selectPanel(null);
      }, [activeExtStage, activeId, clearExtNativeLoading, clearStageTransition, expandSidebar, selectPanel]);
      const selectExtStage = useCallback((extId, itemId = '') => {
        if (!extId) return;
        extNativeOpenSeqRef.current += 1;
        clearStageTransition();
        clearExtNativeLoading();
        setActiveId(null);
        setActiveNativeSession(null);
        setActiveExtStage({ extId: String(extId), itemId: String(itemId || '') });
        if (compactMobile) collapseSidebar();
        selectPanel(null);
      }, [clearExtNativeLoading, clearStageTransition, collapseSidebar, compactMobile, selectPanel]);
      const activeNativeSessionRef = useRef(activeNativeSession);
      activeNativeSessionRef.current = activeNativeSession;
      const activeExtStageRef = useRef(activeExtStage);
      activeExtStageRef.current = activeExtStage;
      const lastExtFocusSyncAtRef = useRef(0);
      const compactMobileRef = useRef(compactMobile);
      compactMobileRef.current = compactMobile;
      const selectLocalRef = useRef(selectLocal);
      selectLocalRef.current = selectLocal;
      const collapseSidebarRef = useRef(collapseSidebar);
      collapseSidebarRef.current = collapseSidebar;
      useEffect(() => hostOpenSessionController.attachShell({
        selectLocal: (opts) => selectLocalRef.current?.(opts),
        openLocalSession: (sid) => {
          const fn = initialFocusCallbacksRef.current.openLocalSession;
          if (typeof fn !== 'function') return false;
          return fn(sid) !== false;
        },
        collapseSidebar: () => collapseSidebarRef.current?.(),
        suppressInitialFocus: (devId = 'local') => initialFocusControllerRef.current?.suppress?.(devId),
        hasActiveOverlay: () => Boolean(activeIdRef.current || activeExtStageRef.current),
        isMobile: () => compactMobileRef.current,
      }), []);
      useEffect(() => {
        if (openLocalSession) hostOpenSessionController.flushPending();
      }, [openLocalSession]);

      const openExtNativeSession = useCallback(async (extId, itemId = '', meta = {}) => {
        if (!extId || !itemId) return { ok: false };
        const cleanExtId = String(extId);
        const cleanItemId = String(itemId);
        const isSilent = Boolean(meta?.silent);
        const apiMeta = meta && typeof meta === 'object' ? { ...meta } : {};
        delete apiMeta.silent;
        const displayTitle = String(apiMeta.title || '').trim();
        const openBridged = initialFocusCallbacksRef.current.openBridgedLocalSession;
        const openLocal = typeof openBridged === 'function'
          ? openBridged
          : initialFocusCallbacksRef.current.openLocalSession;
        if (typeof openLocal !== 'function') {
          if (isSilent) return { ok: false };
          const msg = 'openLocalSession 未就绪';
          console.warn('[dsh-au] openExtNativeSession skipped:', cleanExtId, cleanItemId, msg);
          reportClientEvent('ext-native-open-failed', cleanExtId, { itemId: cleanItemId, error: msg });
          selectExtStage(cleanExtId, cleanItemId);
          return { ok: false, fallback: 'stage', error: msg };
        }

        // 前台主动点击：立刻切侧栏高亮、切离远端/扩展舞台并按需展示「载入历史…」过渡态；
        // 递增请求序号防止快速连点时慢请求回写覆盖新选择。
        const reqSeq = isSilent ? extNativeOpenSeqRef.current : ++extNativeOpenSeqRef.current;
        const prevSame = activeNativeSessionRef.current
          && activeNativeSessionRef.current.extId === cleanExtId
          && activeNativeSessionRef.current.itemId === cleanItemId
          ? activeNativeSessionRef.current
          : null;
        const effectiveTitle = displayTitle || prevSame?.title || '';
        const effectiveCwd = String(apiMeta.cwd || prevSame?.cwd || '').trim();
        if (!isSilent) {
          const wasOnOverlayStage = Boolean(activeIdRef.current || activeExtStageRef.current);
          clearStageTransition();
          clearExtNativeLoading();
          setActiveId(null);
          setActiveExtStage(null);
          setActiveNativeSession({
            extId: cleanExtId,
            itemId: cleanItemId,
            dshSessionId: prevSame?.dshSessionId || '',
            title: effectiveTitle,
            cwd: effectiveCwd,
            loading: true,
          });
          if (compactMobile) collapseSidebar();
          selectPanel(null);
          const loadingPayload = {
            extId: cleanExtId,
            itemId: cleanItemId,
            title: effectiveTitle,
            reqSeq,
          };
          if (wasOnOverlayStage) {
            // 从远端舞台或扩展管理台切过来时立刻盖上过渡页，避免露底闪现旧本机对话
            setExtNativeLoading(loadingPayload);
          } else {
            // 本机对话间切换延迟 60ms 展示过渡页：命中本地缓存（<20ms）零闪烁秒开，未命中则立刻呈现「载入历史…」
            const schedule = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
              ? window.setTimeout.bind(window)
              : setTimeout;
            extNativeLoadingTimerRef.current = schedule(() => {
              extNativeLoadingTimerRef.current = null;
              if (extNativeOpenSeqRef.current === reqSeq) {
                setExtNativeLoading(loadingPayload);
              }
            }, 60);
          }
        } else if (hasActiveNativeComposerDraft()) {
          // 后台静默同步遇到未发送草稿时直接让出，避免重建快照清空输入与已选模型
          return { ok: true, skipped: 'composer-draft' };
        }

        let currentModelSelection = apiMeta.modelSelection && typeof apiMeta.modelSelection === 'object'
          ? apiMeta.modelSelection
          : null;
        if (isSilent && !currentModelSelection && typeof initialFocusCallbacksRef.current.readLocalSessionModel === 'function') {
          try {
            currentModelSelection = await initialFocusCallbacksRef.current.readLocalSessionModel();
          } catch {}
          if (reqSeq !== extNativeOpenSeqRef.current || hasActiveNativeComposerDraft()) {
            return { ok: false, stale: true };
          }
        }

        const preferCache = !isSilent && apiMeta.preferCache !== false && !Array.isArray(apiMeta.entries);
        try {
          const res = await callApi('openExtNativeSession', {
            extId: cleanExtId,
            itemId: cleanItemId,
            ...apiMeta,
            ...(effectiveTitle ? { title: effectiveTitle } : {}),
            ...(effectiveCwd ? { cwd: effectiveCwd } : {}),
            ...(currentModelSelection ? { modelSelection: currentModelSelection } : {}),
            preferCache,
          });
          if (reqSeq !== extNativeOpenSeqRef.current) {
            return { ok: false, stale: true };
          }
          if (res?.ok && res.dshSessionId) {
            if (isSilent) {
              if (activeIdRef.current || activeExtStageRef.current) return res;
              const cur = activeNativeSessionRef.current;
              const stillSameItem = cur && cur.extId === cleanExtId && cur.itemId === cleanItemId;
              if (!stillSameItem) return res;
              const unchanged = (res.mode === 'up-to-date' || res.mode === 'streaming')
                && String(res.dshSessionId) === String(cur.dshSessionId || '');
              if (unchanged || String(res.dshSessionId) === String(cur.dshSessionId || '')) {
                return res;
              }
              // 后台同步期间用户已开始打字或粘贴附件：绝不强行切到新会话冲掉草稿
              if (hasActiveNativeComposerDraft()) {
                return { ...res, deferredByDraft: true };
              }
            }
            const forceRefresh = Boolean(res.rebuilt || res.mode === 'created' || res.mode === 'synced');
            const opened = typeof openBridged === 'function'
              ? await openBridged(res.dshSessionId, { forceRefresh })
              : await openLocal(res.dshSessionId);
            if (reqSeq !== extNativeOpenSeqRef.current) {
              return { ok: false, stale: true };
            }
            if (opened === false) {
              throw new Error(`uiWorkspace.openSession 返回 false (session=${res.dshSessionId})`);
            }
            if (!isSilent) {
              clearExtNativeLoading();
            }
            setActiveNativeSession({
              extId: cleanExtId,
              itemId: cleanItemId,
              dshSessionId: String(res.dshSessionId),
              title: effectiveTitle || String(res.title || '').trim(),
              cwd: effectiveCwd || String(res.cwd || '').trim(),
            });
            scrollNativeConversationToBottom();
            // 若本次命中本地快照秒开，随后在后台静默拉取远端最新记录，仅在有新消息且无输入草稿时无缝刷到新快照
            if (!isSilent && res.needsBackgroundSync === true) {
              void openExtNativeSession(cleanExtId, cleanItemId, {
                ...apiMeta,
                ...(effectiveTitle ? { title: effectiveTitle } : {}),
                ...(effectiveCwd ? { cwd: effectiveCwd } : {}),
                silent: true,
                preferCache: false,
              });
            }
            return res;
          }
          if (isSilent) return { ok: false };
          clearExtNativeLoading();
          const errMsg = res?.error || 'openExtNativeSession 未返回有效的 dshSessionId';
          console.warn('[dsh-au] openExtNativeSession rejected:', cleanExtId, cleanItemId, errMsg);
          reportClientEvent('ext-native-open-failed', cleanExtId, { itemId: cleanItemId, error: errMsg });
        } catch (err) {
          if (isSilent) return { ok: false };
          if (reqSeq !== extNativeOpenSeqRef.current) return { ok: false, stale: true };
          clearExtNativeLoading();
          const errMsg = String(err?.message || err || '未知异常');
          console.warn('[dsh-au] openExtNativeSession failed:', cleanExtId, cleanItemId, errMsg);
          reportClientEvent('ext-native-open-failed', cleanExtId, { itemId: cleanItemId, error: errMsg });
        }
        if (reqSeq !== extNativeOpenSeqRef.current) return { ok: false, stale: true };
        selectExtStage(cleanExtId, cleanItemId);
        return { ok: false, fallback: 'stage' };
      }, [clearExtNativeLoading, clearStageTransition, collapseSidebar, compactMobile, selectExtStage, selectPanel]);
      // 与 14a 原生工作区侧边栏桥接层互通：接收打开外部会话事件，并同步当前高亮的外部原生会话
      useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        window.__dshAuActiveExtNativeSession = activeNativeSession || null;
        try {
          window.dispatchEvent(new CustomEvent('dsh-au:active-ext-native-session-change', { detail: activeNativeSession || null }));
        } catch {}
        return undefined;
      }, [activeNativeSession]);
      useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onOpenExtNative = (event) => {
          const detail = event?.detail;
          if (!detail?.extId || !detail?.itemId) return;
          void openExtNativeSession(detail.extId, detail.itemId, {
            title: detail.title || '',
            cwd: detail.cwd || '',
          });
        };
        const onClearExtNative = () => {
          extNativeOpenSeqRef.current += 1;
          clearExtNativeLoading();
          setActiveNativeSession(null);
        };
        window.addEventListener('dsh-au:open-ext-native-session', onOpenExtNative);
        window.addEventListener('dsh-au:clear-ext-native-session', onClearExtNative);
        return () => {
          window.removeEventListener('dsh-au:open-ext-native-session', onOpenExtNative);
          window.removeEventListener('dsh-au:clear-ext-native-session', onClearExtNative);
        };
      }, [clearExtNativeLoading, openExtNativeSession]);
      // 切回窗口或页面重新可见时，静默核对当前外部原生会话是否有远端新快照（节流 >= 5 秒）
      useEffect(() => {
        const canDocListen = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
        const canWinListen = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
        if (!canDocListen && !canWinListen) return undefined;
        const EXT_FOCUS_SYNC_THROTTLE_MS = 5000;
        const maybeSilentSync = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          if (activeIdRef.current || activeExtStageRef.current) return;
          const cur = activeNativeSessionRef.current;
          if (!cur?.extId || !cur?.itemId) return;
          const currentLocalSid = initialFocusCallbacksRef.current.readLocalSessionId?.() || '';
          if (currentLocalSid && cur.dshSessionId && currentLocalSid !== cur.dshSessionId) return;
          const now = Date.now();
          if (now - lastExtFocusSyncAtRef.current < EXT_FOCUS_SYNC_THROTTLE_MS) return;
          if (hasActiveNativeComposerDraft()) return;
          lastExtFocusSyncAtRef.current = now;
          void openExtNativeSession(cur.extId, cur.itemId, {
            silent: true,
            ...(cur.title ? { title: cur.title } : {}),
            ...(cur.cwd ? { cwd: cur.cwd } : {}),
          });
        };
        const onVisibility = () => {
          if (typeof document === 'undefined' || document.visibilityState === 'visible') maybeSilentSync();
        };
        if (canDocListen) document.addEventListener('visibilitychange', onVisibility);
        if (canWinListen) window.addEventListener('focus', maybeSilentSync);
        return () => {
          if (canDocListen && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVisibility);
          }
          if (canWinListen && typeof window.removeEventListener === 'function') {
            window.removeEventListener('focus', maybeSilentSync);
          }
        };
      }, [openExtNativeSession]);
      const selectDevice = useCallback((id, { preserveTopbar = false, targetUrl = '', navigateTopLevel = false, sessionId = '', workspaceId = '', sessionTitle = '', reason = 'select-device' } = {}) => {
        const selectedDevice = devices.find((device) => device.id === id);
        if (!selectedDevice?.selectedRoute) return { handledExternally: false };

        const selectedRoute = selectedDevice.selectedRoute;
        if (!selectedRoute.id) return { handledExternally: false };
        const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
        const cleanWorkspaceId = typeof workspaceId === 'string' ? workspaceId.trim() : '';
        const cleanSessionTitle = typeof sessionTitle === 'string' ? sessionTitle.trim() : '';
        const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim() : 'select-device';

        // 非本机访问（accessTransport !== 'local' -> useDirectNavigation）：
        // 1) 优先尝试通用外层宿主桥接接管；
        // 2) 未接管时在普通浏览器做顶层纯净 URL 直跳（附带 #dsh_au_session=），绝不提交 /dsh-au/connect 或挂受控 iframe。
        if (selectedDevice.useDirectNavigation) {
          const cleanTargetUrl = stripUrlCredentials(
            targetUrl
            || selectedDevice.targetUrl
            || getRouteTargetUrl(selectedRoute, true)
            || selectedRoute.originUrl
            || selectedRoute.url
            || ''
          );
          const candidateUrls = buildDeviceCandidateUrls(selectedDevice, cleanTargetUrl);
          if (typeof window !== 'undefined' && typeof window.__dshAuHostBridge?.switchRemoteDevice === 'function') {
            const payload = {
              version: 1,
              deviceId: selectedDevice.id,
              deviceName: selectedDevice.name || selectedDevice.id,
              routeId: selectedRoute.id,
              targetUrl: cleanTargetUrl,
              candidateUrls,
              sessionId: cleanSessionId,
              workspaceId: cleanWorkspaceId,
              sessionTitle: cleanSessionTitle,
              reason: cleanReason,
            };
            let bridgeTakenOver = false;
            try {
              const result = window.__dshAuHostBridge.switchRemoteDevice(JSON.stringify(payload));
              bridgeTakenOver = result === true || result === 'true' || result === 'handled' || result === 'pending';
            } catch {
              bridgeTakenOver = false;
            }
            if (bridgeTakenOver) {
              collapseSidebar();
              clearStageTransition();
              reportClientEvent('select-device', id, { reason: 'host-bridge-handoff' });
              return { handledExternally: true, mode: 'host-bridge' };
            }
          }

          clearStageTransition();
          if (cleanTargetUrl) {
            const finalUrl = appendSessionHashToUrl(cleanTargetUrl, cleanSessionId);
            if (compactMobile) collapseSidebar();
            reportClientEvent('select-device', id, { reason: cleanReason === 'select-device' ? 'direct-navigation' : cleanReason });
            window.location.assign(finalUrl);
            return { handledExternally: true, mode: 'direct-navigation', finalUrl };
          }

          if (compactMobile) collapseSidebar();
          showShellNoticeToast(
            '无法直达远程设备',
            `${selectedDevice.name || id} 未配置可达的 HTTP/HTTPS 地址`,
            'warn',
          );
          reportClientEvent('select-device', id, { reason: 'direct-navigation-unavailable' });
          return { handledExternally: true, mode: 'unavailable' };
        }

        extNativeOpenSeqRef.current += 1;
        clearExtNativeLoading();
        setActiveExtStage(null);
        // 切换已打开页面只显示/隐藏，不用最新优选覆盖实际打开路线或失败尝试。
        // Manual selection wins over the age-based preload plan; keep the visited iframe alive.
         pendingPreloadIdsRef.current = pendingPreloadIdsRef.current.filter((deviceId) => deviceId !== id);
         setPreloadPlanRevision((revision) => revision + 1);
         if (!openedRouteIdsRef.current.has(id)) {
          loadAttemptsRef.current.set(id, new Set([selectedRoute.id]));
          openedRouteIdsRef.current.set(id, selectedRoute.id);
          openedReasonsRef.current.set(id, 'select-device');
          clearFailedLoad(id);
        }

        // 普通浏览器里，顶栏点选时整页去对方 DSH。
        // 桌面壳主窗口换成远程网址后会黑屏，顶栏改走和侧栏一样的嵌页。
        if (!compactMobile && !isElectronShell() && navigateTopLevel) {
          const route = selectedDevice.selectedRoute;
          reportClientEvent('select-device', id);
          if (route?.transport === 'lan' || route?.kind === 'lan') window.location.assign(appendSessionHashToUrl(selectedDevice.targetUrl, cleanSessionId));
          // 本机浏览器走本机代登录通道：凭据只在本机服务端注入，浏览器地址里没有密码。
          else if (selectedDevice.targetUrl) window.location.assign(appendSessionHashToUrl(selectedDevice.targetUrl, cleanSessionId));
          else if (route?.id) navigateToAuthenticatedRemote(route.id);
          return { handledExternally: true, mode: 'local-top-level' };
        }
        // 用户从已展开的手机设备栏点选远端时，保留设备标签以便继续切换或返回。
        setActiveId(id);
        if (!preserveTopbar) setTopbarCollapsed(false);
        setOpenedIds((old) => (old.includes(id) ? old : [...old, id]));
        const firstTargetUrl = targetUrl || selectedDevice.targetUrl;
        if (firstTargetUrl) setOpenedRouteUrls((old) => (old[id] ? old : { ...old, [id]: firstTargetUrl }));
        // 点击时的加载状态与 mount/load 时间线一起判断“尚未预热”还是“重复加载”。
        reportClientEvent('select-device', id, {
          frameId: `${CLIENT_INSTANCE_ID}:${id}_${reloadSeq[id] || 0}`,
          routeId: openedRouteIdsRef.current.get(id) || '', reason: 'show-frame',
          result: loadedMap[`${id}_${reloadSeq[id] || 0}`] ? 'document-loaded' : 'still-loading',
        });
        // 桌面端保持左侧栏展开不变（受控远端 iframe 内部已隐藏侧栏），仅在移动端收起侧栏。
        if (compactMobile) collapseSidebar();
        selectPanel(null);
        return { handledExternally: false, mode: 'iframe' };
      }, [clearExtNativeLoading, clearFailedLoad, clearStageTransition, collapseSidebar, compactMobile, devices, loadedMap, reloadSeq, selectPanel, showShellNoticeToast]);
      // 页面加载计时由 RemoteDshFrame 管理，切换标签不重置，也不以 8 秒误杀慢加载。

      // 预加载只消费 14a/coordinator 提供的有序最近活动计划；不再按设备列表自动打开全部远端页面。
      const pendingFrameLoad = openedIds.some((id) => !directFrameRoutes[id]
        && !loadedMap[`${id}_${reloadSeq[id] || 0}`] && !failedLoadDevices[id]);
      const isEligiblePreloadDevice = useCallback((device) => {
        const route = device?.selectedRoute;
        return accessRoute.transport === 'local'
          && !compactMobile
          && !device?.useDirectNavigation
          && device?.id
          && device.id !== 'local'
          && device.id !== state.self?.deviceId
          && device.status !== 'offline'
          && device.status !== 'needs_auth'
          && isConfirmedPreloadRoute(route)
          && device.targetUrl;
      }, [accessRoute.transport, compactMobile, state.self?.deviceId]);
      const preloadQueueSignature = pendingPreloadIdsRef.current.join('|') + `::${preloadPlanRevision}`;
      const flushPendingPreloads = useCallback(() => {
        // 手动选择、当前页面加载或非桌面入口都不能被后台计划抢占。
        if (!hosts || pendingFrameLoad || accessRoute.transport !== 'local' || compactMobile) return;
        const queue = pendingPreloadIdsRef.current;
        let target = null;
        while (queue.length) {
          const candidateId = queue.shift();
          if (!candidateId || candidateId === 'local' || candidateId === state.self?.deviceId) continue;
          const candidate = devices.find((device) => device.id === candidateId);
          if (!candidate || openedIds.includes(candidate.id) || !isEligiblePreloadDevice(candidate)) continue;
          target = candidate;
          break;
        }
        if (!target) return;
        // 只启动队首一个隐藏 iframe；其余设备等 load/ready/error/timeout 释放 inflight。
        const routeId = target.selectedRoute.id;
        openedRouteIdsRef.current.set(target.id, routeId);
        openedReasonsRef.current.set(target.id, 'preload');
        loadAttemptsRef.current.set(target.id, new Set([routeId]));
        clearFailedLoad(target.id);
        setOpenedRouteUrls((old) => (old[target.id] ? old : { ...old, [target.id]: target.targetUrl }));
        setOpenedIds((old) => (old.includes(target.id) ? old : [...old, target.id]));
      }, [accessRoute.transport, clearFailedLoad, compactMobile, devices, hosts, isEligiblePreloadDevice, openedIds, pendingFrameLoad, state.self?.deviceId]);
      useEffect(() => {
        if (!hosts || pendingFrameLoad || accessRoute.transport !== 'local' || compactMobile) return undefined;
         const candidate = pendingPreloadIdsRef.current
           .map((deviceId) => devices.find((device) => device.id === deviceId))
           .find((device) => device && !openedIds.includes(device.id) && isEligiblePreloadDevice(device));
         if (!candidate) return undefined;
        const timer = window.setTimeout(() => {
          flushPendingPreloads();
        }, 750);
        return () => window.clearTimeout(timer);
      }, [accessRoute.transport, compactMobile, devices, flushPendingPreloads, hosts, isEligiblePreloadDevice, openedIds, pendingFrameLoad, preloadQueueSignature]);

      const selectRelativeDevice = useCallback((direction, options = {}) => {
        const ids = [null, ...devices.map((device) => device.id)];
        const currentIndex = Math.max(0, ids.indexOf(activeId));
        const nextId = ids[(currentIndex + direction + ids.length) % ids.length];
        if (nextId === null) selectLocal({ ...options, reason: 'shortcut-cycle' });
        else {
          const nextDevice = devices.find((device) => device.id === nextId);
          selectDevice(nextId, { ...options, targetUrl: nextDevice?.targetUrl || '', reason: 'shortcut' });
        }
      }, [activeId, devices, selectDevice, selectLocal]);

      // 手机跨外网设备时，先挂好受控 iframe，再把一次性认证 303 提交到该 frame，绝不导航顶层控制页。
      useEffect(() => {
        if (accessRoute.transport !== 'local') return;
        const routeId = activeId ? directFrameRoutes[activeId] : '';
        if (!routeId || !hosts?.stageHost) return;
        const reload = reloadSeq[activeId] || 0;
        const navigationKey = `${activeId}:${routeId}:${reload}`;
        if (directFrameNavigationsRef.current.has(navigationKey)) return;
        const frameName = `${CONTROLLED_FRAME_NAME_PREFIX}${activeId}`;
        const frame = [...hosts.stageHost.querySelectorAll('iframe')].find((item) => item.name === frameName);
        if (!frame) return;
        directFrameNavigationsRef.current.add(navigationKey);
        navigateToAuthenticatedRemote(routeId, frameName);
      }, [accessRoute.transport, activeId, directFrameRoutes, hosts, reloadSeq]);

      // 远程 DSH 管理总开关：关闭时不渲染设备栏、远程舞台与悬浮胶囊（放在全部 state 之后，保持 hook 顺序稳定）。
      // featuresStore 定义在设置页片段；单独加载外壳时按默认开启处理。
      const featuresSnap = typeof useFeatures === 'function' ? useFeatures() : null;
      const remoteManagementEnabled = featuresSnap ? featuresSnap.remoteManagement !== false : true;
      // 本机侧边栏扩展开关：优先读 featuresStore（设置页切换即时生效），首屏未加载完时回退用 state.self.features 防闪烁。
      const sidebarExtFlags = featuresSnap?.loaded
        ? (featuresSnap.sidebarExtensions || {})
        : (state.self?.features?.sidebarExtensions || {});
      const visibleSidebarExtensions = sidebarExtensions.filter((ext) => sidebarExtFlags[ext.id] !== false);
      const visibleWorkspaceExtSig = JSON.stringify(
        buildVisibleWorkspaceExtensionDescriptors(sidebarExtensions, sidebarExtFlags)
          .map((ext) => [ext.id, ext.order, ext.title, ext.iconSvg])
      );

      // 开关变化或 featuresStore 加载完成后，立即把最新工作区扩展可见清单同步给 14a，确保关闭后立刻卸载并停止轮询。
      useEffect(() => {
        syncWorkspaceExtensionDescriptors(sidebarExtensions, sidebarExtFlags);
      }, [visibleWorkspaceExtSig]);

      // 设置页「管理远程设备」按钮请求打开远程设备管理弹窗。
      useEffect(() => {
        const onOpenRemoteManager = () => setRemoteManager(true);
        window.addEventListener(OPEN_REMOTE_MANAGER_EVENT, onOpenRemoteManager);
        return () => window.removeEventListener(OPEN_REMOTE_MANAGER_EVENT, onOpenRemoteManager);
      }, []);

      // 关闭远程 DSH 管理时，若正停留在远程设备上则先回到本机。
      useEffect(() => {
        if (!remoteManagementEnabled && activeId) selectLocal({ reason: 'remote-management-off' });
      }, [remoteManagementEnabled, activeId, selectLocal]);

      // 关闭某个侧边栏扩展时，若当前正停留在它的主舞台或原生虚拟会话，立即清理并切回本机对话。
      useEffect(() => {
        if (activeExtStage && sidebarExtFlags[activeExtStage.extId] === false) {
          selectLocal({ reason: 'sidebar-ext-off' });
        }
        if (activeNativeSession?.extId && sidebarExtFlags[activeNativeSession.extId] === false) {
          setActiveNativeSession(null);
        }
      }, [activeExtStage, activeNativeSession, sidebarExtFlags, selectLocal]);

      // 若已打开的远端后来确认是本机映射，立即回到本机而不是留下空白舞台。
      useEffect(() => {
        if (activeId && !devices.some((device) => device.id === activeId)) selectLocal({ reason: 'device-missing' });
      }, [activeId, devices, selectLocal]);

      // 外层的快捷键覆盖与 Au 主题偏好推送给每个受控 iframe（iframe 读不到外层的 localStorage）；iframe 加载完成时也会推一次。
      useEffect(() => {
        const push = () => {
          const frames = hosts ? hosts.stageHost.querySelectorAll('iframe') : [];
          for (const frame of frames) postShortcutConfig(frame.contentWindow);
        };
        push();
        shortcutStore.listeners.add(push);
        modelShortcutsStore.listeners.add(push);
        auThemeStore.listeners.add(push);
        return () => {
          shortcutStore.listeners.delete(push);
          modelShortcutsStore.listeners.delete(push);
          auThemeStore.listeners.delete(push);
        };
      }, [hosts, devices]);

      // DSH 快捷键服务触发本窗口事件；Alt+[ / Alt+] 与 Ctrl+Tab 都有页面层兜底，iframe 内事件安全转发至顶层壳层。
      useEffect(() => {
        const onDeviceSwitch = (event) => {
          const direction = event.detail?.direction;
          if (direction !== -1 && direction !== 1) return;
          if (window.top !== window) {
            window.top.postMessage({ source: 'dsh-au', type: 'switch-device', direction }, '*');
          } else {
            selectRelativeDevice(direction, { preserveTopbar: event.detail?.preserveTopbar === true });
          }
        };
        const onDeviceSelect = (event) => {
          const requested = event.detail?.deviceId;
          if (typeof requested !== 'string' || !requested) return;
          if (requested === state.self?.deviceId || requested === 'local') {
            // 外部派发方（待办、侧栏拦截等）可在 detail.reason 等字段里说明来源，原样带进日志。
            selectLocal({
              preserveTopbar: true,
              preservePanel: event.detail?.preservePanel === true,
              reason: typeof event.detail?.reason === 'string' && event.detail.reason ? event.detail.reason : 'select-event',
              trigger: typeof event.detail?.trigger === 'string' ? event.detail.trigger : '',
              sessionId: typeof event.detail?.sessionId === 'string' ? event.detail.sessionId : '',
              knownRemote: typeof event.detail?.knownRemote === 'boolean' ? event.detail.knownRemote : undefined,
              recordCount: Number.isSafeInteger(event.detail?.recordCount) ? event.detail.recordCount : undefined,
            });
            return;
          }
          if (event.detail?.skipInitialFocus === true && typeof INITIAL_FOCUS_VISITS_KEY === 'string') {
            const visits = window[INITIAL_FOCUS_VISITS_KEY] instanceof Set
              ? window[INITIAL_FOCUS_VISITS_KEY]
              : (window[INITIAL_FOCUS_VISITS_KEY] = new Set());
            visits.add(requested);
          }
          const target = devices.find((device) => device.id === requested);
          if (target) {
            const result = selectDevice(target.id, {
              preserveTopbar: true,
              targetUrl: target.targetUrl || '',
              sessionId: typeof event.detail?.sessionId === 'string' ? event.detail.sessionId : '',
              workspaceId: typeof event.detail?.workspaceId === 'string' ? event.detail.workspaceId : '',
              sessionTitle: typeof event.detail?.sessionTitle === 'string' ? event.detail.sessionTitle : '',
              reason: typeof event.detail?.reason === 'string' && event.detail.reason ? event.detail.reason : 'select-device',
            });
            if (result?.handledExternally && event.detail && typeof event.detail === 'object') {
              event.detail.handledExternally = true;
              event.detail.handoffMode = result.mode || '';
              if (result.mode === 'host-bridge') event.detail.hostBridgeHandled = true;
            }
          }
        };
        const onStageTransition = (event) => {
          const detail = event?.detail;
          if (!detail || detail.active === false) {
            clearStageTransition();
            return;
          }
          if (stageTransitionTimerRef.current) {
            window.clearTimeout(stageTransitionTimerRef.current);
          }
          const timeoutMs = Number(detail.timeoutMs) > 0 ? Number(detail.timeoutMs) : 3200;
          setStageTransition({
            deviceId: detail.deviceId || '',
            label: detail.label || '正在切换远程会话 ...',
            commandId: detail.commandId || '',
            forceMask: detail.forceMask === true,
          });
          stageTransitionTimerRef.current = window.setTimeout(() => {
            stageTransitionTimerRef.current = null;
            setStageTransition(null);
          }, timeoutMs);
        };
        const onPreloadDevice = (event) => {
          const requestedIds = Array.isArray(event?.detail?.deviceIds)
            ? event.detail.deviceIds
            : (event?.detail?.deviceId ? [event.detail.deviceId] : []);
          const nextIds = [...new Set(requestedIds.filter((id) => typeof id === 'string' && id && id !== 'local'))];
          const prevIds = pendingPreloadIdsRef.current;
          // 预加载队列名单与顺序未变时跳过状态递增，避免缺页重发驱动 Shell 连续重画触发 React #185。
          if (prevIds.length === nextIds.length && prevIds.every((id, idx) => id === nextIds[idx])) {
            return;
          }
          // A coordinator update is authoritative: replace and reorder the desired queue, never append all devices.
          pendingPreloadIdsRef.current = nextIds;
          setPreloadPlanRevision((revision) => revision + 1);
        };
        const onKeyDown = (event) => {
          // 输入法组词阶段（isComposing / keyCode 229）绝不拦截按键
          if (event.isComposing || event.keyCode === 229) return;
          const direction = getDeviceSwitchShortcutDirection(event);
          if (event.defaultPrevented || direction === null) return;
          if (event.target instanceof Element && event.target.closest('.dsh-au-mask')) return;
          event.preventDefault();
          dispatchDeviceSwitch(direction);
        };
        const onMessage = (event) => {
          if (event.data?.source !== 'dsh-au') return;
          const frames = hosts ? hosts.stageHost.querySelectorAll('iframe') : [];
          if (event.data.type === 'dsh-au:remote-command-ack') {
            if (!event.data.stage || event.data.stage === 'done') {
              clearStageTransition();
            }
            return;
          }
          if (event.data.type === 'dsh-au:controlled-workspaces-snapshot') {
            clearStageTransition();
            return;
          }
          if (event.data.type === 'switch-device') {
            if (event.data.direction !== -1 && event.data.direction !== 1) return;
            if (isDeviceSwitchMessageFromStage(event.source, frames)) {
              selectRelativeDevice(event.data.direction, { preserveTopbar: event.data.preserveTopbar === true });
            }
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'todo.toggle') {
            // 焦点在远端 iframe 里时，待办面板仍属于外层页。
            if (isDeviceSwitchMessageFromStage(event.source, frames)) window.dispatchEvent(new CustomEvent(TODO_TOGGLE_EVENT));
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'todo.cycle') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) window.dispatchEvent(new CustomEvent(TODO_CYCLE_EVENT));
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'device.refresh') {
            if (isDeviceSwitchMessageFromStage(event.source, frames) && activeDevRef.current) {
              refreshDeviceFrameRef.current?.(activeDevRef.current, 'manual-refresh');
            }
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'dsh.reload') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) triggerDshReload();
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'dsh.restart') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) triggerDshRestart();
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'settings.open') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) dispatchWorkbenchShortcut('settings');
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'cloudSync.open') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) dispatchWorkbenchShortcut('cloudSync');
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'gitStatus.open') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) dispatchWorkbenchShortcut('gitStatus');
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'extModal.open') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) dispatchWorkbenchShortcut('extModal');
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'menu.open') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) dispatchWorkbenchShortcut('fav');
          } else if (event.data.type === SHORTCUT_ACTION_MESSAGE && event.data.action === 'services.open') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) dispatchWorkbenchShortcut('services');
          } else if (event.data.type === 'dsh-au:controlled-host-action') {
            if (isDeviceSwitchMessageFromStage(event.source, frames)) {
              if (event.data.action === 'toggle-sidebar') {
                toggleSidebarRef.current?.();
              } else if (event.data.action === 'select-panel' && typeof event.data.panelId === 'string') {
                selectLocal({ preserveTopbar: true, preservePanel: true, reason: 'controlled-panel-shortcut' });
                selectPanelRef.current?.(event.data.panelId);
              }
            }
            return;
          } else if (event.data.type === 'dsh-au:controlled-slot-crashed') {
            const matchedFrame = [...frames].find((frame) => frame?.contentWindow === event.source);
            const matchedId = matchedFrame?.name?.startsWith(CONTROLLED_FRAME_NAME_PREFIX)
              ? matchedFrame.name.slice(CONTROLLED_FRAME_NAME_PREFIX.length)
              : '';
            if (matchedId) {
              handleControlledSlotCrashRef.current?.(matchedId, event.data.slot || '', event.data.sessionId || '');
            }
            return;
          } else if (event.data.type === 'dsh-au:frame-health-result') {
            const probeId = typeof event.data.probeId === 'string' ? event.data.probeId : '';
            const pending = probeId ? pendingHealthProbesRef.current.get(probeId) : null;
            if (probeId) pendingHealthProbesRef.current.delete(probeId);
            const matchedFrame = [...frames].find((frame) => frame?.contentWindow === event.source);
            const matchedId = pending?.deviceId || (matchedFrame?.name?.startsWith(CONTROLLED_FRAME_NAME_PREFIX)
              ? matchedFrame.name.slice(CONTROLLED_FRAME_NAME_PREFIX.length)
              : '');
            if (!matchedId) return;
            const timer = healthProbeTimersRef.current.get(matchedId);
            if (timer) {
              window.clearTimeout(timer);
              healthProbeTimersRef.current.delete(matchedId);
            }
            if (event.data.healthy === false) {
              handleControlledSlotCrashRef.current?.(matchedId, event.data.slot || '', event.data.sessionId || '');
            } else {
              setFrameRecoveryPromptByDevice((previous) => {
                if (!previous[matchedId]) return previous;
                const next = { ...previous };
                delete next[matchedId];
                return next;
              });
            }
            return;
          } else if (event.data.type === 'remote-session-confirmed' || event.data.type === 'frame-ready') {
            clearStageTransition();
            const matchedFrame = [...frames].find((frame) => frame?.contentWindow === event.source);
            const matchedId = matchedFrame?.name?.startsWith(CONTROLLED_FRAME_NAME_PREFIX)
              ? matchedFrame.name.slice(CONTROLLED_FRAME_NAME_PREFIX.length)
              : (matchedFrame?.dataset?.deviceId || '');
            if (event.data.type === 'frame-ready' && matchedId) {
              setFrameRecoveryPromptByDevice((previous) => {
                if (!previous[matchedId]) return previous;
                const next = { ...previous };
                delete next[matchedId];
                return next;
              });
            }
            if (event.data.type === 'remote-session-confirmed') {
              const deviceId = matchedFrame?.dataset?.deviceId || activeId || '';
              callApi('probeRemote', deviceId ? { deviceId } : {}).then(applySnap).catch(() => {});
            }
          } else if (event.data.type === GLOBAL_TOAST_MESSAGE_TYPE) {
            const payload = event.data.payload;
            if (payload && typeof payload === 'object') {
              showGlobalToast({
                id: typeof payload.id === 'string' ? payload.id : '',
                title: typeof payload.title === 'string' ? payload.title : '',
                message: typeof payload.message === 'string' ? payload.message : '',
                status: payload.status,
                durationMs: payload.durationMs,
              });
            }
          }
        };
        window.addEventListener(DEVICE_SWITCH_EVENT, onDeviceSwitch);
        window.addEventListener(DEVICE_SELECT_EVENT, onDeviceSelect);
        window.addEventListener('dsh-au:stage-transition', onStageTransition);
        window.addEventListener('dsh-au:preload-device', onPreloadDevice);
        window.addEventListener('keydown', onKeyDown, true);
        if (window.top === window) window.addEventListener('message', onMessage);
        return () => {
          window.removeEventListener(DEVICE_SWITCH_EVENT, onDeviceSwitch);
          window.removeEventListener(DEVICE_SELECT_EVENT, onDeviceSelect);
          window.removeEventListener('dsh-au:stage-transition', onStageTransition);
          window.removeEventListener('dsh-au:preload-device', onPreloadDevice);
          window.removeEventListener('keydown', onKeyDown, true);
          if (window.top === window) window.removeEventListener('message', onMessage);
        };
      }, [clearFailedLoad, clearStageTransition, compactMobile, devices, hosts, selectDevice, selectLocal, selectRelativeDevice, state.self?.deviceId, state.self?.instanceId]);

      // 统一菜单、后台服务及 dsh-au / 云端同步弹窗的快捷键（默认 Alt+1/2/9/0，可在设置页修改）由宿主快捷键服务与捕获阶段监听共同转为同一事件。
      useEffect(() => {
        const clearPendingCloudSyncModal = () => {
          try {
            window.__dshAuPendingOpenCloudSyncModal = false;
            window.__dshAuPendingOpenCloudSyncModalAt = 0;
          } catch {}
        };
        const openCloudSyncSettingsDialog = () => {
          // 设置弹窗未打开时 CloudSyncFeatureGroup 尚未挂载，先写带 2.5s TTL 的待打开标记并派发事件，再打开 dsh-au 设置页签承接弹窗。
          try {
            window.__dshAuPendingOpenCloudSyncModal = true;
            window.__dshAuPendingOpenCloudSyncModalAt = Date.now();
          } catch {}
          window.dispatchEvent(new CustomEvent('dsh-au-open-cloud-sync-modal'));
          openDshAuSettingsDialog();
        };
        const onWorkbenchShortcut = (event) => {
          const tab = event.detail?.tab;
          if (tab === 'fav') setWorkbenchTab((prev) => (prev === 'fav' ? null : 'fav'));
          else if (tab === 'services') setWorkbenchTab((prev) => (prev === 'services' ? null : 'services'));
          else if (tab === 'settings') {
            clearPendingCloudSyncModal();
            openDshAuSettingsDialog();
          }
          else if (tab === 'cloudSync') openCloudSyncSettingsDialog();
          else if (tab === 'gitStatus') {
            if (gitWatchOpenRef.current) {
              setGitWatchOpen(false);
              setGitWatchTarget(null);
            } else {
              const dev = activeDevRef.current;
              setGitWatchTarget(dev ? {
                deviceId: dev.id,
                deviceName: dev.name || dev.id,
                routeId: openedRouteIdsRef.current.get(dev.id) || dev.selectedRoute?.id || '',
              } : null);
              setGitWatchOpen(true);
            }
          } else if (tab === 'extModal') {
            if (activeModalExtIdRef.current) {
              setActiveModalExtId('');
            } else {
              let firstExt = modalExtensionsRef.current[0];
              if (!firstExt && Array.isArray(cachedWorkbenchSnapshot?.privateExtensions)) {
                const cachedModals = cachedWorkbenchSnapshot.privateExtensions.filter(
                  (ext) => Array.isArray(ext?.surfaces) && ext.surfaces.includes('modal')
                );
                if (cachedModals.length > 0) {
                  setModalExtensions(cachedModals);
                  firstExt = cachedModals[0];
                }
              }
              if (firstExt?.id) setActiveModalExtId(firstExt.id);
            }
          }
        };
        const onKey = (event) => {
          // 输入法组词阶段（isComposing / keyCode 229）绝不拦截按键
          if (event.isComposing || event.keyCode === 229) return;
          if (event.defaultPrevented) return;
          const actionId = findShortcutAction(event);
          if (actionId === 'settings.open') {
            event.preventDefault();
            dispatchWorkbenchShortcut('settings');
          } else if (actionId === 'cloudSync.open') {
            event.preventDefault();
            dispatchWorkbenchShortcut('cloudSync');
          } else if (actionId === 'gitStatus.open') {
            event.preventDefault();
            dispatchWorkbenchShortcut('gitStatus');
          } else if (actionId === 'extModal.open') {
            event.preventDefault();
            dispatchWorkbenchShortcut('extModal');
          } else if (actionId === 'menu.open') {
            event.preventDefault();
            dispatchWorkbenchShortcut('fav');
          } else if (actionId === 'services.open') {
            event.preventDefault();
            dispatchWorkbenchShortcut('services');
          } else if (actionId === 'device.refresh') {
            event.preventDefault();
            if (activeDevRef.current) {
              refreshDeviceFrameRef.current?.(activeDevRef.current, 'manual-refresh');
            }
          } else if (actionId === 'dsh.reload') {
            event.preventDefault();
            triggerDshReload();
          } else if (actionId === 'dsh.restart') {
            event.preventDefault();
            triggerDshRestart();
          } else if (event.key === 'Escape') {
            setWorkbenchTab(null);
            setGitWatchOpen(false);
            setGitWatchTarget(null);
            setActiveModalExtId('');
          }
        };
        window.addEventListener(WORKBENCH_SHORTCUT_EVENT, onWorkbenchShortcut);
        window.addEventListener('keydown', onKey, true);
        return () => {
          window.removeEventListener(WORKBENCH_SHORTCUT_EVENT, onWorkbenchShortcut);
          window.removeEventListener('keydown', onKey, true);
        };
      }, []);

      const toggleLanShare = async () => {
        const next = !(state.self?.lanShareEnabled ?? true);
        try {
          applySnap(await callApi('setLanShare', { enabled: next }));
        } catch (error) {
          showGlobalToast({
            title: '切换局域网共享失败',
            message: error?.message || '请稍后重试',
            status: 'error',
          });
        }
      };
      const saveLanPassword = async (payload) => {
        // 旧密码错误等 400 会抛错，转成表单可显示的错误。
        try {
          const snap = await callApi('setLanPassword', payload);
          applySnap(snap);
          return snap;
        } catch (error) {
          return { ok: false, error: error.message };
        }
      };
      const handleSaveDevice = async (payload) => {
        const snap = await callApi('saveDevice', payload);
        applySnap(snap);
        return snap;
      };
      const handleSaveRoute = async (payload) => {
        const snap = await callApi('saveRoute', payload);
        applySnap(snap);
        if (snap?.ok && payload.id === openedRouteIdsRef.current.get(payload.deviceId)) {
          // 只编辑正在打开的路线才刷新；改备用路线不打断保活会话。
          const updated = buildManualDeviceViews(snap.self, snap.devices, snap.remotes, accessRoute.transport)
            .find((device) => device.id === payload.deviceId);
          const route = updated?.routes.find((item) => item.id === payload.id);
          if (updated && route) refreshDeviceFrame(updated, 'route-edited', route);
        }
        return snap;
      };
      const handleDeleteRoute = async (payload) => {
        const snap = await callApi('deleteRoute', payload);
        applySnap(snap);
        return snap;
      };
      const handleSetLocalDevice = async (deviceId) => {
        applySnap(await callApi('setLocalDevice', { deviceId }));
      };
      const handleDiscover = async () => {
        setScanning(true);
        try { applySnap(await callApi('discoverNow')); } finally { setScanning(false); }
      };
      const startCapsuleDrag = useCallback((event) => {
        if (event.button !== 0 || !stageRect) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.dragging = 'true';
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          position: clampFloatingCapsulePosition(floatingCapsulePosition, stageRect),
          moved: false,
        };
      }, [floatingCapsulePosition, stageRect]);
      const moveCapsuleDrag = useCallback((event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId || !stageRect) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          drag.moved = true;
          event.preventDefault();
        }
        setFloatingCapsulePosition(clampFloatingCapsulePosition({ top: drag.position.top + dy, right: drag.position.right - dx }, stageRect));
      }, [stageRect]);
      const endCapsuleDrag = useCallback((event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        dragRef.current = null;
        suppressCapsuleClickRef.current = drag.moved;
        event.currentTarget.removeAttribute('data-dragging');
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }, []);
      const floatingCapsuleStyle = stageRect
        ? {
            top: stageRect.top + clampFloatingCapsulePosition(floatingCapsulePosition, stageRect).top,
            right: Math.max(8, window.innerWidth - (stageRect.left + stageRect.width) + clampFloatingCapsulePosition(floatingCapsulePosition, stageRect).right),
          }
        // host 尚未挂载时仍固定到 body 可视区，手机端至少保留可展开的返回入口。
        : { top: 16, right: 16, zIndex: 9999 };

      const topbar = h(
        'header',
        {
          className: `dsh-au-topbar${compactMobile ? ' compact-mobile' : ''}${compactMobile && mobileToolsOpen ? ' mobile-tools-open' : ''}`,
          'aria-label': 'Au 多机设备栏',
          onKeyDown: (event) => {
            if (event.key !== 'Escape' || !mobileToolsOpen) return;
            event.preventDefault();
            setMobileToolsOpen(false);
            mobileToolsButtonRef.current?.focus();
          },
        },
        [
              h(
                'div',
                { key: 'tabs', className: 'dsh-au-tabs' },
                h(
                  'button',
                  { type: 'button', className: `dsh-au-tab ${activeId === null && !activeExtStage ? 'active' : ''}`, onClick: () => selectLocal({ reason: 'topbar-click' }), title: accessAlias ? `当前通过远程域名访问：${accessAlias}` : '返回本机对话' },
                  h('span', { className: `dsh-au-dot ${state.self?.statusV2 || state.self?.status || 'idle'}` }),
                  h('span', { className: 'dsh-au-tab-name' }, localLabel),
                  h('span', { className: 'dsh-au-badge' }, localBadge)
                ),
                devices.map((device) => {
                  const dotStatus = resolveDevicePillStatus(device, { preloading: isDevicePreloading(device.id) });
                  const pillTitle = dotStatus === 'preloading'
                    ? `${device.routeSummary || device.name} · 预加载中`
                    : (device.routeSummary || device.name);
                  return h(
                    'button',
                    { type: 'button', key: device.id, className: `dsh-au-tab ${device.id === activeId ? 'active' : ''}`, title: pillTitle, onClick: () => selectDevice(device.id, { targetUrl: device.targetUrl, navigateTopLevel: true, reason: 'topbar-tab' }) },
                    h('span', { className: `dsh-au-dot ${dotStatus}` }),
                    h('span', { className: 'dsh-au-tab-name' }, device.name),
                    h('span', { className: 'dsh-au-badge' }, device.badge)
                  );
                })
              ),
              // 控制按钮先于展开工具，键盘 Tab 顺序与视觉阅读顺序一致。
              h('div', { key: 'mobile-controls', className: 'dsh-au-mobile-controls' }, [
                h('button', {
                  key: 'theme',
                  type: 'button',
                  ref: themeButtonRef,
                  className: `dsh-au-icon-btn dsh-au-theme-btn${themeMenuOpen ? ' is-open' : ''}`,
                  onClick: (event) => {
                    event.stopPropagation();
                    setThemeMenuOpen((open) => !open);
                  },
                  title: `切换主题（当前：${describeAuThemeChoice(auTheme)}）`,
                  'aria-label': `切换主题（当前：${describeAuThemeChoice(auTheme)}）`,
                  'aria-haspopup': 'menu',
                  'aria-expanded': themeMenuOpen,
                }, h(ThemeIcon), h('span', { className: 'dsh-au-tool-label' }, '主题')),
                h('button', {
                  key: 'mobile-menu', type: 'button', ref: mobileToolsButtonRef, className: 'dsh-au-icon-btn dsh-au-mobile-menu',
                  onClick: () => setMobileToolsOpen((open) => !open),
                  title: mobileToolsOpen ? '收起工具菜单' : '展开工具菜单', 'aria-label': '设备栏工具菜单',
                  'aria-expanded': compactMobile && mobileToolsOpen, 'aria-controls': 'dsh-au-topbar-tools',
                }, h(ToolbarMenuIcon)),
                h('button', { key: 'mobile-collapse', type: 'button', className: 'dsh-au-icon-btn dsh-au-mobile-collapse', onClick: () => {
                  setMobileToolsOpen(false);
                  setTopbarCollapsed(true);
                }, title: '收起设备栏', 'aria-label': '收起设备栏' }, h(DeviceBarChevron, { expanded: true })),
              ]),
              h(
                'div',
                {
                  key: 'actions', id: 'dsh-au-topbar-tools', className: 'dsh-au-actions', 'aria-label': '设备栏操作',
                  // 子按钮仍调用原来的处理器；执行操作后仅关闭手机菜单。
                  onClick: (event) => {
                    if (compactMobile && event.target.closest?.('button')) {
                      setMobileToolsOpen(false);
                      mobileToolsButtonRef.current?.focus();
                    }
                  },
                },
                h('div', { key: 'workspace', className: 'dsh-au-action-group', 'aria-label': '全局工具' }, [
                  // 插件管理是高频入口，放最左，直接打开工作台对应标签页。
                  h('button', { key: 'plugins', type: 'button', className: 'dsh-au-icon-btn', onClick: () => setWorkbenchTab('plugins'), title: '插件管理', 'aria-label': '打开插件管理' }, h(PluginIcon), h('span', { className: 'dsh-au-tool-label' }, '插件')),
                  h('button', { key: 'services', type: 'button', className: 'dsh-au-icon-btn', onClick: () => setWorkbenchTab('services'), title: '后台服务', 'aria-label': '管理后台服务' }, h(ServicesIcon), h('span', { className: 'dsh-au-tool-label' }, '服务')),
                  h('button', { key: 'menu', type: 'button', className: 'dsh-au-icon-btn', onClick: () => setWorkbenchTab('fav'), title: '脚本菜单 · Ctrl+Delete', 'aria-label': '打开统一菜单' }, h(CommandMenuIcon), h('span', { className: 'dsh-au-tool-label' }, '脚本菜单')),
                  ...modalExtensions.map((ext, idx) => {
                    const safeSvg = sanitizeExtIconSvg(ext?.iconSvg);
                    const iconNode = safeSvg
                      ? h('span', { key: 'ic', style: { display: 'inline-flex', width: '16px', height: '16px' }, dangerouslySetInnerHTML: { __html: safeSvg } })
                      : h(ExtensionIcon, { key: 'ic' });
                    const shortcutHint = idx === 0
                      ? ` · ${describeShortcutBinding(effectiveShortcutBinding('extModal.open')) || (IS_MACOS ? 'Ctrl+5' : 'Alt+5')}`
                      : '';
                    return h(
                      'button',
                      {
                        key: `modal-ext-${ext.id}`,
                        type: 'button',
                        className: `dsh-au-icon-btn${activeModalExtId === ext.id ? ' primary' : ''}`,
                        onClick: () => setActiveModalExtId((prev) => (prev === ext.id ? '' : ext.id)),
                        title: `${ext.title}${shortcutHint}`,
                        'aria-label': `打开 ${ext.title}`,
                      },
                      iconNode,
                      h('span', { key: 'lb', className: 'dsh-au-tool-label' }, ext.title)
                    );
                  }),
                ]),
                h('span', { key: 'workspace-divider', className: 'dsh-au-action-divider', 'aria-hidden': true }),
                h('div', { key: 'device', className: 'dsh-au-action-group', 'aria-label': '设备管理' }, [
                  activeDev ? h('button', { key: 'refresh', type: 'button', className: 'dsh-au-icon-btn', onClick: () => {
                    // 手动刷新才切换到最新优选通路，后台探测不会打断当前 iframe 会话。
                    refreshDeviceFrame(activeDev, 'manual-refresh');
                  }, title: `刷新 ${activeDev.name} (F5)`, 'aria-label': `刷新当前远程设备 ${activeDev.name}` }, h(RefreshIcon), h('span', { className: 'dsh-au-tool-label' }, '刷新')) : null,
                  h('button', { key: 'remotes', type: 'button', className: 'dsh-au-icon-btn', onClick: () => setRemoteManager(true), title: '查看和编辑远程配置', 'aria-label': '查看和编辑远程配置' }, h(RemoteListIcon), h('span', { className: 'dsh-au-tool-label' }, '远程')),
                  h('button', { key: 'add', type: 'button', className: 'dsh-au-icon-btn primary', onClick: () => setEditingDevice({}), title: '添加手动设备', 'aria-label': '添加手动设备' }, h(AddRemoteIcon), h('span', { className: 'dsh-au-tool-label' }, '新增')),
                ])
              ),
            ]
      );

      // 仅在移动端/窄屏且非本机回环访问时，在悬浮胶囊右上角显示 IPv6/IPv4 角标
      const currentHostname = typeof window !== 'undefined' ? window.location?.hostname || '' : '';
      const ipBadge = resolveFloatingCapsuleIpBadge({
        compactMobile,
        hostname: currentHostname,
        clientIpVersion: state.clientIpVersion,
      });

      const floatingCapsule = h(
        'button',
        {
          type: 'button',
          className: 'dsh-au-floating-capsule dsh-au-status-capsule',
          style: floatingCapsuleStyle,
          title: ipBadge ? `拖动以移动；单击展开设备栏（IPv${ipBadge} 连接）` : '拖动以移动；单击展开设备栏',
          'aria-label': ipBadge
            ? `${statusItems.length} 台设备状态，IPv${ipBadge} 连接，拖动以移动，单击展开设备栏`
            : `${statusItems.length} 台设备状态，拖动以移动，单击展开设备栏`,
          onPointerDown: startCapsuleDrag,
          onPointerMove: moveCapsuleDrag,
          onPointerUp: endCapsuleDrag,
          onPointerCancel: endCapsuleDrag,
          onLostPointerCapture: endCapsuleDrag,
          onClick: () => {
            if (suppressCapsuleClickRef.current) {
              suppressCapsuleClickRef.current = false;
              return;
            }
            setTopbarCollapsed(false);
          },
        },
        h(
          'span',
          { className: 'dsh-au-status-points', 'aria-label': `${statusItems.length} 台设备状态` },
          statusItems.map((item) => h(
            'span',
            { key: item.id, className: 'dsh-au-status-point', title: `${item.name}：${item.status === 'preloading' ? '预加载中' : item.status}${item.status === 'busy' || item.status === 'waiting' ? `（${item.runningCount} 个任务）` : ''}` },
            h('span', { className: `dsh-au-dot ${item.status}` })
          ))
        ),
        ipBadge
          ? h('span', { className: `dsh-au-ip-badge is-v${ipBadge}`, 'aria-hidden': true }, ipBadge)
          : null
      );

      const stage = h(
        'div',
        {
          className: 'dsh-au-stage',
          style: stageRect ? { left: stageRect.left, top: stageRect.top, width: stageRect.width, height: stageRect.height, display: showStage ? 'block' : 'none' } : { display: 'none' },
        },
        activeNeedsCredentials
          ? h(AuthPromptCard, { key: activeDev.id, dev: activeDev, onSave: handleSaveRoute })
          : null,
        activeUnavailable
          ? h(UnavailableCard, { key: activeDev.id, dev: activeDev })
          : null,
        activeLoading
          ? h(
              'div',
              { className: 'dsh-au-loading' },
              h('div', { className: 'dsh-au-spinner au-spinner au-spinner-lg' }),
              h(
                'span',
                null,
                stageTransition && (!stageTransition.deviceId || stageTransition.deviceId === activeDev.id) && stageTransition.label
                  ? stageTransition.label
                  : `正在加载远程 DSH 界面：${activeDev.name}（${formatRouteTransportLabel(activeDev.selectedRoute)}） ...`
              ),
              slowLoadFrameKey === activeFrameKey
                ? h(
                    'span',
                    {
                      key: 'slow-hint',
                      style: {
                        fontSize: 'var(--au-font-size-sm, 12px)',
                        color: 'var(--au-text-secondary, var(--dsw-alias-label-secondary))',
                      },
                    },
                    frameStagesByKey[activeFrameKey] === 'document-loaded'
                      ? '页面已到达，正在初始化界面…'
                      : '弱网连接中，正在握手远端页面…'
                  )
                : null,
              (() => {
                if (slowLoadFrameKey !== activeFrameKey || !activeDev) return null;
                const attempts = loadAttemptsRef.current.get(activeDev.id) || new Set();
                const curRouteId = openedRouteIdsRef.current.get(activeDev.id) || activeDev.selectedRoute?.id || '';
                const hasAlt = (activeDev.routes || []).some((route) =>
                  route.type !== 'local'
                  && route.id !== curRouteId
                  && !attempts.has(route.id)
                  && isRouteReady(route)
                  && getRouteTargetUrl(route, activeDev.useDirectNavigation)
                );
                if (!hasAlt) return null;
                return h(
                  'button',
                  {
                    key: 'switch-alt-route',
                    type: 'button',
                    className: 'dsh-au-btn',
                    style: {
                      pointerEvents: 'auto',
                      marginTop: '4px',
                      background: 'var(--au-surface-card, var(--dsw-alias-bg-layer-1))',
                      color: 'var(--au-text-primary, var(--dsw-alias-label-primary))',
                      border: '1px solid var(--au-border-subtle, var(--dsw-alias-border-l2))',
                    },
                    onClick: () => {
                      advanceFailedRoute(activeDev.id, curRouteId, 'manual-switch-route', activeFrameKey);
                    },
                  },
                  '切换其他路线'
                );
              })()
            )
          : null,
        !activeLoading && !activeNeedsCredentials && !activeUnavailable && stageTransition?.forceMask && (!stageTransition.deviceId || stageTransition.deviceId === activeDev?.id)
          ? h(
              'div',
              { className: 'dsh-au-stage-transition-mask', 'data-dsh-au-stage-transition': 'true' },
              h(
                'div',
                { className: 'dsh-au-stage-transition-pill' },
                h('div', { className: 'dsh-au-spinner au-spinner' }),
                h('span', null, stageTransition.label || `正在切换至 ${activeDev?.name || '远程设备'} ...`)
              )
            )
          : null,
        // 外部扩展原生会话首次打开加载占位页（实底覆盖旧对话，呈现“先切换再载入历史”）
        showExtNativeLoading
          ? h(
              'div',
              {
                key: 'dsh-au-ext-native-loading',
                className: 'dsh-au-ext-native-loading',
                'data-dsh-au-ext-native-loading': 'true',
                role: 'status',
                'aria-live': 'polite',
              },
              h(
                'div',
                { className: 'dsh-au-ext-native-loading-inner' },
                h('div', { className: 'dsh-au-spinner au-spinner au-spinner-lg' }),
                h('span', { className: 'dsh-au-ext-native-loading-text' }, '载入历史…'),
                extNativeLoading?.title
                  ? h('span', { className: 'dsh-au-ext-native-loading-title' }, extNativeLoading.title)
                  : null
              )
            )
          : null,
        // 预留主舞台扩展挂载插槽（保留 AuFleetShell 的 div.dsh-au-stage 作为外层容器）
        h('div', {
          key: 'dsh-au-ext-stage-slot',
          id: 'dsh-au-ext-stage-slot',
          style: { width: '100%', height: '100%', overflow: 'hidden', display: showExtStage ? 'block' : 'none' },
        }),
        devices
          // 已打开的页面只因设备删除或显式刷新移除，短暂 offline/needs_auth 不破坏保活。
          .filter((device) => openedIds.includes(device.id) && (openedRouteUrls[device.id] || directFrameRoutes[device.id]))
          .map((device) => {
            const frameKey = `${device.id}_${reloadSeq[device.id] || 0}`;
            const targetUrl = directFrameRoutes[device.id] ? 'about:blank' : openedRouteUrls[device.id];
            return h(RemoteDshFrame, {
              key: frameKey, frameKey,
              deviceId: device.id,
              routeId: openedRouteIdsRef.current.get(device.id) || '',
              targetUrl,
              active: device.id === activeId,
              compactMobile,
              stageWidth: stageRect?.width || 0,
              mountReason: openedReasonsRef.current.get(device.id) || 'select-device',
              onLoaded: onFrameLoaded,
              onFailure: onFrameFailure,
              onStageChange: onFrameStageChange,
            });
          })
      );

      return h(
        React.Fragment,
        null,
        remoteManagementEnabled && hosts && !topbarCollapsed ? ReactDOM.createPortal(topbar, hosts.topHost) : null,
        (remoteManagementEnabled || activeExtStage !== null || showExtNativeLoading) && hosts ? ReactDOM.createPortal(stage, hosts.stageHost) : null,
        remoteManagementEnabled && topbarCollapsed ? ReactDOM.createPortal(floatingCapsule, hosts?.stageHost || document.body) : null,
        visibleSidebarExtensions.length > 0
          ? h(PrivateSidebarExtensionsHost, {
              extensions: visibleSidebarExtensions,
              activeExtStage,
              activeNativeSession,
              showExtStage,
              stageHost: hosts?.stageHost || null,
              onSelectStage: selectExtStage,
              onOpenNativeSession: openExtNativeSession,
              onClearStage: () => selectLocal({ reason: 'ext-clear-stage' }),
              onStageUpdate: triggerSidebarExtRender,
              runtimesRef: sidebarExtRuntimesRef,
            })
          : null,
        editingDevice ? ReactDOM.createPortal(h(DeviceModal, { initial: editingDevice, onClose: () => setEditingDevice(null), onSave: handleSaveDevice }), document.body) : null,
        editingRemote ? ReactDOM.createPortal(h(RouteModal, { initial: editingRemote, devices: allDevices, onClose: () => setEditingRemote(null), onSave: handleSaveRoute, onDelete: handleDeleteRoute }), document.body) : null,
        remoteManager ? ReactDOM.createPortal(h(RemoteManagerModal, {
          devices: allDevices,
          self: state.self,
          // 同时标记所有设备各自采用的通道，包括未选中的保活设备。
          currentConnections: resolveCurrentConnections(
            allDevices, state.self, window.location.href, openedRouteIdsRef.current, directFrameRoutes
          ),
          lanOn,
          scanning,
          onToggleLan: toggleLanShare,
          onSaveLanPassword: saveLanPassword,
          onDiscover: handleDiscover,
          onClose: () => setRemoteManager(false),
          onEdit: (route) => { setRemoteManager(false); setEditingRemote(route); },
          onEditDevice: (device) => { setRemoteManager(false); setEditingDevice(device); },
          onAddDevice: () => { setRemoteManager(false); setEditingDevice({}); },
          onAddRoute: (device) => { setRemoteManager(false); setEditingRemote({ deviceId: device.id }); },
          onSetLocal: handleSetLocalDevice,
        }), document.body) : null,
        workbenchTab ? ReactDOM.createPortal(h(UnifiedWorkbenchModal, { initialTab: workbenchTab, onClose: () => setWorkbenchTab(null) }), document.body) : null,
        (() => {
          const activeModalExt = activeModalExtId
            ? modalExtensions.find((ext) => ext.id === activeModalExtId) || null
            : null;
          return activeModalExt
            ? ReactDOM.createPortal(
                h(PrivateModalExtensionDialog, {
                  key: `modal-ext-dlg-${activeModalExt.id}`,
                  ext: activeModalExt,
                  onClose: () => setActiveModalExtId(''),
                }),
                document.body
              )
            : null;
        })(),
        gitWatchOpen ? ReactDOM.createPortal(h(GitWatchModal, {
          targetDevice: gitWatchTarget,
          onClose: () => {
            setGitWatchOpen(false);
            setGitWatchTarget(null);
          },
          onOpenSession: (sessionId, meta = {}) => {
            if (!sessionId) return;
            const targetDeviceId = typeof meta?.deviceId === 'string' ? meta.deviceId.trim() : '';
            if (targetDeviceId && targetDeviceId !== 'local' && meta?.isLocal === false) {
              let selectResult = null;
              const targetDev = devicesRef.current?.find((d) => d.id === targetDeviceId);
              if (activeIdRef.current !== targetDeviceId || targetDev?.useDirectNavigation) {
                try {
                  selectResult = selectDevice?.(targetDeviceId, {
                    preserveTopbar: true,
                    sessionId,
                    workspaceId: typeof meta.workspaceId === 'string' ? meta.workspaceId : '',
                    sessionTitle: typeof meta.sessionTitle === 'string' ? meta.sessionTitle : (typeof meta.title === 'string' ? meta.title : ''),
                    reason: 'git-watch',
                  });
                } catch {}
              }
              if (selectResult?.handledExternally) {
                return;
              }
              const card = {
                deviceId: targetDeviceId,
                sessionId,
                workspaceId: typeof meta.workspaceId === 'string' ? meta.workspaceId : '',
                isLocal: false,
              };
              const syncRemote = typeof remoteWorkspacesClient !== 'undefined'
                ? remoteWorkspacesClient?.helpers?.syncExternalRemoteSelection
                : null;
              if (typeof syncRemote === 'function') {
                try { syncRemote(card); } catch {}
                return;
              }
              if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
                const frames = document.querySelectorAll(`iframe[name="${CONTROLLED_FRAME_NAME_PREFIX}${targetDeviceId}"]`);
                for (const frame of frames) {
                  frame?.contentWindow?.postMessage?.({
                    source: 'dsh-au',
                    type: 'dsh-au:open-remote-session',
                    deviceId: targetDeviceId,
                    sessionId,
                    workspaceId: card.workspaceId,
                  }, '*');
                }
              }
              return;
            }
            try { selectLocal?.({ reason: 'git-watch-launch', sessionId }); } catch {}
            try { openLocalSession?.(sessionId); } catch {}
          },
        }), document.body) : null,
        startupCloudSyncNotice
          && startupCloudSyncNotice.id !== dismissedCloudSyncNoticeId
          && startupCloudSyncNotice.status !== 'upgrading'
          ? ReactDOM.createPortal(
              h('div', {
                className: 'dsh-au-modal-mask dsh-au-modal-mask-above',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': startupCloudSyncNotice.title || '云端自动同步提示',
                onClick: (event) => {
                  if (event.target === event.currentTarget && !cloudSyncNoticeBusy) {
                    setDismissedCloudSyncNoticeId(startupCloudSyncNotice.id || '');
                    void callApi('dismissStartupCloudSyncNotice').catch(() => {});
                  }
                },
              },
                h('div', {
                  className: 'dsh-au-cloud-sync-modal dsh-au-startup-sync-modal',
                  onClick: (event) => event.stopPropagation(),
                },
                  h('div', { className: 'dsh-au-cloud-sync-modal-header' },
                    h('h3', null, startupCloudSyncNotice.title || '云端自动同步提示'),
                    h('button', {
                      type: 'button',
                      className: 'dsh-au-cloud-sync-modal-close',
                      'aria-label': '关闭',
                      disabled: cloudSyncNoticeBusy,
                      onClick: () => {
                        setDismissedCloudSyncNoticeId(startupCloudSyncNotice.id || '');
                        void callApi('dismissStartupCloudSyncNotice').catch(() => {});
                      },
                    }, '×')
                  ),
                  h('div', { className: 'dsh-au-startup-sync-body' },
                    h('div', {
                      className: `dsh-au-startup-sync-alert ${startupCloudSyncNotice.status === 'upgraded_restart_required' ? 'is-info' : 'is-warn'}`,
                      role: 'alert',
                    }, startupCloudSyncNotice.message || ''),
                    Array.isArray(startupCloudSyncNotice.plugins) && startupCloudSyncNotice.plugins.length > 0
                      ? h('ul', { className: 'dsh-au-startup-sync-plugins' },
                          startupCloudSyncNotice.plugins.map((p) =>
                            h('li', { key: p.id || p.package }, `${p.name || p.package}：${p.localVersion || '未安装'} → ${p.cloudVersion || '云端版本'}`)
                          )
                        )
                      : null,
                    cloudSyncNoticeFeedback
                      ? h('div', { className: 'dsh-au-startup-sync-alert is-warn' }, cloudSyncNoticeFeedback)
                      : null
                  ),
                  h('div', { className: 'dsh-au-startup-sync-footer' },
                    (startupCloudSyncNotice.status === 'pull_failed' || startupCloudSyncNotice.status === 'upgrade_failed')
                      ? h('button', {
                          type: 'button',
                          className: 'dsh-au-btn dsh-au-btn-primary',
                          disabled: cloudSyncNoticeBusy,
                          onClick: async () => {
                            setCloudSyncNoticeBusy(true);
                            setCloudSyncNoticeFeedback('');
                            try {
                              const res = await callApi('runCloudSyncNow', {});
                              if (res?.ok) {
                                setStartupCloudSyncNotice(null);
                                setDismissedCloudSyncNoticeId('');
                              } else {
                                setCloudSyncNoticeFeedback(res?.error || '重试同步失败');
                              }
                            } catch (err) {
                              setCloudSyncNoticeFeedback(err?.message || '重试同步失败');
                            } finally {
                              setCloudSyncNoticeBusy(false);
                            }
                          },
                        }, cloudSyncNoticeBusy ? '正在同步...' : '立即从云同步')
                      : null,
                    h('button', {
                      type: 'button',
                      className: 'dsh-au-btn',
                      disabled: cloudSyncNoticeBusy,
                      onClick: () => {
                        setDismissedCloudSyncNoticeId(startupCloudSyncNotice.id || '');
                        void callApi('dismissStartupCloudSyncNotice').catch(() => {});
                      },
                    }, '我知道了')
                  )
                )
              ),
              document.body
            )
          : null,
        (() => {
          // 受控远端的弱网/重连自愈提示统一收敛到右下角全局 Toast，常驻直至点击操作、手动关闭、远端恢复或切换设备。
          let persistentStageToast = null;
          if (showStage && activeDev) {
            if (activeLoadedWeakNet && !dismissedWeakNetByDevice[activeDev.id]) {
              persistentStageToast = {
                id: `weak-net:${activeDev.id}`,
                status: 'warn',
                title: '弱网重连中',
                message: `${activeDev.name || activeDev.id} 探活暂时掉线，已保留当前画面`,
                action: {
                  label: '立即重试',
                  title: '远端探活暂时掉线，已保留当前画面，点击立即重连',
                  dataAttrs: { 'data-weak-net-retry': 'true' },
                  onClick: () => {
                    callApi('probeRemote', { deviceId: activeDev.id }).then(applySnap).catch(() => {});
                    refreshDeviceFrame(activeDev, 'manual-refresh');
                  },
                },
                onClose: () => {
                  setDismissedWeakNetByDevice((previous) => ({ ...previous, [activeDev.id]: true }));
                },
              };
            } else if (!activeLoading && !activeNeedsCredentials && !activeUnavailable && !activeLoadedWeakNet && activeRecoveryPrompt) {
              const recoveryReason = activeRecoveryPrompt.reason || 'unconfirmed-reconnect';
              const isCrashLimit = recoveryReason === 'crash-limit';
              persistentStageToast = {
                id: `recovery:${activeDev.id}:${recoveryReason}`,
                status: isCrashLimit ? 'error' : 'warn',
                title: isCrashLimit ? '远端对话区异常' : '远端刚重连',
                message: isCrashLimit
                  ? '自动恢复次数已达上限，请手动重载画面并保留当前会话'
                  : '未收到远端健康回执，如画面异常可刷新恢复并保留当前会话',
                action: {
                  label: isCrashLimit ? '重载画面' : '刷新画面',
                  title: '点击重载该远端页面并保留当前选中会话',
                  dataAttrs: { 'data-recovery-reason': recoveryReason },
                  onClick: () => {
                    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
                      window.dispatchEvent(new CustomEvent('dsh-au:restore-remote-session-after-reload', {
                        detail: { deviceId: activeDev.id, sessionId: '' },
                      }));
                    }
                    refreshDeviceFrame(activeDev, 'manual-refresh');
                  },
                },
                onClose: () => {
                  setFrameRecoveryPromptByDevice((previous) => {
                    if (!previous[activeDev.id]) return previous;
                    const next = { ...previous };
                    delete next[activeDev.id];
                    return next;
                  });
                },
              };
            }
          }
          const activeTempToast = cloudSyncToast || busToast;
          const toastCards = [];
          if (persistentStageToast) {
            toastCards.push(renderGlobalToastCard(persistentStageToast, persistentStageToast.onClose));
          }
          if (activeTempToast) {
            toastCards.push(renderGlobalToastCard(activeTempToast, () => {
              clearCloudSyncToastTimer();
              setCloudSyncToast(null);
              dismissGlobalToast();
            }));
          }
          if (toastCards.length === 0) return null;
          return ReactDOM.createPortal(
            h('div', { className: 'dsh-au-global-toast-stack' }, ...toastCards),
            document.body
          );
        })(),
        themeMenuOpen
          ? ReactDOM.createPortal(
              h('div', {
                ref: themeMenuRef,
                className: 'dsh-au-theme-popover',
                role: 'dialog',
                'aria-label': '选择 Au 设计系统风格与明暗模式',
                style: { top: `${themeMenuPos.top}px`, right: `${themeMenuPos.right}px` },
              },
                h('div', { className: 'dsh-au-theme-popover-head' },
                  h('span', null, '外观与主题'),
                  h('span', null, auTheme.isAuto
                    ? `跟随宿主 · ${auTheme.scheme === 'dark' ? '深色' : '浅色'}`
                    : (auTheme.scheme === 'dark' ? '深色生效' : '浅色生效'))
                ),
                h('div', { className: 'dsh-au-theme-pop-section' },
                  h('div', { className: 'dsh-au-theme-pop-label' },
                    h('span', null, '明暗模式'),
                    h('span', { className: 'dsh-au-theme-pop-meta' }, auTheme.hostDark ? '宿主深色' : '宿主浅色')
                  ),
                  h('div', { className: 'dsh-au-theme-seg', role: 'radiogroup', 'aria-label': '明暗模式' },
                    AU_THEME_SCHEME_MODES.map((mode) => {
                      const active = auTheme.schemeMode === mode.id;
                      return h('button', {
                        key: mode.id,
                        type: 'button',
                        role: 'radio',
                        'aria-checked': active,
                        'data-theme-scheme-mode': mode.id,
                        className: `dsh-au-theme-seg-btn${active ? ' is-active' : ''}`,
                        onClick: () => {
                          setAuThemeSchemeMode(mode.id);
                        },
                      }, mode.label);
                    })
                  )
                ),
                h('div', { className: 'dsh-au-theme-pop-divider', role: 'separator' }),
                h('div', { className: 'dsh-au-theme-pop-section' },
                  h('div', { className: 'dsh-au-theme-pop-label' },
                    h('span', null, '设计风格（2 套）'),
                    h('span', { className: 'dsh-au-theme-pop-meta' }, auTheme.scheme === 'dark' ? '深色色板' : '浅色色板')
                  ),
                  h('div', { className: 'dsh-au-theme-family-list', role: 'radiogroup', 'aria-label': '设计风格' },
                    AU_THEME_FAMILIES.map((fam) => {
                      const active = auTheme.family === fam.id;
                      const swatches = getAuThemeSwatches(fam.id, auTheme.scheme);
                      return h('button', {
                        key: fam.id,
                        type: 'button',
                        role: 'radio',
                        'aria-checked': active,
                        'data-theme-family': fam.id,
                        className: `dsh-au-theme-option${active ? ' is-active' : ''}`,
                        onClick: () => {
                          setAuThemeFamily(fam.id);
                        },
                      },
                        h('span', { className: 'dsh-au-theme-opt-main' },
                          h('span', { className: 'dsh-au-theme-opt-title' }, fam.label),
                          h('span', { className: 'dsh-au-theme-opt-sub' }, fam.desc)
                        ),
                        h('span', { className: 'dsh-au-theme-swatches', 'aria-hidden': 'true' },
                          h('span', { className: 'dsh-au-theme-swatch', style: { background: swatches[0] } }),
                          h('span', { className: 'dsh-au-theme-swatch', style: { background: swatches[2] } }),
                          h('span', { className: 'dsh-au-theme-swatch', style: { background: swatches[3] } })
                        )
                      );
                    })
                  )
                )
              ),
              document.body
            )
          : null
      );
    }
