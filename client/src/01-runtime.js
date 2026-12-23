    'use strict';
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef, useMemo } = React;

    // 在模块加载最早期清理因误触拖拽锁死的 manual 会话顺序（dsh.workspace.view.v5），确保宿主 createWorkspaceViewStore 初始化即采用 updated 按最新时间排序
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
        const rawView = localStorage.getItem('dsh.workspace.view.v5');
        if (rawView && rawView.includes('"manual"')) {
          const parsedView = JSON.parse(rawView);
          if (parsedView && typeof parsedView === 'object') {
            if (parsedView.orderBy === 'manual') {
              parsedView.orderBy = 'updated';
              parsedView.sessionOrderByAccount = {};
            }
            if (parsedView.state && typeof parsedView.state === 'object' && parsedView.state.orderBy === 'manual') {
              parsedView.state.orderBy = 'updated';
              parsedView.state.sessionOrderByAccount = {};
            }
            localStorage.setItem('dsh.workspace.view.v5', JSON.stringify(parsedView));
          }
        }
      }
    } catch {}

    const PANEL_ID = 'dsh-au';
    const STYLE_ID = 'dsh-au-style';
    const TOP_HOST_ID = 'dsh-au-top-host';
    const STAGE_HOST_ID = 'dsh-au-stage-host';
    const TOPBAR_COLLAPSED_STORAGE_KEY = 'dsh-au.topbar-collapsed';
    const FLOATING_CAPSULE_STORAGE_KEY = 'dsh-au.status-capsule-position';
    const AU_THEME_STORAGE_KEY = 'dsh-au.theme';
    const AU_THEME_MESSAGE = 'dsh-au:au-theme';
    const DEFAULT_CAPSULE_POSITION = { top: 16, right: 16 };
    const DEVICE_SWITCH_EVENT = 'dsh-au:switch-device';
    // 对外提供受控设备选择事件；dsh-au-todo 仅传 deviceId，不接触远程 URL 或鉴权信息。
    const DEVICE_SELECT_EVENT = 'dsh-au:select-device';
    const WORKBENCH_SHORTCUT_EVENT = 'dsh-au:open-workbench';
    const CONTROLLED_FRAME_NAME_PREFIX = 'dsh-au-controlled:';
    const CLIENT_APPLY_LOCK = '__dshAuClientApplyActive';
    // 仅用于关联同一浏览器页面的诊断事件，不保存到配置或远端 URL。
    const CLIENT_INSTANCE_ID = globalThis.crypto?.randomUUID?.() || `client-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    // 插件热替换会重建 CLIENT_INSTANCE_ID，但同一页面保留这个 ID；真正导航才换页 ID。
    const DOCUMENT_INSTANCE_ID = window.__dshAuDocumentInstanceId || (window.__dshAuDocumentInstanceId =
      globalThis.crypto?.randomUUID?.() || `page-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const IS_MACOS = typeof navigator !== 'undefined'
      && /Mac/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`);
    // 仅 DSH 自身侧栏折叠时避开 macOS 左上角红绿灯，dsh-au 胶囊状态不参与判断。
    const MACOS_SIDEBAR_COLLAPSED_LEADING_INSET = 180;
    let controlledClientCtx = null;
    let controlledFullAccessByDefault = false;
    let controlledPlainReportCardSynced = false;
    let controlledSessionHandoffSynced = false;

    async function syncControlledHostDefaultPreset(enabled, ctx = controlledClientCtx) {
      const targetPreset = enabled ? 'danger-full-access' : 'workspace-write';
      let remoteSettings = null;
      try {
        remoteSettings = ctx?.get?.('remote')?.settings || ctx?.remote?.settings || null;
      } catch {
        remoteSettings = null;
      }
      if (remoteSettings && typeof remoteSettings.mutate === 'function') {
        try {
          await remoteSettings.mutate('permission', [
            { op: 'set', path: ['defaultPreset'], value: targetPreset },
          ]);
        } catch {}
      }
    }

    async function ensureControlledSessionFullAccess(sessionId, ctx = controlledClientCtx) {
      if (!controlledFullAccessByDefault || !sessionId) return;
      const sessionsSvc = ctx?.get?.('sessions') || ctx?.sessions;
      const tryApply = async () => {
        const live = sessionsSvc?.binding?.(sessionId)?.session;
        if (live && typeof live.command === 'function') {
          try {
            await live.command('/permission danger-full-access');
            return true;
          } catch {}
        }
        return false;
      };
      if (await tryApply()) return;
      for (const delay of [120, 350, 800]) {
        await new Promise((r) => setTimeout(r, delay));
        if (await tryApply()) return;
      }
    }

    /** 仅控制端创建的远程 iframe 带此前缀，避免普通嵌入页误隐藏本机插件。 */
    function isControlledFrame() {
      return typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith(CONTROLLED_FRAME_NAME_PREFIX);
    }

    /** 桌面壳是 Electron。它的主窗口不能整页换成远程网址，否则壳等不到自己的界面。 */
    function isElectronShell() {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      return /Electron/i.test(String(ua || ''));
    }

    /** 所有快捷键入口先汇入当前窗口事件；键盘切换不应改变设备栏的折叠偏好。 */
    function dispatchDeviceSwitch(direction, preserveTopbar = true) {
      window.dispatchEvent(new CustomEvent(DEVICE_SWITCH_EVENT, { detail: { direction, preserveTopbar } }));
    }

    /** 外层页与受控 iframe 采用同一识别规则；绑定来自动作表加浏览器本地覆盖，避免两处快捷键行为漂移。 */
    function getDeviceSwitchShortcutDirection(event) {
      return shortcutDeviceDirection(findShortcutAction(event));
    }

    /** 嵌套预览的 postMessage source 是子窗口，沿 parent 链认回舞台 iframe，不要只比 contentWindow。 */
    function isDeviceSwitchMessageFromStage(source, frames) {
      let win = source;
      const seen = new Set();
      while (win && !seen.has(win)) {
        seen.add(win);
        try {
          if ([...frames].some((frame) => frame.contentWindow === win)) return true;
        } catch {}
        let parent = null;
        try { parent = win.parent; } catch { break; }
        if (!parent || parent === win) break;
        win = parent;
      }
      return false;
    }

    const CONTROLLED_FRAME_STYLE_ID = 'dsh-au-controlled-frame-style';
    const CONTROLLED_FATAL_SLOT_KEYS = new Set([
      'main',
      'conversation.session',
      'conversation.content',
      'conversation.composer.bar',
    ]);

    /**
     * 检测受控远端页面主对话区是否已被宿主 SlotErrorBoundary / FactoryErrorBoundary 退位为空壳。
     * 仅关注会导致右侧主舞台黑屏或完全无法交互的致命插槽，忽略侧栏辅助小挂件。
     */
    function findControlledFatalSlotCrash(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return null;
      for (const attr of ['data-slot-error', 'data-factory-error']) {
        const nodes = doc.querySelectorAll(`[${attr}]`);
        for (const node of nodes) {
          const slot = String(node?.getAttribute?.(attr) || '').trim();
          if (slot && CONTROLLED_FATAL_SLOT_KEYS.has(slot)) {
            return { attr, slot };
          }
        }
      }
      return null;
    }

    /** 安全读取 Cordis 服务（优先 ctx.get 免 inject 强校验，兼容单测桩对象直接挂属性）。 */
    function safeReadCtxService(targetCtx, name) {
      if (!targetCtx) return null;
      try {
        if (typeof targetCtx.get === 'function') {
          const svc = targetCtx.get(name);
          if (svc) return svc;
        }
      } catch {}
      try {
        return targetCtx[name] || null;
      } catch {
        return null;
      }
    }

    /**
     * 双向兼容读取 DSH 会话状态表（HostObservable）：
     * - DSH 0.3+ 由独立插件 @deepseek-ai/dsh-client-ui-session-status 注册为子服务 "uiSession.sessionStatus"；
     * - DSH 0.2.x 直接挂在 ctx.uiSession.sessionStatus 属性上。
     */
    function safeReadSessionStatusStore(targetCtx) {
      const direct = safeReadCtxService(targetCtx, 'uiSession.sessionStatus');
      if (direct) return direct;
      const uiSession = safeReadCtxService(targetCtx, 'uiSession');
      if (!uiSession) return null;
      try {
        return uiSession.sessionStatus || null;
      } catch {
        return null;
      }
    }

    /** 读取测试桩或普通对象上的非服务字段，避免在 Cordis Context Proxy 上裸读未 inject 属性抛错。 */
    function safeReadPlainCtxProp(targetCtx, prop) {
      if (!targetCtx || typeof targetCtx !== 'object') return undefined;
      try {
        return targetCtx[prop];
      } catch {
        return undefined;
      }
    }

    /** 读取原生 mainView 的会话 ID，不读 DOM 侧栏或会话内容。 */
    function readNativeSelectedSessionId(ctx) {
      try {
        const uiWorkspace = safeReadCtxService(ctx, 'uiWorkspace');
        const sessions = safeReadCtxService(ctx, 'sessions') || uiWorkspace?.sessions;
        const rows = Object.values(sessions?.list?.getSnapshot?.()?.byId || {});
        const retained = rows.find((row) => (row?.retainedBy?.mainView || 0) > 0);
        if (retained?.id || retained?.sessionId) return retained.id || retained.sessionId;
        const mainViewSid = uiWorkspace?.mainView?.sessionId || safeReadCtxService(ctx, 'layout')?.mainView?.sessionId;
        if (typeof mainViewSid === 'string' && mainViewSid) return mainViewSid;
        return '';
      } catch { return ''; }
    }

    /** 从工作区路径提取末尾目录名作为默认展示标题。 */
    function extractWorkspaceLeafName(rawPath) {
      if (typeof rawPath !== 'string' || !rawPath.trim()) return '';
      const parts = rawPath.trim().replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
      return parts[parts.length - 1] || '';
    }

    /**
     * 受控远端 iframe 注入专属属性与样式：
     * 隐藏远端内部整个侧栏，仅保留外层单侧栏。
     */
    function ensureControlledFrameStyle(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc?.documentElement) return;
      doc.documentElement.setAttribute?.('data-dsh-au-controlled-frame', 'true');
      let style = doc.getElementById?.(CONTROLLED_FRAME_STYLE_ID);
      if (!style && typeof doc.createElement === 'function') {
        style = doc.createElement('style');
        style.id = CONTROLLED_FRAME_STYLE_ID;
        (doc.head || doc.documentElement).appendChild?.(style);
      }
      if (style) {
        style.textContent = `
          html[data-dsh-au-controlled-frame="true"] [class*="_sidebarCol"],
          html[data-dsh-au-controlled-frame="true"] [class*="sidebarCol"],
          html[data-dsh-au-controlled-frame="true"] aside[data-slot="sidebar"],
          html[data-dsh-au-controlled-frame="true"] [data-shell-leading],
          html[data-dsh-au-controlled-frame="true"] [data-slot="shell.leading"],
          html[data-dsh-au-controlled-frame="true"] [data-sidebar-header-controls],
          html[data-dsh-au-controlled-frame="true"] [class*="_handle"][data-side="sidebar"],
          html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-trigger,
          html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-backdrop {
            display: none !important;
            width: 0 !important;
            min-width: 0 !important;
            max-width: 0 !important;
          }
          html[data-dsh-au-controlled-frame="true"] [class*="_frame"] {
            --dsh-frame-leading-clearance: 0px !important;
            --dsh-windows-sidebar-width: 0px !important;
          }
          html[data-dsh-au-controlled-frame="true"] [class*="_centerCol"],
          html[data-dsh-au-controlled-frame="true"] [class*="centerCol"] {
            grid-column: 1 / 3 !important;
            border-left: none !important;
            border-radius: 0 !important;
          }
        `;
      }
    }

    /** 规范化工作区路径用于跨分隔符/大小写去重。 */
    function normalizeWorkspacePathKey(rawPath) {
      if (typeof rawPath !== 'string') return '';
      return rawPath.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    }

    /** 清洗字符串中的孤立 UTF-16 代理项（被截断的 Emoji 或终端特殊控制输出），防止跨窗口/跨设备同步失败。 */
    function sanitizeTextForSync(raw) {
      if (typeof raw !== 'string' || !raw) return typeof raw === 'string' ? raw : '';
      let out = '';
      for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if (code >= 0xD800 && code <= 0xDBFF) {
          const next = i + 1 < raw.length ? raw.charCodeAt(i + 1) : 0;
          if (next >= 0xDC00 && next <= 0xDFFF) {
            out += raw[i] + raw[i + 1];
            i += 1;
          } else {
            out += '\uFFFD';
          }
        } else if (code >= 0xDC00 && code <= 0xDFFF) {
          out += '\uFFFD';
        } else {
          out += raw[i];
        }
      }
      return out;
    }

    const confirmedControlledSessions = new Map(); // sessionId -> confirmed completion version
    const controlledRecentBusyAt = new Map(); // sessionId -> lastBusyAtMs (legacy peers)
    const controlledSessionStateDetails = new Map(); // latest backend version, never regress on delayed polls
    let controlledBackendStateVersion = 0;
    const controlledNativeTurnFloor = new Map(); // a native busy turn must finish beyond this known version
    let controlledNavigationMetadata = {};

    function readControlledRawStatusMap(ctx) {
      const statusStore = safeReadSessionStatusStore(ctx);
      const getRawSnap = typeof statusStore?.__dshAuOrigGetSnapshot === 'function'
        ? statusStore.__dshAuOrigGetSnapshot
        : (typeof statusStore?.getSnapshot === 'function' ? statusStore.getSnapshot.bind(statusStore) : null);
      return getRawSnap ? getRawSnap() : null;
    }

    function hasControlledStateVersion(state) {
      // -1 is the old-peer sentinel, not a comparable event version.
      return Number.isSafeInteger(state?.stateSeq) && state.stateSeq >= 0
        && Number.isSafeInteger(state?.endSeq) && state.endSeq >= 0 && state.endSeq <= state.stateSeq;
    }

    function readControlledSessionVersion(sid, nativeSt, row = null) {
      let latest = null;
      for (const candidate of [row, nativeSt, controlledSessionStateDetails.get(sid)]) {
        if (!hasControlledStateVersion(candidate)) continue;
        if (!latest || candidate.stateSeq > latest.stateSeq
          || (candidate.stateSeq === latest.stateSeq && Number(candidate.ackedSeq ?? -1) >= Number(latest.ackedSeq ?? -1))) latest = candidate;
      }
      return latest;
    }

    /** Capture the completed turn before opening: a later SDK resolution cannot acknowledge a new turn. */
    function captureControlledSessionCompletion(sid, ctx, expected = {}) {
      const statusMap = readControlledRawStatusMap(ctx);
      const nativeSt = statusMap instanceof Map ? statusMap.get(sid) : statusMap?.[sid];
      const version = readControlledSessionVersion(sid, nativeSt);
      return {
        stateSeq: expected.stateSeq ?? version?.stateSeq,
        endSeq: expected.endSeq ?? version?.endSeq,
        nativeStatus: nativeSt,
        wasActive: nativeSt?.running === true || Boolean(nativeSt?.pendingInteraction),
      };
    }

    /** Confirm only a completed, unchanged turn; neither running nor a newer result may be cleared. */
    function markControlledSessionConfirmed(sessionId, ctx = controlledClientCtx, expected = {}) {
      const cleanSid = typeof sessionId === 'string' ? sessionId.trim() : '';
      if (!cleanSid || expected.wasActive) return false;
      try {
        const statusMap = readControlledRawStatusMap(ctx);
        const prev = statusMap instanceof Map ? statusMap.get(cleanSid) : statusMap?.[cleanSid];
        const version = readControlledSessionVersion(cleanSid, prev);
        if (prev?.running === true || prev?.pendingInteraction) return false;
        const sameNativeEnd = hasControlledStateVersion(prev) && prev.endSeq === expected.endSeq;
        if (Object.prototype.hasOwnProperty.call(expected, 'nativeStatus') && prev !== expected.nativeStatus
          && prev?.completionUnread === true && !sameNativeEnd) return false;
        // stateSeq also includes title/metadata events; only a different end or observed active turn invalidates confirmation.
        if (Number.isSafeInteger(expected.endSeq) && expected.endSeq >= 0
          && (!version || version.endSeq !== expected.endSeq
            || expected.endSeq <= (controlledNativeTurnFloor.get(cleanSid) ?? -1))) return false;
        if (version && /^(busy|running|waiting)$/.test(String(version.status || ''))) return false;
        const next = prev?.completionUnread === true ? { ...prev, completionUnread: false } : prev;
        if (next !== prev) {
          if (statusMap instanceof Map) statusMap.set(cleanSid, next);
          else if (statusMap && typeof statusMap === 'object') statusMap[cleanSid] = next;
        }
        confirmedControlledSessions.set(cleanSid, { stateSeq: version?.stateSeq, endSeq: version?.endSeq });
        if (confirmedControlledSessions.size > 200) confirmedControlledSessions.delete(confirmedControlledSessions.keys().next().value);
        return true;
      } catch { return false; }
    }

    /** New peers reconcile the exact acknowledged endSeq; old peers retain the recent-busy guard. */
    function syncControlledSessionsWithBackendState(sessionStatesV2, ctx = controlledClientCtx, now = Date.now(), sessionStateDetails = null) {
      if (!sessionStatesV2 || typeof sessionStatesV2 !== 'object') return false;
      if (sessionStateDetails && typeof sessionStateDetails === 'object') controlledBackendStateVersion = 1;
      let mutated = false;
      const statusMap = readControlledRawStatusMap(ctx);
      for (const [sid, rawLight] of Object.entries(sessionStatesV2)) {
        if (!sid) continue;
        const nativeSt = statusMap instanceof Map ? statusMap.get(sid) : statusMap?.[sid];
        const detail = sessionStateDetails?.[sid];
        const known = readControlledSessionVersion(sid, nativeSt);
        const versioned = hasControlledStateVersion(detail);
        // A delayed idle poll must not replace a newer running/end version or an ACK at the same version.
        if (versioned && known && (detail.stateSeq < known.stateSeq
          || (detail.stateSeq === known.stateSeq && Number(detail.ackedSeq ?? -1) < Number(known.ackedSeq ?? -1)))) continue;
        if (versioned) {
          const previous = controlledSessionStateDetails.get(sid);
          if (!previous || previous.stateSeq !== detail.stateSeq || previous.endSeq !== detail.endSeq
            || previous.ackedSeq !== detail.ackedSeq || previous.status !== detail.status) {
            controlledSessionStateDetails.set(sid, { ...detail });
            mutated = true;
          }
        }
        const norm = String((versioned ? detail.status : rawLight) || '').trim().toLowerCase();
        if (norm === 'busy' || norm === 'running' || norm === 'waiting' || nativeSt?.running === true || nativeSt?.pendingInteraction) {
          confirmedControlledSessions.delete(sid);
          controlledRecentBusyAt.set(sid, now);
          const floor = versioned ? detail.stateSeq : known?.stateSeq;
          if (Number.isSafeInteger(floor)) controlledNativeTurnFloor.set(sid, Math.max(controlledNativeTurnFloor.get(sid) ?? -1, floor));
          continue;
        }
        if (norm !== 'idle') continue;
        if (versioned) {
          if (!Number.isSafeInteger(detail.ackedSeq) || detail.ackedSeq < detail.endSeq
            || detail.endSeq <= (controlledNativeTurnFloor.get(sid) ?? -1)) continue;
        } else {
          const lastBusy = controlledRecentBusyAt.get(sid) || 0;
          if (lastBusy > 0 && now - lastBusy < 8000) continue;
        }
        if (!confirmedControlledSessions.has(sid) || nativeSt?.completionUnread === true) {
          if (markControlledSessionConfirmed(sid, ctx, versioned ? { endSeq: detail.endSeq, stateSeq: detail.stateSeq } : {})) {
            controlledNativeTurnFloor.delete(sid);
            if (nativeSt?.completionUnread === true) mutated = true;
          }
        }
      }
      return mutated;
    }

    /**
     * 采集受控端实时工作区与会话快照（含 0 会话空工作区与当前选中会话 ID）。
     */
    function extractControlledWorkspacesSnapshot(ctx = controlledClientCtx) {
      const uiWorkspace = safeReadCtxService(ctx, 'uiWorkspace');
      const workspacesSvc = safeReadCtxService(ctx, 'workspaces') || uiWorkspace?.workspaces;
      const sessionsSvc = safeReadCtxService(ctx, 'sessions') || uiWorkspace?.sessions;
      const statusStore = safeReadSessionStatusStore(ctx);
      const statusMap = statusStore?.getSnapshot?.() || null;
      const currentSessionId = readNativeSelectedSessionId(ctx);
      const wsSnap = workspacesSvc?.list?.getSnapshot?.() || {};
      const pinnedSet = new Set(Array.isArray(wsSnap.pinnedSessionIds) ? wsSnap.pinnedSessionIds : []);
      const archivedSet = new Set(Array.isArray(wsSnap.archivedSessionIds) ? wsSnap.archivedSessionIds : []);
      const rawWorkspaces = Array.isArray(wsSnap.items)
        ? wsSnap.items
        : Object.values(wsSnap.byId || {});
      const sessSnap = sessionsSvc?.list?.getSnapshot?.() || {};
      const sessById = (sessSnap.byId && typeof sessSnap.byId === 'object') ? sessSnap.byId : {};
      const projectionsBySession = (sessSnap.projectionsBySession && typeof sessSnap.projectionsBySession === 'object')
        ? sessSnap.projectionsBySession
        : {};
      const rawSessions = Array.isArray(sessSnap.items)
        ? sessSnap.items
        : Object.values(sessById);

      const normalizeTitle = (rawTitle, path = '') => {
        const trimmed = typeof rawTitle === 'string' ? sanitizeTextForSync(rawTitle.trim()) : '';
        if (trimmed === 'default-workspace') return '默认工作区';
        if (trimmed) return trimmed;
        const leaf = sanitizeTextForSync(extractWorkspaceLeafName(path));
        return (!leaf || leaf === 'default-workspace') ? '默认工作区' : leaf;
      };

      const parseEpochMs = (val) => {
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
        if (typeof val === 'string' && val.trim()) {
          const asNum = Number(val);
          if (Number.isFinite(asNum) && asNum > 0) return asNum;
          const parsed = Date.parse(val);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
        }
        return 0;
      };

      const readSessionRecord = (row, fallbackPath = '') => {
        if (!row || typeof row !== 'object') return null;
        const sid = row?.sessionId || row?.id;
        const isCurrentActiveBlank = Boolean(row?.blank && currentSessionId && sid === currentSessionId);
        if (typeof sid !== 'string' || !sid || row?.origin === 'subagent' || (row?.blank && !isCurrentActiveBlank) || archivedSet.has(sid)) return null;
        // 无条件过滤外部扩展转接生成的 DSH 原生会话（0000e870- 前缀），
        // 防止其默认 cwd（~/.dsh/profiles/desktop）在受控端快照中被提取目录名合成为「desktop」幽灵工作区。
        if (/^(?:0000e870-)/i.test(sid)) return null;
        const values = row?.projections?.values || row?.projectionValues || projectionsBySession[sid]?.values || {};
        const pickRealTitle = (val) => {
          if (typeof val !== 'string') return '';
          const trimmed = val.trim();
          const lower = trimmed.toLowerCase();
          if (!trimmed || lower === 'default-workspace' || lower === 'default' || trimmed === '默认工作区') return '';
          return trimmed;
        };
        const rawTitle = pickRealTitle(values.title)
          || pickRealTitle(row?.displayTitle)
          || pickRealTitle(row?.title)
          || (isCurrentActiveBlank ? '新对话' : '未命名对话');
        const title = sanitizeTextForSync(rawTitle);
        const cwd = sanitizeTextForSync(String(row?.cwd || row?.path || values.workingDirectory || fallbackPath || '').trim());
        const nativeSt = statusMap instanceof Map ? statusMap.get(sid) : (statusMap && typeof statusMap === 'object' ? statusMap[sid] : null);
        const pendingKind = String(nativeSt?.pendingInteraction?.kind || row?.pendingInteraction?.kind || '').trim();
        const version = readControlledSessionVersion(sid, nativeSt, row);
        // Reading a retained mainView is not user intent: hidden/preheated frames keep unread completion.
        // A native boolean is authoritative over a stale session-list row from the previous turn.
        const rawCompletionUnread = typeof nativeSt?.completionUnread === 'boolean' ? nativeSt.completionUnread : row?.completionUnread === true;
        const isRunning = typeof nativeSt?.running === 'boolean' ? nativeSt.running : row?.running === true;
        const hasPending = Boolean(pendingKind === 'approval' || pendingKind === 'plan-review' || pendingKind === 'question');
        const promptTs = parseEpochMs(values.sessionListMetadata?.lastPromptAt) || parseEpochMs(row?.lastPromptAt);
        const rawUpdatedTs = parseEpochMs(row?.updatedAt);
        // 闲置历史会话被点击打开时，DSH 底层写入 session/end-seed 会将 row.updatedAt 刷成当前时间；
        // 因此仅在会话处于运行/等待态或缺少 promptTs 时才采纳 row.updatedAt，防止点开旧会话时间变成「刚刚」。
        const updatedAt = (isRunning || hasPending)
          ? Math.max(promptTs, rawUpdatedTs, parseEpochMs(row?.createdAt))
          : (promptTs || rawUpdatedTs || parseEpochMs(row?.createdAt) || (isCurrentActiveBlank ? Date.now() : 0));
        const confirmation = confirmedControlledSessions.get(sid);
        if (isRunning || hasPending || nativeSt?.completionUnread === true
          || (confirmation && version && version.endSeq > (confirmation.endSeq ?? -1))) {
          confirmedControlledSessions.delete(sid);
        }
        if (isRunning || hasPending) {
          controlledRecentBusyAt.set(sid, Date.now());
          if (version) controlledNativeTurnFloor.set(sid, Math.max(controlledNativeTurnFloor.get(sid) ?? -1, version.stateSeq));
        }
        const isConfirmedControlled = confirmedControlledSessions.has(sid);
        const completionUnread = (isConfirmedControlled || isRunning || hasPending) ? false : rawCompletionUnread;
        let status = String(row?.statusV2 || row?.status || values.status || 'idle');
        if (version?.status && (!hasControlledStateVersion(row) || version.stateSeq >= row.stateSeq)) status = String(version.status);
        // Native activity always wins over a stale row error, including mixed-version peers.
        if (hasPending) status = 'waiting';
        else if (isRunning) status = 'running';
        else if (completionUnread && status !== 'error') status = 'done';
        else if (isConfirmedControlled && (status === 'done' || status === 'error')) status = 'idle';
        return {
          sessionId: sid,
          title,
          status,
          updatedAt,
          cwd,
          pinned: pinnedSet.has(sid) || Boolean(row?.pinned),
          pendingInteractionKind: pendingKind || undefined,
          completionUnread: completionUnread || undefined,
          stateSeq: version?.stateSeq,
          endSeq: version?.endSeq,
          ackedSeq: version?.ackedSeq,
          blank: Boolean(row?.blank),
          workspaceId: String(row?.workspaceId || values.workspaceId || '').trim(),
          workspaceTitle: sanitizeTextForSync(String(row?.workspace || values.workspaceTitle || extractWorkspaceLeafName(cwd) || '').trim()),
        };
      };

      const workspaces = [];
      const byId = new Map();
      const byPath = new Map();
      const byTitle = new Map();
      const accountedSessionIds = new Set();

      for (const item of rawWorkspaces) {
        if (!item || typeof item !== 'object') continue;
        const path = typeof item.path === 'string'
          ? item.path.trim()
          : (typeof item.cwd === 'string' ? item.cwd.trim() : '');
        const normPath = normalizeWorkspacePathKey(path);
        const rawTitle = (typeof item.title === 'string' && item.title.trim())
          || (typeof item.name === 'string' && item.name.trim())
          || '';
        const title = normalizeTitle(rawTitle, path);
        const workspaceId = String(item.workspaceId || item.id || path || title || 'default');
        const createdTs = typeof item.createdAt === 'string' ? Date.parse(item.createdAt) : 0;
        let entry = byId.get(workspaceId)
          || (normPath && byPath.get(normPath))
          || (title && byTitle.get(title))
          || null;
        if (!entry) {
          entry = {
            workspaceId,
            title,
            path,
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
            updatedAt: Number(item.updatedAt || (Number.isFinite(createdTs) ? createdTs : 0) || 0),
            sessions: [],
          };
          workspaces.push(entry);
        } else {
          if (!entry.path && path) entry.path = path;
          if (!entry.createdAt && typeof item.createdAt === 'string') entry.createdAt = item.createdAt;
          const nextUpdated = Number(item.updatedAt || (Number.isFinite(createdTs) ? createdTs : 0) || 0);
          if (nextUpdated > entry.updatedAt) entry.updatedAt = nextUpdated;
        }
        byId.set(workspaceId, entry);
        if (normPath) byPath.set(normPath, entry);
        if (title) byTitle.set(title, entry);

        const appendSession = (parsed) => {
          if (!parsed) return;
          accountedSessionIds.add(parsed.sessionId);
          if (!entry.sessions.some((existing) => existing.sessionId === parsed.sessionId)) {
            entry.sessions.push({
              sessionId: parsed.sessionId,
              title: parsed.title,
              status: parsed.status,
              updatedAt: parsed.updatedAt,
              cwd: parsed.cwd || entry.path || path,
              pinned: Boolean(parsed.pinned),
              pendingInteractionKind: parsed.pendingInteractionKind,
              completionUnread: parsed.completionUnread,
              stateSeq: parsed.stateSeq,
              endSeq: parsed.endSeq,
              ackedSeq: parsed.ackedSeq,
              blank: Boolean(parsed.blank),
            });
          }
          if (parsed.updatedAt > entry.updatedAt) entry.updatedAt = parsed.updatedAt;
        };

        if (Array.isArray(item.sessions)) {
          for (const s of item.sessions) {
            appendSession(readSessionRecord(s, entry.path || path));
          }
        }
        if (Array.isArray(item.sessionIds)) {
          for (const sid of item.sessionIds) {
            if (typeof sid !== 'string' || !sid || accountedSessionIds.has(sid)) continue;
            appendSession(readSessionRecord(sessById[sid], entry.path || path));
          }
        }
      }

      for (const row of rawSessions) {
        const parsed = readSessionRecord(row, '');
        if (!parsed || accountedSessionIds.has(parsed.sessionId)) continue;
        const {
          sessionId, title, status, updatedAt, cwd,
          pinned, pendingInteractionKind, completionUnread, stateSeq, endSeq, ackedSeq, blank,
          workspaceId: wsId, workspaceTitle: wsTitle,
        } = parsed;
        const normCwd = normalizeWorkspacePathKey(cwd);
        const normWsTitle = normalizeTitle(wsTitle, cwd);

        let target = (wsId && byId.get(wsId))
          || (normCwd && byPath.get(normCwd))
          || (normWsTitle && byTitle.get(normWsTitle))
          || null;
        if (!target) {
          // 当受控端已存在真实注册的工作区（rawWorkspaces.length > 0）时，未匹配到任何已注册工作区的游离会话直接跳过，
          // 严禁按 cwd 兜底新建工作区；仅当 rawWorkspaces.length === 0 时才允许从 rawSessions 兜底创建工作区。
          if (rawWorkspaces.length > 0) continue;
          const fallbackId = wsId || cwd || normWsTitle || 'default';
          const fallbackTitle = normWsTitle;
          target = {
            workspaceId: fallbackId,
            title: fallbackTitle,
            path: cwd,
            createdAt: '',
            updatedAt,
            sessions: [],
          };
          workspaces.push(target);
          byId.set(fallbackId, target);
          if (normCwd) byPath.set(normCwd, target);
          if (fallbackTitle) byTitle.set(fallbackTitle, target);
        }
        if (!target.sessions.some((s) => s.sessionId === sessionId)) {
          target.sessions.push({
            sessionId,
            title,
            status,
            updatedAt,
            cwd: cwd || target.path || '',
            pinned: Boolean(pinned),
            pendingInteractionKind,
            completionUnread,
            stateSeq,
            endSeq,
            ackedSeq,
            blank: Boolean(blank),
          });
        }
        if (updatedAt > target.updatedAt) target.updatedAt = updatedAt;
      }

      for (const ws of workspaces) {
        ws.sessions.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
      }

      return {
        workspaces,
        currentSessionId,
        pinnedSessionIds: [...pinnedSet],
        archivedSessionIds: [...archivedSet],
      };
    }

    /** 向外层父窗口回传受控端工作区与当前会话快照。 */
    function postControlledWorkspacesSnapshot(ctx = controlledClientCtx) {
      try {
        const { workspaces, currentSessionId, pinnedSessionIds, archivedSessionIds } = extractControlledWorkspacesSnapshot(ctx);
        window.parent?.postMessage({
          source: 'dsh-au',
          type: 'dsh-au:controlled-workspaces-snapshot',
          navigationCommandId: controlledNavigationMetadata.commandId,
          selectionSeq: controlledNavigationMetadata.selectionSeq,
          workspaces,
          currentSessionId,
          pinnedSessionIds,
          archivedSessionIds,
          controlledSidebarHidden: true,
        }, '*');
      } catch {}
    }

    /** 受控 iframe 拿到焦点后，将设备切换按键安全转交给外层壳，并响应跨设备工作区与会话控制消息。 */
    function installControlledFrameShortcutBridge() {
      if (isControlledFrame()) {
        ensureControlledFrameStyle();
      }
      let interacted = false;
      const appliedFocusRequests = new Set();
      const appliedRemoteCommands = new Set(); // Non-navigation entity actions retain their own deduplication.
      const navigationCommands = new Map();
      const navigationTimers = new Set();
      let navigationGeneration = 0;
      let latestSelectionSeq = -1;
      let currentNavigation = null;
      let disposed = false;
      const ackRemoteCommand = (commandId, extra = {}) => {
        if (typeof commandId !== 'string' || !commandId) return;
        try {
          window.parent?.postMessage({
            source: 'dsh-au',
            type: 'dsh-au:remote-command-ack',
            commandId,
            ...extra,
          }, '*');
        } catch {}
      };
      const isCurrentNavigation = (navigation) => !disposed && navigation.generation === navigationGeneration && currentNavigation === navigation;
      const acknowledgeNavigation = (navigation) => {
        if (disposed) return;
        ackRemoteCommand(navigation.commandId, {
          navigationCommandId: navigation.commandId,
          selectionSeq: navigation.selectionSeq,
          stage: navigation.stage,
          result: navigation.result,
          ...(navigation.result === 'applied' ? { sessionId: navigation.sessionId } : {}),
        });
      };
      const finishNavigation = (navigation, result, sessionId) => {
        if (!navigation || navigation.stage === 'done') return;
        navigation.stage = 'done';
        navigation.result = result;
        if (result === 'applied') navigation.sessionId = sessionId;
        acknowledgeNavigation(navigation);
      };
      const assertCurrentNavigation = (navigation) => {
        if (!isCurrentNavigation(navigation)) throw new Error('superseded-navigation');
      };
      const awaitNavigation = async (navigation, action) => {
        assertCurrentNavigation(navigation);
        const value = await action();
        assertCurrentNavigation(navigation);
        return value;
      };
      const beginNavigation = (data) => {
        const commandId = typeof data.commandId === 'string' ? data.commandId : '';
        // Primary and Todo compatibility packets are one intent: a retry cannot invalidate itself.
        if (commandId && navigationCommands.has(commandId)) {
          const prevNav = navigationCommands.get(commandId);
          // 若此前因受控端冷启动未就绪返回 not-ready，允许后续重放重新尝试打开。
          if (prevNav?.result !== 'not-ready') {
            acknowledgeNavigation(prevNav);
            return null;
          }
        }
        const selectionSeq = Number.isSafeInteger(data.selectionSeq) && data.selectionSeq >= 0 ? data.selectionSeq : undefined;
        const navigation = { commandId, selectionSeq, stage: 'received' };
        if (commandId) navigationCommands.set(commandId, navigation);
        if (selectionSeq !== undefined && selectionSeq <= latestSelectionSeq) {
          finishNavigation(navigation, 'superseded');
          return null;
        }
        if (selectionSeq !== undefined) latestSelectionSeq = selectionSeq;
        navigationGeneration += 1;
        finishNavigation(currentNavigation, 'superseded');
        navigation.generation = navigationGeneration;
        currentNavigation = navigation;
        controlledNavigationMetadata = navigation;
        interacted = true; // A manual navigation also makes delayed first-entry focus ineligible.
        acknowledgeNavigation(navigation);
        return navigation;
      };
      const scheduleNavigationSnapshot = (navigation, delay) => {
        const id = window.setTimeout(() => {
          navigationTimers.delete(id);
          if (isCurrentNavigation(navigation)) postControlledWorkspacesSnapshot(controlledClientCtx);
        }, delay);
        navigationTimers.add(id);
      };
      const isRealControlledWorkspaceId = (wsId) => {
        if (typeof wsId !== 'string') return false;
        const trimmed = wsId.trim();
        if (!trimmed || trimmed === 'default' || trimmed === 'default-workspace') return false;
        if (trimmed.startsWith('ws:') || trimmed.startsWith('cwd:')) return false;
        return true;
      };
      const findControlledWorkspaceItem = (workspacesSvc, data = {}) => {
        const wsSnap = workspacesSvc?.list?.getSnapshot?.() || {};
        const items = Array.isArray(wsSnap.items) ? wsSnap.items : Object.values(wsSnap.byId || {});
        const normTargetPath = normalizeWorkspacePathKey(data.path || '');
        const normTargetTitle = (data.title === 'default-workspace' || data.title === '默认工作区')
          ? '默认工作区'
          : String(data.title || '').trim();
        return (Array.isArray(items) ? items : []).find((item) => {
          if (!item) return false;
          if (data.workspaceId && item.workspaceId === data.workspaceId) return true;
          const itemPathKey = normalizeWorkspacePathKey(item.path || item.cwd || '');
          if (normTargetPath && itemPathKey && itemPathKey === normTargetPath) return true;
          if (data.fallbackSessionId && Array.isArray(item.sessionIds) && item.sessionIds.includes(data.fallbackSessionId)) return true;
          const itemTitle = (item.title === 'default-workspace' || item.title === '默认工作区')
            ? '默认工作区'
            : String(item.title || item.name || '').trim();
          if (normTargetTitle && itemTitle === normTargetTitle) return true;
          return false;
        }) || null;
      };
      const resolveOrCreateControlledWorkspace = async (ctx, data = {}, isCurrent = () => true) => {
        const uiWorkspace = safeReadCtxService(ctx, 'uiWorkspace');
        const workspacesSvc = safeReadCtxService(ctx, 'workspaces') || uiWorkspace?.workspaces;
        let matched = findControlledWorkspaceItem(workspacesSvc, data);
        if (matched?.workspaceId) return matched;
        const cleanPath = typeof data.path === 'string' ? data.path.trim() : '';
        if (cleanPath && typeof workspacesSvc?.create === 'function') {
          try {
            const createRes = await workspacesSvc.create({ path: cleanPath });
            if (!isCurrent()) return null;
            const createdWs = createRes?.value?.workspace || createRes?.workspace || (createRes?.workspaceId ? createRes : null);
            if (createdWs?.workspaceId) return createdWs;
            matched = findControlledWorkspaceItem(workspacesSvc, data);
            if (matched?.workspaceId) return matched;
          } catch {}
        }
        return matched;
      };
      // 只保存“已交互”这个布尔值，不记录输入文本、按键或鼠标位置。
      const onInteraction = (event) => { if (event.isTrusted === true) interacted = true; };
      const onKeyDown = (event) => {
        const actionId = findShortcutAction(event);
        const action = SHORTCUT_ACTIONS.find((item) => item.id === actionId);
        // 编辑器或宿主可能先 preventDefault；需要转发的动作仍要穿出 iframe。
        if (!action?.forward) return;
        event.preventDefault();
        const direction = shortcutDeviceDirection(actionId);
        if (direction !== null) {
          window.top.postMessage({ source: 'dsh-au', type: 'switch-device', direction, preserveTopbar: true }, '*');
        } else {
          window.top.postMessage({ source: 'dsh-au', type: SHORTCUT_ACTION_MESSAGE, action: actionId }, '*');
        }
      };
      const onMessage = (event) => {
        const data = event.data;
        const initialFocus = data?.source === 'dsh-au' && data.type === 'initial-session-focus'
          || data?.source === 'dsh-au-todo' && data.type === 'dsh-au-todo:select-session' && data.initialFocus === true;
        if (initialFocus) {
          // 专用首次定位协议不走 Todo 的自动确认；兼容包也不能被第二个监听器重复处理。
          event.stopImmediatePropagation?.();
          if (event.source !== window.parent || typeof data.requestId !== 'string' || !data.requestId
            || data.requestId.length > 128 || typeof data.sessionId !== 'string' || !data.sessionId || data.sessionId.length > 128) return;
          const reply = (result) => window.parent.postMessage({
            source: 'dsh-au', type: 'initial-session-focus-result', requestId: data.requestId, sessionId: data.sessionId, result,
          }, '*');
          if (interacted) { reply('skipped-user-input'); return; }
          if (appliedFocusRequests.has(data.requestId) || readNativeSelectedSessionId(controlledClientCtx) === data.sessionId) {
            reply('already-selected'); return;
          }
          const uiWorkspace = safeReadCtxService(controlledClientCtx, 'uiWorkspace');
          if (typeof uiWorkspace?.openSession !== 'function') { reply('not-ready'); return; }
          try {
            uiWorkspace.openSession(data.sessionId);
            appliedFocusRequests.add(data.requestId);
            reply('applied');
          } catch { reply('open-failed'); }
          return;
        }
        // 外层把自己的快捷键覆盖推送进来；只认来自直接父窗口的消息。
        if (event.source === window.parent && data?.source === 'dsh-au' && data?.type === 'frame-probe') {
          // 只有远端插件确实初始化后才确认 ready；旧版远端不支持时仍兼容 document load。
          window.parent.postMessage({ source: 'dsh-au', type: 'frame-ready', frameId: data.frameId }, '*');
          return;
        }
        // 主窗口在远端断连恢复后下发健康探针：回报当前主对话区是否完好或已崩溃成空壳。
        if (event.source === window.parent && data?.source === 'dsh-au' && data?.type === 'dsh-au:frame-health-probe') {
          const crash = findControlledFatalSlotCrash(typeof document !== 'undefined' ? document : null);
          window.parent.postMessage({
            source: 'dsh-au',
            type: 'dsh-au:frame-health-result',
            probeId: typeof data.probeId === 'string' ? data.probeId : '',
            frameId: typeof data.frameId === 'string' ? data.frameId : '',
            healthy: !crash,
            slot: crash?.slot || '',
            attr: crash?.attr || '',
            sessionId: readNativeSelectedSessionId(controlledClientCtx) || '',
          }, '*');
          return;
        }
        if (event.source === window.parent && data?.source === 'dsh-au' && data?.type === SHORTCUT_CONFIG_MESSAGE) {
          setShortcutOverrides(normalizeShortcutOverrides(data.overrides), { persist: false });
          // 总开关跟随外层；旧版外层不带该字段时按关闭处理。
          setShortcutsEnabled(data.shortcutsEnabled === true, { persist: false });
          if (typeof data.fullAccessByDefault === 'boolean') {
            controlledFullAccessByDefault = data.fullAccessByDefault;
            void syncControlledHostDefaultPreset(controlledFullAccessByDefault);
          }
          if (typeof data.plainReportCard === 'boolean') {
            controlledPlainReportCardSynced = true;
            if (typeof publishFeatures === 'function') {
              const profilePatch = data.plainReportProfile && typeof data.plainReportProfile === 'object'
                ? {
                    plainReportProfile: {
                      doneTitle: String(data.plainReportProfile.doneTitle || '').trim() || '任务完成汇报',
                      readonlyTitle: String(data.plainReportProfile.readonlyTitle || '').trim() || '只读结论',
                    },
                  }
                : {};
              publishFeatures({ plainReportCard: data.plainReportCard, ...profilePatch, loaded: true });
            }
          }
          if (typeof data.sessionHandoff === 'boolean') {
            controlledSessionHandoffSynced = true;
            if (typeof publishFeatures === 'function') {
              publishFeatures({ sessionHandoff: data.sessionHandoff, loaded: true });
            }
          }
          if (typeof data.auThemePreference === 'string') {
            setAuThemePreference(data.auThemePreference, { persist: false });
          }
          return;
        }
        if (event.source === window.parent && data?.source === 'dsh-au' && data?.type === AU_THEME_MESSAGE) {
          if (typeof data.preference === 'string') {
            setAuThemePreference(data.preference, { persist: false });
          }
          return;
        }
        // 外层通知受控端同步确认并清除某条会话的未读完成标记。
        if (data?.source === 'dsh-au' && data?.type === 'dsh-au:confirm-remote-session') {
          if (event.source && event.source !== window.parent && event.source !== window.top) return;
          const sid = typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
          if (sid) {
            markControlledSessionConfirmed(sid, controlledClientCtx, data);
            postControlledWorkspacesSnapshot(controlledClientCtx);
          }
          return;
        }
        if (data?.source === 'dsh-au' && data?.type === 'dsh-au:cancel-remote-navigation') {
          if (event.source && event.source !== window.parent && event.source !== window.top) return;
          const selectionSeq = Number.isSafeInteger(data.selectionSeq) && data.selectionSeq >= 0 ? data.selectionSeq : undefined;
          if (selectionSeq !== undefined && selectionSeq < latestSelectionSeq) return;
          if (selectionSeq !== undefined) latestSelectionSeq = selectionSeq;
          navigationGeneration += 1;
          finishNavigation(currentNavigation, 'cancelled');
          currentNavigation = null;
          controlledNavigationMetadata = { selectionSeq };
          return;
        }
        const todoNavigation = data?.source === 'dsh-au-todo' && data?.type === 'dsh-au-todo:select-session';
        const sessionNavigation = data?.source === 'dsh-au' && data?.type === 'dsh-au:open-remote-session' || todoNavigation;
        const workspaceNavigation = data?.source === 'dsh-au' && data?.type === 'dsh-au:open-remote-workspace';
        if (sessionNavigation || workspaceNavigation) {
          // The legacy Todo listener also opens/confirms; one controller must own the compatibility packet.
          if (todoNavigation) event.stopImmediatePropagation?.();
          if (event.source && event.source !== window.parent && event.source !== window.top) return;
          const navigation = beginNavigation(data);
          if (!navigation) return;
          const resolveNavigationServices = () => {
            const c = controlledClientCtx;
            const uw = safeReadCtxService(c, 'uiWorkspace');
            const ss = safeReadCtxService(c, 'sessions') || uw?.sessions;
            return { ctx: c, uiWorkspace: uw, sessionsSvc: ss };
          };
          let { ctx, uiWorkspace, sessionsSvc } = resolveNavigationServices();
          const sid = typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
          const completion = sid ? captureControlledSessionCompletion(sid, ctx, data) : null;
          let opened = false;
          let openedRequestedSession = false;
          const waitForOpenSessionReady = async (timeoutMs = 3000) => {
            const deadline = Date.now() + timeoutMs;
            while (isCurrentNavigation(navigation)) {
              const services = resolveNavigationServices();
              if (typeof services.uiWorkspace?.openSession === 'function') return services;
              if (Date.now() >= deadline) return services;
              await new Promise((resolve) => {
                const id = window.setTimeout(() => {
                  navigationTimers.delete(id);
                  resolve();
                }, 100);
                navigationTimers.add(id);
              });
            }
            return resolveNavigationServices();
          };
          const open = async (method, target) => {
            if (typeof uiWorkspace?.[method] !== 'function') return false;
            if (method === 'openSession' && typeof target === 'string' && target && typeof data.draftText === 'string' && data.draftText) {
              try {
                const draftKey = `dsh.conversation.${target}`;
                let nextDraftObj = { draft: data.draftText };
                try {
                  const existingRaw = localStorage.getItem(draftKey);
                  if (existingRaw) {
                    const parsed = JSON.parse(existingRaw);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                      nextDraftObj = { ...parsed, draft: data.draftText };
                    }
                  }
                } catch {}
                localStorage.setItem(draftKey, JSON.stringify(nextDraftObj));
              } catch {}
            }
            await awaitNavigation(navigation, () => uiWorkspace[method](target));
            if (method === 'openSession' && target === sid) {
              let resident = sessionsSvc?.manager?.sessions?.get?.(sid);
              const errMsg = String(resident?.openError?.message || resident?.openError || '');
              if (resident?.openState === 'error' && /is released/i.test(errMsg) && !resident.__dshAuOpenRecovered) {
                resident.__dshAuOpenRecovered = true;
                try { delete resident.__dshAuPreloaded; } catch { resident.__dshAuPreloaded = null; }
                try {
                  if (typeof sessionsSvc?.manager?.sessions?.delete === 'function') {
                    sessionsSvc.manager.sessions.delete(sid);
                  }
                } catch {}
                await awaitNavigation(navigation, () => uiWorkspace[method](target));
                resident = sessionsSvc?.manager?.sessions?.get?.(sid);
              }
              if (resident?.openState === 'error') {
                throw resident.openError instanceof Error ? resident.openError : new Error('session-open-error');
              }
              opened = true;
              openedRequestedSession = true;
              // 已打开会话的 open() 不会再进入 doOpen；补发状态，避免外层误等 30 秒。
              if (resident?.openState === 'open' && resident.openPromise == null && typeof postControlledSessionMetric === 'function') {
                postControlledSessionMetric('foreground-state', sid, { stage: 'already-open', result: 'open', generation: resident.openGeneration, elapsedMs: 0 });
              }
              return true;
            }
            opened = true;
            return true;
          };
          const runNavigation = async () => {
            try {
              if (sessionNavigation && !(data.createNew === true && (data.workspaceId || data.path || data.title))) {
                if (sid) {
                  // 受控 iframe 冷启动时 uiWorkspace 可能晚于脚本注入就绪，短时轮询等待后再打开目标会话。
                  if (typeof uiWorkspace?.openSession !== 'function') {
                    ({ ctx, uiWorkspace, sessionsSvc } = await waitForOpenSessionReady());
                    assertCurrentNavigation(navigation);
                  }
                  if (typeof data.draftText === 'string' && data.draftText
                    && !sessionsSvc?.list?.getSnapshot?.()?.byId?.[sid]
                    && typeof sessionsSvc?.refresh === 'function') {
                    try { await awaitNavigation(navigation, () => sessionsSvc.refresh()); } catch {}
                    assertCurrentNavigation(navigation);
                  }
                  await open('openSession', sid);
                }
              } else {
                const matched = await awaitNavigation(navigation, () => resolveOrCreateControlledWorkspace(ctx, data, () => isCurrentNavigation(navigation)));
                const targetWorkspaceId = matched?.workspaceId || (isRealControlledWorkspaceId(data.workspaceId) ? data.workspaceId : '');
                const createAndOpenSessionFallback = async () => {
                  assertCurrentNavigation(navigation);
                  if (targetWorkspaceId && typeof uiWorkspace?.startSession === 'function') {
                    try { if (await open('startSession', targetWorkspaceId)) return; }
                    catch { assertCurrentNavigation(navigation); }
                  }
                  if (typeof sessionsSvc?.create === 'function') {
                    const created = await awaitNavigation(navigation, () => sessionsSvc.create(
                      targetWorkspaceId ? { workspaceId: targetWorkspaceId } : (data.path ? { cwd: data.path } : {})
                    ));
                    const newSid = created?.sessionId || created?.id || created?.value?.sessionId || '';
                    if (newSid && await open('openSession', newSid)) return;
                  }
                  await open('startSession', targetWorkspaceId || data.workspaceId);
                };
                if (sessionNavigation) {
                  const inWorkspace = sid && Array.isArray(matched?.sessionIds) && matched.sessionIds.includes(sid);
                  if (inWorkspace && typeof uiWorkspace?.openSession === 'function') await open('openSession', sid);
                  else if (targetWorkspaceId && typeof uiWorkspace?.openWorkspace === 'function') await open('openWorkspace', targetWorkspaceId);
                  else if (targetWorkspaceId && typeof uiWorkspace?.startSession === 'function') await open('startSession', targetWorkspaceId);
                  else if (sid) await open('openSession', sid);
                } else if (data.createNew === true) {
                  if (targetWorkspaceId && typeof uiWorkspace?.openWorkspace === 'function') {
                    try { await open('openWorkspace', targetWorkspaceId); }
                    catch { assertCurrentNavigation(navigation); await createAndOpenSessionFallback(); }
                  } else await createAndOpenSessionFallback();
                } else if (targetWorkspaceId && typeof uiWorkspace?.openWorkspace === 'function') {
                  try { await open('openWorkspace', targetWorkspaceId); }
                  catch {
                    assertCurrentNavigation(navigation);
                    if (data.fallbackSessionId && typeof uiWorkspace?.openSession === 'function') await open('openSession', data.fallbackSessionId);
                    else await createAndOpenSessionFallback();
                  }
                } else if (data.fallbackSessionId && typeof uiWorkspace?.openSession === 'function') {
                  await open('openSession', data.fallbackSessionId);
                } else if (data.workspaceId && typeof uiWorkspace?.openWorkspace === 'function') {
                  try { await open('openWorkspace', data.workspaceId); }
                  catch { assertCurrentNavigation(navigation); await createAndOpenSessionFallback(); }
                } else await createAndOpenSessionFallback();
              }
              assertCurrentNavigation(navigation);
              if (!opened) { finishNavigation(navigation, 'not-ready'); return; }
              if (openedRequestedSession) markControlledSessionConfirmed(sid, ctx, completion);
              postControlledWorkspacesSnapshot(ctx);
              const appliedSid = readNativeSelectedSessionId(ctx) || sid || '';
              if (data.createNew === true && appliedSid) {
                void ensureControlledSessionFullAccess(appliedSid, ctx);
              }
              finishNavigation(navigation, 'applied', appliedSid);
              scheduleNavigationSnapshot(navigation, workspaceNavigation ? 220 : 200);
              if (workspaceNavigation) scheduleNavigationSnapshot(navigation, 550);
            } catch {
              // Supersession/cancellation already has its own terminal ACK, never with a stale currentSid.
              if (isCurrentNavigation(navigation)) finishNavigation(navigation, 'open-failed');
            }
          };
          void runNavigation();
          return;
        }
        // 外层左侧栏发起远端会话或工作区实体操作（置顶、取消置顶、归档、取消归档、重命名会话、重命名工作区）。
        if (data?.source === 'dsh-au' && data?.type === 'dsh-au:remote-entity-action') {
          if (event.source && event.source !== window.parent && event.source !== window.top) return;
          if (data.commandId && appliedRemoteCommands.has(data.commandId)) {
            ackRemoteCommand(data.commandId);
            return;
          }
          if (data.commandId) {
            appliedRemoteCommands.add(data.commandId);
            ackRemoteCommand(data.commandId);
          }
          const uiWorkspace = safeReadCtxService(controlledClientCtx, 'uiWorkspace');
          const workspacesSvc = safeReadCtxService(controlledClientCtx, 'workspaces') || uiWorkspace?.workspaces;
          const sessionsSvc = safeReadCtxService(controlledClientCtx, 'sessions') || uiWorkspace?.sessions;
          const runEntityAction = async () => {
            try {
              const act = data.entityAction;
              const sid = typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
              const title = typeof data.title === 'string' ? data.title.trim() : '';
              if (act === 'pinSession' && sid) {
                if (typeof uiWorkspace?.pinSession === 'function') await uiWorkspace.pinSession(sid);
                else await workspacesSvc?.pinSession?.(sid);
              } else if (act === 'unpinSession' && sid) {
                if (typeof uiWorkspace?.unpinSession === 'function') await uiWorkspace.unpinSession(sid);
                else await workspacesSvc?.unpinSession?.(sid);
              } else if (act === 'archiveSession' && sid) {
                if (typeof uiWorkspace?.archiveSession === 'function') await uiWorkspace.archiveSession(sid, { isCurrentSession: false });
                else await workspacesSvc?.archiveSession?.(sid, { isCurrentSession: false });
              } else if (act === 'unarchiveSession' && sid) {
                if (typeof uiWorkspace?.unarchiveSession === 'function') await uiWorkspace.unarchiveSession(sid);
                else await workspacesSvc?.unarchiveSession?.(sid);
              } else if (act === 'renameSession' && sid && title) {
                if (typeof sessionsSvc?.using === 'function') {
                  await sessionsSvc.using(sid, { source: 'workspaceOperation' }, (ref) => ref?.binding?.session?.rename?.(title));
                } else {
                  await sessionsSvc?.binding?.(sid)?.session?.rename?.(title);
                }
              } else if (act === 'renameWorkspace' && title) {
                const wsSnap = workspacesSvc?.list?.getSnapshot?.() || {};
                const items = Array.isArray(wsSnap.items) ? wsSnap.items : Object.values(wsSnap.byId || {});
                const normTargetPath = normalizeWorkspacePathKey(data.path || '');
                const matched = (Array.isArray(items) ? items : []).find((item) => {
                  if (!item) return false;
                  if (data.workspaceId && item.workspaceId === data.workspaceId) return true;
                  const itemPathKey = normalizeWorkspacePathKey(item.path || item.cwd || '');
                  if (normTargetPath && itemPathKey && itemPathKey === normTargetPath) return true;
                  if (data.oldTitle && item.title === data.oldTitle) return true;
                  return false;
                });
                const targetWsId = matched?.workspaceId || data.workspaceId;
                if (targetWsId && typeof workspacesSvc?.rename === 'function') {
                  await workspacesSvc.rename(targetWsId, title);
                }
              }
            } catch {}
            postControlledWorkspacesSnapshot(controlledClientCtx);
            if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
              window.setTimeout(() => postControlledWorkspacesSnapshot(controlledClientCtx), 200);
            }
          };
          void runEntityAction();
          return;
        }
        // 外层主动请求受控端工作区与会话快照。
        if (data?.source === 'dsh-au' && data?.type === 'dsh-au:request-workspaces-snapshot') {
          if (event.source && event.source !== window.parent && event.source !== window.top) return;
          postControlledWorkspacesSnapshot(controlledClientCtx);
          return;
        }
      };
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('input', onInteraction, true);
      window.addEventListener('pointerdown', onInteraction, true);
      window.addEventListener('keydown', onInteraction, true);
      window.addEventListener('message', onMessage);

      // 主动守卫：监听宿主 SlotErrorBoundary / FactoryErrorBoundary 崩溃退位标记，短防抖确认后立即上报父窗口自愈重载。
      const reportedFatalSlots = new Set();
      let crashCheckTimer = null;
      const checkAndReportFatalSlotCrash = () => {
        if (disposed || typeof document === 'undefined') return;
        const crash = findControlledFatalSlotCrash(document);
        if (!crash) return;
        const key = `${crash.attr}:${crash.slot}`;
        if (reportedFatalSlots.has(key)) return;
        reportedFatalSlots.add(key);
        try {
          window.parent?.postMessage({
            source: 'dsh-au',
            type: 'dsh-au:controlled-slot-crashed',
            slot: crash.slot,
            attr: crash.attr,
            sessionId: readNativeSelectedSessionId(controlledClientCtx) || '',
          }, '*');
        } catch {}
      };
      const scheduleFatalSlotCheck = () => {
        if (disposed || crashCheckTimer !== null) return;
        if (typeof window?.setTimeout === 'function') {
          crashCheckTimer = window.setTimeout(() => {
            crashCheckTimer = null;
            checkAndReportFatalSlotCrash();
          }, 120);
        } else {
          checkAndReportFatalSlotCrash();
        }
      };
      let slotCrashObserver = null;
      if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
        const rootEl = document.body || document.documentElement;
        if (rootEl) {
          slotCrashObserver = new MutationObserver(scheduleFatalSlotCheck);
          try {
            slotCrashObserver.observe(rootEl, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['data-slot-error', 'data-factory-error'],
            });
          } catch {
            slotCrashObserver = null;
          }
        }
      }
      scheduleFatalSlotCheck();

      return () => {
        disposed = true;
        navigationGeneration += 1;
        if (controlledNavigationMetadata === currentNavigation) controlledNavigationMetadata = {};
        for (const timer of navigationTimers) window.clearTimeout(timer);
        navigationTimers.clear();
        if (crashCheckTimer !== null) {
          if (typeof window?.clearTimeout === 'function') window.clearTimeout(crashCheckTimer);
          crashCheckTimer = null;
        }
        try { slotCrashObserver?.disconnect?.(); } catch {}
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('input', onInteraction, true);
        window.removeEventListener('pointerdown', onInteraction, true);
        window.removeEventListener('keydown', onInteraction, true);
        window.removeEventListener('message', onMessage);
      };
    }

    /** 快捷键服务与页面监听共用菜单与设置弹窗事件，避免宿主先消费键盘事件后失效。 */
    function dispatchWorkbenchShortcut(tab) {
      if (tab !== 'fav' && tab !== 'services' && tab !== 'settings' && tab !== 'cloudSync' && tab !== 'gitStatus' && tab !== 'extModal') return;
      window.dispatchEvent(new CustomEvent(WORKBENCH_SHORTCUT_EVENT, { detail: { tab } }));
    }

    /**
     * 识别真实的手机或平板设备（不受 1440px 宽度上限截断，覆盖大屏平板与“桌面版网页”模式）：
     * 1. UA 含移动/平板标识或 Chromium userAgentData.mobile 为 true；
     * 2. iPadOS 13+ 桌面模式伪装 UA（Macintosh 且 maxTouchPoints > 1）；
     * 3. 粗粒度主指针且无悬停能力或多触点（排除带鼠标/触控板的桌面触屏笔记本）。
     */
    function isTouchMobileOrTabletDevice(env = typeof window !== 'undefined' ? window : null) {
      if (!env) return false;
      const ua = String(env.navigator?.userAgent || '');
      const uaDataMobile = env.navigator?.userAgentData?.mobile === true;
      const touchPoints = Number(env.navigator?.maxTouchPoints || 0);
      const coarse = typeof env.matchMedia === 'function' && env.matchMedia('(pointer: coarse)').matches;
      const noHover = typeof env.matchMedia === 'function' && env.matchMedia('(hover: none)').matches;
      return Boolean(
        uaDataMobile
        || /Android|iPhone|iPod|iPad|Tablet|PlayBook|Silk|Mobile|HarmonyOS|OpenHarmony|HMOS|ArkWeb/i.test(ua)
        || (/Macintosh/i.test(ua) && touchPoints > 1)
        || (coarse && (noHover || touchPoints > 1))
      );
    }

    /** 与 dsh-au-mobile 一致地识别手机/平板触摸环境（含大屏平板），窄桌面窗口不会被误折叠。 */
    function isMobileTopbarViewport(width, env = typeof window !== 'undefined' ? window : null) {
      if (!Number.isFinite(width) || width <= 0 || !env) return false;
      // 只按移动 UA 或触摸输入进入手机模式，窄桌面窗口维持完整工具栏。
      return isTouchMobileOrTabletDevice(env);
    }

    /** 手机与平板访问本机 DSH 时不加载、不展示远程 DSH 工作区，仅保留本机与侧载扩展。 */
    function shouldSuppressRemoteWorkspacesOnMobile(env = typeof window !== 'undefined' ? window : null) {
      if (!env) return false;
      const width = Number(env.innerWidth || 0);
      if (Number.isFinite(width) && width > 0) {
        return isMobileTopbarViewport(width, env);
      }
      return isTouchMobileOrTabletDevice(env);
    }

    /** 手机首次打开默认收起为悬浮胶囊；桌面继续遵从保存的选择。 */
    function readTopbarCollapsedPreference() {
      if (typeof window !== 'undefined' && isMobileTopbarViewport(window.innerWidth, window)) return true;
      try { return localStorage.getItem(TOPBAR_COLLAPSED_STORAGE_KEY) === 'true'; } catch { return false; }
    }

    const MOBILE_FEATURE_STORAGE_KEY = 'dsh-au.mobile-enabled';
    // 设置页「管理远程设备」按钮通过该事件请求外壳打开远程设备管理弹窗。
    const OPEN_REMOTE_MANAGER_EVENT = 'dsh-au:open-remote-manager';

    /** 移动端优化的开关只存在当前浏览器；默认关闭，只有明确记录为开启才生效。 */
    function readMobileFeatureEnabled() {
      try { return localStorage.getItem(MOBILE_FEATURE_STORAGE_KEY) === 'true'; } catch { return false; }
    }

    function writeMobileFeatureEnabled(enabled) {
      try { localStorage.setItem(MOBILE_FEATURE_STORAGE_KEY, enabled ? 'true' : 'false'); } catch {}
    }

    /** 读取相对主内容右上角的悬浮位置，损坏的本地值回落至默认位置。 */
    function readFloatingCapsulePosition() {
      try {
        const value = JSON.parse(localStorage.getItem(FLOATING_CAPSULE_STORAGE_KEY) || 'null');
        if (Number.isFinite(value?.top) && Number.isFinite(value?.right)) {
          return { top: Math.max(8, value.top), right: Math.max(8, value.right) };
        }
      } catch {}
      return DEFAULT_CAPSULE_POSITION;
    }

    /** 将悬浮胶囊限制在当前主内容区域，避免拖出屏幕后无法找回。 */
    function clampFloatingCapsulePosition(position, rect) {
      return {
        top: Math.min(Math.max(8, position.top), Math.max(8, rect.height - 36)),
        right: Math.min(Math.max(8, position.right), Math.max(8, rect.width - 140)),
      };
    }

    // ===== Au 设计系统双维主题运行时（2 套风格：DSH / 手账 × 3 档明暗：跟随宿主 / 浅色 / 深色） =====
    const AU_THEME_FAMILIES = [
      {
        id: 'dsh',
        label: 'DSH 风格',
        shortLabel: 'DSH',
        trait: '原生留白',
        desc: '原生极简留白与石墨炭灰',
      },
      {
        id: 'journal',
        label: '手账',
        shortLabel: '手账',
        trait: '纸感胶囊',
        desc: '暖纸点阵与全胶囊虚线',
      },
    ];
    const AU_THEME_FAMILY_MAP = new Map(AU_THEME_FAMILIES.map((item) => [item.id, item]));

    const AU_THEME_SCHEME_MODES = [
      { id: 'auto', label: '跟随宿主' },
      { id: 'light', label: '浅色' },
      { id: 'dark', label: '深色' },
    ];
    const AU_THEME_SCHEME_MODE_SET = new Set(AU_THEME_SCHEME_MODES.map((item) => item.id));

    const AU_THEME_PRESETS = [
      {
        id: 'journal-light',
        label: '手账浅',
        fullLabel: '手账 · 浅色',
        family: 'journal',
        scheme: 'light',
        swatches: ['#FFF9F0', '#FFFFFF', '#8FB07A', '#6F86C9'],
        desc: '暖杏纸感底与鼠尾草绿强调',
      },
      {
        id: 'journal-dark',
        label: '手账深',
        fullLabel: '手账 · 深色',
        family: 'journal',
        scheme: 'dark',
        swatches: ['#1A1614', '#25201C', '#9AC084', '#8AA4E6'],
        desc: '深胡桃炭底与柔光草绿强调',
      },
      {
        id: 'dsh-light',
        label: 'DSH 浅',
        fullLabel: 'DSH · 浅色',
        family: 'dsh',
        scheme: 'light',
        swatches: ['#FFFFFF', '#F5F6F7', '#0F1115', '#4176E6'],
        desc: '极简留白底与原生墨黑主按钮',
      },
      {
        id: 'dsh-dark',
        label: 'DSH 深',
        fullLabel: 'DSH · 深色',
        family: 'dsh',
        scheme: 'dark',
        swatches: ['#151517', '#232324', '#F9FAFB', '#7AAAFF'],
        desc: '石墨炭灰底与原生柔白主按钮',
      },
    ];
    const AU_THEME_PRESET_MAP = new Map(AU_THEME_PRESETS.map((item) => [item.id, item]));

    function getAuThemeSwatches(familyId, scheme = 'light') {
      const fam = AU_THEME_FAMILY_MAP.has(familyId) ? familyId : 'dsh';
      const resolvedScheme = scheme === 'dark' ? 'dark' : 'light';
      return AU_THEME_PRESET_MAP.get(`${fam}-${resolvedScheme}`)?.swatches || ['#FFFFFF', '#F5F6F7', '#0F1115', '#4176E6'];
    }

    /** 规范化偏好编码：'auto' 与 'dsh:auto' 等价；支持 'journal:auto' 与 4 组独立预设；旧值 tech / tech:auto / tech-light / tech-dark 平滑回退到 dsh 并保留明暗倾向。 */
    function normalizeAuThemePreference(raw) {
      const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
      if (value === 'auto' || value === 'dsh:auto' || value === 'tech' || value === 'tech:auto') return 'auto';
      if (value === 'tech-light') return 'dsh-light';
      if (value === 'tech-dark') return 'dsh-dark';
      if (value === 'journal:auto') return value;
      if (AU_THEME_PRESET_MAP.has(value)) return value;
      return 'auto';
    }

    function parseAuThemePreference(raw) {
      const pref = normalizeAuThemePreference(raw);
      if (pref === 'auto') {
        return { preference: 'auto', family: 'dsh', schemeMode: 'auto' };
      }
      if (pref.endsWith(':auto')) {
        const family = pref.slice(0, -5);
        if (AU_THEME_FAMILY_MAP.has(family)) {
          return { preference: pref, family, schemeMode: 'auto' };
        }
      }
      const preset = AU_THEME_PRESET_MAP.get(pref);
      if (preset) {
        return { preference: preset.id, family: preset.family, schemeMode: preset.scheme };
      }
      return { preference: 'auto', family: 'dsh', schemeMode: 'auto' };
    }

    function encodeAuThemePreference(family, schemeMode = 'auto') {
      const normFamily = typeof family === 'string' ? family.trim().toLowerCase() : '';
      const fam = AU_THEME_FAMILY_MAP.has(normFamily) ? normFamily : 'dsh';
      const normMode = typeof schemeMode === 'string' ? schemeMode.trim().toLowerCase() : '';
      const mode = AU_THEME_SCHEME_MODE_SET.has(normMode) ? normMode : 'auto';
      if (mode === 'auto') {
        return fam === 'dsh' ? 'auto' : `${fam}:auto`;
      }
      return `${fam}-${mode}`;
    }

    function readAuThemePreference(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
      try {
        if (!storage || typeof storage.getItem !== 'function') return 'auto';
        return normalizeAuThemePreference(storage.getItem(AU_THEME_STORAGE_KEY));
      } catch {
        return 'auto';
      }
    }

    function writeAuThemePreference(preference, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
      try {
        if (!storage || typeof storage.setItem !== 'function') return;
        storage.setItem(AU_THEME_STORAGE_KEY, normalizeAuThemePreference(preference));
      } catch {}
    }

    function isHostDarkTheme(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc?.body) return false;
      try {
        if (typeof doc.body.hasAttribute === 'function') {
          return doc.body.hasAttribute('data-ds-dark-theme');
        }
        return doc.body.dataset?.dsDarkTheme !== undefined;
      } catch {
        return false;
      }
    }

    /** 解析最终生效双维状态：风格（family）与明暗模式（schemeMode）完全正交；锁定 light/dark 时优先级严格高于宿主 body[data-ds-dark-theme]。 */
    function resolveAuThemeState(preference = 'auto', hostDark = false) {
      const parsed = parseAuThemePreference(preference);
      const darkHost = Boolean(hostDark);
      const isAuto = parsed.schemeMode === 'auto';
      const scheme = isAuto ? (darkHost ? 'dark' : 'light') : parsed.schemeMode;
      const theme = `${parsed.family}-${scheme}`;
      return {
        preference: parsed.preference,
        family: parsed.family,
        schemeMode: parsed.schemeMode,
        scheme,
        theme,
        isAuto,
        hostDark: darkHost,
      };
    }

    function applyAuThemeToDocument(state, doc = typeof document !== 'undefined' ? document : null) {
      const root = doc?.documentElement;
      if (!root || typeof root.setAttribute !== 'function' || !state) return;
      root.setAttribute('data-au-theme', state.theme);
      root.setAttribute('data-au-theme-scheme', state.scheme);
      root.setAttribute('data-au-theme-scheme-mode', state.schemeMode || (state.isAuto ? 'auto' : state.scheme));
      root.setAttribute('data-au-theme-family', state.family);
      root.setAttribute('data-au-theme-pref', state.preference);
    }

    function describeAuThemeChoice(state = auThemeStore.snapshot) {
      if (!state) return 'DSH 风格 · 跟随宿主';
      const familyMeta = AU_THEME_FAMILY_MAP.get(state.family);
      const familyLabel = familyMeta ? familyMeta.label : state.family;
      const schemeLabel = state.scheme === 'dark' ? '深色' : '浅色';
      if (state.isAuto || state.schemeMode === 'auto') {
        return `${familyLabel} · 跟随宿主（${schemeLabel}）`;
      }
      return `${familyLabel} · ${schemeLabel}`;
    }

    const auThemeStore = {
      snapshot: resolveAuThemeState(readAuThemePreference(), isHostDarkTheme()),
      listeners: new Set(),
    };

    function sameAuThemeState(left, right) {
      return Boolean(left && right)
        && left.preference === right.preference
        && left.theme === right.theme
        && left.scheme === right.scheme
        && left.schemeMode === right.schemeMode
        && left.family === right.family
        && left.isAuto === right.isAuto
        && left.hostDark === right.hostDark;
    }

    function publishAuThemeState(nextState, doc = typeof document !== 'undefined' ? document : null) {
      applyAuThemeToDocument(nextState, doc);
      if (sameAuThemeState(auThemeStore.snapshot, nextState)) return nextState;
      auThemeStore.snapshot = nextState;
      for (const listener of [...auThemeStore.listeners]) {
        try { listener(nextState); } catch {}
      }
      return nextState;
    }

    function setAuThemePreference(nextPref, { persist = true, doc = typeof document !== 'undefined' ? document : null, storage = typeof localStorage !== 'undefined' ? localStorage : null } = {}) {
      const pref = normalizeAuThemePreference(nextPref);
      if (persist && !isControlledFrame()) {
        writeAuThemePreference(pref, storage);
      }
      const nextState = resolveAuThemeState(pref, isHostDarkTheme(doc));
      return publishAuThemeState(nextState, doc);
    }

    /** 只改风格、保持当前明暗模式（auto/light/dark）不变。 */
    function setAuThemeFamily(family, opts = {}) {
      const currentMode = auThemeStore.snapshot?.schemeMode || 'auto';
      return setAuThemePreference(encodeAuThemePreference(family, currentMode), opts);
    }

    /** 只改明暗模式、保持当前设计风格（dsh/journal）不变。 */
    function setAuThemeSchemeMode(mode, opts = {}) {
      const currentFamily = auThemeStore.snapshot?.family || 'dsh';
      return setAuThemePreference(encodeAuThemePreference(currentFamily, mode), opts);
    }

    function syncAuThemeFromHost(doc = typeof document !== 'undefined' ? document : null) {
      const nextState = resolveAuThemeState(auThemeStore.snapshot.preference, isHostDarkTheme(doc));
      return publishAuThemeState(nextState, doc);
    }

    function postAuThemeConfig(frameWindow, preference = auThemeStore.snapshot.preference) {
      try {
        frameWindow?.postMessage?.({
          source: 'dsh-au',
          type: AU_THEME_MESSAGE,
          preference: normalizeAuThemePreference(preference),
        }, '*');
      } catch {}
    }

    /** 启动即应用主题，并监听宿主 body[data-ds-dark-theme] 变化与跨标签页 storage 同步。 */
    function initAuThemeStore(doc = typeof document !== 'undefined' ? document : null, win = typeof window !== 'undefined' ? window : null) {
      const controlled = isControlledFrame();
      const initialPref = controlled
        ? auThemeStore.snapshot.preference
        : readAuThemePreference(win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null));
      publishAuThemeState(resolveAuThemeState(initialPref, isHostDarkTheme(doc)), doc);

      let bodyObserver = null;
      let rootObserver = null;
      const ObserverCtor = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      const observeBody = () => {
        if (!ObserverCtor || !doc?.body) return false;
        bodyObserver?.disconnect();
        bodyObserver = new ObserverCtor(() => {
          syncAuThemeFromHost(doc);
        });
        bodyObserver.observe(doc.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
        return true;
      };
      if (!observeBody() && ObserverCtor && doc?.documentElement) {
        rootObserver = new ObserverCtor(() => {
          if (observeBody()) {
            syncAuThemeFromHost(doc);
            rootObserver?.disconnect();
            rootObserver = null;
          }
        });
        rootObserver.observe(doc.documentElement, { childList: true });
      }

      let onStorage = null;
      if (!controlled && win && typeof win.addEventListener === 'function') {
        onStorage = (event) => {
          if (event && event.key !== null && event.key !== AU_THEME_STORAGE_KEY) return;
          const nextPref = event && typeof event.newValue === 'string'
            ? normalizeAuThemePreference(event.newValue)
            : readAuThemePreference(win.localStorage);
          setAuThemePreference(nextPref, { persist: false, doc });
        };
        win.addEventListener('storage', onStorage);
      }

      return () => {
        bodyObserver?.disconnect();
        rootObserver?.disconnect();
        if (onStorage && win && typeof win.removeEventListener === 'function') {
          win.removeEventListener('storage', onStorage);
        }
      };
    }

    function useAuTheme() {
      const [themeState, setThemeState] = useState(() => auThemeStore.snapshot);
      useEffect(() => {
        const listener = (next) => setThemeState(next);
        auThemeStore.listeners.add(listener);
        setThemeState(auThemeStore.snapshot);
        return () => { auThemeStore.listeners.delete(listener); };
      }, []);
      return themeState;
    }
