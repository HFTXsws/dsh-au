    /**
     * 通用预览沙盒中继桥：无论当前是主控制端还是受控端 iframe，都在页面加载首毫秒注册。
     * 接收侧边栏 sandbox="allow-scripts" 预览 iframe 的 postMessage，经同源 /dsh-au/api 转发，
     * 服务端严格校验目标私人扩展在 extension.json 中显式声明了 allowPreviewBridge: true。
     */
    function installPreviewExtBridge() {
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
      const onMessage = (ev) => {
        const msg = ev && ev.data;
        if (!msg || msg.type !== 'dsh-au:preview-ext:req' || !msg.reqId || !msg.extId || !msg.subAction) return;
        const src = ev.source;
        if (!src || src === window || typeof src.postMessage !== 'function') return;
        Promise.resolve()
          .then(() => callApi('extAction', {
            extId: String(msg.extId),
            subAction: String(msg.subAction),
            payload: msg.payload && typeof msg.payload === 'object' ? msg.payload : {},
            fromPreviewBridge: true,
          }))
          .then((res) => {
            src.postMessage({
              type: 'dsh-au:preview-ext:res',
              reqId: msg.reqId,
              ok: Boolean(res && res.ok !== false),
              data: res,
              error: res && res.ok === false ? (res.error || 'ext-error') : '',
            }, '*');
          })
          .catch((err) => {
            src.postMessage({
              type: 'dsh-au:preview-ext:res',
              reqId: msg.reqId,
              ok: false,
              error: err?.message || String(err),
            }, '*');
          });
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }

    /**
     * 移动端 HTML 预览白屏兼容补丁：
     * DSH 宿主以 <iframe src="blob:..." sandbox="allow-scripts"> 渲染交互式 HTML，
     * 部分 Android OEM / iOS 手机浏览器在无 allow-same-origin 的 sandbox iframe 中会静默阻止 blob: 导航导致白屏。
     * 在移动端由父页面毫秒级读取同源 blob 内容并转为 srcdoc（严格保留 sandbox="allow-scripts" 安全边界）。
     */
    function unpackDshHtmlBundle(blobText) {
      const m = typeof blobText === 'string' && blobText.match(/JSON\.parse\(text\("([A-Za-z0-9+/=]+)"\)\)/);
      if (!m) return blobText;
      try {
        const bin = atob(m[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        if (parsed && typeof parsed.html === 'string' && (!Array.isArray(parsed.assets) || parsed.assets.length === 0)) {
          return parsed.html;
        }
      } catch {}
      return blobText;
    }

    function installMobileHtmlPreviewFix() {
      if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
      const ua = String(window.navigator?.userAgent || '');
      const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|ColorOS/i.test(ua);
      if (!isMobileUa) return () => {};
      const patchIframe = (iframe) => {
        if (!iframe || iframe.tagName !== 'IFRAME') return;
        if (!iframe.hasAttribute('data-html-preview')) return;
        const src = iframe.getAttribute('src') || '';
        if (!src.startsWith('blob:')) return;
        if (iframe.dataset.dshAuSrcdocFor === src) return;
        iframe.dataset.dshAuSrcdocFor = src;
        fetch(src)
          .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((blobText) => {
            if (!iframe.isConnected || iframe.dataset.dshAuSrcdocFor !== src) return;
            const html = unpackDshHtmlBundle(blobText);
            iframe.removeAttribute('src');
            iframe.setAttribute('srcdoc', html);
          })
          .catch(() => {
            delete iframe.dataset.dshAuSrcdocFor;
          });
      };
      const scanAll = (root) => {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        if (root.tagName === 'IFRAME') patchIframe(root);
        root.querySelectorAll('iframe[data-html-preview][src^="blob:"]').forEach(patchIframe);
      };
      scanAll(document);
      if (typeof MutationObserver !== 'function') return () => {};
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.target) {
            patchIframe(m.target);
          } else if (m.addedNodes && m.addedNodes.length) {
            for (const node of m.addedNodes) {
              if (node && node.nodeType === 1) scanAll(node);
            }
          }
        }
      });
      observer.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src'],
      });
      return () => observer.disconnect();
    }

    const safeCtxService = (targetCtx, name) => {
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
    };

    const safeProp = (obj, key) => {
      if (!obj) return null;
      try { return obj[key] || null; } catch { return null; }
    };

    function readSessionWorkingDirectory(ctx, sessionId) {
      if (!ctx || !sessionId) return '';
      let sessions = null;
      try {
        sessions = safeCtxService(ctx, 'sessions');
      } catch {}
      if (!sessions) {
        try {
          const uiWs = safeCtxService(ctx, 'uiWorkspace');
          sessions = safeProp(uiWs, 'sessions');
        } catch {}
      }
      if (!sessions) return '';

      try {
        const binding = typeof sessions.binding === 'function' ? sessions.binding(sessionId) : null;
        const sess = safeProp(binding, 'session');
        const projections = safeProp(sess, 'projections');
        const face = typeof projections?.faceOf === 'function' ? projections.faceOf('workingDirectory') : null;
        const liveCwd = typeof face?.getSnapshot === 'function' ? face.getSnapshot() : '';
        if (typeof liveCwd === 'string' && liveCwd.trim()) return liveCwd.trim();
      } catch {}

      try {
        const sessList = safeProp(sessions, 'list') || (typeof sessions.getSnapshot === 'function' ? sessions : null);
        const snap = (typeof sessList?.__dshAuOrigGetSnapshot === 'function'
          ? sessList.__dshAuOrigGetSnapshot()
          : sessList?.getSnapshot?.()) || {};
        const byId = safeProp(snap, 'byId');
        const row = safeProp(byId, sessionId);
        if (row) {
          const directCwd = safeProp(row, 'cwd') || safeProp(row, 'workingDirectory') || safeProp(row, 'path');
          if (typeof directCwd === 'string' && directCwd.trim()) return directCwd.trim();
          const proj = safeProp(row, 'projections');
          const vals = safeProp(proj, 'values');
          const projCwd = safeProp(vals, 'workingDirectory') || safeProp(vals, 'cwd');
          if (typeof projCwd === 'string' && projCwd.trim()) return projCwd.trim();
        }
        const projBySess = safeProp(snap, 'projectionsBySession');
        const sessProj = safeProp(projBySess, sessionId);
        const sessVals = safeProp(sessProj, 'values');
        const fallbackCwd = safeProp(sessVals, 'workingDirectory') || safeProp(sessVals, 'cwd');
        if (typeof fallbackCwd === 'string' && fallbackCwd.trim()) return fallbackCwd.trim();
      } catch {}

      return '';
    }

    function createOpenFileHandler(ctx, slotSessionId) {
      return (rawTarget) => {
        try {
          const parsed = plainReportClient.parseFileLinkTarget(rawTarget);
          if (!parsed || !parsed.filePath) return false;
          const sidebarRight = safeCtxService(ctx, 'sidebarRight');
          if (!sidebarRight || typeof sidebarRight.openResource !== 'function') return false;
          let sessionId = typeof slotSessionId === 'string' ? slotSessionId.trim() : '';
          if (!sessionId) {
            sessionId = String(readNativeSelectedSessionId(ctx) || '').trim();
          }
          if (!sessionId) return false;
          const cwd = readSessionWorkingDirectory(ctx, sessionId);
          const url = plainReportClient.buildSessionFileResourceUrl(sessionId, cwd, parsed.filePath);
          if (!url) return false;
          if (parsed.line !== undefined) {
            sidebarRight.openResource(url, { params: { line: parsed.line } });
          } else {
            sidebarRight.openResource(url);
          }
          return true;
        } catch {
          return false;
        }
      };
    }

    function resolveSessionInput(ctx, slotSessionId) {
      try {
        let sessionId = typeof slotSessionId === 'string' ? slotSessionId.trim() : '';
        if (!sessionId) {
          sessionId = String(readNativeSelectedSessionId(ctx) || '').trim();
        }
        if (!sessionId) return null;
        const sessions = safeCtxService(ctx, 'sessions');
        if (!sessions || typeof sessions.scope !== 'function') return null;
        const scoped = sessions.scope(sessionId);
        if (!scoped || typeof scoped.get !== 'function') return null;
        const conversation = scoped.get('conversation');
        const inputSvc = safeProp(conversation, 'input');
        if (inputSvc && typeof inputSvc.for === 'function') {
          return inputSvc.for(scoped) || null;
        }
        return inputSvc || null;
      } catch {
        return null;
      }
    }

    function readSessionInputDraft(input) {
      try {
        const snap = typeof input?.state?.getSnapshot === 'function' ? input.state.getSnapshot() : null;
        if (typeof snap?.draft === 'string') return snap.draft;
      } catch {}
      try {
        if (typeof input?.projection?.detectText === 'string') return input.projection.detectText;
      } catch {}
      return '';
    }

    function createInsertOptionHandler(ctx, slotSessionId) {
      return (rawToken, propInputActions) => {
        const token = String(rawToken || '').trim();
        if (!token) return { ok: false, mode: 'empty', text: '' };
        const input = resolveSessionInput(ctx, slotSessionId);
        const draft = readSessionInputDraft(input);

        // 优先级 1：组件通过 fence slot 收到的标准 props.inputActions
        if (
          propInputActions
          && typeof propInputActions.captureInsertion === 'function'
          && typeof propInputActions.insertText === 'function'
        ) {
          try {
            const span = propInputActions.captureInsertion();
            const payload = plainReportClient.formatOptionInsertPayload(token, draft, span);
            const applied = propInputActions.insertText(payload, span);
            if (applied !== false) {
              try { input?.focus?.(); } catch {}
              return { ok: true, mode: 'inserted', text: token, payload };
            }
          } catch {}
        }

        // 优先级 2：通过 SessionInput 增量 insertText 或 paste（严禁调用 setDraft）
        if (input) {
          const actions = safeProp(input, 'actions');
          const capture = typeof actions?.captureInsertion === 'function'
            ? () => actions.captureInsertion()
            : (typeof input.captureInsertion === 'function' ? () => input.captureInsertion() : null);
          const insertFn = typeof input.insertText === 'function'
            ? (payload, span) => input.insertText(payload, span)
            : (typeof actions?.insertText === 'function' ? (payload, span) => actions.insertText(payload, span) : null);

          if (capture && insertFn) {
            try {
              const span = capture();
              const payload = plainReportClient.formatOptionInsertPayload(token, draft, span);
              const applied = insertFn(payload, span);
              if (applied !== false) {
                try { input?.focus?.(); } catch {}
                return { ok: true, mode: 'inserted', text: token, payload };
              }
            } catch {}
          }

          if (typeof input.paste === 'function') {
            try {
              const payload = plainReportClient.formatOptionInsertPayload(token, draft);
              input.paste(payload);
              try { input?.focus?.(); } catch {}
              return { ok: true, mode: 'pasted', text: token, payload };
            } catch {}
          }
        }

        // 优先级 3：交由组件侧兜底复制到剪贴板并提示
        return { ok: false, mode: 'unavailable', text: token };
      };
    }

    function createSubmitComposerHandler(ctx, slotSessionId) {
      return (propInputActions) => {
        const input = resolveSessionInput(ctx, slotSessionId);
        const draft = readSessionInputDraft(input);
        if (input && !String(draft || '').trim()) {
          return { ok: false, mode: 'empty-draft' };
        }
        // 优先级 1：组件通过 fence slot 收到的标准 props.inputActions.submit
        if (propInputActions && typeof propInputActions.submit === 'function') {
          try {
            propInputActions.submit();
            return { ok: true, mode: 'submitted' };
          } catch {}
        }
        // 优先级 2：通过 SessionInput.submit 触发标准提交
        if (input && typeof input.submit === 'function') {
          try {
            input.submit('queue', 'click');
            return { ok: true, mode: 'submitted' };
          } catch {}
        }
        return { ok: false, mode: 'unavailable' };
      };
    }

    function registerPlainReportFences(ctx) {
      ctx.effect(() => plainReportClient.ensureStyles(), 'dsh-au: plain report styles');
      ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'au-report',
          id: 'dsh-au/fence/au-report',
          inject: (sessionId) => ({
            openFile: createOpenFileHandler(ctx, sessionId),
            insertOptionText: createInsertOptionHandler(ctx, sessionId),
          }),
        },
        plainReportClient.FenceLayer
      ));
      ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'au-steps',
          id: 'dsh-au/fence/au-steps',
          inject: (sessionId) => ({ openFile: createOpenFileHandler(ctx, sessionId) }),
        },
        plainReportClient.StepsFenceLayer
      ));
      ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'au-step',
          id: 'dsh-au/fence/au-step',
          inject: (sessionId) => ({ openFile: createOpenFileHandler(ctx, sessionId) }),
        },
        plainReportClient.StepNoteFenceLayer
      ));
      ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'au-options',
          id: 'dsh-au/fence/au-options',
          inject: (sessionId) => ({
            openFile: createOpenFileHandler(ctx, sessionId),
            insertOptionText: createInsertOptionHandler(ctx, sessionId),
            submitComposer: createSubmitComposerHandler(ctx, sessionId),
          }),
        },
        plainReportClient.OptionsFenceLayer
      ));
    }

    function apply(ctx) {
      // 无论作为主控制端还是受控端 iframe，启动即应用 Au 设计系统双维主题并监听宿主亮暗与跨标签变更。
      ctx.effect(() => initAuThemeStore(), 'dsh-au: au theme');

      // 无论作为主控制端还是受控端 iframe，均安装剪贴板兼容补丁以修补远程 HTTP 下复制代码块失效的问题。
      ctx.effect(() => {
        installClipboardPolyfill();
        return () => {};
      }, 'dsh-au: clipboard polyfill');

      // 无论作为主控制端还是受控端 iframe，首毫秒安装预览沙盒扩展中继桥。
      ctx.effect(() => installPreviewExtBridge(), 'dsh-au: preview ext bridge');

      // 移动端将 HTML 预览的 blob: iframe 转为 srcdoc，规避 Android/iOS 浏览器沙盒拦截 blob: 导致的白屏。
      ctx.effect(() => installMobileHtmlPreviewFix(), 'dsh-au: mobile html preview srcdoc fix');

      // 被控制端由外层 DSH-AU 统一提供设备栏；仅保留按键桥以穿透 iframe 的焦点边界。
      if (isControlledFrame()) {
        controlledClientCtx = ctx;
        if (ctx.layout && typeof ctx.layout.toggleSidebar === 'function') {
          const origToggleSidebar = ctx.layout.toggleSidebar.bind(ctx.layout);
          ctx.layout.toggleSidebar = () => {
            try {
              window.top?.postMessage({
                source: 'dsh-au',
                type: 'dsh-au:controlled-host-action',
                action: 'toggle-sidebar',
              }, '*');
            } catch {}
          };
        }
        if (ctx.layout && typeof ctx.layout.selectPanel === 'function') {
          const origSelectPanel = ctx.layout.selectPanel.bind(ctx.layout);
          ctx.layout.selectPanel = (panelId) => {
            if (panelId && panelId !== PANEL_ID) {
              try { origSelectPanel(null); } catch {}
              try {
                window.top?.postMessage({
                  source: 'dsh-au',
                  type: 'dsh-au:controlled-host-action',
                  action: 'select-panel',
                  panelId,
                }, '*');
              } catch {}
              return;
            }
            return origSelectPanel(panelId);
          };
        }
        ctx.effect(() => installModelShortcuts(ctx), 'dsh-au: controlled model shortcuts');
        ctx.effect(() => initShortcutStore(), 'dsh-au: shortcut store');
        ctx.effect(() => installControlledFrameShortcutBridge(), 'dsh-au: controlled frame shortcut bridge');
        // 只读预热远端宿主正文缓存，不切换 mainView，也不提前激活历史 Agent。
        ctx.effect(() => installControlledSessionPreload(ctx), 'dsh-au: controlled session preload');
        // 被控制的远端页面里，设计系统变量与通用样式表、待办会话桥、代码块跨机新对话按钮及移动端样式同样要装；各自内部会按受控状态收敛。
        // 注意：Cordis ctx.effect 要求回调返回 undefined / boolean / 清理函数，严禁把 ensureAuIconSprite() 返回的 SVG 节点直接作为 effect 返回值。
        ctx.effect(() => ensureStyles(), 'dsh-au: controlled style');
        ctx.effect(() => { ensureAuIconSprite(); }, 'dsh-au: controlled icon sprite');
        ctx.effect(() => { void loadFeatures(); return () => {}; }, 'dsh-au: controlled features');
        registerPlainReportFences(ctx);
        ctx.effect(() => sessionHandoffClient.installCodeBlockButtons(ctx), 'dsh-au: controlled session handoff buttons');
        todoClient.apply(ctx);
        remoteWorkspacesClient.apply(ctx);
        mobileClient.apply(ctx);
        return;
      }
      // 同页双 Loader 只允许一个控制端实例注册插槽与快捷键。
      if (window[CLIENT_APPLY_LOCK]) return;
      window[CLIENT_APPLY_LOCK] = true;
      ctx.effect(() => () => {
        if (window[CLIENT_APPLY_LOCK]) delete window[CLIENT_APPLY_LOCK];
      }, 'dsh-au: client singleton');
      ctx.effect(() => installPageLifecycleTrace(), 'dsh-au: page lifecycle trace');
      ctx.effect(() => ensureStyles(), 'dsh-au: style');
      ctx.effect(() => { ensureAuIconSprite(); }, 'dsh-au: icon sprite');
      registerPlainReportFences(ctx);
      ctx.effect(() => installModelShortcuts(ctx), 'dsh-au: model shortcuts');
      ctx.effect(() => { void loadFeatures(); return () => {}; }, 'dsh-au: features');
      ctx.effect(() => initShortcutStore(), 'dsh-au: shortcut store');
      ctx.effect(() => sessionHandoffClient.installCodeBlockButtons(ctx), 'dsh-au: session handoff code buttons');
      ctx.effect(() => sessionHandoffClient.installTopModalMessageBridge(), 'dsh-au: session handoff modal bridge');
      ctx.effect(() => {
        const disposeBridge = hostOpenSessionController.attachCtx({
          openLocalSession: (sessionId) => {
            const workspace = safeCtxService(ctx, 'uiWorkspace');
            if (typeof workspace?.openSession !== 'function') return false;
            const res = workspace.openSession(sessionId);
            return res !== false;
          },
          collapseSidebar: () => {
            if (typeof document !== 'undefined' && !document.querySelector?.('[data-sidebar-collapsed]')) {
              try { ctx.layout?.toggleSidebar?.(); } catch {}
            }
          },
        });
        let unsubSessions = null;
        try {
          const sessions = safeCtxService(ctx, 'sessions');
          if (typeof sessions?.list?.subscribe === 'function') {
            unsubSessions = sessions.list.subscribe(() => {
              hostOpenSessionController.flushPending();
            });
          }
        } catch {}
        return () => {
          try { if (typeof unsubSessions === 'function') unsubSessions(); } catch {}
          disposeBridge();
        };
      }, 'dsh-au: host open session bridge');
      todoClient.apply(ctx);
      remoteWorkspacesClient.apply(ctx);
      mobileClient.apply(ctx);
      // 窗口位置记忆：启动时按记录还原，开启后轮询采样并写回 Host 配置。
      ctx.effect(() => {
        const controller = createWindowStateController();
        windowStateController = controller;
        void controller.start();
        return () => {
          controller.dispose();
          if (windowStateController === controller) windowStateController = null;
        };
      }, 'dsh-au: window state memory');
      /** dsh-au 专属单色随主题品牌徽标（Au 设计系统终版 au-mark-mono，currentColor 四层阶透明度），供设置侧栏与左侧边栏入口共用。 */
      function DshAuBrandIcon(props) {
        const size = props?.size ?? 16;
        return h(
          'svg',
          {
            width: size,
            height: size,
            viewBox: '0 0 1024 1024',
            fill: 'currentColor',
            'aria-hidden': true,
          },
          h(
            'g',
            { transform: 'translate(512, 512) scale(1.68) translate(-533.5, -526.6)', fill: 'currentColor' },
            h('path', {
              d: 'M 250.8,674.0 L 416.2,338.0 L 504.2,338.0 L 594.0,540.0 C 600.1,558.2 610.5,585.6 635.0,581.0 L 685.1,430.0 L 772.3,430.0 L 712.0,600.0 C 699.8,638.1 674.5,685.0 628.0,685.2 C 590.8,683.9 560.6,659.2 534.0,636.0 L 455.2,437.0 L 338.4,674.0 Z',
              transform: 'translate(44, 30)',
              fillOpacity: 0.18,
            }),
            h('path', {
              d: 'M 416.2,338.0 L 460.0,338.0 L 456.2,435.0 L 338.4,674.0 L 250.8,674.0 Z',
              fillOpacity: 1,
            }),
            h('path', {
              d: 'M 416.1,338.0 L 504.2,338.0 L 594.0,540.0 C 600.1,558.2 610.5,585.6 636.0,581.0 L 636.0,618.0 L 576.0,652.0 L 534.0,636.0 Z',
              fillOpacity: 0.68,
            }),
            h('path', {
              d: 'M 685.1,430.0 L 772.3,430.0 L 712.0,600.0 C 699.8,638.1 674.5,685.0 628.0,685.2 C 590.8,683.9 560.6,659.2 534.0,636.0 C 549.0,641.8 562.0,644.4 576.0,644.4 C 603.0,644.4 623.0,618.0 635.0,581.0 Z',
              fillOpacity: 0.4,
            })
          )
        );
      }
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: 'dsh-au',
            // 排在 DSH 内置「桌面设置」（order 100）之后，作为本机桌面增强的补充入口。
            order: 110,
            label: () => 'dsh-au',
          },
          AuSettingsSection
        )
      );
      ctx.slots.inject('settings.section.icon', () =>
        ctx.slots.register(
          {
            name: 'settings.section.icon',
            id: 'dsh-au',
          },
          DshAuBrandIcon
        )
      );
      ctx.effect(() => {
        let disposers = [];
        const clear = () => {
          for (const dispose of disposers) if (typeof dispose === 'function') dispose();
          disposers = [];
        };
        // 用户改过某个动作的键位后，不再向 DSH 注册表交出默认键位，避免旧键位继续生效。
        const customized = (actionId) => Object.prototype.hasOwnProperty.call(shortcutStore.overrides, actionId);
        const register = (actionId, id, label, code, direction) => {
          try {
            // Tab 键在 DSH ShortcutRegistry 中属于系统保留键（desktop:linux / web），仅注册无默认键位的命令项并由捕获监听处理
            const defaults = code === 'Tab' || customized(actionId)
              ? {}
              : {
                  'desktop:windows': { code, modifiers: ['alt'] },
                  'desktop:macos': { code, modifiers: ['alt'] },
                  'desktop:linux': { code, modifiers: ['alt'] },
                  'web:windows': { code, modifiers: ['primary', 'alt'] },
                  'web:macos': { code, modifiers: ['primary', 'alt'] },
                };
            return ctx.shortcuts.register({
              id,
              label: () => label,
              aliases: [id, direction < 0 ? 'previous device' : 'next device'],
              defaults,
              regions: ['page', 'editable'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => dispatchDeviceSwitch(direction) }),
            });
          } catch {
            return undefined;
          }
        };
        const registerWorkbenchShortcut = (id, label, tab) => {
          try {
            // 注意：DSH 内置插件 @deepseek-ai/dsh-client-ui-sidebar-right 的 pane.split 占用了 Primary+Backslash 默认键位且未加 try/catch；
            // 因此若自定义键位为 Backslash 或 Tab 则 defaults 传空对象由 keydown 兜底；其余键位（如默认 Alt+1/2/9/0）正常向宿主注册 defaults，使桌面端在远端未升级插件时也能直接拦截 iframe 按键。
            const actionMap = {
              settings: { actionId: 'settings.open', alias: 'open dsh-au settings' },
              cloudSync: { actionId: 'cloudSync.open', alias: 'open cloud sync settings' },
              gitStatus: { actionId: 'gitStatus.open', alias: 'open git workspace status' },
              extModal: { actionId: 'extModal.open', alias: 'open extension modal' },
              fav: { actionId: 'menu.open', alias: 'open command menu' },
              services: { actionId: 'services.open', alias: 'open background services' },
            };
            const mapped = actionMap[tab] || actionMap.services;
            const binding = effectiveShortcutBinding(mapped.actionId);
            const platform = ctx.shortcuts?.platform;
            let defaults = {};
            if (binding && binding.code && binding.code !== 'Backslash' && binding.code !== 'Tab') {
              const modifiers = ['ctrl', 'alt', 'shift', 'meta'].filter((key) => binding[key]).map((key) => (key === 'ctrl' ? 'control' : key));
              if (platform) {
                defaults = { [`desktop:${platform}`]: { code: binding.code, modifiers } };
              } else {
                defaults = {
                  'desktop:windows': { code: binding.code, modifiers },
                  'desktop:macos': { code: binding.code, modifiers },
                  'desktop:linux': { code: binding.code, modifiers },
                };
              }
            }
            return ctx.shortcuts.register({
              id,
              label: () => label,
              aliases: [id, mapped.alias],
              defaults,
              regions: ['page', 'editable'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => dispatchWorkbenchShortcut(tab) }),
            });
          } catch {
            return undefined;
          }
        };
        const sync = () => {
          clear();
          // 快捷键总开关关闭时不向 DSH 注册表交出任何键位。
          if (!shortcutStore.enabled) return;
          disposers.push(
            register('device.previous', 'dsh-au.device.previous', '切换到左侧设备', 'BracketLeft', -1),
            register('device.next', 'dsh-au.device.next', '切换到右侧设备', 'BracketRight', 1),
            // Ctrl+Tab 向右，Ctrl+Shift+Tab 向左（默认键位，可在设置页修改）；均保留当前设备栏折叠态。
            register('device.next.tab', 'dsh-au.device.next.ctrl-tab', '切换到右侧设备（备用）', 'Tab', 1),
            register('device.previous.tab', 'dsh-au.device.previous.ctrl-shift-tab', '切换到左侧设备（备用）', 'Tab', -1),
            registerWorkbenchShortcut('dsh-au.settings.open', '打开 dsh-au 设置', 'settings'),
            registerWorkbenchShortcut('dsh-au.cloud-sync.open', '打开云端同步设置', 'cloudSync'),
            registerWorkbenchShortcut('dsh-au.git-status.open', '打开 Git 工作区状态', 'gitStatus'),
            registerWorkbenchShortcut('dsh-au.ext-modal.open', '打开扩展独立弹窗', 'extModal'),
            registerWorkbenchShortcut('dsh-au.workbench.menu', '打开统一菜单', 'fav'),
            registerWorkbenchShortcut('dsh-au.workbench.services', '打开后台服务', 'services'),
          );
        };
        sync();
        shortcutStore.listeners.add(sync);
        return () => {
          shortcutStore.listeners.delete(sync);
          clear();
        };
      }, 'dsh-au: device switch shortcuts');
      ctx.slots.inject('shell.overlay', () => ctx.slots.register(
        { name: 'shell.overlay', id: 'dsh-au-model-shortcuts' }, ModelShortcutOverlay
      ));
      const readLocalWsSnapshot = () => {
        const uiWs = safeCtxService(ctx, 'uiWorkspace');
        const wsSvc = safeProp(uiWs, 'workspaces') || safeCtxService(ctx, 'workspaces');
        const wsList = wsSvc?.list || (typeof wsSvc?.getSnapshot === 'function' ? wsSvc : null);
        const wsSnap = (typeof wsList?.__dshAuOrigGetSnapshot === 'function'
          ? wsList.__dshAuOrigGetSnapshot()
          : wsList?.getSnapshot?.()) || {};
        const rawItems = Array.isArray(wsSnap.items) ? wsSnap.items : Object.values(wsSnap.byId || {});
        const items = rawItems.filter((w) => w && !w.__dshAuRemote);
        const rawCurrentId = typeof wsSnap.current === 'string' ? wsSnap.current.trim() : '';
        const currentIsRemote = rawCurrentId && (
          rawCurrentId.startsWith('dsh-au-remote:')
          || rawItems.some((w) => w?.__dshAuRemote && (w?.workspaceId || w?.id) === rawCurrentId)
        );
        return {
          uiWs,
          currentId: currentIsRemote ? '' : rawCurrentId,
          items,
        };
      };
      const readLocalSessSnapshot = (uiWs) => {
        const sessSvc = safeCtxService(ctx, 'sessions') || safeProp(uiWs, 'sessions');
        const sessList = sessSvc?.list || (typeof sessSvc?.getSnapshot === 'function' ? sessSvc : null);
        return (typeof sessList?.__dshAuOrigGetSnapshot === 'function'
          ? sessList.__dshAuOrigGetSnapshot()
          : sessList?.getSnapshot?.()) || {};
      };
      const readLocalSessionModel = async () => {
        try {
          const sid = readNativeSelectedSessionId(ctx);
          if (!sid) return null;
          const uiWs = safeCtxService(ctx, 'uiWorkspace');
          const dirs = safeCtxService(ctx, 'modelDirectories') || safeProp(uiWs, 'modelDirectories');
          const dir = typeof dirs?.directoryFor === 'function' ? dirs.directoryFor(sid) : null;
          const snap = typeof dir?.load === 'function' ? await dir.load() : null;
          const cur = snap?.current || null;
          if (cur && (cur.provider || cur.providerId) && (cur.model || cur.modelId)) {
            const effort = cur.reasoningEffort || cur.reasoning?.effort || cur.reasoning?.default || '';
            return {
              provider: String(cur.provider || cur.providerId).trim(),
              model: String(cur.model || cur.modelId).trim(),
              ...(effort ? { reasoningEffort: String(effort).trim() } : {}),
            };
          }
        } catch {}
        return null;
      };
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register(
          {
            name: 'shell.overlay',
            id: 'dsh-au-session-handoff',
            inject: () => ({
              openLocalSession: (sessionId) => {
                const workspace = safeCtxService(ctx, 'uiWorkspace');
                if (typeof workspace?.openSession !== 'function') return false;
                workspace.openSession(sessionId);
                return true;
              },
              refreshSessions: async () => {
                const sessions = safeCtxService(ctx, 'sessions');
                if (typeof sessions?.refresh === 'function') {
                  await sessions.refresh();
                }
              },
              readLocalSessionId: () => readNativeSelectedSessionId(ctx),
              readLocalWorkspaceId: () => {
                try {
                  const { uiWs, currentId, items } = readLocalWsSnapshot();
                  if (currentId) return currentId;
                  const sid = readNativeSelectedSessionId(ctx);
                  if (sid) {
                    const matched = items.find((w) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(sid));
                    if (matched?.workspaceId || matched?.id) return String(matched.workspaceId || matched.id).trim();
                    const sessSnap = readLocalSessSnapshot(uiWs);
                    const sessRow = sessSnap.byId?.[sid];
                    if (sessRow && !sessRow.__dshAuRemote) {
                      const projVals = sessRow?.projections?.values || sessRow?.projectionValues || sessSnap.projectionsBySession?.[sid]?.values || {};
                      const rowWsId = sessRow?.workspaceId || projVals.workspaceId || '';
                      if (rowWsId) return String(rowWsId).trim();
                    }
                  }
                } catch {}
                return '';
              },
              readLocalWorkspaceCwd: () => {
                try {
                  const { uiWs, currentId, items } = readLocalWsSnapshot();
                  const matched = currentId ? items.find((w) => (w?.workspaceId || w?.id) === currentId) : null;
                  if (matched?.path || matched?.cwd) return String(matched.path || matched.cwd).trim();
                  const sid = readNativeSelectedSessionId(ctx);
                  if (sid) {
                    const sessSnap = readLocalSessSnapshot(uiWs);
                    const sessRow = sessSnap.byId?.[sid];
                    if (sessRow && !sessRow.__dshAuRemote) {
                      const projVals = sessRow?.projections?.values || sessRow?.projectionValues || sessSnap.projectionsBySession?.[sid]?.values || {};
                      const rowCwd = sessRow?.cwd
                        || sessRow?.path
                        || sessRow?.workingDirectory
                        || projVals.workingDirectory
                        || projVals.cwd
                        || '';
                      if (rowCwd) return String(rowCwd).trim();
                    }
                    const matchedBySid = items.find((w) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(sid));
                    if (matchedBySid?.path || matchedBySid?.cwd) return String(matchedBySid.path || matchedBySid.cwd).trim();
                  }
                } catch {}
                return '';
              },
              readLocalSessionModel,
            }),
          },
          sessionHandoffClient.Overlay
        )
      );
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register(
          {
            name: 'shell.overlay',
            id: 'dsh-au-shell',
            inject: () => ({
              selectPanel: ctx.layout.selectPanel.bind(ctx.layout),
              toggleSidebar: () => ctx.layout.toggleSidebar(),
              openLocalSession: (sessionId) => {
                const workspace = ctx.get?.('uiWorkspace') || ctx.uiWorkspace;
                if (typeof workspace?.openSession !== 'function') return false;
                const res = workspace.openSession(sessionId);
                return res !== false;
              },
              openBridgedLocalSession: async (sessionId, opts = {}) => {
                const workspace = ctx.get?.('uiWorkspace') || ctx.uiWorkspace;
                if (typeof workspace?.openSession !== 'function') {
                  throw new Error('uiWorkspace.openSession 未就绪');
                }
                const sessions = ctx.get?.('sessions') || ctx.sessions;
                const origSnap = typeof sessions?.list?.__dshAuOrigGetSnapshot === 'function'
                  ? sessions.list.__dshAuOrigGetSnapshot()
                  : sessions?.list?.getSnapshot?.();
                const known = Boolean(origSnap?.byId?.[sessionId] || sessions?.list?.getSnapshot?.()?.byId?.[sessionId]);
                if ((!known || opts?.forceRefresh) && typeof sessions?.refresh === 'function') {
                  await sessions.refresh();
                }
                workspace.openSession(sessionId);
                return true;
              },
              readLocalSessionId: () => readNativeSelectedSessionId(ctx),
              readLocalSessionModel,
              // layout 仅公开 toggle 动作；以宿主稳定 data 属性避免将已折叠的栏误打开。
              collapseSidebar: () => {
                if (!document.querySelector('[data-sidebar-collapsed]')) ctx.layout.toggleSidebar();
              },
              expandSidebar: () => {
                if (document.querySelector('[data-sidebar-collapsed]')) ctx.layout.toggleSidebar();
              },
            }),
          },
          AuFleetShell
        )
      );
      // 注册 main key 供侧边栏「DSH AU」入口触发；Shell 收到后会立即切回对话并打开设置弹窗定位到 DSH AU。
      ctx.slots.inject('main', () =>
        ctx.slots.register(
          { name: 'main', key: PANEL_ID },
          () => h('div', { className: 'dsh-au-placeholder' })
        )
      );
      ctx.effect(() => {
        let disposePanelEntry = null;
        const clearPanelEntry = () => {
          if (typeof disposePanelEntry === 'function') {
            disposePanelEntry();
            disposePanelEntry = null;
          }
        };
        const syncSidebarEntry = () => {
          const enabled = featuresStore.snapshot.sidebarWorkbench === true;
          if (enabled && !disposePanelEntry) {
            disposePanelEntry = ctx.slots.inject('sidebar.panellist', () =>
              ctx.slots.register(
                {
                  name: 'sidebar.panellist',
                  id: PANEL_ID,
                  order: 20,
                  label: () => 'dsh-au',
                },
                DshAuBrandIcon
              )
            );
          } else if (!enabled && disposePanelEntry) {
            clearPanelEntry();
            // 关闭开关时若当前停留在工作台主面板，切回本机对话。
            try { ctx.layout?.selectPanel?.(null); } catch {}
          }
        };
        syncSidebarEntry();
        featuresStore.listeners.add(syncSidebarEntry);
        return () => {
          featuresStore.listeners.delete(syncSidebarEntry);
          clearPanelEntry();
        };
      }, 'dsh-au: sidebar workbench entry');
    }
    apply.remoteWorkspaces = remoteWorkspacesClient.helpers;
    apply.todo = todoClient.helpers;
    apply.sessionHandoff = sessionHandoffClient.helpers;
    apply.plainReport = plainReportClient.helpers;
    // 新功能沿用现有 apply.helpers 风格，保持插件顶层导出契约不变。
    apply.modelShortcuts = modelShortcutHelpers;
    apply.modelShortcutSettings = modelShortcutSettingsHelpers;
    apply.clipboard = { fallbackCopyText, installClipboardPolyfill };
    apply.toast = {
      show: showGlobalToast,
      dismiss: dismissGlobalToast,
      getSnapshot: getGlobalToastSnapshot,
      subscribe: subscribeGlobalToast,
    };
    apply.auTheme = {
      AU_THEME_STORAGE_KEY,
      AU_THEME_MESSAGE,
      AU_THEME_FAMILIES,
      AU_THEME_SCHEME_MODES,
      AU_THEME_PRESETS,
      auThemeStore,
      getAuThemeSwatches,
      normalizeAuThemePreference,
      parseAuThemePreference,
      encodeAuThemePreference,
      readAuThemePreference,
      resolveAuThemeState,
      applyAuThemeToDocument,
      setAuThemePreference,
      setAuThemeFamily,
      setAuThemeSchemeMode,
      syncAuThemeFromHost,
      initAuThemeStore,
      isHostDarkTheme,
      describeAuThemeChoice,
    };
