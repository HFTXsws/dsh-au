    // 移动端抽屉（原 dsh-au-mobile 客户端）。包进 IIFE 隔离同名标识；helpers 仅供测试读取。
    const mobileClient = (() => {
      'use strict';
      const React = require('react');
      const ReactDOM = require('react-dom');
      const h = React.createElement;
      const { useState, useEffect, useCallback, useRef } = React;

      const STYLE_ID = 'dsh-au-mobile-style';
      const MOBILE_ATTR = 'data-dsh-au-mobile';
      const DRAWER_ATTR = 'data-dsh-au-mobile-drawer';
      const HEADER_ATTR = 'data-dsh-au-mobile-header';
      const DRAGGING_ATTR = 'data-dsh-au-mobile-dragging';
      const SETTLING_ATTR = 'data-dsh-au-mobile-settling';
      const DRAWER_OFFSET_VAR = '--dsh-au-mobile-drawer-tx';
      const BACKDROP_OPACITY_VAR = '--dsh-au-mobile-backdrop-opacity';
      const SETTLE_DURATION_VAR = '--dsh-au-mobile-settle-ms';
      const MOBILE_MAX_WIDTH = 768;
      const DRAWER_MAX_WIDTH = 300;
      const DRAWER_VW_RATIO = 0.82;
      const EDGE_SWIPE_ZONE_PX = 44;
      const SWIPE_ACTIVATION_PX = 5;
      const SWIPE_OPEN_THRESHOLD_PX = 56;
      const SWIPE_CLOSE_THRESHOLD_PX = 52;
      const SWIPE_FLICK_MIN_PX = 24;
      const SWIPE_FLICK_VELOCITY_PX_MS = 0.35;
      const HEADER_SWIPE_THRESHOLD_PX = 22;
      const HEADER_SCROLL_DELTA_PX = 10;
      const SWIPE_DIRECTION_RATIO = 1.25;
      const EDGE_SWIPE_DIRECTION_RATIO = 1.08;
      const TABLET_MAX_WIDTH = 1440;
      const LONG_PRESS_DELAY_MS = 420;
      const TRIGGER_POSITION_STORAGE_KEY = 'dsh-au-mobile.trigger-pos-v2';
      const DEFAULT_TRIGGER_LEFT = 8;
      const DEFAULT_TRIGGER_BOTTOM_OFFSET = 184;
      const SOFT_KEYBOARD_HEIGHT_THRESHOLD_PX = 120;

      /**
       * 触发 DSH 原生「新建对话」动作：
       * 若当前处于远端 DSH 激活态，优先在当前选中的远端工作区新建对话；
       * 否则调用宿主 uiWorkspace 服务，不可用时回退点击侧边栏内的原生新建会话按钮。
       */
      function triggerNewSession(hostStartSession, doc = typeof document !== 'undefined' ? document : null) {
        if (
          doc?.documentElement?.getAttribute?.('data-dsh-au-remote-active') === 'true'
          && typeof window !== 'undefined'
          && typeof window.dispatchEvent === 'function'
          && typeof CustomEvent === 'function'
        ) {
          try {
            const ev = new CustomEvent('dsh-au:mobile-new-session', { cancelable: true });
            window.dispatchEvent(ev);
            if (ev.defaultPrevented) return true;
          } catch {}
        }
        if (typeof hostStartSession === 'function') {
          try {
            hostStartSession();
            return true;
          } catch {}
        }
        const btn = doc?.querySelector?.('button[class*="_newSession"], [data-sidebar-header-controls] button:last-child');
        if (btn && typeof btn.click === 'function') {
          btn.click();
          return true;
        }
        return false;
      }

      /** 计算悬浮按钮默认初始位置：对齐左侧边距（8px），位于底部输入框正上方一点。 */
      function getDefaultTriggerPosition(viewportWidth = 375, viewportHeight = 812, doc = typeof document !== 'undefined' ? document : null) {
        const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 375;
        const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 812;
        let top = Math.max(72, Math.round(vh - DEFAULT_TRIGGER_BOTTOM_OFFSET));
        try {
          const card = doc?.querySelector?.('[data-composer-seat] [class*="_card"]') || doc?.querySelector?.('[data-composer-seat]');
          const rect = card?.getBoundingClientRect?.();
          if (rect && Number.isFinite(rect.top) && rect.top > 64 && rect.top < vh) {
            top = Math.round(rect.top - 42);
          }
        } catch {}
        return clampTriggerPosition({ top, left: DEFAULT_TRIGGER_LEFT }, vw, vh);
      }

      /** 将悬浮按钮坐标限制在当前屏幕可视范围内，防止拖出屏幕后无法找回。 */
      function clampTriggerPosition(pos, viewportWidth = 375, viewportHeight = 812) {
        const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 375;
        const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 812;
        const fallbackTop = Math.max(72, Math.round(vh - DEFAULT_TRIGGER_BOTTOM_OFFSET));
        const rawTop = Number.isFinite(pos?.top) ? pos.top : fallbackTop;
        const rawLeft = Number.isFinite(pos?.left) ? pos.left : DEFAULT_TRIGGER_LEFT;
        return {
          top: Math.min(Math.max(8, Math.round(rawTop)), Math.max(8, vh - 44)),
          left: Math.min(Math.max(8, Math.round(rawLeft)), Math.max(8, vw - 44)),
        };
      }

      /**
       * 判断当前设备页面是否已通过顶部标签切换到另一台远程 DSH：
       * 切换后应隐藏当前设备自身的移动端悬浮抽屉按钮（避免压在远程 DSH 画面上方），
       * 而第二台 DSH（iframe 内）处于其本机标签态，正常保留其自身的悬浮按钮。
       */
      function isRemoteDshActive(doc = typeof document !== 'undefined' ? document : null) {
        if (!doc) return false;
        if (doc.documentElement?.getAttribute?.('data-dsh-au-remote-active') === 'true') return true;
        const stage = doc.querySelector?.('.dsh-au-stage');
        if (stage && stage.style?.display === 'block') return true;
        return Boolean(doc.querySelector?.('.dsh-au-tabs .dsh-au-tab:not(:first-child).active'));
      }

      /** 检测新版 DSH 宿主是否已启用官方原生移动端抽屉（存在原生抽屉或蒙层标记时由插件退让）。 */
      function hasNativeSidebarDrawer(doc = typeof document !== 'undefined' ? document : null) {
        return Boolean(doc?.querySelector?.('[data-sidebar-drawer], [data-sidebar-mask]'));
      }

      /** 判断宿主原生侧边栏当前是否处于展开态（存在 [data-sidebar-collapsed] 视为收起）。 */
      function isNativeSidebarExpanded(doc = typeof document !== 'undefined' ? document : null) {
        if (!doc?.querySelector) return false;
        if (doc.querySelector('[data-sidebar-collapsed]')) return false;
        return Boolean(doc.querySelector('[data-sidebar-drawer], [class*="sidebarCol"], aside[data-slot="sidebar"]'));
      }

      /** 获取宿主原生侧边栏当前像素宽度，作为侧滑跟手位移的基准宽度。 */
      function getNativeSidebarWidth(doc = typeof document !== 'undefined' ? document : null, viewportWidth = 375) {
        const sidebar = doc?.querySelector?.('[data-sidebar-drawer] [class*="sidebarCol"], [class*="sidebarCol"], aside[data-slot="sidebar"]');
        const measured = Number(sidebar?.getBoundingClientRect?.()?.width || 0);
        if (Number.isFinite(measured) && measured >= 180) return Math.round(measured);
        return getDrawerWidth(viewportWidth);
      }

      /**
       * 解析当前移动端触摸侧滑应驱动的侧边栏模式：
       * - custom：旧版宿主或平板竖屏由插件自管抽屉；
       * - native-drawer：新版 DSH 原生抽屉（[data-sidebar-drawer]），跟手预览并调用宿主 toggleSidebar；
       * - native-collapsible：平板横屏等非抽屉态，折叠时可右滑拉出、展开时仅在侧栏内左滑收起；
       * - none：非移动端环境。
       */
      function resolveSwipeDrawerMode({ isMobile = false, customDrawerActive = false, nativeDrawer = false } = {}) {
        if (!isMobile) return 'none';
        if (customDrawerActive) return 'custom';
        if (nativeDrawer) return 'native-drawer';
        return 'native-collapsible';
      }

      /**
       * 判断当前 resize 是否由软键盘引起：iOS 常仅缩小 visualViewport，Android 部分浏览器会同时缩小 layout viewport，
       * 因此同时比较可视视口差额和同宽情况下的上一次稳定高度。
       */
      function isSoftKeyboardViewport(win, stableViewport) {
        if (!win) return false;
        const width = Number(win.innerWidth || 0);
        const height = Number(win.innerHeight || 0);
        const visualViewport = win.visualViewport;
        const visualHeight = Number(visualViewport?.height || height);
        const visualOffsetTop = Number(visualViewport?.offsetTop || 0);
        const overlayHeight = height - visualHeight - visualOffsetTop;
        if (overlayHeight >= SOFT_KEYBOARD_HEIGHT_THRESHOLD_PX) return true;
        return Boolean(
          stableViewport
          && Math.abs(width - stableViewport.width) < SOFT_KEYBOARD_HEIGHT_THRESHOLD_PX
          && stableViewport.height - visualHeight >= SOFT_KEYBOARD_HEIGHT_THRESHOLD_PX
        );
      }

      /** 读取用户手动拖动保存的位置；未拖动过时返回 null 以自动吸附在输入框左上方。 */
      function readSavedTriggerPosition() {
        try {
          const saved = JSON.parse(localStorage.getItem(TRIGGER_POSITION_STORAGE_KEY) || 'null');
          if (Number.isFinite(saved?.top) && Number.isFinite(saved?.left)) {
            return clampTriggerPosition(saved, window.innerWidth, window.innerHeight);
          }
        } catch {}
        return null;
      }

      /**
       * 判定当前环境是否属于移动端或平板模式（含大屏平板与平板横屏）：
       * 1. 窄屏视口（宽度 <= 768px）：直接启用（覆盖手机竖屏与桌面窄窗口调试）；
       * 2. 手机与平板设备（不受 1440px 宽度上限截断）：
       *    - UA 含移动/平板标识（Android / iPad / Tablet / HarmonyOS / OpenHarmony / HMOS / Mobile 等）或 userAgentData.mobile；
       *    - iPadOS 13+ 桌面模式伪装 UA（Macintosh 且 maxTouchPoints > 1）；
       *    - 粗粒度主指针且无悬停能力或多触点（pointer: coarse + hover: none / maxTouchPoints > 1）。
       */
      function isMobileViewport(width, env = typeof window !== 'undefined' ? window : null) {
        if (!Number.isFinite(width) || width <= 0) return false;
        if (width <= MOBILE_MAX_WIDTH) return true;
        if (!env) return false;
        if (typeof isTouchMobileOrTabletDevice === 'function') {
          return isTouchMobileOrTabletDevice(env);
        }
        const ua = String(env.navigator?.userAgent || '');
        const uaDataMobile = env.navigator?.userAgentData?.mobile === true;
        const touchPoints = Number(env.navigator?.maxTouchPoints || 0);
        const coarse = typeof env.matchMedia === 'function' && env.matchMedia('(pointer: coarse)').matches;
        const noHover = typeof env.matchMedia === 'function' && env.matchMedia('(hover: none)').matches;
        const isMobileOrTabletUa = /Android|iPhone|iPod|iPad|Tablet|PlayBook|Silk|Mobile|HarmonyOS|OpenHarmony|HMOS|ArkWeb/i.test(ua);
        const isIpadDesktopMode = /Macintosh/i.test(ua) && touchPoints > 1;
        return Boolean(uaDataMobile || isMobileOrTabletUa || isIpadDesktopMode || (coarse && (noHover || touchPoints > 1)));
      }

      /**
       * 判定侧边栏内的点击目标是否应自动收起抽屉：
       * - 点击会话行（[data-row-key^="session:"] / _sessionRow / _searchResultRow）、新建对话（_newSession）、全局面板项（_panelRow）时收起；
       * - 点击会话行右侧「...」操作区（_rowActions）、重命名输入框（_renameInput）或仅展开/折叠工作区文件夹（[data-row-key^="workspace:"] 本体）时不收起。
       */
      function shouldCloseDrawerOnSidebarClick(target) {
        if (!target || typeof target.closest !== 'function') return false;
        const sidebar = target.closest('[class*="sidebarCol"], aside[data-slot="sidebar"]');
        if (!sidebar) return false;

        // 重命名输入框或行内菜单弹出时不收起抽屉
        if (target.closest('input, textarea, [class*="_renameInput"], [role="menu"]')) return false;

        // 工作区文件夹行：仅点击右侧「新建对话」图标时收起，点击文件夹标题展开/折叠时不收起
        const workspaceRow = target.closest('[data-row-key^="workspace:"], [class*="_projectRow"], .dsh-au-remote-ws-row');
        if (workspaceRow) {
          const actionBtn = target.closest('[class*="_rowActions"] button, .dsh-au-remote-ws-action-btn');
          if (!actionBtn) return false;
          const aria = String(actionBtn.getAttribute('aria-label') || actionBtn.getAttribute('title') || '');
          const hasKeyShortcut = actionBtn.hasAttribute('aria-keyshortcuts');
          return hasKeyShortcut || /新建|new session|new chat/i.test(aria);
        }

        // 会话行：点击右侧「...」菜单按钮时不收起，点击会话主体时收起
        const sessionRow = target.closest('[data-row-key^="session:"], [class*="_sessionRow"], [class*="_searchResultRow"], .dsh-au-remote-session-row');
        if (sessionRow) {
          if (target.closest('[class*="_rowActions"]')) return false;
          return true;
        }

        // 侧边栏顶部「新建对话」、全局导航面板项、底部设置项
        if (target.closest('button[class*="_newSession"], button[class*="_panelRow"], [class*="_settingsArea"] button, a[href], [data-session-id]')) {
          return true;
        }
        return false;
      }

      /**
       * 判定是否启用「侧边栏抽屉 + 悬浮折叠按钮」模式：
       * 在移动/平板设备的竖屏状态（width <= height）或窄屏（width <= 768 且非横屏）下启用抽屉接管；
       * 横屏状态（width > height）下返回 false，保持 DSH 默认侧边栏逻辑并隐藏悬浮按钮。
       */
      function isPortraitDrawerMode(width, height, env = typeof window !== 'undefined' ? window : null) {
        if (!Number.isFinite(width) || width <= 0) return false;
        if (Number.isFinite(height) && height > 0 && width > height) return false;
        return isMobileViewport(width, env);
      }

      /** 计算移动端侧边栏抽屉像素宽度（82vw，限制在 240px~300px）。 */
      function getDrawerWidth(viewportWidth) {
        const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 375;
        return Math.min(DRAWER_MAX_WIDTH, Math.round(Math.max(240, vw * DRAWER_VW_RATIO)));
      }

      /** 检测触摸起点是否位于横向滚动容器（代码块、表格、设备标签栏）内，防止右滑误拉开侧边栏。 */
      function isHorizontalScrollTarget(target) {
        let node = target instanceof Element ? target : null;
        while (node && node !== document.body && node !== document.documentElement) {
          const tag = (node.tagName || '').toLowerCase();
          if (tag === 'pre' || tag === 'code' || tag === 'table') return true;
          if (node.classList?.contains('dsh-au-tabs') || node.hasAttribute?.('data-horizontal-scroll')) return true;
          // 跳过主布局与主对话垂直滚动容器：避免皮肤等宽字体或个别宽元素撑开 scrollWidth 后整屏误拦截侧滑
          const isMainLayoutScroller = node.id === 'root'
            || tag === 'main'
            || node.matches?.('[data-conversation-scroll], [data-slot="conversation"], [class*="_scrollBody"], [class*="centerCol"], [class*="_frame"]');
          if (!isMainLayoutScroller && node.scrollWidth > node.clientWidth + 6 && typeof window.getComputedStyle === 'function') {
            const overflowX = window.getComputedStyle(node).overflowX;
            if (overflowX === 'auto' || overflowX === 'scroll') return true;
          }
          node = node.parentElement;
        }
        return false;
      }

      /**
       * 评估左右滑动手势：
       * - 收起态：支持左边缘（<=44px）右滑，或非横向滚动区右滑拉开抽屉；
       * - 展开态：支持任意位置左滑收起抽屉；
       * - 已进入跟手锁定时（locked=true）保持连续跟手，不因手指微幅抖动回跳至起点；
       * - 结合位移阈值与松手瞬时速度（velocityX, px/ms），支持轻滑快拉与慢拉精准停靠。
       */
      function evaluateSwipeGesture({
        drawerOpen,
        startX,
        startY,
        currentX,
        currentY,
        drawerWidth,
        inScrollable,
        locked = false,
        velocityX = 0,
      }) {
        const dx = currentX - startX;
        const dy = currentY - startY;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        const width = Number.isFinite(drawerWidth) && drawerWidth > 0 ? drawerWidth : getDrawerWidth(375);
        const ratio = !drawerOpen && startX <= EDGE_SWIPE_ZONE_PX ? EDGE_SWIPE_DIRECTION_RATIO : SWIPE_DIRECTION_RATIO;
        const isHorizontal = absDx >= SWIPE_ACTIVATION_PX && absDx > absDy * ratio;
        const vx = Number.isFinite(velocityX) ? velocityX : 0;

        if (!drawerOpen) {
          const canStartOpen = startX <= EDGE_SWIPE_ZONE_PX || !inScrollable;
          if (!locked && (!canStartOpen || dx <= 0 || !isHorizontal)) {
            return { active: false, translateXPx: -width, shouldOpen: false };
          }
          const clampedDx = Math.max(0, Math.min(width, dx));
          const translateXPx = Math.min(0, -width + clampedDx);
          const flickOpen = clampedDx >= SWIPE_FLICK_MIN_PX && vx >= SWIPE_FLICK_VELOCITY_PX_MS;
          const flickCancel = vx <= -SWIPE_FLICK_VELOCITY_PX_MS;
          const shouldOpen = !flickCancel && (clampedDx >= SWIPE_OPEN_THRESHOLD_PX || flickOpen);
          return { active: true, translateXPx, shouldOpen };
        }

        if (!locked && (dx >= 0 || !isHorizontal)) {
          return { active: false, translateXPx: 0, shouldOpen: true };
        }
        const clampedDx = Math.min(0, Math.max(-width, dx));
        const translateXPx = Math.max(-width, clampedDx);
        const flickClose = Math.abs(clampedDx) >= SWIPE_FLICK_MIN_PX && vx <= -SWIPE_FLICK_VELOCITY_PX_MS;
        const flickKeepOpen = vx >= SWIPE_FLICK_VELOCITY_PX_MS;
        const shouldOpen = flickKeepOpen || (Math.abs(clampedDx) < SWIPE_CLOSE_THRESHOLD_PX && !flickClose);
        return { active: true, translateXPx, shouldOpen };
      }

      /**
       * 评估垂直滑动手势以控制顶部会话栏（标题 + 对话/轨迹标签栏）收起与拉出：
       * - 手指从下往上滑（dy <= -28px 且垂直分量占优）：收起顶部区域（nextCollapsed: true）；
       * - 手指从上往下滑（dy >= 28px 且垂直分量占优）：拉出顶部区域（nextCollapsed: false）。
       */
      function evaluateVerticalHeaderSwipe({ headerCollapsed = false, startX, startY, currentX, currentY }) {
        const dx = currentX - startX;
        const dy = currentY - startY;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (absDy < HEADER_SWIPE_THRESHOLD_PX || absDy <= absDx * SWIPE_DIRECTION_RATIO) {
          return { triggered: false, nextCollapsed: Boolean(headerCollapsed) };
        }
        if (dy < 0) {
          return { triggered: true, nextCollapsed: true };
        }
        return { triggered: true, nextCollapsed: false };
      }

      /**
       * 评估对话滚动容器（[data-conversation-scroll]）的 scrollTop 变化：
       * - 回到顶部（scrollTop <= 6）时始终展开顶部区域；
       * - 向下滚动浏览内容（手指从下往上滑，deltaY >= 10）时收起顶部区域；
       * - 向上回看历史内容（手指从上往下滑，deltaY <= -10）时拉出顶部区域。
       */
      function evaluateScrollHeaderState({ headerCollapsed = false, prevScrollTop = 0, nextScrollTop = 0 }) {
        if (!Number.isFinite(nextScrollTop)) {
          return { triggered: false, nextCollapsed: Boolean(headerCollapsed) };
        }
        if (nextScrollTop <= 6) {
          return { triggered: headerCollapsed !== false, nextCollapsed: false };
        }
        const deltaY = nextScrollTop - prevScrollTop;
        if (Math.abs(deltaY) < HEADER_SCROLL_DELTA_PX) {
          return { triggered: false, nextCollapsed: Boolean(headerCollapsed) };
        }
        const nextCollapsed = deltaY > 0;
        return { triggered: nextCollapsed !== Boolean(headerCollapsed), nextCollapsed };
      }

      /** 注入移动端专属抽屉侧栏、根网格单列轨道、对话宽度变量与 dsh-au 窄屏自适应样式。 */
      function ensureMobileStyles() {
        if (typeof document === 'undefined') return;
        if (typeof window !== 'undefined') {
          const root = document.documentElement;
          const drawerMode = isPortraitDrawerMode(window.innerWidth, window.innerHeight, window);
          const touchHeaderMode = isMobileViewport(window.innerWidth, window);
          const nativeDrawer = hasNativeSidebarDrawer(document);
          if (drawerMode) {
            root.setAttribute(MOBILE_ATTR, 'true');
            // 仅在宿主未启用新版原生抽屉时挂载自定义抽屉状态属性，避免接管原生侧栏轨道
            if (!nativeDrawer && !root.hasAttribute(DRAWER_ATTR)) {
              root.setAttribute(DRAWER_ATTR, 'closed');
            }
          }
          if (touchHeaderMode && !root.hasAttribute(HEADER_ATTR)) {
            root.setAttribute(HEADER_ATTR, 'expanded');
          }
        }
        let style = document.getElementById(STYLE_ID);
        if (!style) {
          style = document.createElement('style');
          style.id = STYLE_ID;
          document.head.appendChild(style);
        }
        style.textContent = `
          html[${HEADER_ATTR}] body {
            --dsh-content-font-size: 15px !important;
            --dsh-code-font-size: 12.5px !important;
            --dsh-terminal-font-size: 13px !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}] [class*="_frame"] {
            grid-template-columns: minmax(0, 1fr) !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}] [class*="_splitRow_"] > [class*="_divider_"],
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}] [class*="_handle"],
          html[${HEADER_ATTR}] [data-width-handle] {
            display: none !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}] [class*="centerCol"] {
            grid-column: 1 / -1 !important;
            grid-row: 1 / 2 !important;
            width: 100% !important;
            max-width: 100vw !important;
            flex: 1 1 100% !important;
            min-width: 0 !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}] [data-rightbar-col] {
            position: fixed !important;
            top: 0 !important;
            right: 0 !important;
            bottom: 0 !important;
            width: 0 !important;
            z-index: 18 !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"],
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}]:not([data-dsh-au-controlled-frame="true"]) aside[data-slot="sidebar"] {
            position: fixed !important;
            top: 0 !important;
            bottom: 0 !important;
            left: 0 !important;
            width: min(82vw, 300px) !important;
            min-width: 240px !important;
            max-width: 300px !important;
            height: 100dvh !important;
            z-index: 9500 !important;
            background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-2, #12151e)) !important;
            border-right: 1px solid var(--dsw-alias-border-l2, #262c3a) !important;
            transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 240ms ease !important;
            will-change: transform;
          }
          html[${MOBILE_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"] > [class*="_root"] {
            width: 100% !important;
            max-width: 100% !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}="closed"]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"],
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}="closed"]:not([data-dsh-au-controlled-frame="true"]) aside[data-slot="sidebar"] {
            transform: translate3d(-104%, 0, 0) !important;
            pointer-events: none !important;
            box-shadow: none !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}="open"]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"],
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}="open"]:not([data-dsh-au-controlled-frame="true"]) aside[data-slot="sidebar"] {
            transform: translate3d(0, 0, 0) !important;
            pointer-events: auto !important;
            box-shadow: 18px 0 48px rgba(0, 0, 0, 0.62) !important;
          }
          html[${MOBILE_ATTR}="true"][${DRAGGING_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"],
          html[${MOBILE_ATTR}="true"][${DRAGGING_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) aside[data-slot="sidebar"] {
            transition: none !important;
            transform: translate3d(var(${DRAWER_OFFSET_VAR}, -104%), 0, 0) !important;
            pointer-events: none !important;
          }
          /* 新版 DSH 原生抽屉预先保留 GPU 合成提示，在触摸侧滑跟手与松手归位期间消除模糊重绘与回弹闪烁 */
          html[${HEADER_ATTR}] [data-sidebar-drawer] [class*="sidebarCol"] {
            will-change: transform;
            backface-visibility: hidden;
            contain: layout style;
          }
          html[${DRAGGING_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) [data-sidebar-drawer] [class*="sidebarCol"] {
            visibility: visible !important;
            opacity: 1 !important;
            z-index: 9500 !important;
            transition: none !important;
            transform: translate3d(var(${DRAWER_OFFSET_VAR}, -100%), 0, 0) !important;
            pointer-events: none !important;
            will-change: transform;
            box-shadow: 18px 0 48px rgba(0, 0, 0, 0.42) !important;
          }
          html[${DRAGGING_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) [data-sidebar-drawer] [data-sidebar-mask] {
            opacity: var(${BACKDROP_OPACITY_VAR}, 0) !important;
            transition: none !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
          }
          html[${SETTLING_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) [data-sidebar-drawer] [class*="sidebarCol"] {
            visibility: visible !important;
            opacity: 1 !important;
            z-index: 9500 !important;
            transition: transform var(${SETTLE_DURATION_VAR}, 180ms) cubic-bezier(0.16, 1, 0.3, 1) !important;
            transform: translate3d(var(${DRAWER_OFFSET_VAR}, -100%), 0, 0) !important;
            pointer-events: none !important;
            will-change: transform;
            box-shadow: 18px 0 48px rgba(0, 0, 0, 0.42) !important;
          }
          html[${SETTLING_ATTR}="true"]:not([data-dsh-au-controlled-frame="true"]) [data-sidebar-drawer] [data-sidebar-mask] {
            opacity: var(${BACKDROP_OPACITY_VAR}, 0) !important;
            transition: opacity var(${SETTLE_DURATION_VAR}, 180ms) ease !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
          }
          html[data-dsh-au-controlled-frame="true"] [class*="_sidebarCol"],
          html[data-dsh-au-controlled-frame="true"] [class*="sidebarCol"],
          html[data-dsh-au-controlled-frame="true"] aside[data-slot="sidebar"],
          html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-trigger,
          html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-backdrop,
          html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-edge-zone {
            display: none !important;
            width: 0 !important;
            min-width: 0 !important;
            max-width: 0 !important;
            pointer-events: none !important;
          }
          /* 手机与平板（含横竖屏）访问 DSH 时隐藏远程 DSH 侧边工作区挂载，仅保留本机与侧载扩展 */
          html[${MOBILE_ATTR}="true"] [class*="_groupSection"]:has([data-row-key^="workspace:dsh-au-remote-ws:"]),
          html[${MOBILE_ATTR}="true"] [data-dsh-au-device-group-header="1"][data-dsh-au-group-key^="remote:"],
          html[${MOBILE_ATTR}="true"] .dsh-au-remote-ws-root,
          html[${MOBILE_ATTR}="true"] [data-dsh-au-remote-workspaces="1"],
          html[${HEADER_ATTR}] [class*="_groupSection"]:has([data-row-key^="workspace:dsh-au-remote-ws:"]),
          html[${HEADER_ATTR}] [data-dsh-au-device-group-header="1"][data-dsh-au-group-key^="remote:"],
          html[${HEADER_ATTR}] .dsh-au-remote-ws-root,
          html[${HEADER_ATTR}] [data-dsh-au-remote-workspaces="1"] {
            display: none !important;
          }
          /* 仅在手机和平板端（含横竖屏）隐藏新版 DSH 右下角卡顿检测浮钮，桌面端完整保留 */
          html[${MOBILE_ATTR}="true"] [data-shell-overlay] button[aria-haspopup="menu"][class*="_launcher"],
          html[${MOBILE_ATTR}="true"] [data-slot="shell.overlay"] button[aria-haspopup="menu"][class*="_launcher"],
          html[${MOBILE_ATTR}="true"] button[aria-haspopup="menu"][aria-label*="Host CPU"],
          html[${MOBILE_ATTR}="true"] button[aria-haspopup="menu"][aria-label*="NodeJS"],
          html[${HEADER_ATTR}] [data-shell-overlay] button[aria-haspopup="menu"][class*="_launcher"],
          html[${HEADER_ATTR}] [data-slot="shell.overlay"] button[aria-haspopup="menu"][class*="_launcher"],
          html[${HEADER_ATTR}] button[aria-haspopup="menu"][aria-label*="Host CPU"],
          html[${HEADER_ATTR}] button[aria-haspopup="menu"][aria-label*="NodeJS"] {
            display: none !important;
            visibility: hidden !important;
            pointer-events: none !important;
          }
          .dsh-au-mobile-trigger {
            position: fixed;
            z-index: 9490;
            width: 34px;
            height: 34px;
            padding: 0;
            border-radius: 10px;
            /* 抽屉悬浮按钮沿用宿主浅/深表面与图标色，拖动和定位逻辑不变。 */
            border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.25));
            background: var(--dsw-alias-bg-layer-1, rgba(18, 21, 30, 0.88));
            color: var(--dsw-alias-label-secondary, #e5e7eb);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: grab;
            touch-action: none;
            user-select: none;
            backdrop-filter: blur(10px);
            box-shadow: 0 5px 16px rgba(0, 0, 0, 0.36);
            transition: opacity 180ms ease, transform 180ms ease, border-color 150ms ease;
            -webkit-tap-highlight-color: transparent;
            -webkit-app-region: no-drag;
          }
          .dsh-au-mobile-trigger:hover {
            background: var(--dsw-alias-interactive-bg-hover-solid, #212838);
            color: var(--dsw-alias-label-primary, #f8fafc);
          }
          .dsh-au-mobile-trigger:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #3b82f6); outline-offset: 2px; }
          .dsh-au-mobile-trigger[data-dragging="true"] {
            cursor: grabbing;
            transition: none;
            transform: scale(1.06);
            border-color: var(--dsw-alias-state-business-primary, rgba(59, 130, 246, 0.65));
          }
          .dsh-au-mobile-trigger[data-long-pressed="true"] {
            transform: scale(0.9);
            border-color: var(--dsw-alias-state-success-primary, #10b981);
            background: var(--dsw-alias-state-success-tertiary, rgba(16, 185, 129, 0.25));
            color: var(--dsw-alias-label-primary, #34d399);
          }
          html[${MOBILE_ATTR}="true"][${DRAWER_ATTR}="open"] .dsh-au-mobile-trigger,
          html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-trigger {
            opacity: 0;
            pointer-events: none;
            transform: scale(0.88);
          }
          .dsh-au-mobile-edge-zone {
            position: fixed;
            left: 0;
            top: 44px;
            bottom: 64px;
            width: 16px;
            z-index: 9480;
            background: transparent;
            touch-action: pan-y;
            -webkit-tap-highlight-color: transparent;
          }
          .dsh-au-mobile-backdrop {
            position: fixed;
            inset: 0;
            z-index: 9485;
            background: rgba(4, 8, 16, 0.56);
            backdrop-filter: blur(2px);
            animation: dsh-au-mobile-fade 180ms ease;
          }
          @keyframes dsh-au-mobile-fade { from { opacity: 0; } to { opacity: 1; } }
          /* 新设备栏已自行适配菜单；旧的 28px 图标压缩样式仅用于非 compact 栏，避免 !important 覆盖文字与宽度。 */
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) {
            padding: 4px 8px !important;
            min-height: 40px !important;
            gap: 6px !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-tabs {
            flex: 1 1 auto !important;
            min-width: 68px !important;
            gap: 5px !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-tab {
            min-height: 28px !important;
            padding: 2px 8px !important;
            gap: 5px !important;
            font-size: 12px !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-tab .dsh-au-badge,
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-action-divider,
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-tool-label {
            display: none !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-actions {
            gap: 3px !important;
            flex: 0 1 auto !important;
            overflow-x: auto !important;
            scrollbar-width: none !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-actions::-webkit-scrollbar {
            display: none !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-action-group {
            gap: 3px !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-topbar:not(.compact-mobile) .dsh-au-icon-btn {
            min-width: 28px !important;
            width: 28px !important;
            height: 28px !important;
            padding: 0 !important;
          }
          html[${HEADER_ATTR}] [data-slot="conversation.header"] > header,
          html[${HEADER_ATTR}] [data-phase] header[class*="_header"],
          html[${HEADER_ATTR}] header:has(> [data-conversation-header-leading]) {
            max-height: 110px !important;
            opacity: 1 !important;
            transform: translateY(0) !important;
            overflow: hidden !important;
            transition: max-height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1) !important;
          }
          html[${HEADER_ATTR}="collapsed"] [data-slot="conversation.header"] > header,
          html[${HEADER_ATTR}="collapsed"] [data-phase] header[class*="_header"],
          html[${HEADER_ATTR}="collapsed"] header:has(> [data-conversation-header-leading]) {
            max-height: 0px !important;
            min-height: 0px !important;
            height: 0px !important;
            padding-top: 0px !important;
            padding-bottom: 0px !important;
            margin: 0px !important;
            border-bottom-width: 0px !important;
            opacity: 0 !important;
            transform: translateY(-100%) !important;
            pointer-events: none !important;
          }
          html[${HEADER_ATTR}] [data-conversation-content],
          html[${HEADER_ATTR}] [data-slot="conversation.content"] {
            --dsh-chat-user-width: 100% !important;
            --dsh-chat-content-width: 100% !important;
            --dsh-composer-card-max-width: 100% !important;
            --dsh-composer-side-clearance: 10px !important;
            --dsh-composer-dock-inset: 2px !important;
          }
          html[${HEADER_ATTR}] [data-conversation-scroll] {
            --dsh-scrollbar-width: 0px !important;
            scrollbar-gutter: auto !important;
            scrollbar-width: none !important;
            margin-right: 0 !important;
          }
          html[${HEADER_ATTR}] [data-conversation-scroll]::-webkit-scrollbar {
            width: 0 !important;
            height: 0 !important;
            display: none !important;
          }
          html[${HEADER_ATTR}] [data-conversation-scroll] [class*="_scroll"]:not([data-input-scroll]) {
            padding-left: 14px !important;
            padding-right: 14px !important;
          }
          html[${HEADER_ATTR}] [data-conversation-scroll] [class*="_column"] {
            max-width: 100% !important;
          }
          /* 原生有序列表 18px 左内边距在 15px 移动端字号下不足以容纳 "1."/"10." 序号，导致序号凸出到左留白外 */
          html[${HEADER_ATTR}] [class*="_markdown"] ol:not(:where(ul, ol) ol) {
            padding-left: 26px !important;
          }
          html[${HEADER_ATTR}] [class*="_composerHero"] {
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 0 20px !important;
            box-sizing: border-box !important;
          }
          html[${MOBILE_ATTR}="true"] [class*="_headline"] {
            font-size: 20px !important;
            line-height: 26px !important;
            gap: 8px !important;
          }
          html[${HEADER_ATTR}] [class*="_heroWorkspaceRow"],
          html[${MOBILE_ATTR}="true"] [class*="_heroWorkspaceRow"] {
            padding: 0 var(--dsh-composer-side-clearance, 10px) !important;
            flex-wrap: wrap !important;
            gap: 4px !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-wb-body {
            grid-template-columns: 1fr !important;
            overflow-y: auto !important;
          }
          html[${MOBILE_ATTR}="true"] .dsh-au-wb-grid {
            grid-template-columns: 1fr !important;
          }
          /* Au 设计系统双维主题（2 套风格 × 明暗模式）移动端抽屉、遮罩、悬浮按钮与头部换皮（消费 --au-ui-* 造型契约并双写防暗色穿透） */
          html[data-au-theme][${MOBILE_ATTR}="true"][${DRAWER_ATTR}]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"],
          html[data-au-theme][${MOBILE_ATTR}="true"][${DRAWER_ATTR}]:not([data-dsh-au-controlled-frame="true"]) aside[data-slot="sidebar"],
          html[data-au-theme][${MOBILE_ATTR}="true"][${DRAWER_ATTR}]:not([data-dsh-au-controlled-frame="true"]) body[data-ds-dark-theme] [class*="sidebarCol"],
          html[data-au-theme][${MOBILE_ATTR}="true"][${DRAWER_ATTR}]:not([data-dsh-au-controlled-frame="true"]) body[data-ds-dark-theme] aside[data-slot="sidebar"] {
            background-color: var(--au-sidebar) !important;
            background-image: var(--au-ui-surface-texture) !important;
            background-size: var(--au-ui-surface-texture-size) !important;
            border-right-color: var(--au-line-strong) !important;
            border-top-right-radius: var(--au-ui-radius-sheet) !important;
            border-bottom-right-radius: var(--au-ui-radius-sheet) !important;
            color: var(--au-ink) !important;
          }
          html[data-au-theme][${MOBILE_ATTR}="true"][${DRAWER_ATTR}="open"]:not([data-dsh-au-controlled-frame="true"]) [class*="sidebarCol"],
          html[data-au-theme][${MOBILE_ATTR}="true"][${DRAWER_ATTR}="open"]:not([data-dsh-au-controlled-frame="true"]) aside[data-slot="sidebar"] {
            box-shadow: var(--au-shadow-sheet), var(--au-ui-card-inset) !important;
          }
          html[data-au-theme] .dsh-au-mobile-backdrop {
            background: var(--au-surface-scrim);
          }
          html[data-au-theme] .dsh-au-mobile-trigger,
          html[data-au-theme] body[data-ds-dark-theme] .dsh-au-mobile-trigger {
            border: var(--au-ui-card-border);
            background: var(--au-panel);
            color: var(--au-sub);
            box-shadow: var(--au-ui-card-shadow);
            border-radius: var(--au-ui-radius-btn);
            transition: var(--au-ui-transition-press), var(--au-ui-transition-state);
          }
          html[data-au-theme] .dsh-au-mobile-trigger:hover,
          html[data-au-theme] body[data-ds-dark-theme] .dsh-au-mobile-trigger:hover {
            background: var(--au-surface2);
            color: var(--au-ink);
            border-color: var(--au-accent);
            box-shadow: var(--au-shadow-pop), var(--au-ui-card-inset);
          }
          html[data-au-theme] .dsh-au-mobile-trigger:active,
          html[data-au-theme] body[data-ds-dark-theme] .dsh-au-mobile-trigger:active {
            transform: scale(var(--au-ui-press-scale));
          }
          html[data-au-theme] .dsh-au-mobile-trigger:focus-visible,
          html[data-au-theme] body[data-ds-dark-theme] .dsh-au-mobile-trigger:focus-visible {
            outline: none;
            border-color: var(--au-border-focus);
            box-shadow: var(--au-ui-focus-ring), var(--au-ui-card-shadow);
          }
          html[data-au-theme] .dsh-au-mobile-trigger[data-dragging="true"] {
            border-color: var(--au-accent);
            color: var(--au-accent);
          }
          html[data-au-theme] .dsh-au-mobile-trigger[data-long-pressed="true"] {
            border-color: var(--au-ok);
            background: var(--au-ok-soft);
            color: var(--au-ok);
          }
          html[data-au-theme][${HEADER_ATTR}] [data-slot="conversation.header"] > header,
          html[data-au-theme][${HEADER_ATTR}] [data-phase] header[class*="_header"],
          html[data-au-theme][${HEADER_ATTR}] header:has(> [data-conversation-header-leading]) {
            background: color-mix(in srgb, var(--au-sidebar) 88%, transparent);
            backdrop-filter: var(--au-ui-topbar-blur);
            -webkit-backdrop-filter: var(--au-ui-topbar-blur);
            border-bottom: 1px var(--au-ui-divider-style) var(--au-ui-divider-color);
            color: var(--au-ink);
            letter-spacing: var(--au-ui-title-tracking);
          }
          @media (prefers-reduced-motion: reduce) {
            html[data-au-theme] .dsh-au-mobile-trigger { transition: none !important; transform: none !important; }
          }
        `;
      }

      /** 仿 DeepSeek App 左上角双横线侧栏唤起图标。 */
      function DrawerTriggerIcon() {
        return h(
          'svg',
          { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2.5 }),
          h('line', { x1: 9, y1: 4, x2: 9, y2: 20 }),
          h('line', { x1: 13, y1: 9, x2: 17, y2: 9 }),
          h('line', { x1: 13, y1: 13, x2: 16, y2: 13 })
        );
      }

      const composerActivationResetters = new WeakMap();

      /** 主动失焦当前处于对话输入区内的焦点元素，并重置用户激活态以收起移动端软键盘。 */
      function blurActiveComposer(doc = typeof document !== 'undefined' ? document : null) {
        if (doc) {
          const resetters = composerActivationResetters.get(doc);
          if (resetters) {
            for (const reset of resetters) {
              try { reset(); } catch {}
            }
          }
        }
        const active = doc?.activeElement;
        if (active && typeof active.closest === 'function' && active.closest('[data-composer-seat]')) {
          try { active.blur?.(); } catch {}
        }
      }

      /**
       * 拦截移动端切换会话或首屏挂载时 Lexical 对 [data-composer-seat] 的自动 focus() 调用：
       * 采用用户激活态（composerActivatedByUser）：仅在用户主动点击输入区后放行聚焦，
       * 语音输入法切换录音浮层或停顿数秒后重新聚焦均保持激活态不被误踢，
       * 仅当点击输入区外部、显式调用 blurActiveComposer() 或路由/会话切换时才恢复拦截。
       */
      function installComposerFocusGuard(win = typeof window !== 'undefined' ? window : null, options = {}) {
        if (!win || !win.document || !win.HTMLElement?.prototype) return () => {};
        const doc = win.document;
        let composerActivatedByUser = false;

        const readRouteKey = () => {
          const loc = win.location;
          if (!loc) return '';
          if (typeof loc.pathname === 'string' || typeof loc.search === 'string' || typeof loc.hash === 'string') {
            return `${loc.pathname || ''}${loc.search || ''}${loc.hash || ''}`;
          }
          return typeof loc.href === 'string' ? loc.href : '';
        };
        const readSessionId = () => {
          if (typeof options?.getSessionId !== 'function') return '';
          try {
            return String(options.getSessionId() || '');
          } catch {
            return '';
          }
        };

        let lastRouteKey = readRouteKey();
        let lastSessionId = readSessionId();

        const resetActivation = () => {
          composerActivatedByUser = false;
        };
        const syncRouteAndSession = () => {
          const nextRouteKey = readRouteKey();
          if (nextRouteKey !== lastRouteKey) {
            lastRouteKey = nextRouteKey;
            composerActivatedByUser = false;
          }
          const nextSessionId = readSessionId();
          if (nextSessionId !== lastSessionId) {
            lastSessionId = nextSessionId;
            composerActivatedByUser = false;
          }
        };

        let resetters = composerActivationResetters.get(doc);
        if (!resetters) {
          resetters = new Set();
          composerActivationResetters.set(doc, resetters);
        }
        resetters.add(resetActivation);

        const isAllowed = () => {
          syncRouteAndSession();
          return composerActivatedByUser;
        };
        const isMobileActive = () => (
          doc.documentElement?.getAttribute(MOBILE_ATTR) === 'true'
          || doc.documentElement?.hasAttribute(HEADER_ATTR)
        );
        const resolveElement = (el) => (el && typeof el.closest === 'function' ? el : el?.parentElement || null);
        const isComposerNode = (el) => {
          const node = resolveElement(el);
          return Boolean(node && typeof node.closest === 'function' && node.closest('[data-composer-seat]'));
        };

        const markUserTap = (event) => {
          syncRouteAndSession();
          const target = event?.target;
          if (isComposerNode(target)) {
            composerActivatedByUser = true;
          } else {
            composerActivatedByUser = false;
          }
        };

        const keepComposerActive = (event) => {
          syncRouteAndSession();
          if (composerActivatedByUser && isComposerNode(event?.target)) {
            composerActivatedByUser = true;
          }
        };

        const onRouteChange = () => {
          lastRouteKey = readRouteKey();
          lastSessionId = readSessionId();
          composerActivatedByUser = false;
        };

        const proto = win.HTMLElement.prototype;
        const origFocus = proto.focus;
        const patchedFocus = function patchedComposerFocus(...args) {
          if (isMobileActive() && isComposerNode(this) && !isAllowed()) {
            return;
          }
          return origFocus.apply(this, args);
        };
        proto.focus = patchedFocus;

        const onFocusIn = (event) => {
          if (!isMobileActive()) return;
          const target = event?.target;
          if (isComposerNode(target) && !isAllowed()) {
            try { target.blur?.(); } catch {}
          }
        };

        const activityEvents = ['input', 'beforeinput', 'compositionstart', 'compositionupdate', 'compositionend', 'keydown'];
        doc.addEventListener('pointerdown', markUserTap, true);
        doc.addEventListener('touchstart', markUserTap, { capture: true, passive: true });
        doc.addEventListener('focusin', onFocusIn, true);
        for (const evType of activityEvents) {
          doc.addEventListener(evType, keepComposerActive, true);
        }

        const hasWinEvents = typeof win.addEventListener === 'function' && typeof win.removeEventListener === 'function';
        if (hasWinEvents) {
          win.addEventListener('popstate', onRouteChange);
          win.addEventListener('hashchange', onRouteChange);
        }

        const history = win.history;
        const origPushState = typeof history?.pushState === 'function' ? history.pushState : null;
        const origReplaceState = typeof history?.replaceState === 'function' ? history.replaceState : null;
        const patchedPushState = origPushState ? function patchedComposerPushState(...args) {
          const prevKey = readRouteKey();
          const ret = origPushState.apply(this, args);
          if (readRouteKey() !== prevKey) onRouteChange();
          return ret;
        } : null;
        const patchedReplaceState = origReplaceState ? function patchedComposerReplaceState(...args) {
          const prevKey = readRouteKey();
          const ret = origReplaceState.apply(this, args);
          if (readRouteKey() !== prevKey) onRouteChange();
          return ret;
        } : null;
        if (patchedPushState) history.pushState = patchedPushState;
        if (patchedReplaceState) history.replaceState = patchedReplaceState;

        return () => {
          resetters.delete(resetActivation);
          if (proto.focus === patchedFocus) {
            proto.focus = origFocus;
          }
          if (patchedPushState && history.pushState === patchedPushState) {
            history.pushState = origPushState;
          }
          if (patchedReplaceState && history.replaceState === patchedReplaceState) {
            history.replaceState = origReplaceState;
          }
          doc.removeEventListener('pointerdown', markUserTap, true);
          doc.removeEventListener('touchstart', markUserTap, true);
          doc.removeEventListener('focusin', onFocusIn, true);
          for (const evType of activityEvents) {
            doc.removeEventListener(evType, keepComposerActive, true);
          }
          if (hasWinEvents) {
            win.removeEventListener('popstate', onRouteChange);
            win.removeEventListener('hashchange', onRouteChange);
          }
        };
      }

      /**
       * 拦截移动端输入框的键盘换行键（Enter），防止误触发直接发送：
       * 在移动端软键盘中，换行键派发的是普通 Enter 键（shiftKey=false），
       * 默认会被 DSH 的 KEY_ENTER_COMMAND 捕获并调用 handlers.submit() 发送消息。
       * 在捕获阶段拦截输入区内的 Enter 键：
       * 1. 将 shiftKey 代理为 true，并清理 ctrlKey/metaKey；
       * 2. DSH 的命令处理器检测到 shiftKey=true 会主动放行（return false），不触发提交；
       * 3. 从而交由 Lexical 默认的换行逻辑（INSERT_LINE_BREAK_COMMAND）在光标处插入换行，
       *    实现「换行键只换行不发送，只能点击界面按钮发送」的移动端交互。
       */
      function installMobileComposerEnterKeyHandler(win = typeof window !== 'undefined' ? window : null) {
        if (!win || !win.document) return () => {};
        const doc = win.document;

        const isMobileActive = () => (
          doc.documentElement?.getAttribute(MOBILE_ATTR) === 'true'
          || doc.documentElement?.hasAttribute(HEADER_ATTR)
          || isMobileViewport(win.innerWidth, win)
        );

        const isComposerNode = (el) => Boolean(
          el && (
            (typeof el.closest === 'function' && el.closest('[data-composer-seat]'))
            || el.getAttribute?.('data-composer-seat')
          )
        );

        const onKeyDown = (event) => {
          if (!event) return;
          const key = event.key || event.code;
          const isEnter = key === 'Enter' || event.keyCode === 13 || event.which === 13;
          if (!isEnter) return;

          if (!isMobileActive()) return;

          const target = event.target || doc.activeElement;
          if (!isComposerNode(target)) return;

          // 移动端输入框内按 Enter：改写修饰键，使 DSH 判定为 Shift+Enter（换行）并拒绝提交
          try {
            Object.defineProperty(event, 'shiftKey', {
              get: () => true,
              configurable: true,
            });
          } catch {}

          try {
            Object.defineProperty(event, 'ctrlKey', {
              get: () => false,
              configurable: true,
            });
          } catch {}

          try {
            Object.defineProperty(event, 'metaKey', {
              get: () => false,
              configurable: true,
            });
          } catch {}

          if (typeof event.getModifierState === 'function') {
            const orig = event.getModifierState.bind(event);
            try {
              Object.defineProperty(event, 'getModifierState', {
                value: (mod) => {
                  if (mod === 'Shift') return true;
                  if (mod === 'Control' || mod === 'Meta') return false;
                  return orig(mod);
                },
                configurable: true,
              });
            } catch {}
          }
        };

        doc.addEventListener('keydown', onKeyDown, true);

        return () => {
          doc.removeEventListener('keydown', onKeyDown, true);
        };
      }

      /** 读取节点当前计算后的水平位移（px），用于打断抽屉回弹动画时无缝接管当前位置。 */
      function readComputedTranslateX(el) {
        if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
        try {
          const tx = window.getComputedStyle(el).transform;
          if (!tx || tx === 'none') return 0;
          const m3d = tx.match(/^matrix3d\((.+)\)$/);
          if (m3d) {
            const parts = m3d[1].split(',');
            const val = Number.parseFloat(parts[12]);
            return Number.isFinite(val) ? val : null;
          }
          const m2d = tx.match(/^matrix\((.+)\)$/);
          if (m2d) {
            const parts = m2d[1].split(',');
            const val = Number.parseFloat(parts[4]);
            return Number.isFinite(val) ? val : null;
          }
        } catch {}
        return null;
      }

      /** 同步 html 根节点上的竖屏抽屉属性与全向触屏顶部栏折叠属性，卸载或切回桌面端时完整清理。 */
      function syncDocumentDrawerState(isDrawerMode, drawerOpen, isTouchHeaderMode = isDrawerMode, headerCollapsed = false, isNarrowMobile = isDrawerMode) {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;
        if (!isDrawerMode) {
          // 若宿主使用新版原生抽屉，仍保留窄屏排版属性但彻底移除自定义抽屉控制属性，防止接管侧栏或触发遮罩错位
          if (isNarrowMobile) {
            root.setAttribute(MOBILE_ATTR, 'true');
          } else {
            root.removeAttribute(MOBILE_ATTR);
          }
          root.removeAttribute(DRAWER_ATTR);
          if (!isNarrowMobile && !isTouchHeaderMode) {
            root.removeAttribute(DRAGGING_ATTR);
            root.removeAttribute(SETTLING_ATTR);
            root.style.removeProperty(DRAWER_OFFSET_VAR);
            root.style.removeProperty(BACKDROP_OPACITY_VAR);
          }
        } else {
          root.setAttribute(MOBILE_ATTR, 'true');
          root.setAttribute(DRAWER_ATTR, drawerOpen ? 'open' : 'closed');
        }
        if (!isTouchHeaderMode) {
          root.removeAttribute(HEADER_ATTR);
        } else {
          root.setAttribute(HEADER_ATTR, headerCollapsed ? 'collapsed' : 'expanded');
        }
      }

      /** 移动端抽屉与手势控制器：竖屏启用侧边栏抽屉与可拖动悬浮按钮，新版原生抽屉与横屏折叠侧栏均支持侧滑拉出。 */
      function MobileDrawerShell({ ensureHostSidebarExpanded, ensureHostSidebarCollapsed, hostStartSession }) {
        const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? isMobileViewport(window.innerWidth, window) : false));
        const [isDrawerMode, setIsDrawerMode] = useState(() => (typeof window !== 'undefined' ? isPortraitDrawerMode(window.innerWidth, window.innerHeight, window) : false));
        const [nativeDrawer, setNativeDrawer] = useState(() => (typeof document !== 'undefined' ? hasNativeSidebarDrawer(document) : false));
        const [remoteDshActive, setRemoteDshActive] = useState(() => (typeof document !== 'undefined' ? isRemoteDshActive(document) : false));
        const [drawerOpen, setDrawerOpen] = useState(false);
        const [headerCollapsed, setHeaderCollapsed] = useState(false);
        const [customTriggerPos, setCustomTriggerPos] = useState(readSavedTriggerPosition);
        const [defaultTriggerPos, setDefaultTriggerPos] = useState(() => (
          typeof window !== 'undefined'
            ? getDefaultTriggerPosition(window.innerWidth, window.innerHeight)
            : { top: 628, left: DEFAULT_TRIGGER_LEFT }
        ));
        const gestureRef = useRef(null);
        const triggerDragRef = useRef(null);
        const longPressTimerRef = useRef(null);
        const suppressTriggerClickRef = useRef(false);
        // 记录未被软键盘压缩的视口；键盘收起后据此恢复按钮原有坐标。
        const stableViewportRef = useRef({
          width: typeof window !== 'undefined' ? window.innerWidth : 375,
          height: typeof window !== 'undefined' ? window.innerHeight : 812,
        });

        const clearLongPressTimer = useCallback(() => {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }, []);

        useEffect(() => {
          if (!customTriggerPos) return;
          try { localStorage.setItem(TRIGGER_POSITION_STORAGE_KEY, JSON.stringify(customTriggerPos)); } catch {}
        }, [customTriggerPos]);

        useEffect(() => {
          ensureMobileStyles();
          blurActiveComposer();
          let refreshRaf = 0;
          const runRefreshPositions = () => {
            // 软键盘打开期间 visual viewport 会变矮；不得把临时高度写回拖拽位置，
            // 否则键盘收起后按钮会永久停在被顶高的位置。
            if (isSoftKeyboardViewport(window, stableViewportRef.current)) return;
            stableViewportRef.current = { width: window.innerWidth, height: window.innerHeight };
            const nextMobile = isMobileViewport(window.innerWidth, window);
            const nextDrawer = isPortraitDrawerMode(window.innerWidth, window.innerHeight, window);
            const nextNativeDrawer = hasNativeSidebarDrawer(document);
            setNativeDrawer((prev) => {
              if (prev !== nextNativeDrawer && nextNativeDrawer) setDrawerOpen(false);
              return prev === nextNativeDrawer ? prev : nextNativeDrawer;
            });
            const nextDefaultPos = getDefaultTriggerPosition(window.innerWidth, window.innerHeight);
            setDefaultTriggerPos((prev) => (
              prev && prev.top === nextDefaultPos.top && prev.left === nextDefaultPos.left ? prev : nextDefaultPos
            ));
            setCustomTriggerPos((prev) => {
              if (!prev) return null;
              const next = clampTriggerPosition(prev, window.innerWidth, window.innerHeight);
              return next.top === prev.top && next.left === prev.left ? prev : next;
            });
            setIsDrawerMode((prev) => {
              if (prev !== nextDrawer && !nextDrawer) setDrawerOpen(false);
              return prev === nextDrawer ? prev : nextDrawer;
            });
            setIsMobile((prev) => {
              if (prev !== nextMobile && !nextMobile) {
                setDrawerOpen(false);
                setHeaderCollapsed(false);
              }
              return prev === nextMobile ? prev : nextMobile;
            });
          };
          const refreshPositions = () => {
            if (isSoftKeyboardViewport(window, stableViewportRef.current)) return;
            if (refreshRaf) return;
            if (typeof window.requestAnimationFrame === 'function') {
              refreshRaf = window.requestAnimationFrame(() => {
                refreshRaf = 0;
                runRefreshPositions();
              });
            } else {
              runRefreshPositions();
            }
          };
          runRefreshPositions();
          const timer = setTimeout(runRefreshPositions, 180);
          const visualViewport = window.visualViewport;
          window.addEventListener('resize', refreshPositions);
          visualViewport?.addEventListener('resize', refreshPositions);
          return () => {
            clearTimeout(timer);
            if (refreshRaf && typeof window.cancelAnimationFrame === 'function') {
              window.cancelAnimationFrame(refreshRaf);
              refreshRaf = 0;
            }
            window.removeEventListener('resize', refreshPositions);
            visualViewport?.removeEventListener('resize', refreshPositions);
            syncDocumentDrawerState(false, false, false, false, false);
          };
        }, []);

        const controlledFrame = typeof isControlledFrame === 'function' && isControlledFrame();
        const customDrawerActive = isDrawerMode && !nativeDrawer;
        const prevRemoteActiveRef = useRef(remoteDshActive);

        useEffect(() => {
          syncDocumentDrawerState(customDrawerActive, controlledFrame ? false : drawerOpen, isMobile, headerCollapsed, isDrawerMode);
          if (!isMobile) return undefined;
          let observedStageEl = null;
          let stageObserver = null;
          const syncStageObserver = () => {
            if (!stageObserver) return;
            const stageEl = document.querySelector?.('.dsh-au-stage') || null;
            if (stageEl === observedStageEl) return;
            stageObserver.disconnect();
            observedStageEl = stageEl;
            if (stageEl) {
              stageObserver.observe(stageEl, { attributes: true, attributeFilter: ['style'] });
            }
          };
          const syncRemoteAndSidebar = () => {
            syncStageObserver();
            const nextRemoteActive = isRemoteDshActive(document);
            const nextNativeDrawer = hasNativeSidebarDrawer(document);
            if (prevRemoteActiveRef.current !== nextRemoteActive) {
              prevRemoteActiveRef.current = nextRemoteActive;
              setDrawerOpen(false);
            }
            setRemoteDshActive((prev) => (prev === nextRemoteActive ? prev : nextRemoteActive));
            setNativeDrawer((prev) => {
              if (prev !== nextNativeDrawer && nextNativeDrawer) setDrawerOpen(false);
              return prev === nextNativeDrawer ? prev : nextNativeDrawer;
            });
            if (controlledFrame || nextNativeDrawer) return;
            if (!isDrawerMode) return;
            // 仅在旧版宿主（无原生抽屉）的竖屏抽屉模式下保持 SidebarRoot 为 wide 渲染态；新版原生抽屉由宿主自行管理折叠状态
            if (document.querySelector('[data-sidebar-collapsed]')) {
              ensureHostSidebarExpanded();
            }
          };
          syncRemoteAndSidebar();
          if (typeof MutationObserver === 'undefined') return undefined;
          let syncRaf = 0;
          let syncTimer = null;
          const flushSync = () => {
            syncRaf = 0;
            syncTimer = null;
            syncRemoteAndSidebar();
          };
          const scheduleSync = () => {
            if (syncRaf || syncTimer) return;
            if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
              syncRaf = window.requestAnimationFrame(flushSync);
            } else {
              syncTimer = setTimeout(flushSync, 100);
            }
          };
          stageObserver = new MutationObserver(scheduleSync);
          syncStageObserver();
          const observer = new MutationObserver(scheduleSync);
          observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-dsh-au-remote-active'],
          });
          observer.observe(document.body, {
            attributes: true,
            childList: true,
            subtree: true,
            attributeFilter: ['data-sidebar-drawer', 'data-sidebar-collapsed'],
          });
          return () => {
            if (syncRaf && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
              window.cancelAnimationFrame(syncRaf);
              syncRaf = 0;
            }
            if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
            observer.disconnect();
            stageObserver.disconnect();
          };
        }, [isDrawerMode, customDrawerActive, controlledFrame, drawerOpen, isMobile, headerCollapsed, ensureHostSidebarExpanded]);

        const openDrawer = useCallback(() => {
          blurActiveComposer();
          ensureHostSidebarExpanded();
          setDrawerOpen(true);
        }, [ensureHostSidebarExpanded]);

        const closeDrawer = useCallback(() => {
          blurActiveComposer();
          setDrawerOpen(false);
        }, []);

        const activeTriggerPos = customTriggerPos || defaultTriggerPos;

        const startTriggerDrag = useCallback((event) => {
          if (event.button !== undefined && event.button !== 0) return;
          event.stopPropagation();
          const btnEl = event.currentTarget;
          btnEl.setPointerCapture?.(event.pointerId);
          btnEl.setAttribute('data-dragging', 'true');
          const clamped = clampTriggerPosition(activeTriggerPos, window.innerWidth, window.innerHeight);
          triggerDragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            origin: clamped,
            moved: false,
            longPressed: false,
          };
          clearLongPressTimer();
          longPressTimerRef.current = setTimeout(() => {
            longPressTimerRef.current = null;
            const currentDrag = triggerDragRef.current;
            if (!currentDrag || currentDrag.moved) return;
            currentDrag.longPressed = true;
            suppressTriggerClickRef.current = true;
            btnEl.removeAttribute('data-dragging');
            btnEl.setAttribute('data-long-pressed', 'true');
            setTimeout(() => btnEl.removeAttribute('data-long-pressed'), 280);
            try { navigator.vibrate?.(18); } catch {}
            blurActiveComposer();
            setHeaderCollapsed(false);
            setDrawerOpen(false);
            triggerNewSession(hostStartSession);
          }, LONG_PRESS_DELAY_MS);
        }, [activeTriggerPos, clearLongPressTimer, hostStartSession]);

        const moveTriggerDrag = useCallback((event) => {
          const drag = triggerDragRef.current;
          if (!drag || drag.pointerId !== event.pointerId || drag.longPressed) return;
          const dx = event.clientX - drag.startX;
          const dy = event.clientY - drag.startY;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
            drag.moved = true;
            clearLongPressTimer();
            event.preventDefault();
          }
          setCustomTriggerPos(clampTriggerPosition({
            top: drag.origin.top + dy,
            left: drag.origin.left + dx,
          }, window.innerWidth, window.innerHeight));
        }, [clearLongPressTimer]);

        const endTriggerDrag = useCallback((event) => {
          clearLongPressTimer();
          const drag = triggerDragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          triggerDragRef.current = null;
          suppressTriggerClickRef.current = drag.moved || drag.longPressed;
          event.currentTarget.removeAttribute('data-dragging');
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }, [clearLongPressTimer]);

        // 绑定左右触摸滑动手势（右滑拉开、左滑收起）、上下滑/滚动折叠顶部栏及侧边栏会话点击自动收起
        useEffect(() => {
          if (!isMobile) return undefined;
          const root = document.documentElement;
          const scrollPositions = new WeakMap();

          const onScrollCapture = (event) => {
            if (drawerOpen) return;
            const scroller = event?.target;
            if (!(scroller instanceof Element)) return;
            if (scroller.closest('[class*="sidebarCol"], aside[data-slot="sidebar"], [role="dialog"], .dsh-au-mask, [data-composer-seat]')) {
              return;
            }
            if (!scroller.matches('[data-conversation-scroll], [class*="_scrollBody"], [class*="_scroll"]')) {
              return;
            }
            const nextTop = scroller.scrollTop;
            const prevTop = scrollPositions.has(scroller) ? scrollPositions.get(scroller) : nextTop;
            const res = evaluateScrollHeaderState({
              headerCollapsed,
              prevScrollTop: prevTop,
              nextScrollTop: nextTop,
            });
            if (res.triggered || Math.abs(nextTop - prevTop) >= HEADER_SCROLL_DELTA_PX || nextTop <= 6) {
              scrollPositions.set(scroller, nextTop);
            }
            if (res.triggered) {
              setHeaderCollapsed(res.nextCollapsed);
            }
          };

          const swipeMode = resolveSwipeDrawerMode({ isMobile, customDrawerActive, nativeDrawer });
          let settleCleanup = null;

          const clearSettling = () => {
            if (typeof settleCleanup === 'function') {
              const fn = settleCleanup;
              settleCleanup = null;
              fn();
            }
          };

          const resolveDrawerEls = (mode) => {
            const sidebarEl = mode === 'native-drawer'
              ? document.querySelector('[data-sidebar-drawer] [class*="sidebarCol"]')
              : document.querySelector('[class*="sidebarCol"], aside[data-slot="sidebar"]');
            const maskEl = mode === 'native-drawer'
              ? document.querySelector('[data-sidebar-drawer] [data-sidebar-mask]')
              : document.querySelector('.dsh-au-mobile-backdrop');
            return { sidebarEl, maskEl };
          };

          const writeDrawerOffset = (sidebarEl, maskEl, translateXPx, drawerWidth) => {
            const txVal = `${Math.round(translateXPx * 10) / 10}px`;
            const progress = drawerWidth > 0
              ? Math.max(0, Math.min(1, (drawerWidth + translateXPx) / drawerWidth))
              : 0;
            const opacityVal = progress.toFixed(3);
            if (sidebarEl?.style?.setProperty) {
              sidebarEl.style.setProperty(DRAWER_OFFSET_VAR, txVal);
            } else {
              root.style.setProperty(DRAWER_OFFSET_VAR, txVal);
            }
            if (maskEl?.style?.setProperty) {
              maskEl.style.setProperty(BACKDROP_OPACITY_VAR, opacityVal);
            }
          };

          const clearDrawerVars = (sidebarEl, maskEl) => {
            sidebarEl?.style?.removeProperty?.(DRAWER_OFFSET_VAR);
            sidebarEl?.style?.removeProperty?.(SETTLE_DURATION_VAR);
            maskEl?.style?.removeProperty?.(BACKDROP_OPACITY_VAR);
            maskEl?.style?.removeProperty?.(SETTLE_DURATION_VAR);
            root.style.removeProperty(DRAWER_OFFSET_VAR);
            root.style.removeProperty(BACKDROP_OPACITY_VAR);
          };

          const onTouchStart = (event) => {
            if (!event.touches || event.touches.length !== 1) return;
            const touch = event.touches[0];
            const target = event.target instanceof Element ? event.target : null;
            // Todo 面板自身需要接收 Pointer 拖拽和列表滚动；不让抽屉手势并发抢占该触摸序列。
            if (target?.closest('.dsh-au-mobile-trigger, .dsh-au-todo-dock, .dsh-au-todo-capsule')) return;
            const inSidebar = Boolean(target?.closest('[class*="sidebarCol"], aside[data-slot="sidebar"]'));
            const inBlockedOverlay = Boolean(target?.closest('[role="dialog"], .dsh-au-mask, [data-composer-seat], [data-rightbar-col]'));
            const inSidebarOrModal = inSidebar || inBlockedOverlay;
            // 实时检测原生抽屉节点，防止首屏异步挂载后状态尚未刷新的瞬时漏判
            const liveMode = controlledFrame
              ? swipeMode
              : resolveSwipeDrawerMode({
                  isMobile,
                  customDrawerActive,
                  nativeDrawer: nativeDrawer || hasNativeSidebarDrawer(document),
                });
            const initialOpen = controlledFrame
              ? false
              : (liveMode === 'custom' ? drawerOpen : isNativeSidebarExpanded(document));
            const drawerWidth = liveMode === 'native-drawer'
              ? getNativeSidebarWidth(document, window.innerWidth)
              : getDrawerWidth(window.innerWidth);
            const { sidebarEl, maskEl } = resolveDrawerEls(liveMode);
            const wasSettling = root.hasAttribute(SETTLING_ATTR);
            let virtualStartX = touch.clientX;
            let caughtMidSlide = false;
            if (wasSettling && liveMode === 'native-drawer' && sidebarEl) {
              const currentTx = readComputedTranslateX(sidebarEl);
              clearSettling();
              if (Number.isFinite(currentTx) && currentTx > -drawerWidth + 2 && currentTx < -2) {
                caughtMidSlide = true;
                virtualStartX = initialOpen
                  ? touch.clientX - currentTx
                  : touch.clientX - (drawerWidth + currentTx);
              }
            } else {
              clearSettling();
            }
            const now = Date.now();
            // 展开态或左边缘起始触摸无需测量 scrollWidth，避免触碰即触发同步布局查询
            const inScrollable = (!initialOpen && touch.clientX > EDGE_SWIPE_ZONE_PX)
              ? isHorizontalScrollTarget(target)
              : false;
            gestureRef.current = {
              startX: virtualStartX,
              rawStartX: touch.clientX,
              startY: touch.clientY,
              anchorY: touch.clientY,
              lastX: touch.clientX,
              lastTime: now,
              velocityX: 0,
              drawerWidth,
              sidebarEl,
              maskEl,
              lastTranslateXPx: initialOpen ? 0 : -drawerWidth,
              expandedRequested: false,
              inScrollable,
              inSidebar,
              inBlockedOverlay,
              inSidebarOrModal,
              mode: liveMode,
              initialOpen,
              lockedVertical: false,
              active: caughtMidSlide,
              shouldOpen: initialOpen,
            };
            if (caughtMidSlide && sidebarEl?.style?.setProperty) {
              root.setAttribute(DRAGGING_ATTR, 'true');
              const currentTx = initialOpen
                ? touch.clientX - virtualStartX
                : -drawerWidth + (touch.clientX - virtualStartX);
              gestureRef.current.lastTranslateXPx = currentTx;
              writeDrawerOffset(sidebarEl, maskEl, currentTx, drawerWidth);
            }
          };

          const applyDragFrame = (g, tx) => {
            g.lastTranslateXPx = tx;
            if (g.mode === 'custom') {
              if (!drawerOpen && !g.expandedRequested) {
                g.expandedRequested = true;
                ensureHostSidebarExpanded();
              }
              root.setAttribute(DRAGGING_ATTR, 'true');
              writeDrawerOffset(g.sidebarEl, g.maskEl, tx, g.drawerWidth);
            } else if (g.mode === 'native-drawer') {
              root.setAttribute(DRAGGING_ATTR, 'true');
              writeDrawerOffset(g.sidebarEl, g.maskEl, tx, g.drawerWidth);
            }
          };

          const onTouchMove = (event) => {
            const g = gestureRef.current;
            if (!g || !event.touches || event.touches.length !== 1) return;
            const touch = event.touches[0];
            const now = Date.now();
            const dt = now - g.lastTime;
            if (dt > 0 && dt <= 120) {
              const instantVx = (touch.clientX - g.lastX) / dt;
              g.velocityX = g.velocityX * 0.45 + instantVx * 0.55;
            } else if (dt > 120) {
              g.velocityX = 0;
            }
            g.lastX = touch.clientX;
            g.lastTime = now;

            const dx = touch.clientX - g.startX;
            const absDx = Math.abs(dx);
            const absDy = Math.abs(touch.clientY - g.startY);
            // 先判定是否属于明显的纵向滚动，锁定后不再中途误触发水平侧滑拉出侧边栏；左边缘热区适度放宽纵向容忍度
            const edgeZone = !g.initialOpen && g.rawStartX <= EDGE_SWIPE_ZONE_PX;
            if (!g.active && !g.lockedVertical) {
              const lockDist = edgeZone ? 20 : 16;
              const lockRatio = edgeZone ? 1.5 : 1.35;
              if (absDy >= lockDist && absDy > absDx * lockRatio) {
                g.lockedVertical = true;
              }
            }
            const allowHorizontal = g.active || (
              !g.lockedVertical
              && g.mode !== 'none'
              && (
                g.initialOpen
                  // 平板横屏常驻侧栏仅允许在侧边栏内部左滑收起，避免正文区误关；抽屉态允许任意位置左滑收起
                  ? (g.mode !== 'native-collapsible' || g.inSidebar)
                  // 弹窗、输入框或右侧栏内滑动不拉出侧栏（最左边缘热区仍放行）
                  : (!g.inBlockedOverlay || g.rawStartX <= EDGE_SWIPE_ZONE_PX)
              )
            );
            // 刚出现明确横向拉动意图时提前拦截默认滚动，避免浏览器在跨越 5px 前抢占触摸序列
            let touchPrevented = false;
            if (!g.active && allowHorizontal && absDx >= 3 && absDx > absDy && (g.initialOpen ? dx < 0 : (dx > 0 && (edgeZone || !g.inScrollable)))) {
              if (event.cancelable && typeof event.preventDefault === 'function') {
                event.preventDefault();
                touchPrevented = true;
              }
            }
            const res = allowHorizontal
              ? evaluateSwipeGesture({
                  drawerOpen: controlledFrame ? false : g.initialOpen,
                  startX: g.startX,
                  startY: g.startY,
                  currentX: touch.clientX,
                  currentY: touch.clientY,
                  drawerWidth: g.drawerWidth,
                  inScrollable: g.inScrollable,
                  locked: g.active,
                  velocityX: g.velocityX,
                })
              : { active: false, translateXPx: 0, shouldOpen: g.initialOpen };
            if (!res.active && !g.active) {
              if (!g.initialOpen && !g.inSidebarOrModal) {
                const vRes = evaluateVerticalHeaderSwipe({
                  headerCollapsed,
                  startX: g.startX,
                  startY: g.anchorY,
                  currentX: touch.clientX,
                  currentY: touch.clientY,
                });
                if (vRes.triggered) {
                  g.anchorY = touch.clientY;
                  setHeaderCollapsed(vRes.nextCollapsed);
                }
              }
              return;
            }
            g.active = true;
            g.shouldOpen = res.shouldOpen;
            if (!touchPrevented && event.cancelable && typeof event.preventDefault === 'function') {
              event.preventDefault();
            }
            if (controlledFrame) {
              try {
                window.parent?.postMessage({
                  source: 'dsh-au',
                  type: 'dsh-au:mobile-drawer-swipe',
                  phase: 'move',
                  translateXPx: res.translateXPx,
                  shouldOpen: res.shouldOpen,
                }, '*');
              } catch {}
              return;
            }
            if (g.mode !== 'custom' && g.mode !== 'native-drawer') return;
            applyDragFrame(g, res.translateXPx);
          };

          const settleNativeDrawer = (sidebarEl, maskEl, drawerWidth, shouldOpen, initialOpen, currentTx = shouldOpen ? -drawerWidth : 0, velocityX = 0) => {
            const targetTx = shouldOpen ? 0 : -drawerWidth;
            const remaining = Math.abs(targetTx - currentTx);
            const speed = Math.max(0.7, Math.min(2.2, Math.abs(velocityX || 0)));
            const durationMs = Math.round(Math.max(105, Math.min(210, (remaining / speed) * 1.1)));
            const durationCss = `${durationMs}ms`;

            sidebarEl.style.setProperty(SETTLE_DURATION_VAR, durationCss);
            maskEl?.style?.setProperty?.(SETTLE_DURATION_VAR, durationCss);
            root.removeAttribute(DRAGGING_ATTR);
            root.setAttribute(SETTLING_ATTR, 'true');
            // 仅刷新侧栏节点样式以锚定松手瞬间起点，随后同步切向终点，实现零停顿接续滑行
            if (typeof window.getComputedStyle === 'function') {
              try { void window.getComputedStyle(sidebarEl).transform; } catch {}
            }
            writeDrawerOffset(sidebarEl, maskEl, targetTx, drawerWidth);

            let done = false;
            let postToggleRaf = null;
            let settleTimer = null;
            const cleanup = () => {
              if (postToggleRaf && typeof window.cancelAnimationFrame === 'function') {
                window.cancelAnimationFrame(postToggleRaf);
                postToggleRaf = null;
              }
              if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = null;
              }
              sidebarEl.removeEventListener?.('transitionend', onSettleEnd);
              root.removeAttribute(SETTLING_ATTR);
              clearDrawerVars(sidebarEl, maskEl);
              settleCleanup = null;
            };
            const finishSettle = () => {
              if (done) return;
              done = true;
              if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = null;
              }
              sidebarEl.removeEventListener?.('transitionend', onSettleEnd);
              // 动画结束后再触发宿主 React 状态切换，避免滑行途中主线程卡顿
              if (!initialOpen && shouldOpen) {
                blurActiveComposer();
                ensureHostSidebarExpanded();
              } else if (initialOpen && !shouldOpen) {
                blurActiveComposer();
                ensureHostSidebarCollapsed?.();
              }
              if (typeof window.requestAnimationFrame === 'function') {
                postToggleRaf = window.requestAnimationFrame(() => {
                  postToggleRaf = null;
                  root.removeAttribute(SETTLING_ATTR);
                  clearDrawerVars(sidebarEl, maskEl);
                  settleCleanup = null;
                });
              } else {
                cleanup();
              }
            };
            const onSettleEnd = (ev) => {
              if (ev?.target === sidebarEl && ev?.propertyName === 'transform') {
                finishSettle();
              }
            };
            settleCleanup = () => {
              done = true;
              cleanup();
            };
            sidebarEl.addEventListener?.('transitionend', onSettleEnd);
            settleTimer = setTimeout(finishSettle, durationMs + 50);
          };

          const finishGesture = () => {
            const g = gestureRef.current;
            gestureRef.current = null;
            if (controlledFrame) {
              if (g && g.active) {
                try {
                  window.parent?.postMessage({
                    source: 'dsh-au',
                    type: 'dsh-au:mobile-drawer-swipe',
                    phase: 'end',
                    shouldOpen: Boolean(g.shouldOpen),
                  }, '*');
                } catch {}
              }
              return;
            }

            if (
              g
              && g.active
              && g.mode === 'native-drawer'
              && g.sidebarEl?.style?.setProperty
              && typeof window.requestAnimationFrame === 'function'
            ) {
              settleNativeDrawer(
                g.sidebarEl,
                g.maskEl,
                g.drawerWidth,
                Boolean(g.shouldOpen),
                g.initialOpen,
                g.lastTranslateXPx,
                g.velocityX
              );
              return;
            }

            root.removeAttribute(DRAGGING_ATTR);
            clearDrawerVars(g?.sidebarEl, g?.maskEl);
            if (g && g.active) {
              if (g.mode === 'custom') {
                if (g.shouldOpen) blurActiveComposer();
                setDrawerOpen(Boolean(g.shouldOpen));
              } else if (g.mode === 'native-drawer' || g.mode === 'native-collapsible') {
                if (!g.initialOpen && g.shouldOpen) {
                  blurActiveComposer();
                  ensureHostSidebarExpanded();
                } else if (g.initialOpen && !g.shouldOpen) {
                  blurActiveComposer();
                  ensureHostSidebarCollapsed?.();
                }
              }
            }
          };

          const onControlledSwipeMessage = (event) => {
            if (controlledFrame || swipeMode === 'none') return;
            const data = event?.data;
            if (!data || data.source !== 'dsh-au' || data.type !== 'dsh-au:mobile-drawer-swipe') return;
            const liveMode = resolveSwipeDrawerMode({
              isMobile,
              customDrawerActive,
              nativeDrawer: nativeDrawer || hasNativeSidebarDrawer(document),
            });
            const { sidebarEl, maskEl } = resolveDrawerEls(liveMode);
            const drawerWidth = liveMode === 'native-drawer'
              ? getNativeSidebarWidth(document, window.innerWidth)
              : getDrawerWidth(window.innerWidth);
            if (data.phase === 'move') {
              clearSettling();
              const tx = Number(data.translateXPx) || 0;
              if (liveMode === 'custom') {
                if (!drawerOpen) ensureHostSidebarExpanded();
                root.setAttribute(DRAGGING_ATTR, 'true');
                writeDrawerOffset(sidebarEl, maskEl, tx, drawerWidth);
              } else if (liveMode === 'native-drawer') {
                root.setAttribute(DRAGGING_ATTR, 'true');
                writeDrawerOffset(sidebarEl, maskEl, tx, drawerWidth);
              }
            } else if (data.phase === 'end') {
              if (
                liveMode === 'native-drawer'
                && sidebarEl?.style?.setProperty
                && typeof window.requestAnimationFrame === 'function'
              ) {
                settleNativeDrawer(sidebarEl, maskEl, drawerWidth, Boolean(data.shouldOpen), isNativeSidebarExpanded(document));
                return;
              }
              root.removeAttribute(DRAGGING_ATTR);
              clearDrawerVars(sidebarEl, maskEl);
              if (liveMode === 'custom') {
                if (data.shouldOpen) {
                  blurActiveComposer();
                  ensureHostSidebarExpanded();
                  setDrawerOpen(true);
                } else {
                  setDrawerOpen(false);
                }
              } else if (liveMode === 'native-drawer' || liveMode === 'native-collapsible') {
                if (data.shouldOpen) {
                  blurActiveComposer();
                  ensureHostSidebarExpanded();
                } else if (liveMode === 'native-drawer') {
                  blurActiveComposer();
                  ensureHostSidebarCollapsed?.();
                }
              }
            }
          };

          const onKeyDown = (event) => {
            if (event.key === 'Escape' && drawerOpen) closeDrawer();
          };

          const onDocumentClick = (event) => {
            if (!drawerOpen || !(event.target instanceof Element)) return;
            const sidebar = event.target.closest('[class*="sidebarCol"], aside[data-slot="sidebar"]');
            if (!sidebar) return;
            const nativeToggle = event.target.closest('button[class*="_toggle"]');
            if (nativeToggle) {
              event.preventDefault();
              event.stopPropagation();
              closeDrawer();
              return;
            }
            if (shouldCloseDrawerOnSidebarClick(event.target)) {
              setHeaderCollapsed(false);
              closeDrawer();
            }
          };

          document.addEventListener('scroll', onScrollCapture, { capture: true, passive: true });
          window.addEventListener('touchstart', onTouchStart, { passive: true });
          window.addEventListener('touchmove', onTouchMove, { passive: false });
          window.addEventListener('touchend', finishGesture, { passive: true });
          window.addEventListener('touchcancel', finishGesture, { passive: true });
          window.addEventListener('message', onControlledSwipeMessage);
          window.addEventListener('keydown', onKeyDown);
          document.addEventListener('click', onDocumentClick, true);
          return () => {
            clearSettling();
            document.removeEventListener('scroll', onScrollCapture, true);
            window.removeEventListener('touchstart', onTouchStart);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', finishGesture);
            window.removeEventListener('touchcancel', finishGesture);
            window.removeEventListener('message', onControlledSwipeMessage);
            window.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('click', onDocumentClick, true);
            root.removeAttribute(DRAGGING_ATTR);
            root.removeAttribute(SETTLING_ATTR);
            clearDrawerVars(null, null);
          };
        }, [isMobile, customDrawerActive, nativeDrawer, controlledFrame, remoteDshActive, drawerOpen, headerCollapsed, closeDrawer, ensureHostSidebarExpanded, ensureHostSidebarCollapsed]);

        // 受控远端 iframe 内部不重复挂载悬浮折叠按钮；移动端始终由外层主 DSH 提供统一侧边栏抽屉与悬浮按钮。
        if (!isDrawerMode || controlledFrame || typeof document === 'undefined') return null;
        // 方案 B：新版 DSH 原生抽屉存在时直接退让，交由宿主原生侧栏开关与抽屉遮罩接管。
        if (nativeDrawer) return null;

        const resolvedTriggerPos = clampTriggerPosition(activeTriggerPos, window.innerWidth, window.innerHeight);

        return ReactDOM.createPortal(
          h(
            React.Fragment,
            null,
            remoteDshActive && !drawerOpen
              ? h('div', {
                  className: 'dsh-au-mobile-edge-zone',
                  'aria-hidden': true,
                })
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-au-mobile-trigger',
                style: { top: `${resolvedTriggerPos.top}px`, left: `${resolvedTriggerPos.left}px` },
                onPointerDown: startTriggerDrag,
                onPointerMove: moveTriggerDrag,
                onPointerUp: endTriggerDrag,
                onPointerCancel: endTriggerDrag,
                onLostPointerCapture: endTriggerDrag,
                onContextMenu: (event) => event.preventDefault(),
                onClick: () => {
                  if (suppressTriggerClickRef.current) {
                    suppressTriggerClickRef.current = false;
                    return;
                  }
                  openDrawer();
                },
                title: '单击展开侧边栏；长按新建对话；拖动可移动位置',
                'aria-label': '展开侧边栏（长按新建对话）',
                'aria-expanded': drawerOpen,
              },
              h(DrawerTriggerIcon)
            ),
            drawerOpen
              ? h('div', {
                  className: 'dsh-au-mobile-backdrop',
                  onClick: closeDrawer,
                  'aria-label': '关闭侧边栏遮罩',
                })
              : null
          ),
          document.body
        );
      }

      const inject = ['slots', 'layout'];
      function apply(ctx) {
        // 开关只影响当前浏览器；关闭后刷新页面生效。
        if (!readMobileFeatureEnabled()) return;
        ctx.effect(() => ensureMobileStyles(), 'dsh-au-mobile: style');
        ctx.effect(
          () => installComposerFocusGuard(typeof window !== 'undefined' ? window : null, {
            getSessionId: () => readNativeSelectedSessionId(ctx),
          }),
          'dsh-au-mobile: focus-guard'
        );
        ctx.effect(() => installMobileComposerEnterKeyHandler(), 'dsh-au-mobile: enter-guard');
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'dsh-au-mobile-shell',
              inject: () => ({
                // 抽屉拉开时确保宿主侧边栏处于完整内容态，而非桌面折叠窄图标态。
                ensureHostSidebarExpanded: () => {
                  try {
                    if (document.querySelector('[data-sidebar-collapsed]')) {
                      ctx.layout.toggleSidebar();
                    }
                  } catch {}
                },
                // 侧滑左滑收起时，仅当宿主侧边栏处于展开态才调用 toggleSidebar 折叠，保证幂等。
                ensureHostSidebarCollapsed: () => {
                  try {
                    if (!document.querySelector('[data-sidebar-collapsed]')) {
                      ctx.layout.toggleSidebar();
                    }
                  } catch {}
                },
                // 长按悬浮按钮时直接调用宿主工作区服务新建对话。
                hostStartSession: () => {
                  const ws = ctx.get?.('uiWorkspace');
                  if (ws && typeof ws.startSession === 'function') {
                    ws.startSession();
                    return;
                  }
                  throw new Error('uiWorkspace unavailable');
                },
              }),
            },
            MobileDrawerShell
          )
        );
      }

      return {
        inject,
        apply,
        helpers: {
          isMobileViewport,
          isPortraitDrawerMode,
          getDrawerWidth,
          getDefaultTriggerPosition,
          clampTriggerPosition,
          isRemoteDshActive,
          hasNativeSidebarDrawer,
          isNativeSidebarExpanded,
          getNativeSidebarWidth,
          resolveSwipeDrawerMode,
          isSoftKeyboardViewport,
          triggerNewSession,
          isHorizontalScrollTarget,
          evaluateSwipeGesture,
          evaluateVerticalHeaderSwipe,
          evaluateScrollHeaderState,
          shouldCloseDrawerOnSidebarClick,
          blurActiveComposer,
          installComposerFocusGuard,
          installMobileComposerEnterKeyHandler,
          readMobileFeatureEnabled,
          writeMobileFeatureEnabled,
        },
      };
    })();
