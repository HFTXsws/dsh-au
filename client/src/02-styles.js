    const AU_ICON_SPRITE_ID = 'dsh-au-icon-sprite';

    /** 幂等挂载 Au 设计系统受管 L1 通用图标隐藏 SVG Sprite（安全兼容无 DOM / 极简模拟 DOM 的 Node 测试环境）。 */
    function ensureAuIconSprite(doc = typeof document !== 'undefined' ? document : null) {
      if (!doc || typeof doc.getElementById !== 'function') return null;
      const existing = doc.getElementById(AU_ICON_SPRITE_ID);
      if (existing) return existing;
      if (typeof AU_DESIGN_ICONS_SVG !== 'string' || !AU_DESIGN_ICONS_SVG) return null;
      const host = (doc.body && typeof doc.body.appendChild === 'function')
        ? doc.body
        : ((doc.documentElement && typeof doc.documentElement.appendChild === 'function') ? doc.documentElement : null);
      if (!host) return null;
      try {
        if (typeof doc.createElement === 'function') {
          const wrap = doc.createElement('div');
          if (wrap && typeof wrap === 'object' && 'innerHTML' in wrap) {
            wrap.innerHTML = AU_DESIGN_ICONS_SVG;
            const svg = wrap.firstElementChild || wrap.firstChild || null;
            if (svg && typeof svg === 'object') {
              svg.id = AU_ICON_SPRITE_ID;
              if (typeof svg.setAttribute === 'function') {
                svg.setAttribute('aria-hidden', 'true');
                svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none');
              }
              host.appendChild(svg);
              return svg;
            }
          }
        }
        if (typeof doc.createElementNS === 'function') {
          const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.id = AU_ICON_SPRITE_ID;
          svg.setAttribute?.('aria-hidden', 'true');
          svg.setAttribute?.('style', 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none');
          const inner = AU_DESIGN_ICONS_SVG.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
          if ('innerHTML' in svg) svg.innerHTML = inner;
          host.appendChild(svg);
          return svg;
        }
      } catch {}
      return null;
    }

    function ensureStyles(sidebarLeadingInset = 0) {
      if (typeof document === 'undefined') return;
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.appendChild(style);
      }
      // 每次加载或 HMR 热更新时同步刷新样式：按 AU_DESIGN_TOKENS_CSS → AU_DESIGN_COMPONENTS_CSS → dsh-au 样式顺序注入
      style.textContent = `${typeof AU_DESIGN_TOKENS_CSS === 'string' ? AU_DESIGN_TOKENS_CSS : ''}
${typeof AU_DESIGN_COMPONENTS_CSS === 'string' ? AU_DESIGN_COMPONENTS_CSS : ''}
        #${TOP_HOST_ID} { flex-shrink:0; width:100%; padding-left:${sidebarLeadingInset}px; box-sizing:border-box; z-index:12; -webkit-app-region:no-drag; }
        /* 新版 DSH 原生抽屉模式下，为左上角悬浮的宿主侧栏开关留出安全间距，避免遮挡首颗设备标签 */
        [data-sidebar-drawer] #${TOP_HOST_ID} { padding-left:var(--dsh-frame-leading-clearance, 48px); }
        #${STAGE_HOST_ID} { display:contents; }
        .dsh-au-stage { position:fixed; z-index:1; background:#0f1117; overflow:hidden; pointer-events:auto; }
        #${TOP_HOST_ID} + [data-slot="main"] > * { flex:1 1 0% !important; min-height:0 !important; }
        .dsh-au-placeholder { display:none !important; }
        .dsh-au-topbar { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:6px 12px; min-height:42px; border-bottom:1px solid var(--dsw-alias-border-l2,#1f2430); background:var(--dsw-alias-bg-layer-2,#12151e); color:var(--dsw-alias-label-primary,#e5e7eb); font-size:13px; flex-shrink:0; -webkit-app-region:no-drag; }
        .dsh-au-tabs { display:flex; align-items:center; gap:8px; overflow-x:auto; flex:1; min-width:0; padding:2px 0; scrollbar-width:none; -webkit-app-region:no-drag; }
        .dsh-au-tabs::-webkit-scrollbar { display:none; }
        .dsh-au-status-capsule { display:inline-flex; align-items:center; gap:5px; max-width:calc(100vw - 16px); min-height:26px; padding:4px 8px; border:1px solid var(--dsw-alias-border-l2,#2e3646); border-radius:999px; background:var(--dsw-alias-bg-layer-1,#181c27); color:var(--dsw-alias-label-secondary,#9ca3af); cursor:pointer; font:inherit; line-height:18px; -webkit-app-region:no-drag; }
        .dsh-au-status-capsule:hover { border-color:#3b82f688; }
        .dsh-au-status-capsule:focus-visible, .dsh-au-icon-btn:focus-visible { outline:2px solid #3b82f6; outline-offset:2px; }
        .dsh-au-status-points { display:flex; align-items:center; gap:5px; max-width:calc(100vw - 40px); overflow:hidden; }
        .dsh-au-status-point { display:inline-flex; align-items:center; justify-content:center; width:12px; height:14px; flex:0 0 auto; }
        .dsh-au-status-point .dsh-au-dot { width:7px; height:7px; }
        .dsh-au-floating-capsule { position:fixed; z-index:4; box-shadow:0 5px 12px rgba(0,0,0,.28); cursor:grab; touch-action:none; user-select:none; }
        .dsh-au-floating-capsule[data-dragging] { cursor:grabbing; }
        .dsh-au-floating-capsule[data-dragging] .dsh-au-status-capsule { cursor:grabbing; }
        .dsh-au-floating-capsule .dsh-au-status-capsule { box-shadow:0 1px 0 rgba(255,255,255,.04) inset; }
        /* 手机端悬浮胶囊右上角 IP 协议角标（IPv6 / IPv4） */
        .dsh-au-ip-badge { position:absolute; top:-5px; right:-4px; pointer-events:none; user-select:none; min-width:14px; height:14px; padding:0 3px; border-radius:999px; display:inline-flex; align-items:center; justify-content:center; font-size:9px; font-weight:700; line-height:1; box-sizing:border-box; box-shadow:0 1px 3px rgba(0,0,0,.35); }
        .dsh-au-ip-badge.is-v6 { background:#0f2922; color:#34d399; border:1px solid rgba(52,211,153,.55); }
        .dsh-au-ip-badge.is-v4 { background:#2b2110; color:#fbbf24; border:1px solid rgba(251,191,36,.55); }
        .dsh-au-tab { display:inline-flex; align-items:center; gap:7px; min-height:32px; padding:4px 12px; border-radius:8px; border:1px solid var(--dsw-alias-border-l2,#252b3b); background:var(--dsw-alias-bg-layer-1,#181c27); color:var(--dsw-alias-label-secondary,#9ca3af); cursor:pointer; white-space:nowrap; user-select:none; transition:color .15s, border-color .15s, background .15s, box-shadow .15s; -webkit-app-region:no-drag; }
        /* 复用宿主主题：浅色用浅底深字，选中仍保留蓝色身份，不改变设备标签布局。 */
        .dsh-au-tab:hover { color:var(--dsw-alias-label-primary,#fff); border-color:var(--dsw-alias-state-business-primary,#3b82f6); background:var(--dsw-alias-interactive-bg-hover-solid,#1c2230); }
        .dsh-au-tab.active { background:var(--dsw-alias-state-business-tertiary,#172947); color:var(--dsw-alias-label-primary,#f8fafc); border-color:var(--dsw-alias-state-business-primary,#3b82f6); box-shadow:inset 0 1px 0 rgba(147,197,253,.22); }
        .dsh-au-tab-name { font-weight:600; letter-spacing:.01em; }
        .dsh-au-dot { width:8px; height:8px; border-radius:50%; display:inline-block; flex-shrink:0; }
        /* 状态色与主题前景混合：白底上的绿/黄小点仍清晰，深色保持原有状态语义。 */
        .dsh-au-dot.idle { background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#10b981) 70%,var(--dsw-alias-label-primary,#e5e7eb)); box-shadow:0 0 6px #10b98188; }
        .dsh-au-dot.busy { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 70%,var(--dsw-alias-label-primary,#e5e7eb)); box-shadow:0 0 8px #f59e0baa; }
        .dsh-au-dot.done { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3b82f6) 70%,var(--dsw-alias-label-primary,#e5e7eb)); box-shadow:0 0 8px #3b82f6aa; }
        .dsh-au-dot.waiting { background:color-mix(in srgb,#a855f7 70%,var(--dsw-alias-label-primary,#e5e7eb)); box-shadow:0 0 8px #a855f7aa; }
        .dsh-au-dot.error { background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ef4444) 70%,var(--dsw-alias-label-primary,#e5e7eb)); box-shadow:0 0 8px #ef4444aa; }
        .dsh-au-dot.preloading { background:#06b6d4; box-shadow:0 0 8px #06b6d4cc; animation:dsh-au-dot-pulse 1.2s ease-in-out infinite; }
        .dsh-au-dot.needs_auth, .dsh-au-dot.unknown, .dsh-au-dot.offline { background:var(--dsw-alias-label-secondary,#6b7280); }
        .dsh-au-badge { font-size:10px; line-height:16px; padding:0 5px; border-radius:4px; background:var(--dsw-alias-interactive-bg-hover-solid,#262c3a); color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-tab.active .dsh-au-badge { background:var(--dsw-alias-state-business-tertiary,#243a5d); color:var(--dsw-alias-label-secondary,#bfd8ff); }
        .dsh-au-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; -webkit-app-region:no-drag; }
        .dsh-au-action-group { display:flex; align-items:center; gap:4px; }
        .dsh-au-mobile-controls { display:flex; align-items:center; gap:6px; order:3; flex-shrink:0; -webkit-app-region:no-drag; }
        /* 双 class 才能压过后面的 .dsh-au-icon-btn { display:inline-flex }，否则桌面也会露出汉堡菜单。 */
        .dsh-au-icon-btn.dsh-au-mobile-menu { display:none; }
        .dsh-au-mobile-collapse { min-width:30px; width:30px; padding:0; }
        /* 以顶栏为悬浮菜单锚点；展开时不改变顶栏高度或远程舞台几何。 */
        .dsh-au-topbar.compact-mobile { position:relative; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:5px 8px; padding:5px 8px; min-height:38px; }
        .dsh-au-topbar.compact-mobile .dsh-au-mobile-controls { display:flex; order:0; gap:5px; }
        .dsh-au-topbar.compact-mobile .dsh-au-icon-btn.dsh-au-mobile-menu { display:inline-flex; }
        .dsh-au-topbar.compact-mobile .dsh-au-mobile-controls .dsh-au-icon-btn { min-width:44px; width:44px; height:44px; padding:0; }
        .dsh-au-topbar.compact-mobile .dsh-au-mobile-controls .dsh-au-tool-label { display:none; }
        .dsh-au-topbar.compact-mobile .dsh-au-mobile-menu[aria-expanded="true"] { border-color:var(--dsw-alias-state-business-primary,#3b82f6); color:var(--dsw-alias-label-primary,#f8fafc); background:var(--dsw-alias-state-business-tertiary,#172947); }
        .dsh-au-topbar.compact-mobile .dsh-au-actions { display:none; }
        .dsh-au-topbar.compact-mobile.mobile-tools-open .dsh-au-actions { display:flex; position:absolute; top:calc(100% + 6px); right:8px; z-index:20; width:max-content; max-width:calc(100% - 16px); box-sizing:border-box; flex-direction:column; align-items:stretch; gap:8px; min-height:0; max-height:min(60dvh,420px); overflow-y:auto; overscroll-behavior:contain; padding:6px; border:1px solid var(--dsw-alias-border-l2,#2e3646); border-radius:8px; background:var(--dsw-alias-bg-layer-2,#12151e); box-shadow:0 8px 24px rgba(3,7,18,.35); scrollbar-width:thin; scrollbar-color:#4b5563 transparent; }
        .dsh-au-topbar.compact-mobile .dsh-au-action-group { flex-direction:column; align-items:stretch; gap:5px; }
        /* 每行填满内容宽度的菜单面板，保留完整标签及至少 44px 的触摸高度。 */
        .dsh-au-topbar.compact-mobile .dsh-au-actions .dsh-au-icon-btn { box-sizing:border-box; width:100%; min-width:0; flex-shrink:0; justify-content:flex-start; min-height:44px; height:auto; padding:12px; gap:10px; }
        .dsh-au-topbar.compact-mobile .dsh-au-tool-label { display:inline; font-size:14px; line-height:1.3; }
        .dsh-au-topbar.compact-mobile .dsh-au-action-divider { width:100%; height:1px; flex-shrink:0; }
        .dsh-au-topbar.compact-mobile .dsh-au-tabs { gap:5px; }
        .dsh-au-topbar.compact-mobile .dsh-au-tab { min-height:30px; padding:3px 8px; }
        .dsh-au-topbar.compact-mobile .dsh-au-badge { display:none; }
        .dsh-au-action-divider { width:1px; height:20px; background:var(--dsw-alias-border-l2,#2e3646); }
        /* 按钮使用宿主主题变量，避免浅色模式沿用深色底和浅色字。 */
        .dsh-au-btn { padding:4px 10px; border-radius:6px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); cursor:pointer; font-size:12px; white-space:nowrap; -webkit-app-region:no-drag; }
        .dsh-au-icon-btn { position:relative; display:inline-flex; align-items:center; justify-content:center; gap:5px; min-width:54px; height:30px; padding:0 8px; border:1px solid var(--dsw-alias-border-l2,#2e3646); border-radius:7px; background:var(--dsw-alias-bg-layer-1,#1a1f2c); color:var(--dsw-alias-label-secondary,#aeb9ca); cursor:pointer; white-space:nowrap; transition:color .15s, border-color .15s, background .15s, transform .15s; -webkit-app-region:no-drag; }
        .dsh-au-icon-btn:hover { border-color:var(--dsw-alias-state-business-primary,#4b5563); background:var(--dsw-alias-interactive-bg-hover-solid,#212838); color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-icon-btn:active { transform:translateY(1px); }
        .dsh-au-icon-btn:disabled { cursor:wait; opacity:.62; }
        .dsh-au-icon-btn:focus-visible { outline:2px solid #3b82f6; outline-offset:2px; }
        .dsh-au-icon-btn svg { width:16px; height:16px; flex:0 0 auto; }
        .dsh-au-tool-label { font-size:11px; line-height:1; font-weight:600; letter-spacing:.02em; }
        .dsh-au-icon-btn.primary { background:#2563eb; border-color:#3b82f6; color:#fff; }
        .dsh-au-icon-btn.primary:hover { background:#1d4ed8; border-color:#3b82f6; }
        .dsh-au-action-status[data-lan-state="on"] { border-color:var(--dsw-alias-state-success-primary,#10b98166); color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#34d399) 50%,var(--dsw-alias-label-primary,#e5e7eb)); }
        .dsh-au-action-status[data-lan-state="off"] { border-color:var(--dsw-alias-border-l2,#64748b); color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-action-status::after { content:''; position:absolute; right:4px; bottom:4px; width:5px; height:5px; border:1.5px solid var(--dsw-alias-bg-layer-1,#1a1f2c); border-radius:50%; background:var(--dsw-alias-label-secondary,#64748b); }
        .dsh-au-action-status[data-lan-state="on"]::after { background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#10b981) 70%,var(--dsw-alias-label-primary,#e5e7eb)); }
        .dsh-au-toolbar-spin { animation:dsh-au-spin .8s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .dsh-au-icon-btn { transition:none; } .dsh-au-toolbar-spin { animation-duration:1.15s; } }
        .dsh-au-btn:hover { border-color:var(--dsw-alias-state-business-primary,#2563eb); background:var(--dsw-alias-interactive-bg-hover-solid,#f3f4f6); }
        .dsh-au-btn:active { transform:scale(.98); }
        .dsh-au-btn:disabled { cursor:wait; opacity:.55; transform:none; }
        .dsh-au-btn.primary { background:#2563eb; border-color:#3b82f6; color:#fff; }
        .dsh-au-btn.on { border-color:#10b98188; color:#34d399; }
        .dsh-au-btn.off { border-color:#ef444488; color:#f87171; }
        .dsh-au-iframe { position:absolute; inset:0; width:100%; height:100%; border:none; background:#0f1117; color-scheme:dark; }
        .dsh-au-center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:24px; z-index:2; }
        .dsh-au-loading { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; background:rgba(15,17,23,0.78); color:#9ca3af; font-size:13px; pointer-events:none; z-index:1; }
        .dsh-au-stage-transition-mask { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(15,17,23,0.52); backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); color:#e2e8f0; font-size:13px; pointer-events:auto; z-index:5; transition:opacity .15s ease; }
        .dsh-au-stage-transition-pill { display:inline-flex; align-items:center; gap:10px; padding:10px 18px; border-radius:999px; background:rgba(22,25,34,0.92); border:1px solid rgba(59,130,246,0.32); box-shadow:0 10px 28px rgba(0,0,0,0.45); color:#f1f5f9; font-size:13px; font-weight:500; }
        .dsh-au-ext-native-loading { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:24px; background:var(--dsw-alias-bg-layer-1,#111318); color:var(--dsw-alias-label-secondary,#9ca3af); z-index:4; pointer-events:auto; }
        .dsh-au-ext-native-loading-inner { display:flex; flex-direction:column; align-items:center; gap:10px; max-width:min(420px,80%); text-align:center; }
        .dsh-au-ext-native-loading-text { font-size:13.5px; font-weight:500; color:var(--dsw-alias-label-primary,#e5e7eb); }
        .dsh-au-ext-native-loading-title { font-size:12px; color:var(--dsw-alias-label-tertiary,#8b98ad); max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-spinner { width:22px; height:22px; border:2px solid var(--dsw-alias-border-l2,#334155); border-top-color:var(--dsw-alias-state-business-primary,#3b82f6); border-radius:50%; animation:dsh-au-spin .8s linear infinite; }
        @keyframes dsh-au-spin { to { transform:rotate(360deg); } }
        .dsh-au-card { box-sizing:border-box; width:400px; max-width:100%; background:#161922; border:1px solid #2e3646; border-radius:10px; padding:20px; display:flex; flex-direction:column; gap:12px; color:#e5e7eb; font-size:13px; line-height:1.45; }
        .dsh-au-card *, .dsh-au-card *::before, .dsh-au-card *::after { box-sizing:border-box; }
        .dsh-au-input { width:100%; padding:8px 10px; border-radius:6px; border:1px solid #2e3646; background:#0f1117; color:#fff; font-size:13px; box-sizing:border-box; }
        .dsh-au-mask { position:fixed; inset:0; background:rgba(0,0,0,0.6); display:flex; align-items:center; justify-content:center; z-index:9999; }
        .dsh-au-remote-manager { width:min(930px,96vw); height:min(840px,calc(92dvh - 24px)); max-height:calc(92dvh - 24px); padding:0; gap:0; overflow:hidden; font-size:13px; line-height:1.45; border-radius:12px; box-shadow:0 20px 48px rgba(3,7,18,.68); }
        .dsh-au-remote-manager-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 16px; border-bottom:1px solid #262f40; background:#181d29; flex:0 0 auto; }
        .dsh-au-remote-manager-title { display:flex; flex-direction:column; gap:2px; min-width:0; }
        .dsh-au-remote-manager-title strong { font-size:14px; font-weight:600; color:#f8fafc; line-height:1.35; }
        .dsh-au-remote-manager-title span { color:#94a3b8; font-size:11.5px; line-height:1.35; }
        .dsh-au-remote-manager-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
        .dsh-au-remote-list { display:flex; flex:1 1 auto; flex-direction:column; min-height:0; gap:12px; overflow-y:auto; overscroll-behavior:contain; padding:14px 16px; }
        .dsh-au-remote-device { flex:0 0 auto; border:1px solid #283142; border-radius:8px; background:#131722; overflow:hidden; }
        .dsh-au-lan-control { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; padding:11px 14px; background:#161b27; }
        .dsh-au-lan-control-main { display:flex; flex-direction:column; gap:3px; min-width:0; }
        .dsh-au-lan-control-actions { display:inline-flex; align-items:center; gap:8px; flex-shrink:0; }
        .dsh-au-remote-device-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 14px; background:#181e2c; border-bottom:1px solid #222a3a; }
        .dsh-au-remote-device-routes { display:flex; flex-direction:column; gap:4px; padding:6px; }
        .dsh-au-remote-row { box-sizing:border-box; width:100%; display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:12px; padding:8px; border:1px solid transparent; border-radius:6px; background:transparent; color:#e5e7eb; text-align:left; transition:background .15s ease, border-color .15s ease; }
        .dsh-au-remote-row:hover { background:rgba(255,255,255,.025); border-color:#232b3b; }
        .dsh-au-remote-row[data-status-diff="false"] { grid-template-columns:minmax(0,1fr) auto; }
        .dsh-au-remote-row-main { min-width:0; display:flex; flex-direction:column; gap:3px; }
        button.dsh-au-remote-row-main { padding:0; border:0; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; }
        button.dsh-au-remote-row-edit:hover .dsh-au-remote-row-name { color:#f8fafc; }
        button.dsh-au-remote-row-edit:focus-visible { outline:2px solid #3b82f6; outline-offset:3px; border-radius:4px; }
        .dsh-au-remote-row-actions { display:inline-flex; align-items:center; justify-content:flex-end; gap:8px; flex-shrink:0; }
        .dsh-au-copy-link { min-width:58px; padding:6px 12px; }
        .dsh-au-remote-row-name { display:inline-flex; align-items:center; gap:7px; font-size:13px; line-height:18px; font-weight:600; color:#f1f5f9; white-space:nowrap; }
        .dsh-au-remote-row-name svg { width:15px; height:15px; flex:0 0 15px; color:#94a3b8; }
        .dsh-au-remote-row-url { overflow:hidden; color:#94a3b8; font-size:12px; line-height:16px; font-family:Consolas,ui-monospace,monospace; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-remote-row-state { color:#94a3b8; font-size:11.5px; line-height:16px; white-space:nowrap; }
        .dsh-au-lan-control-main .dsh-au-remote-row-state { white-space:normal; }
        .dsh-au-lan-password-form { flex-basis:100%; }
        .dsh-au-remote-empty { padding:36px 16px; color:#94a3b8; text-align:center; font-size:12px; }
        .dsh-au-wb-modal { width:min(1056px,78vw); height:min(684px,88dvh); background:#11151e; border:1px solid #2c354d; border-radius:12px; box-shadow:0 20px 56px rgba(3,7,18,.75); display:flex; flex-direction:column; overflow:hidden; color:#f1f5f9; font-size:13.3px; }
        .dsh-au-wb-modal.dsh-au-wb-panel { width:100%; height:100%; max-width:none; max-height:none; border:0; border-radius:0; box-shadow:none; }
        .dsh-au-wb-head { padding:10px 14px; border-bottom:1px solid #1f2637; background:#161b26; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0; }
        .dsh-au-wb-search { flex:1; min-width:0; max-width:420px; padding:7px 11px; border-radius:6px; border:1px solid #2c354d; background:#0b0d12; color:#f1f5f9; font-size:13px; outline:none; }
        .dsh-au-wb-search:focus { border-color:#3b82f6; box-shadow:0 0 0 2px rgba(59,130,246,.22); }
        .dsh-au-wb-body { flex:1; display:grid; grid-template-columns:190px 1fr 330px; min-height:0; }
        .dsh-au-wb-nav { border-right:1px solid #1f2637; background:#161b26; padding:9px; display:flex; flex-direction:column; gap:4px; overflow-y:auto; }
        .dsh-au-wb-navbtn { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 9px; border-radius:6px; border:1px solid transparent; background:transparent; color:#94a3b8; cursor:pointer; font-size:12.8px; text-align:left; }
        .dsh-au-wb-navbtn:hover { background:#1c2230; color:#f1f5f9; }
        .dsh-au-wb-navbtn.active { background:rgba(59,130,246,.18); border-color:#3b82f6; color:#f8fafc; font-weight:600; }
        /* 左栏图标与顶栏同一尺寸（16px 槽位），标题过长时只压缩文字，不挤掉图标或计数 */
        .dsh-au-nav-main { display:flex; align-items:center; gap:7px; min-width:0; flex:1 1 auto; }
        .dsh-au-nav-icon { display:inline-flex; align-items:center; justify-content:center; flex:0 0 16px; width:16px; height:16px; }
        .dsh-au-nav-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-nav-count { flex:0 0 auto; color:#7c8aa0; font-variant-numeric:tabular-nums; }
        .dsh-au-wb-navbtn:hover .dsh-au-nav-count { color:#cbd5e1; }
        .dsh-au-wb-navbtn.active .dsh-au-nav-count { color:#dbeafe; }
        .dsh-au-nav-dot { display:block; width:5px; height:5px; border-radius:50%; background:currentColor; opacity:.5; }
        .dsh-au-wb-center { padding:12px 14px; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:10px; background:#11151e; }
        .dsh-au-wb-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:9px; }
        .dsh-au-wb-card { padding:10px 11px; border-radius:8px; border:1px solid #1f2637; background:#161b26; cursor:pointer; display:flex; flex-direction:column; justify-content:flex-start; gap:5px; text-align:left; transition:border-color .15s,background .15s,box-shadow .15s; }
        .dsh-au-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; }
        .dsh-au-card-head-chips { display:inline-flex; align-items:center; gap:5px; flex:0 0 auto; }
        /* 标题行独占左侧：插件名超长时省略，自研标识不被挤掉 */
        .dsh-au-card-title-row { display:flex; align-items:center; gap:5px; flex:1 1 auto; min-width:0; }
        .dsh-au-card-title-row .dsh-au-card-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-chip-own { flex:0 0 auto; font-weight:700; letter-spacing:.2px; }
        .dsh-au-card-id { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:Consolas,monospace; font-size:10.8px; font-weight:600; color:#6f7f96; }
        .dsh-au-card-title { font-size:13.5px; font-weight:600; color:#f1f5f9; line-height:1.35; }
        .dsh-au-card-ver { font-family:Consolas,monospace; font-size:10.8px; color:#7c8aa0; }
        .dsh-au-card-desc { font-size:11.2px; color:#8b98ad; line-height:1.5; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
        .dsh-au-card-foot { display:flex; align-items:center; justify-content:flex-end; gap:6px; padding-top:6px; border-top:1px solid #1c2230; }
        .dsh-au-card-foot[data-align="split"] { justify-content:space-between; border-top:0; padding-top:2px; }
        .dsh-au-card-status { display:flex; align-items:center; gap:7px; min-width:0; }
        .dsh-au-card-btn { padding:4px 8px; border-radius:5px; border:1px solid #2c354d; background:#0b0d12; color:#94a3b8; font:inherit; font-size:10.8px; cursor:pointer; white-space:nowrap; }
        .dsh-au-card-btn:hover { color:#e2e8f0; border-color:#3b4a63; }
        .dsh-au-card-btn[data-tone="on"] { border-color:rgba(16,185,129,.45); color:#34d399; }
        .dsh-au-card-btn[data-tone="off"] { border-color:rgba(248,113,113,.4); color:#f87171; }
        .dsh-au-card-btn[data-tone="danger"] { border-color:rgba(248,113,113,.45); color:#f87171; }
        .dsh-au-card-btn:disabled { opacity:.38; cursor:not-allowed; }
        .dsh-au-link:disabled { opacity:.5; cursor:not-allowed; }
        .dsh-au-wb-card:hover { border-color:#334155; background:#1c2230; }
        .dsh-au-wb-card.selected { border-color:#3b82f6; background:rgba(59,130,246,.16); box-shadow:inset 0 1px 0 rgba(147,197,253,.22), 0 0 0 1px rgba(59,130,246,.32); }
        .dsh-au-wb-inspector { border-left:1px solid #1f2637; background:#161b26; padding:11px 13px; display:flex; flex-direction:column; gap:9px; min-height:0; overflow-y:auto; }
        .dsh-au-wb-term { flex:1; min-height:150px; border-radius:8px; border:1px solid #2c354d; background:#0b0d12; padding:9px 10px; font-family:Consolas,monospace; font-size:11.5px; line-height:1.65; color:#94a3b8; overflow-y:auto; display:flex; flex-direction:column; gap:6px; }
        .dsh-au-wb-pill { display:inline-flex; align-items:center; gap:5px; padding:4px 8px; border-radius:5px; border:1px solid #2c354d; background:#0b0d12; color:#94a3b8; font-size:11px; cursor:pointer; }
        .dsh-au-wb-pill:active { transform:scale(.98); }
        .dsh-au-wb-pill:disabled { cursor:not-allowed; opacity:.55; transform:none; }
        .dsh-au-wb-pill.on { border-color:#10b981; background:rgba(16,185,129,.14); color:#10b981; font-weight:600; }
        .dsh-au-wb-pill.sel { border-color:#3b82f6; background:rgba(59,130,246,.18); color:#93c5fd; font-weight:600; }
        .dsh-au-svc-filter-bar { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
        .dsh-au-svc-filter-pills { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; }
        .dsh-au-svc-filter-note { font-size:11.5px; color:var(--au-faint, #8b98ad); font-variant-numeric:tabular-nums; }

        .dsh-au-wb-foot { padding:8px 14px; border-top:1px solid #1f2637; background:#161b26; display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:11px; color:#64748b; flex-shrink:0; }

        /* 右侧详情：克制样式，去掉多层框，用分隔线与 chips 承担层级 */
        .dsh-au-insp-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
        .dsh-au-insp-name { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:15.5px; font-weight:650; color:#f1f5f9; }
        .dsh-au-insp-id { flex:0 1 auto; max-width:58%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:Consolas,monospace; font-size:11px; color:#7c8aa0; }
        .dsh-au-insp-desc { font-size:11.4px; line-height:1.55; color:#8b98ad; }
        /* 右栏窄，提示框跟着降一档字号，避免两三句话撑成四行抢走正文层级 */
        .dsh-au-wb-inspector .dsh-au-quota-shell { font-size:11.8px; line-height:1.6; color:#94a3b8; gap:5px; padding:9px 10px; }
        .dsh-au-insp-files { display:flex; flex-direction:column; gap:2px; padding:8px 0; border-bottom:1px solid #1c2230; }
        .dsh-au-insp-file-label { font-size:11px; color:#8b98ad; }
        .dsh-au-insp-file { font-family:Consolas,monospace; font-size:11px; line-height:1.5; color:#b0becf; word-break:normal; overflow-wrap:anywhere; }
        .dsh-au-chips { display:flex; flex-wrap:wrap; gap:5px; }
        /* 动作与其影响范围成组：说明比按钮低一档，不抢主操作 */
        .dsh-au-act-block { display:flex; flex-direction:column; gap:4px; }
        .dsh-au-act-hint { font-size:10.8px; line-height:1.45; color:#7c8aa0; }
        .dsh-au-chip { display:inline-flex; align-items:center; gap:5px; padding:3px 7px; border-radius:4px; background:rgba(148,163,184,.09); color:#94a3b8; font-size:10.6px; white-space:nowrap; }
        .dsh-au-chip[data-tone="emerald"] { background:rgba(16,185,129,.13); color:#34d399; }
        .dsh-au-chip[data-tone="amber"] { background:rgba(245,158,11,.13); color:#fbbf24; }
        .dsh-au-chip[data-tone="blue"] { background:rgba(59,130,246,.13); color:#93c5fd; }
        .dsh-au-chip[data-tone="violet"] { background:rgba(139,92,246,.18); color:#c4b5fd; }
        .dsh-au-chip[data-tone="muted"] { background:rgba(148,163,184,.09); color:#8b98ad; }
        .dsh-au-act { display:flex; gap:6px; }
        .dsh-au-act .dsh-au-btn { flex:1; font-size:12px; padding:7px 8px; }
        .dsh-au-kv { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; padding:7px 0; border:0; border-bottom:1px solid #1c2230; background:transparent; color:#c7d2e0; font:inherit; font-size:11.8px; text-align:left; cursor:pointer; }
        .dsh-au-kv:hover { color:#f1f5f9; }
        .dsh-au-kv-val { display:inline-flex; align-items:center; gap:5px; font-size:11.3px; font-weight:600; }
        .dsh-au-dot { width:6px; height:6px; border-radius:50%; flex:0 0 6px; }
        .dsh-au-link { align-self:flex-start; padding:2px 0; border:0; background:transparent; color:#8b98ad; font:inherit; font-size:11.3px; cursor:pointer; text-decoration:underline; text-underline-offset:3px; }
        .dsh-au-link:hover { color:#e2e8f0; }
        .dsh-au-link[data-tone="danger"] { color:#f87171; }
        .dsh-au-note { font-size:11.2px; line-height:1.6; color:#8b98ad; white-space:pre-wrap; word-break:break-word; }
        .dsh-au-note[data-tone="busy"] { color:#93c5fd; display:flex; align-items:center; gap:6px; }
        .dsh-au-note[data-tone="ok"] { color:#34d399; }
        .dsh-au-note[data-tone="err"] { color:#fbbf24; }
        .dsh-au-svc-spinner { width:12px; height:12px; border:2px solid #60a5fa; border-top-color:transparent; border-radius:50%; animation:dsh-au-spin .7s linear infinite; flex:0 0 auto; }
        @media (prefers-reduced-motion: reduce) { .dsh-au-btn:active, .dsh-au-wb-pill:active { transform:none; } .dsh-au-svc-spinner { animation-duration:1.15s; } }
        /* 平板：左侧导航保留，详情面板下沉到内容下方 */
        @media (max-width:1024px) {
          .dsh-au-wb-modal { width:min(94vw,760px); height:min(86dvh,720px); }
          .dsh-au-wb-modal.dsh-au-wb-panel { width:100%; height:100%; }
          .dsh-au-wb-body { grid-template-columns:150px minmax(0,1fr); grid-template-rows:minmax(0,1fr) auto; }
          .dsh-au-wb-nav { grid-row:1 / span 2; }
          .dsh-au-wb-inspector { grid-column:2; max-height:40dvh; border-left:0; border-top:1px solid #1f2637; }
          .dsh-au-wb-grid { grid-template-columns:1fr; }
        }
        /* 手机：整屏抽屉，导航改为横向滚动条，页面统一纵向滚动 */
        @media (max-width:720px) {
          .dsh-au-wb-modal { width:100vw; height:100dvh; max-height:none; border-radius:0; border:0; font-size:14.5px; padding-bottom:env(safe-area-inset-bottom); }
          .dsh-au-wb-modal.dsh-au-wb-panel { width:100%; height:100%; padding-bottom:0; }
          .dsh-au-wb-head { flex-wrap:wrap; gap:8px; padding:8px 10px; }
          .dsh-au-wb-search { max-width:none; width:100%; flex:1 1 100%; }
          .dsh-au-wb-body { display:flex; flex-direction:column; overflow-y:auto; }
          /* 长列表不能压扁导航；横向滚动只发生在选项条内，正文继续纵向滚动。 */
          .dsh-au-wb-nav { flex:0 0 auto; min-height:59px; min-width:0; width:100%; box-sizing:border-box; flex-direction:row; gap:6px; padding:7px 8px; overflow-x:auto; overflow-y:hidden; border-right:0; border-bottom:1px solid #1f2637; }
          .dsh-au-wb-navbtn { flex:0 0 auto; min-height:44px; white-space:nowrap; font-size:13px; }
          .dsh-au-nav-section, .dsh-au-nav-divider { display:none; }
          .dsh-au-wb-center, .dsh-au-wb-inspector { overflow:visible; padding:10px 12px; }
          .dsh-au-wb-inspector { border-left:0; border-top:1px solid #1f2637; max-height:none; }
          .dsh-au-wb-term { min-height:120px; max-height:200px; }
          .dsh-au-wb-foot { display:none; }
          .dsh-au-wb-pill, .dsh-au-btn { min-height:34px; }
        }
        .dsh-au-quota-shell { display:flex; flex-direction:column; gap:8px; padding:10px 12px; border-radius:10px; border:1px solid #2c354d; background:#11151e; }
        .dsh-au-quota-card { padding:10px 12px; border-radius:8px; border:1px solid #1f2637; background:#161b26; display:flex; flex-direction:column; gap:8px; }
        .dsh-au-quota-head { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:13px; font-weight:650; color:#f1f5f9; border-bottom:1px solid #1f2637; padding-bottom:6px; }
        .dsh-au-quota-head > span:first-child { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-quota-head > span:last-child { margin-left:auto; }
        .dsh-au-quota-row { display:flex; flex-direction:column; gap:3px; padding:5px 0; border-bottom:1px solid rgba(255,255,255,0.05); }
        .dsh-au-quota-row:first-child { padding-top:2px; }
        .dsh-au-quota-row:last-child { border-bottom:0; padding-bottom:1px; }
        .dsh-au-quota-row > span:first-child { font-size:11px; color:#8b98ad; font-weight:500; letter-spacing:0.2px; line-height:1.3; }
        .dsh-au-quota-row > span:last-child { font-size:12.6px; font-weight:600; line-height:1.45; text-align:left; overflow-wrap:break-word; word-break:break-word; }
        .dsh-au-result-grid { display:flex; flex-direction:column; }
        .dsh-au-result-tile { display:grid; grid-template-columns:88px minmax(0,1fr) minmax(0,auto); align-items:baseline; gap:4px 9px; min-width:0; padding:6px 0; border-bottom:1px solid #1c2230; }
        .dsh-au-result-tile:last-child { border-bottom:0; }
        .dsh-au-tile-label { font-size:10.8px; line-height:1.4; color:#8b98ad; }
        .dsh-au-tile-value { font-size:11.6px; font-weight:650; line-height:1.45; color:#f1f5f9; overflow-wrap:anywhere; text-wrap:balance; }
        .dsh-au-tile-value[data-tone="emerald"] { color:#34d399; }
        .dsh-au-tile-value[data-tone="blue"] { color:#93c5fd; }
        .dsh-au-tile-value[data-tone="amber"] { color:#fbbf24; }
        .dsh-au-tile-value[data-tone="rose"] { color:#f87171; }
        .dsh-au-tile-badge { min-width:0; justify-self:end; font-size:10px; font-weight:600; line-height:1.45; color:#8b98ad; text-align:right; overflow-wrap:anywhere; }
        .dsh-au-tone-badge { display:inline-flex; align-items:center; max-width:100%; padding:2px 7px; border-radius:999px; font-size:10.6px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .dsh-au-tone-badge[data-tone="emerald"] { background:rgba(16,185,129,.16); color:#34d399; border:1px solid rgba(16,185,129,.38); }
        .dsh-au-tone-badge[data-tone="blue"] { background:rgba(59,130,246,.18); color:#93c5fd; border:1px solid rgba(59,130,246,.42); }
        .dsh-au-tone-badge[data-tone="amber"] { background:rgba(245,158,11,.16); color:#fbbf24; border:1px solid rgba(245,158,11,.4); }
        .dsh-au-tone-badge[data-tone="rose"] { background:rgba(239,68,68,.16); color:#f87171; border:1px solid rgba(239,68,68,.4); }
        .dsh-au-tone-badge[data-tone="violet"] { background:rgba(139,92,246,.18); color:#c4b5fd; border:1px solid rgba(139,92,246,.42); }
        .dsh-au-log-sec { margin-top:4px; padding:4px 10px; border:1px solid rgba(16,185,129,.35); background:rgba(16,185,129,.10); color:#34d399; font-weight:700; border-radius:5px; }
        .dsh-au-log-done { margin-top:4px; padding:5px 10px; border-radius:6px; background:rgba(16,185,129,.14); border:1px solid rgba(16,185,129,.35); color:#34d399; font-weight:600; }
        .dsh-au-log-err { margin-top:4px; padding:5px 10px; border-radius:6px; background:rgba(245,158,11,.14); border:1px solid rgba(245,158,11,.4); color:#fbbf24; font-weight:600; }
        /* 设置分区：顶部 4 分段页签 + 紧凑分组卡片，按场景聚合减负。 */
        .dsh-au-settings-page { display:flex; flex-direction:column; gap:16px; width:min(100%, 880px); padding:4px 0 28px; color:var(--dsw-alias-label-primary,#e5e7eb); }
        .dsh-au-settings-tabs { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:4px; padding:4px; border-radius:12px; border:1px solid var(--dsw-alias-border-l1,#262f40); background:color-mix(in srgb, var(--dsw-alias-bg-layer-1,#1a1f2c) 85%, transparent); }
        .dsh-au-settings-tab { display:flex; flex-direction:column; align-items:flex-start; justify-content:center; gap:2px; min-width:0; padding:8px 12px; border:1px solid transparent; border-radius:9px; background:transparent; color:var(--dsw-alias-label-secondary,#9ca3af); font:inherit; text-align:left; cursor:pointer; transition:background-color .15s, border-color .15s, color .15s, box-shadow .15s; -webkit-app-region:no-drag; }
        .dsh-au-settings-tab:hover { color:var(--dsw-alias-label-primary,#f9fafb); background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 5%, transparent); }
        .dsh-au-settings-tab.is-active { background:var(--dsw-alias-bg-layer-2,#2c2c2e); border-color:var(--dsw-alias-border-l2,#3a4354); color:var(--dsw-alias-label-primary,#f9fafb); box-shadow:0 1px 3px rgba(0,0,0,.18); }
        .dsh-au-settings-tab:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#7aaaff); outline-offset:2px; }
        .dsh-au-settings-tab-label { font-size:13.5px; font-weight:600; line-height:1.3; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
        .dsh-au-settings-tab-hint { font-size:11px; line-height:1.3; color:var(--dsw-alias-label-tertiary,#8b98ad); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
        .dsh-au-settings-tab.is-active .dsh-au-settings-tab-hint { color:var(--dsw-alias-label-secondary,#aeb9ca); }
        @media (max-width:640px) {
          .dsh-au-settings-tabs { grid-template-columns:repeat(2, minmax(0, 1fr)); }
          .dsh-au-settings-tab-hint { display:none; }
        }
        .dsh-au-settings-panel { display:flex; flex-direction:column; gap:16px; min-width:0; }
        .dsh-au-settings-panel[hidden] { display:none; }
        .dsh-au-settings-section-block { display:flex; flex-direction:column; gap:7px; min-width:0; }
        .dsh-au-settings-card-label { font-size:12px; font-weight:600; letter-spacing:0.01em; color:var(--dsw-alias-label-tertiary,#8b98ad); padding:0 4px; }
        .dsh-au-settings-card { display:flex; flex-direction:column; border:1px solid var(--dsw-alias-border-l1,#262f40); border-radius:14px; background:color-mix(in srgb, var(--dsw-alias-bg-layer-1,#1a1f2c) 76%, transparent); overflow:hidden; }
        /* 分组卡片内 h3 只留给读屏，避免和开关标题叠两层。 */
        .dsh-au-settings-card .dsh-au-settings-group > h3 { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
        .dsh-au-settings-group { display:flex; flex-direction:column; gap:10px; }
        .dsh-au-settings-card > .dsh-au-settings-group { padding:14px 16px; }
        .dsh-au-settings-card > .dsh-au-settings-group + .dsh-au-settings-group { border-top:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-settings-group h3 { margin:0; font-size:14px; font-weight:600; line-height:1.4; }
        .dsh-au-settings-row { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
        .dsh-au-settings-desc { margin:0; min-width:0; color:var(--dsw-alias-label-secondary,#9ca3af); font-size:12.5px; line-height:1.55; }
        .dsh-au-settings-title { display:block; margin:0 0 2px; font-size:13.5px; color:var(--dsw-alias-label-primary,#e5e7eb); font-weight:600; }
        .dsh-au-settings-row > .dsh-au-switch,
        .dsh-au-settings-row > .dsh-au-cloud-sync-controls { margin-top:1px; }
        .dsh-au-settings-hint { margin:0; color:var(--dsw-alias-label-tertiary,#8b98ad); font-size:11.5px; line-height:1.5; font-variant-numeric:tabular-nums; }
        /* 条目固定四层：标题与开关一行，说明、补充、注释和按钮各下一行。 */
        .dsh-au-settings-item { display:flex; flex-direction:column; gap:4px; min-width:0; }
        .dsh-au-settings-item-head { display:flex; align-items:center; justify-content:space-between; gap:16px; min-width:0; }
        .dsh-au-settings-title-wrap { display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap; min-width:0; }
        .dsh-au-settings-badge { display:inline-flex; align-items:center; padding:1px 7px; border-radius:999px; font-size:11px; font-weight:500; line-height:1.5; border:1px solid var(--dsw-alias-border-l2,#3a4354); background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 6%, transparent); color:var(--dsw-alias-label-secondary,#9ca3af); white-space:nowrap; }
        .dsh-au-settings-item-head .dsh-au-settings-title { min-width:0; margin:0; line-height:22px; }
        .dsh-au-settings-item-head > .dsh-au-switch { flex:0 0 auto; }
        .dsh-au-settings-item .dsh-au-settings-desc { margin:0; line-height:1.55; }
        .dsh-au-settings-item .dsh-au-settings-hint { margin:4px 0 0; padding:5px 9px; border-radius:7px; background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 5%, transparent); }
        .dsh-au-settings-item-extra { min-width:0; margin-top:4px; }
        .dsh-au-settings-item-actions { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:8px; margin-top:6px; }
        .dsh-au-settings-item-actions .dsh-au-btn { min-height:30px; padding:5px 11px; font-size:12.5px; font-weight:500; background:var(--dsw-alias-bg-layer-2,#2c2c2e); color:var(--dsw-alias-label-primary,#f9fafb); border-color:var(--dsw-alias-border-l2,#ffffff1f); }
        .dsh-au-settings-item-actions .dsh-au-btn:hover { border-color:var(--dsw-alias-state-business-primary,#7aaaff); background:var(--dsw-alias-interactive-bg-hover-solid,#353638); color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-settings-item-actions .dsh-au-btn:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#7aaaff); outline-offset:2px; }
        .dsh-au-settings-group > .dsh-au-settings-item + .dsh-au-settings-item { margin-top:10px; padding-top:10px; border-top:1px solid var(--dsw-alias-border-l1,#262f40); }
        /* 同步区：标题/说明、操作、状态纵向排，避免长按钮把说明挤成细条。 */
        .dsh-au-settings-stack { display:flex; flex-direction:column; gap:8px; min-width:0; }
        .dsh-au-cloud-sync-action { display:flex; align-items:center; justify-content:space-between; gap:10px 16px; flex-wrap:wrap; }
        .dsh-au-cloud-sync-action .dsh-au-settings-hint { flex:1 1 220px; min-width:0; }
        .dsh-au-cloud-sync-status { display:flex; flex-direction:column; align-items:flex-start; gap:8px; }
        .dsh-au-switch { flex:0 0 auto; position:relative; width:40px; height:22px; padding:2px; border:none; border-radius:999px; background:var(--dsw-alias-border-l2,#39414f); cursor:pointer; transition:background-color .15s ease; -webkit-app-region:no-drag; }
        .dsh-au-switch[aria-checked="true"] { background:var(--dsw-alias-brand-primary,#3b82f6); }
        .dsh-au-switch:disabled { cursor:default; opacity:.5; }
        .dsh-au-switch:focus-visible { outline:2px solid var(--dsw-alias-brand-primary,#3b82f6); outline-offset:2px; }
        .dsh-au-switch-knob { display:block; width:18px; height:18px; border-radius:50%; background:var(--dsw-alias-label-primary-foreground,#fff); box-shadow:0 1px 2px rgba(0,0,0,.24); transform:translateX(0); transition:transform .15s ease; }
        .dsh-au-switch[aria-checked="true"] .dsh-au-switch-knob { transform:translateX(18px); }
        /* 自动续跑与智能恢复设置面板配套样式 */
        .dsh-au-auto-continue-config { display:flex; flex-direction:column; gap:12px; padding:14px; margin-top:4px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:10px; background:var(--dsw-alias-bg-layer-2,#f8fafc); }
        .dsh-au-auto-continue-row { display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:13px; }
        .dsh-au-auto-continue-label { color:var(--dsw-alias-label-primary,#1f2937); font-weight:500; }
        .dsh-au-auto-continue-input-wrap { display:inline-flex; align-items:center; gap:6px; }
        .dsh-au-auto-continue-number-input { width:80px; height:28px; padding:2px 8px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); font:inherit; font-size:13px; text-align:right; }
        .dsh-au-auto-continue-text-input { flex:1; min-width:140px; height:28px; padding:2px 8px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); font:inherit; font-size:13px; }
        .dsh-au-auto-continue-text-input:disabled { opacity:.5; cursor:not-allowed; }
        .dsh-au-auto-continue-unit { color:var(--dsw-alias-label-tertiary,#6b7280); font-size:12px; }
        .dsh-au-auto-continue-checkbox-label { display:inline-flex; align-items:center; gap:8px; cursor:pointer; color:var(--dsw-alias-label-primary,#1f2937); font-size:13px; user-select:none; }
        .dsh-au-auto-continue-checkbox { width:16px; height:16px; accent-color:var(--dsw-alias-state-business-primary,#2563eb); cursor:pointer; }
        .dsh-au-auto-continue-btn { padding:4px 12px; border:1px solid var(--dsw-alias-state-business-primary,#2563eb); border-radius:6px; background:var(--dsw-alias-state-business-primary,#2563eb); color:#fff; font-size:12px; font-weight:500; cursor:pointer; transition:opacity .15s; }
        .dsh-au-auto-continue-btn:hover { opacity:.9; }
        .dsh-au-auto-continue-btn:disabled { opacity:.5; cursor:default; }
        .dsh-au-auto-continue-btn.secondary { background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); border:1px solid var(--dsw-alias-border-l2,#d1d5db); }
        .dsh-au-auto-continue-btn.secondary:hover { background:var(--dsw-alias-interactive-bg-hover-solid,#f3f4f6); }
        .dsh-au-auto-continue-btn.danger { background:transparent; color:#ef4444; border:1px solid rgba(239,68,68,0.35); }
        .dsh-au-auto-continue-btn.danger:hover:not(:disabled) { background:rgba(239,68,68,0.12); border-color:#ef4444; }
        .dsh-au-auto-continue-btn.danger:disabled { opacity:.4; cursor:not-allowed; }
        .dsh-au-auto-continue-trigger-btn { flex-shrink:0; display:inline-flex; align-items:center; gap:6px; padding:4px 12px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); font-size:12px; font-weight:500; cursor:pointer; transition:all .15s ease; user-select:none; }
        .dsh-au-auto-continue-trigger-btn:hover { background:var(--dsw-alias-interactive-bg-hover-solid,#f3f4f6); }
        .dsh-au-auto-continue-trigger-btn:disabled { opacity:.5; cursor:default; }
        .dsh-au-auto-continue-summary-bar { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 14px; margin-top:4px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:8px; background:var(--dsw-alias-bg-layer-2,#f8fafc); font-size:12.5px; }
        .dsh-au-auto-continue-summary-text { min-width:0; flex:1; color:var(--dsw-alias-label-secondary,#6b7280); line-height:1.5; }
        .dsh-au-auto-continue-modal { width:min(680px,95vw); max-height:min(820px,90dvh); }
        .dsh-au-auto-continue-modal-body { padding:16px 20px; display:flex; flex-direction:column; gap:14px; overflow-y:auto; overscroll-behavior:contain; max-height:calc(820px - 140px); }
        .dsh-au-auto-continue-saved-badge { display:inline-flex; align-items:center; gap:4px; font-size:12px; color:#34d399; }
        /* 结构化规则卡片列表与字段网格 */
        .dsh-au-ac-rules-container { display:flex; flex-direction:column; gap:12px; }
        .dsh-au-ac-rule-card { border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:10px; background:var(--dsw-alias-bg-layer-2,#f8fafc); padding:12px 14px; display:flex; flex-direction:column; gap:10px; transition:border-color .15s ease; }
        .dsh-au-ac-rule-card:hover { border-color:var(--dsw-alias-state-business-primary,#2563eb); }
        .dsh-au-ac-rule-header { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
        .dsh-au-ac-rule-header-left { display:flex; align-items:center; gap:8px; flex:1; min-width:240px; }
        .dsh-au-ac-rule-name-input { flex:1; height:28px; padding:2px 8px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); font:inherit; font-size:13px; font-weight:600; }
        .dsh-au-ac-rule-name-input:focus { outline:none; border-color:var(--dsw-alias-state-business-primary,#2563eb); }
        .dsh-au-ac-rule-header-right { display:flex; align-items:center; gap:6px; flex-shrink:0; }
        .dsh-au-ac-rule-badge { display:inline-flex; align-items:center; padding:2px 8px; border-radius:999px; font-size:11.5px; font-weight:600; white-space:nowrap; }
        .dsh-au-ac-badge-code { background:rgba(239,68,68,0.12); color:#ef4444; border:1px solid rgba(239,68,68,0.28); }
        .dsh-au-ac-badge-code.code-4xx { background:rgba(245,158,11,0.12); color:#f59e0b; border:1px solid rgba(245,158,11,0.28); }
        .dsh-au-ac-badge-action { background:rgba(59,130,246,0.12); color:#2563eb; border:1px solid rgba(59,130,246,0.28); }
        .dsh-au-ac-rule-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
        .dsh-au-ac-rule-field { display:flex; flex-direction:column; gap:4px; font-size:12px; }
        .dsh-au-ac-rule-field.full-width { grid-column:span 2; }
        .dsh-au-ac-rule-field-label { color:var(--dsw-alias-label-secondary,#6b7280); font-weight:500; font-size:12px; }
        .dsh-au-ac-select { height:28px; padding:2px 8px; border:1px solid var(--dsw-alias-border-l2,#d1d5db); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#1f2937); font:inherit; font-size:12.5px; cursor:pointer; }
        .dsh-au-ac-select:focus { outline:none; border-color:var(--dsw-alias-state-business-primary,#2563eb); }
        .dsh-au-ac-rule-params-row { display:flex; align-items:center; gap:14px; flex-wrap:wrap; font-size:12px; color:var(--dsw-alias-label-primary,#1f2937); }
        .dsh-au-ac-rule-toolbar { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:2px; padding-top:4px; }
        .dsh-au-ac-truncate-card { border:1px dashed var(--dsw-alias-border-l2,#d1d5db); border-radius:10px; background:var(--dsw-alias-bg-layer-2,#f8fafc); padding:10px 14px; display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:13px; }
        .dsh-au-shortcut-list { display:flex; flex-direction:column; border:1px solid var(--dsw-alias-border-l1,#262f40); border-radius:10px; overflow:hidden; }
        .dsh-au-shortcut-row { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; gap:12px; padding:9px 12px; font-size:13px; }
        .dsh-au-shortcut-row + .dsh-au-shortcut-row { border-top:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-shortcut-label { min-width:0; color:var(--dsw-alias-label-primary,#e5e7eb); }
        .dsh-au-kbd { min-width:96px; padding:3px 8px; border:1px solid var(--dsw-alias-border-l1,#2e3646); border-radius:6px; background:var(--dsw-alias-bg-layer-2,#1a1f2c); color:var(--dsw-alias-label-primary,#e5e7eb); font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; text-align:center; }
        .dsh-au-kbd.recording { border-color:var(--dsw-alias-brand-primary,#3b82f6); color:var(--dsw-alias-brand-primary,#3b82f6); }
        .dsh-au-kbd.empty { color:var(--dsw-alias-label-tertiary,#8b98ad); }
        .dsh-au-shortcut-actions { display:flex; gap:6px; }
        .dsh-au-shortcut-footer { display:flex; justify-content:flex-end; gap:6px; flex-wrap:wrap; }
        /* 云端配置自动同步控制区与独立弹窗 */
        .dsh-au-cloud-sync-controls { display:inline-flex; align-items:center; gap:8px; flex-shrink:0; }
        .dsh-au-cloud-sync-controls .dsh-au-btn { font-size:12px; padding:4px 10px; }
        .dsh-au-modal-mask { position:fixed; inset:0; z-index:10000; display:flex; align-items:center; justify-content:center; padding:20px; background:rgba(3,7,18,0.72); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); animation:dsh-au-fade-in .15s ease-out both; }
        .dsh-au-modal-mask-above { z-index:10010; }
        .dsh-au-cloud-sync-modal { width:min(720px,96vw); max-height:min(780px,92dvh); display:flex; flex-direction:column; border:1px solid var(--dsw-alias-border-l1,#262f40); border-radius:14px; background:var(--dsw-alias-bg-layer-1,#151922); color:var(--dsw-alias-label-primary,#f1f5f9); box-shadow:0 24px 64px -12px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.08); overflow:hidden; }
        .dsh-au-cloud-sync-modal-header { flex-shrink:0; display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:16px 20px 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-cloud-sync-modal-header h3 { margin:0; font-size:16.5px; font-weight:600; line-height:1.4; color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-cloud-sync-modal-header p { margin:4px 0 0; font-size:12.5px; line-height:1.5; color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-cloud-sync-modal-close { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary,#94a3b8); cursor:pointer; font-size:18px; line-height:1; }
        .dsh-au-cloud-sync-modal-close:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(255,255,255,0.08)); color:var(--dsw-alias-label-primary,#1f2937); border-color:var(--dsw-alias-border-l2,rgba(255,255,255,0.12)); }
        .dsh-au-cloud-sync-toolbar { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 20px; background:rgba(255,255,255,0.02); border-bottom:1px solid var(--dsw-alias-border-l1,#262f40); font-size:12.5px; }
        .dsh-au-cloud-sync-tabs { display:inline-flex; align-items:center; gap:4px; padding:3px; border-radius:8px; background:var(--dsw-alias-bg-layer-2,#1a1f2c); border:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-cloud-sync-tab { display:inline-flex; align-items:center; gap:6px; padding:4px 12px; border:none; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary,#94a3b8); font-size:12px; font-weight:500; cursor:pointer; transition:background-color .15s, color .15s; }
        .dsh-au-cloud-sync-tab:hover { color:var(--dsw-alias-label-primary,#f1f5f9); }
        .dsh-au-cloud-sync-tab.is-active { background:#2563eb; color:#ffffff; font-weight:600; box-shadow:0 1px 3px rgba(0,0,0,0.25); }
        .dsh-au-cloud-sync-tab-badge { display:inline-flex; align-items:center; padding:0 6px; border-radius:999px; font-size:10.5px; font-weight:600; line-height:1.5; background:rgba(245,158,11,0.22); color:#fcd34d; border:1px solid rgba(245,158,11,0.4); }
        .dsh-au-cloud-sync-tab.is-active .dsh-au-cloud-sync-tab-badge { background:rgba(255,255,255,0.18); color:#fef3c7; border-color:rgba(255,255,255,0.28); }
        .dsh-au-cloud-sync-diff-banner { flex-shrink:0; display:flex; align-items:center; gap:8px; padding:8px 20px; font-size:12px; line-height:1.45; color:#fde68a; background:rgba(245,158,11,0.12); border-bottom:1px solid rgba(245,158,11,0.28); }
        .dsh-au-cloud-sync-outer-diff { display:inline-flex; align-items:center; padding:1px 7px; margin-left:6px; border-radius:999px; font-size:11px; font-weight:600; background:rgba(245,158,11,0.15); color:#fbbf24; border:1px solid rgba(245,158,11,0.35); vertical-align:middle; }
        .dsh-au-cloud-sync-compare-diff-note { padding:4px 8px; margin-bottom:4px; border-radius:6px; font-size:11.5px; line-height:1.45; color:#fde68a; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.28); }
        .dsh-au-cloud-sync-plugin-state { display:inline-flex; align-items:center; padding:1px 6px; border-radius:4px; font-size:11px; font-weight:600; }
        .dsh-au-cloud-sync-plugin-state.is-enabled { background:rgba(16,185,129,0.15); color:#34d399; border:1px solid rgba(16,185,129,0.3); }
        .dsh-au-cloud-sync-plugin-state.is-disabled { background:rgba(148,163,184,0.12); color:#94a3b8; border:1px solid rgba(148,163,184,0.25); }
        .dsh-au-cloud-sync-diff-badge { display:inline-flex; align-items:center; padding:1px 7px; border-radius:999px; font-size:11px; font-weight:600; }
        .dsh-au-cloud-sync-diff-badge.is-sync { background:rgba(16,185,129,0.12); color:#34d399; border:1px solid rgba(16,185,129,0.28); }
        .dsh-au-cloud-sync-diff-badge.is-diff { background:rgba(245,158,11,0.15); color:#fbbf24; border:1px solid rgba(245,158,11,0.35); }
        .dsh-au-cloud-sync-row-actions { display:inline-flex; align-items:center; gap:5px; margin-left:auto; }
        .dsh-au-cloud-sync-mini-btn { padding:2px 7px; border-radius:5px; border:1px solid rgba(59,130,246,0.35); background:rgba(59,130,246,0.12); color:#93c5fd; font-size:11px; font-weight:500; cursor:pointer; transition:all .15s; }
        .dsh-au-cloud-sync-mini-btn:hover { background:#2563eb; border-color:#3b82f6; color:#ffffff; }
        .dsh-au-cloud-sync-mini-btn:disabled { opacity:.5; cursor:wait; }
        .dsh-au-cloud-sync-config-toggle { display:inline-flex; align-items:center; gap:5px; margin-left:4px; padding:2px 8px; border-radius:999px; background:rgba(59,130,246,0.1); border:1px solid rgba(59,130,246,0.25); font-size:11.5px; color:#93c5fd; cursor:pointer; user-select:none; }
        .dsh-au-cloud-sync-config-toggle input[type="checkbox"] { margin:0; width:13px; height:13px; accent-color:#3b82f6; cursor:pointer; }
        .dsh-au-cloud-sync-toolbar-note { color:var(--dsw-alias-label-secondary,#94a3b8); font-size:12px; }
        .dsh-au-cloud-sync-profile-picker { display:inline-flex; align-items:center; gap:6px; }
        .dsh-au-cloud-sync-profile-label { color:var(--dsw-alias-label-secondary,#94a3b8); font-size:11.5px; font-weight:500; }
        .dsh-au-cloud-sync-profile-select { height:26px; padding:2px 8px; border-radius:6px; border:1px solid var(--dsw-alias-border-l1,#2e3646); background:var(--dsw-alias-bg-layer-2,#1a1f2c); color:var(--dsw-alias-label-primary,#f1f5f9); font:inherit; font-size:11.8px; cursor:pointer; }
        .dsh-au-cloud-sync-bulk-actions { display:inline-flex; align-items:center; gap:6px; }
        .dsh-au-cloud-sync-list { display:flex; flex-direction:column; gap:10px; padding:14px 20px 18px; overflow-y:auto; overscroll-behavior:contain; flex:1 1 auto; min-height:0; }
        .dsh-au-cloud-sync-pref-section { display:flex; flex-direction:column; gap:10px; }
        .dsh-au-cloud-sync-pref-title { margin:0; }
        .dsh-au-cloud-sync-pref-jump { flex:0 0 auto; margin-left:auto; }
        .dsh-au-cloud-sync-item { flex-shrink:0; display:flex; flex-direction:column; border:1px solid var(--dsw-alias-border-l1,#262f40); border-radius:10px; background:rgba(255,255,255,0.015); transition:border-color .15s, background .15s, box-shadow .15s; }
        .dsh-au-cloud-sync-item.is-checked { border-color:rgba(59,130,246,0.32); background:rgba(59,130,246,0.025); }
        .dsh-au-cloud-sync-item.is-diff { border-color:rgba(245,158,11,0.42); background:rgba(245,158,11,0.04); }
        .dsh-au-cloud-sync-item:hover { border-color:rgba(59,130,246,0.48); }
        .dsh-au-cloud-sync-item-main { display:flex; align-items:flex-start; gap:12px; padding:11px 14px; cursor:pointer; user-select:none; }
        .dsh-au-cloud-sync-item input[type="checkbox"] { margin-top:2px; width:16px; height:16px; accent-color:#3b82f6; cursor:pointer; flex-shrink:0; }
        .dsh-au-cloud-sync-item-body { display:flex; flex-direction:column; gap:5px; min-width:0; flex:1 1 auto; }
        .dsh-au-cloud-sync-item-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; width:100%; }
        .dsh-au-cloud-sync-item-cat { display:inline-flex; align-items:center; padding:1px 7px; border-radius:5px; font-size:11px; font-weight:600; background:rgba(59,130,246,0.15); color:#93c5fd; border:1px solid rgba(59,130,246,0.32); }
        .dsh-au-cloud-sync-item-title { font-size:13.2px; font-weight:600; color:var(--dsw-alias-label-primary,#f1f5f9); }
        .dsh-au-cloud-sync-item-count { display:inline-flex; align-items:center; padding:1px 6px; border-radius:999px; font-size:10.8px; color:var(--dsw-alias-label-secondary,#94a3b8); background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); }
        .dsh-au-cloud-sync-expand-btn { margin-left:auto; padding:2px 8px; border:1px solid rgba(255,255,255,0.08); border-radius:5px; background:rgba(255,255,255,0.03); color:var(--dsw-alias-label-secondary,#94a3b8); font-size:11.5px; cursor:pointer; transition:background .15s, color .15s; }
        .dsh-au-cloud-sync-expand-btn:hover { background:rgba(255,255,255,0.08); color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-cloud-sync-item-diff { font-size:11.8px; line-height:1.5; color:var(--dsw-alias-label-secondary,#94a3b8); overflow-wrap:anywhere; }
        .dsh-au-cloud-sync-compare-box { display:flex; flex-direction:column; border-top:1px solid rgba(255,255,255,0.07); border-radius:0 0 10px 10px; background:rgba(9,13,22,0.55); padding:8px 14px 12px 42px; gap:4px; }
        .dsh-au-cloud-sync-compare-header { display:grid; grid-template-columns:minmax(130px,1.1fr) minmax(110px,0.9fr) minmax(150px,1.3fr); gap:10px; padding:2px 0 4px; font-size:11px; font-weight:600; color:var(--dsw-alias-label-tertiary,#64748b); border-bottom:1px solid rgba(255,255,255,0.05); }
        .dsh-au-cloud-sync-compare-row { display:grid; grid-template-columns:minmax(130px,1.1fr) minmax(110px,0.9fr) minmax(150px,1.3fr); gap:10px; align-items:baseline; padding:5px 0; font-size:12px; line-height:1.5; border-bottom:1px dashed rgba(255,255,255,0.04); }
        .dsh-au-cloud-sync-compare-row:last-child { border-bottom:0; padding-bottom:2px; }
        .dsh-au-cloud-sync-compare-label { color:var(--dsw-alias-label-secondary,#cbd5e1); font-weight:500; }
        .dsh-au-cloud-sync-compare-default { color:var(--dsw-alias-label-tertiary,#64748b); font-family:Consolas,ui-monospace,monospace; font-size:11.4px; text-decoration:line-through; text-decoration-color:rgba(148,163,184,0.4); }
        .dsh-au-cloud-sync-compare-current { color:#34d399; font-family:Consolas,ui-monospace,monospace; font-size:11.6px; font-weight:600; }
        .dsh-au-cloud-sync-compare-arrow { margin-right:5px; color:#60a5fa; font-weight:700; }
        .dsh-au-cloud-sync-rowlist { flex-shrink:0; display:flex; flex-direction:column; border:1px solid var(--dsw-alias-border-l1,#262f40); border-radius:8px; background:rgba(255,255,255,0.015); overflow:hidden; }
        .dsh-au-cloud-sync-row-item { display:flex; flex-direction:column; border-top:1px solid rgba(255,255,255,0.06); }
        .dsh-au-cloud-sync-row-item:first-child { border-top:0; }
        .dsh-au-cloud-sync-row-item.is-open { background:rgba(59,130,246,0.04); }
        .dsh-au-cloud-sync-row { display:flex; align-items:center; gap:12px; padding:9px 14px; cursor:pointer; user-select:none; transition:background .15s; }
        .dsh-au-cloud-sync-row:hover { background:rgba(59,130,246,0.07); }
        .dsh-au-cloud-sync-row:focus-visible { outline:2px solid #3b82f6; outline-offset:-2px; }
        .dsh-au-cloud-sync-row input[type="checkbox"] { width:16px; height:16px; margin:0; accent-color:#3b82f6; cursor:pointer; flex-shrink:0; }
        .dsh-au-cloud-sync-row-name { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1 1 auto; }
        .dsh-au-cloud-sync-row-title { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:13.2px; font-weight:600; color:var(--dsw-alias-label-primary,#f1f5f9); }
        .dsh-au-cloud-sync-row-tag { font-size:10.5px; font-weight:500; color:var(--dsw-alias-label-tertiary,#64748b); }
        .dsh-au-cloud-sync-row-id { font-family:Consolas,ui-monospace,monospace; font-size:11px; color:var(--dsw-alias-label-tertiary,#64748b); overflow-wrap:anywhere; }
        .dsh-au-cloud-sync-row-hint { font-size:11px; color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-cloud-sync-row-status { flex-shrink:0; font-size:11.5px; color:var(--dsw-alias-label-tertiary,#64748b); }
        .dsh-au-cloud-sync-row-status.is-diff { padding:1px 8px; border-radius:999px; font-size:11px; font-weight:600; color:#fbbf24; background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.35); }
        .dsh-au-cloud-sync-row-chevron { flex-shrink:0; width:14px; text-align:center; font-size:11px; color:var(--dsw-alias-label-tertiary,#64748b); transition:transform .15s; }
        .dsh-au-cloud-sync-row-item.is-open .dsh-au-cloud-sync-row-chevron { transform:rotate(180deg); }
        .dsh-au-cloud-sync-row-panel { display:flex; flex-direction:column; gap:8px; padding:4px 14px 12px 42px; background:rgba(9,13,22,0.55); border-top:1px solid rgba(255,255,255,0.05); }
        .dsh-au-cloud-sync-row-profile { display:flex; align-items:center; gap:8px; padding-top:8px; }
        .dsh-au-cloud-sync-seg { display:inline-flex; align-self:flex-start; margin-top:8px; padding:2px; gap:2px; border-radius:8px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); }
        .dsh-au-cloud-sync-seg-btn { padding:3px 12px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary,#94a3b8); font:inherit; font-size:11.8px; cursor:pointer; transition:background .15s, color .15s; }
        .dsh-au-cloud-sync-seg-btn:hover { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-cloud-sync-seg-btn.is-active { background:#3b82f6; color:#ffffff; font-weight:600; }
        .dsh-au-cloud-sync-row-th, .dsh-au-cloud-sync-row-tr { display:grid; grid-template-columns:minmax(120px,1fr) minmax(110px,1fr) minmax(110px,1fr); gap:10px; }
        .dsh-au-cloud-sync-row-th { padding:2px 0 4px; font-size:11px; font-weight:600; color:var(--dsw-alias-label-tertiary,#64748b); border-bottom:1px solid rgba(255,255,255,0.05); }
        .dsh-au-cloud-sync-row-tr { align-items:baseline; padding:5px 0; font-size:12px; line-height:1.5; border-bottom:1px dashed rgba(255,255,255,0.04); }
        .dsh-au-cloud-sync-row-tr:last-child { border-bottom:0; }
        /* 方案 G：四列对照；本机与云端不同的单元格琥珀色，改过官方默认的细项左侧细条 */
        /* 横向滚动：表格宽度至少撑满容器，内容更宽时整体滚动；单元格不换行，避免长值被挤成多行 */
        .dsh-au-cloud-sync-row-scroll { overflow-x:auto; overflow-y:hidden; padding-bottom:4px; }
        /* 表头与每一行共用同一套列宽：外层定义四列，行用 subgrid 继承，避免各行按自身内容算列宽导致错位 */
        .dsh-au-cloud-sync-row-table { display:grid; grid-template-columns:minmax(170px,max-content) minmax(110px,max-content) minmax(160px,max-content) minmax(160px,1fr); column-gap:24px; min-width:100%; width:max-content; }
        .dsh-au-cloud-sync-row-th.is-g, .dsh-au-cloud-sync-row-tr.is-g { grid-column:1 / -1; grid-template-columns:subgrid; column-gap:inherit; }
        .dsh-au-cloud-sync-row-tr.is-g > span, .dsh-au-cloud-sync-row-th.is-g > span { white-space:nowrap; overflow-wrap:normal; }
        .dsh-au-cloud-sync-row-tr.is-g { padding-left:8px; border-left:2px solid transparent; }
        .dsh-au-cloud-sync-row-th.is-g { padding-left:10px; }
        .dsh-au-cloud-sync-row-tr.is-changed { border-left-color:rgba(59,130,246,0.55); }
        .dsh-au-cloud-sync-row-tr.is-cloud-diff { background:rgba(245,158,11,0.07); }
        .dsh-au-cloud-sync-row-cell-val { color:var(--dsw-alias-label-primary,#e2e8f0); font-family:Consolas,ui-monospace,monospace; font-size:11.6px; overflow-wrap:anywhere; }
        .dsh-au-cloud-sync-row-cell-val.is-diff { color:#fbbf24; font-weight:600; }
        .dsh-au-cloud-sync-row-note { margin-top:10px; font-size:12px; line-height:1.6; color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-cloud-sync-row-note.is-diff { color:#fbbf24; }
        .dsh-au-cloud-sync-row-cell-label { color:var(--dsw-alias-label-secondary,#cbd5e1); font-weight:500; overflow-wrap:anywhere; }
        /* 绿色 = 非官方名称：DSH 安装包界面里找不到对应中文，由 dsh-au 自行命名（悬停显示原始键名） */
        .dsh-au-cloud-sync-row-cell-label.is-unofficial, .dsh-au-cloud-sync-row-title.is-unofficial { color:#34d399; }
        .dsh-au-cloud-sync-row-legend { margin:0 0 8px; font-size:12px; color:var(--dsw-alias-label-tertiary,#94a3b8); } .dsh-au-cloud-sync-row-legend .is-unofficial { color:#34d399; margin-right:2px; }
        .dsh-au-cloud-sync-row-cell-local { color:#fbbf24; font-family:Consolas,ui-monospace,monospace; font-size:11.6px; font-weight:600; overflow-wrap:anywhere; }
        .dsh-au-cloud-sync-row-cell-ref { color:var(--dsw-alias-label-secondary,#94a3b8); font-family:Consolas,ui-monospace,monospace; font-size:11.6px; overflow-wrap:anywhere; }
        .dsh-au-cloud-sync-row-cell-null { color:var(--dsw-alias-label-tertiary,#64748b); font-style:italic; }
        .dsh-au-cloud-sync-row-empty { padding:8px 0 2px; font-size:12px; color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-cloud-sync-row-divider { flex-shrink:0; margin:14px 0 6px; font-size:11.5px; font-weight:600; color:var(--dsw-alias-label-tertiary,#64748b); }
        @media (prefers-reduced-motion: reduce) { .dsh-au-cloud-sync-row, .dsh-au-cloud-sync-row-chevron, .dsh-au-cloud-sync-seg-btn { transition:none; } }
        .dsh-au-cloud-sync-modal-status { flex-shrink:0; margin:0; padding:8px 20px; font-size:12px; line-height:1.45; border-top:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-cloud-sync-modal-status.is-success { background:rgba(16,185,129,0.1); color:#6ee7b7; border-top-color:rgba(16,185,129,0.28); }
        .dsh-au-cloud-sync-modal-status.is-error { background:rgba(239,68,68,0.12); color:#fca5a5; border-top-color:rgba(239,68,68,0.3); }
        .dsh-au-cloud-sync-modal-footer { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:12px 20px; border-top:1px solid var(--dsw-alias-border-l2,#d1d5db); background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,0.02)); }
        .dsh-au-cloud-sync-modal-footer-left { display:inline-flex; align-items:center; gap:8px; }
        .dsh-au-cloud-sync-modal-footer-right { display:inline-flex; align-items:center; gap:8px; margin-left:auto; }
        /* 单页极简云同步弹窗 (.dsh-au-cs-*)，兼容深色/浅色主题变量 */
        .dsh-au-cs-modal { width:min(620px,96vw); max-height:min(820px,92dvh); display:flex; flex-direction:column; border:1px solid var(--dsw-alias-border-l2,#262f40); border-radius:14px; background:var(--dsw-alias-bg-layer-1,#1a1d24); color:var(--dsw-alias-label-primary,#eef1f6); box-shadow:0 24px 64px -12px rgba(0,0,0,0.55); overflow:hidden; }
        .dsh-au-cs-header { flex-shrink:0; padding:18px 22px 14px; display:flex; align-items:flex-start; justify-content:space-between; gap:12px; border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.08)); }
        .dsh-au-cs-title { margin:0; font-size:16px; font-weight:600; letter-spacing:0.2px; color:var(--dsw-alias-label-primary,#eef1f6); }
        .dsh-au-cs-sub { margin:5px 0 0; font-size:12.5px; color:var(--dsw-alias-label-secondary,#9aa3b2); line-height:1.5; }
        .dsh-au-cs-body { padding:16px 22px 20px; display:flex; flex-direction:column; gap:14px; overflow-y:auto; overscroll-behavior:contain; flex:1 1 auto; min-height:0; }
        .dsh-au-cs-status-ok { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#34c77b) 12%,transparent); border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#34c77b) 28%,transparent); border-radius:10px; padding:10px 14px; font-size:13px; }
        .dsh-au-cs-status-ok-left { display:flex; align-items:center; gap:8px; color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#34c77b) 85%,var(--dsw-alias-label-primary,#eef1f6)); font-weight:500; }
        .dsh-au-cs-status-ok-meta { font-size:12px; color:var(--dsw-alias-label-secondary,#9aa3b2); }
        .dsh-au-cs-diff-panel { flex-shrink:0; background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 11%,transparent); border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 32%,transparent); border-radius:10px; padding:12px 14px; display:flex; flex-direction:column; gap:10px; }
        .dsh-au-cs-diff-panel-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
        .dsh-au-cs-diff-panel-title { font-size:13px; font-weight:600; color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 85%,var(--dsw-alias-label-primary,#eef1f6)); display:flex; align-items:center; gap:7px; }
        .dsh-au-cs-diff-bulk-btns { display:flex; gap:6px; flex-shrink:0; }
        .dsh-au-cs-mini-btn { border:1px solid var(--dsw-alias-border-l2,#3a4252); background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,0.06)); color:var(--dsw-alias-label-primary,#eef1f6); font-size:12px; padding:4px 10px; border-radius:6px; cursor:pointer; transition:background 0.15s, border-color 0.15s; }
        .dsh-au-cs-mini-btn:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(255,255,255,0.14)); }
        .dsh-au-cs-mini-btn.primary { background:var(--dsw-alias-state-business-primary,#2f6bff); border-color:var(--dsw-alias-state-business-primary,#2f6bff); color:#fff; }
        .dsh-au-cs-mini-btn.primary:hover { filter:brightness(1.08); }
        .dsh-au-cs-mini-btn:disabled { opacity:0.5; cursor:wait; }
        .dsh-au-cs-diff-list { display:flex; flex-direction:column; gap:8px; max-height:340px; overflow-y:auto; padding-right:4px; }
        .dsh-au-cs-diff-item { flex-shrink:0; background:var(--dsw-alias-bg-layer-1,rgba(17,19,24,0.62)); border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.08)); border-radius:8px; overflow:hidden; }
        .dsh-au-cs-diff-item:hover { border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 38%,transparent); }
        .dsh-au-cs-diff-row-head { padding:9px 11px; display:flex; align-items:center; justify-content:space-between; gap:10px; cursor:pointer; user-select:none; }
        .dsh-au-cs-diff-row-info { display:flex; flex-direction:column; gap:3px; min-width:0; flex:1 1 auto; }
        .dsh-au-cs-diff-row-name { font-size:13px; font-weight:500; display:flex; align-items:center; gap:6px; flex-wrap:wrap; color:var(--dsw-alias-label-primary,#eef1f6); }
        .dsh-au-cs-caret { font-size:11px; color:var(--dsw-alias-label-secondary,#9aa3b2); width:12px; display:inline-block; transition:transform 0.15s; flex-shrink:0; text-align:center; }
        .dsh-au-cs-diff-item.open .dsh-au-cs-caret, .dsh-au-cs-group-card.open .dsh-au-cs-caret { transform:rotate(90deg); }
        .dsh-au-cs-badge-conflict { font-size:11px; padding:1px 6px; border-radius:4px; background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 18%,transparent); color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 85%,var(--dsw-alias-label-primary,#eef1f6)); }
        .dsh-au-cs-diff-compare { border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.07)); padding:10px 12px 12px; background:var(--dsw-alias-bg-layer-2,rgba(10,12,16,0.55)); }
        .dsh-au-cs-compare-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
        .dsh-au-cs-compare-col { background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.03)); border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.07)); border-radius:7px; padding:8px 10px; font-size:12px; min-width:0; }
        .dsh-au-cs-compare-col-title { font-size:11px; font-weight:600; color:var(--dsw-alias-label-secondary,#9aa3b2); margin-bottom:6px; display:flex; justify-content:space-between; gap:6px; }
        .dsh-au-cs-compare-line { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:11.5px; line-height:1.55; padding:2px 6px; border-radius:4px; margin-bottom:3px; color:var(--dsw-alias-label-secondary,#9aa3b2); overflow-wrap:anywhere; }
        .dsh-au-cs-compare-line.added { background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#34c77b) 14%,transparent); color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#34c77b) 85%,var(--dsw-alias-label-primary,#eef1f6)); }
        .dsh-au-cs-compare-line.changed { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 15%,transparent); color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 80%,var(--dsw-alias-label-primary,#eef1f6)); }
        .dsh-au-cs-compare-line.removed { background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ef4444) 14%,transparent); color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ef4444) 85%,var(--dsw-alias-label-primary,#eef1f6)); }
        .dsh-au-cs-group-list { display:flex; flex-direction:column; gap:9px; flex-shrink:0; }
        .dsh-au-cs-group-card { flex-shrink:0; background:var(--dsw-alias-bg-layer-2,#222630); border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.08)); border-radius:10px; overflow:hidden; transition:border-color 0.15s; }
        .dsh-au-cs-group-card:hover { border-color:var(--dsw-alias-border-l2,rgba(255,255,255,0.14)); }
        .dsh-au-cs-group-top { padding:13px 15px; display:flex; align-items:center; justify-content:space-between; gap:14px; cursor:pointer; user-select:none; transition:background 0.15s; }
        .dsh-au-cs-group-top:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(255,255,255,0.04)); }
        .dsh-au-cs-group-left { display:flex; flex-direction:column; gap:4px; min-width:0; flex:1 1 auto; }
        .dsh-au-cs-group-title-row { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
        .dsh-au-cs-group-title { font-size:14px; font-weight:600; color:var(--dsw-alias-label-primary,#eef1f6); }
        .dsh-au-cs-mode-pill { font-size:11px; padding:2px 8px; border-radius:999px; font-weight:500; }
        .dsh-au-cs-mode-pill.shared { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 16%,transparent); color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 82%,var(--dsw-alias-label-primary,#eef1f6)); }
        .dsh-au-cs-mode-pill.partial { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 12%,transparent); color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 82%,var(--dsw-alias-label-primary,#eef1f6)); border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 30%,transparent); }
        .dsh-au-cs-mode-pill.machine { background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.06)); color:var(--dsw-alias-label-secondary,#9aa3b2); border:1px solid var(--dsw-alias-border-l1,transparent); }
        .dsh-au-cs-group-desc { font-size:12px; color:var(--dsw-alias-label-secondary,#9aa3b2); line-height:1.45; padding-left:19px; }
        .dsh-au-cs-group-desc.no-caret { padding-left:0; }
        .dsh-au-cs-group-detail { padding:10px 15px 13px 34px; background:var(--dsw-alias-bg-layer-1,#161920); border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.06)); }
        .dsh-au-cs-sub-chips { display:flex; flex-wrap:wrap; gap:7px; }
        .dsh-au-cs-chip { display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:7px; font-size:12px; cursor:pointer; user-select:none; border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,0.14)); background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,0.03)); color:var(--dsw-alias-label-secondary,#9aa3b2); transition:all 0.14s; }
        .dsh-au-cs-chip:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(255,255,255,0.07)); color:var(--dsw-alias-label-primary,#eef1f6); }
        .dsh-au-cs-chip.selected { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 15%,transparent); border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 45%,transparent); color:var(--dsw-alias-label-primary,#dbe8ff); font-weight:500; }
        .dsh-au-cs-chip-check { width:14px; height:14px; border-radius:4px; border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,0.28)); display:inline-flex; align-items:center; justify-content:center; font-size:10px; line-height:1; color:transparent; flex-shrink:0; }
        .dsh-au-cs-chip.selected .dsh-au-cs-chip-check { background:var(--dsw-alias-state-business-primary,#2f6bff); border-color:var(--dsw-alias-state-business-primary,#2f6bff); color:#fff; }
        .dsh-au-cs-chip-key { font-size:10.5px; color:var(--dsw-alias-label-tertiary,#6e7787); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; margin-left:2px; }
        .dsh-au-cs-model-detail-list { display:flex; flex-direction:column; gap:7px; }
        .dsh-au-cs-model-row { display:flex; flex-direction:column; align-items:stretch; gap:6px; padding:9px 11px; border-radius:8px; border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,0.14)); background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,0.025)); cursor:pointer; user-select:none; transition:all 0.14s; }
        .dsh-au-cs-model-row:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(255,255,255,0.05)); }
        .dsh-au-cs-model-row.selected { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 10%,transparent); border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 45%,transparent); }
        .dsh-au-cs-model-row-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
        .dsh-au-cs-model-row-left { display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:500; color:var(--dsw-alias-label-primary,#eef1f6); }
        .dsh-au-cs-model-row-val { font-size:11.5px; color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 80%,var(--dsw-alias-label-primary,#eef1f6)); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 14%,transparent); padding:2px 7px; border-radius:5px; }
        .dsh-au-cs-provider-tags { display:flex; flex-wrap:wrap; gap:6px; padding-left:22px; }
        .dsh-au-cs-provider-tag { display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:var(--dsw-alias-label-secondary,#9aa3b2); background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.045)); border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.08)); border-radius:6px; padding:3px 8px; }
        .dsh-au-cs-provider-tag strong { color:var(--dsw-alias-label-primary,#eef1f6); font-weight:500; }
        .dsh-au-cs-provider-dot { width:6px; height:6px; border-radius:50%; background:var(--dsw-alias-state-success-primary,#34c77b); flex-shrink:0; }
        .dsh-au-cs-provider-dot.warn { background:var(--dsw-alias-state-warn-primary,#f59e0b); }
        .dsh-au-cs-switch-hit { padding:4px; margin:-4px; display:flex; align-items:center; cursor:pointer; flex-shrink:0; }
        .dsh-au-cs-switch { position:relative; width:38px; height:22px; border-radius:999px; background:var(--dsw-alias-border-l2,rgba(255,255,255,0.14)); flex-shrink:0; transition:background 0.18s; }
        .dsh-au-cs-switch::after { content:""; position:absolute; top:3px; left:3px; width:16px; height:16px; border-radius:50%; background:var(--dsw-alias-label-primary-foreground,#fff); box-shadow:0 1px 2px rgba(0,0,0,0.24); transition:transform 0.18s; }
        .dsh-au-cs-switch.on { background:var(--dsw-alias-state-business-primary,#2f6bff); }
        .dsh-au-cs-switch.on::after { transform:translateX(16px); }
        .dsh-au-cs-switch.partial { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6bff) 55%,transparent); }
        .dsh-au-cs-switch.partial::after { transform:translateX(8px); }
        .dsh-au-cs-always-shared-note { flex-shrink:0; font-size:12px; color:var(--dsw-alias-label-tertiary,#6e7787); background:var(--dsw-alias-bg-layer-2,#161920); border:1px dashed var(--dsw-alias-border-l1,rgba(255,255,255,0.08)); border-radius:8px; padding:9px 12px; line-height:1.5; }
        .dsh-au-cs-always-shared-note strong { color:var(--dsw-alias-label-secondary,#9aa3b2); font-weight:500; }
        .dsh-au-cs-footer { flex-shrink:0; padding:13px 22px; background:var(--dsw-alias-bg-layer-2,#161920); border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.08)); display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:12px; color:var(--dsw-alias-label-tertiary,#6e7787); }
        .dsh-au-cs-toast-hint { color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#34c77b) 85%,var(--dsw-alias-label-primary,#eef1f6)); opacity:0; transition:opacity 0.2s; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-cs-toast-hint.show { opacity:1; }
        .dsh-au-cs-toast-hint.is-error { color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ef4444) 85%,var(--dsw-alias-label-primary,#eef1f6)); }
        .dsh-au-cs-btn-close-footer { background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.08)); border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,0.14)); color:var(--dsw-alias-label-primary,#eef1f6); padding:7px 18px; border-radius:8px; font-size:13px; cursor:pointer; flex-shrink:0; }
        .dsh-au-cs-btn-close-footer:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(255,255,255,0.14)); }
        .dsh-au-btn-primary { background:#2563eb !important; border-color:#3b82f6 !important; color:#ffffff !important; font-weight:500; }
        .dsh-au-btn-primary:hover { background:#1d4ed8 !important; border-color:#60a5fa !important; color:#ffffff !important; }
        /* 启动自动云同步全局提示弹窗，沿用云同步弹窗深色卡片视觉 */
        .dsh-au-startup-sync-modal { width:min(480px,92vw); }
        .dsh-au-startup-sync-body { padding:16px 20px 18px; display:flex; flex-direction:column; gap:12px; }
        .dsh-au-startup-sync-alert { padding:10px 12px; border-radius:8px; font-size:12.5px; line-height:1.55; white-space:pre-wrap; word-break:break-word; }
        .dsh-au-startup-sync-alert.is-warn { color:#fde68a; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.32); }
        .dsh-au-startup-sync-alert.is-info { color:#bfdbfe; background:rgba(59,130,246,0.12); border:1px solid rgba(59,130,246,0.32); }
        .dsh-au-startup-sync-plugins { margin:0; padding-left:18px; font-size:12.5px; line-height:1.6; color:var(--dsw-alias-label-secondary,#cbd5e1); }
        .dsh-au-startup-sync-footer { display:flex; justify-content:flex-end; gap:8px; padding:12px 20px 16px; border-top:1px solid var(--dsw-alias-border-l1,#262f40); background:rgba(255,255,255,0.015); }
        .dsh-au-startup-sync-footer .dsh-au-btn { min-height:32px; padding:6px 14px; font-size:12.5px; font-weight:500; background:var(--dsw-alias-bg-layer-2,#1f2636); color:var(--dsw-alias-label-primary,#f1f5f9); border-color:var(--dsw-alias-border-l2,rgba(255,255,255,0.14)); }
        .dsh-au-startup-sync-footer .dsh-au-btn:hover { background:var(--dsw-alias-interactive-bg-hover-solid,#2a3347); border-color:var(--dsw-alias-state-business-primary,#60a5fa); color:#ffffff; }
        /* 全仓唯一右下角全局 Toast 通知（支持多语义色、操作按钮与常驻/临时叠放），兼容浅色与暗色主题 */
        .dsh-au-global-toast-stack { position:fixed; right:20px; bottom:20px; z-index:2147483640; display:flex; flex-direction:column; align-items:flex-end; gap:10px; max-width:min(380px, calc(100vw - 24px)); pointer-events:none; box-sizing:border-box; }
        .dsh-au-global-toast-stack .dsh-au-global-toast { position:static; right:auto; bottom:auto; z-index:auto; width:100%; pointer-events:auto; }
        .dsh-au-global-toast { position:fixed; right:20px; bottom:20px; z-index:2147483640; max-width:360px; min-width:240px; display:flex; align-items:flex-start; gap:10px; padding:12px 14px; border-radius:10px; border:1px solid var(--dsw-alias-border-primary,rgba(15,23,42,0.12)); border-left:4px solid var(--dsw-alias-border-primary,rgba(15,23,42,0.28)); background:var(--dsw-alias-bg-elevated,#ffffff); color:var(--dsw-alias-label-primary,#111827); box-shadow:0 12px 32px -6px rgba(15,23,42,0.18), 0 2px 8px rgba(15,23,42,0.08); box-sizing:border-box; animation:dshAuToastIn .22s cubic-bezier(0.16,1,0.3,1) both; }
        body[data-ds-dark-theme] .dsh-au-global-toast { border-color:var(--dsw-alias-border-primary,#2e3646); background:var(--dsw-alias-bg-elevated,#1a1f2c); color:var(--dsw-alias-label-primary,#f1f5f9); box-shadow:0 14px 36px -6px rgba(0,0,0,0.55), 0 2px 10px rgba(0,0,0,0.3); }
        .dsh-au-global-toast.is-ok { border-left-color:var(--dsw-alias-state-success-primary,#10b981); }
        .dsh-au-global-toast.is-info { border-left-color:var(--dsw-alias-state-business-primary,var(--au-info,currentColor)); }
        .dsh-au-global-toast.is-warn { border-left-color:var(--dsw-alias-state-warn-primary,#f59e0b); }
        .dsh-au-global-toast.is-error { border-left-color:var(--dsw-alias-state-error-primary,var(--au-danger,currentColor)); }
        .dsh-au-global-toast-icon { flex:0 0 18px; width:18px; height:18px; margin-top:1px; border-radius:999px; display:inline-flex; align-items:center; justify-content:center; font-size:11px; font-weight:700; line-height:1; }
        .dsh-au-global-toast.is-ok .dsh-au-global-toast-icon { background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#10b981) 16%,transparent); color:var(--dsw-alias-state-success-primary,#10b981); }
        .dsh-au-global-toast.is-info .dsh-au-global-toast-icon { background:color-mix(in srgb,var(--dsw-alias-state-business-primary,var(--au-info,currentColor)) 16%,transparent); color:var(--dsw-alias-state-business-primary,var(--au-info,currentColor)); }
        .dsh-au-global-toast.is-warn .dsh-au-global-toast-icon { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 18%,transparent); color:var(--dsw-alias-state-warn-primary,#f59e0b); }
        .dsh-au-global-toast.is-error .dsh-au-global-toast-icon { background:color-mix(in srgb,var(--dsw-alias-state-error-primary,var(--au-danger,currentColor)) 18%,transparent); color:var(--dsw-alias-state-error-primary,var(--au-danger,currentColor)); }
        .dsh-au-global-toast-body { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:3px; }
        .dsh-au-global-toast-title { font-size:13px; font-weight:600; line-height:1.4; color:var(--dsw-alias-label-primary,#111827); overflow-wrap:anywhere; }
        body[data-ds-dark-theme] .dsh-au-global-toast-title { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-global-toast-msg { font-size:12px; line-height:1.5; color:var(--dsw-alias-label-secondary,#475569); white-space:pre-wrap; overflow-wrap:anywhere; }
        body[data-ds-dark-theme] .dsh-au-global-toast-msg { color:var(--dsw-alias-label-secondary,#cbd5e1); }
        .dsh-au-global-toast-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:6px; }
        .dsh-au-global-toast-action { display:inline-flex; align-items:center; justify-content:center; min-height:26px; padding:3px 10px; border-radius:var(--au-ui-radius-btn,var(--dsw-radius-md,8px)); border:1px solid var(--dsw-alias-border-l2,var(--au-line-strong,currentColor)); background:var(--dsw-alias-bg-layer-2,var(--au-surface2,transparent)); color:var(--dsw-alias-label-primary,var(--au-ink,currentColor)); font-size:12px; font-weight:600; line-height:1.3; cursor:pointer; transition:background-color .15s, border-color .15s, color .15s; }
        .dsh-au-global-toast-action:hover { background:var(--dsw-alias-interactive-bg-hover-solid,var(--au-surface2,transparent)); }
        .dsh-au-global-toast-close { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; margin:-2px -4px 0 2px; padding:0; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); cursor:pointer; font-size:16px; line-height:1; transition:background-color .15s, color .15s; }
        body[data-ds-dark-theme] .dsh-au-global-toast-close { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-global-toast-close:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(148,163,184,0.16)); color:var(--dsw-alias-label-primary,#111827); }
        body[data-ds-dark-theme] .dsh-au-global-toast-close:hover { color:var(--dsw-alias-label-primary,#f8fafc); }
        @keyframes dshAuToastIn { from { opacity:0; transform:translateY(10px) scale(0.98); } to { opacity:1; transform:translateY(0) scale(1); } }
        @media (prefers-reduced-motion: reduce) { .dsh-au-global-toast { animation:none; } }
        @media (max-width: 640px) { .dsh-au-global-toast-stack { right:12px; left:12px; bottom:12px; max-width:none; } .dsh-au-global-toast { right:12px; left:12px; bottom:12px; max-width:none; min-width:0; } }
        .dsh-au-shortcut-modal-body > .dsh-au-settings-group > h3,
        .dsh-au-shortcut-modal-body > .dsh-au-settings-group > .dsh-au-settings-desc,
        .dsh-au-model-shortcut-modal-body > .dsh-au-settings-group > h3 { display:none; }
        .dsh-au-model-shortcut-modal { width:min(760px,96vw); max-height:min(820px,92dvh); }
         /* 模型快捷切换：高级现代暗黑质感与多厂商高光系统 */
         .dsh-au-model-shortcut-group { display:flex; flex-direction:column; gap:12px; }
         .dsh-au-model-shortcut-hero { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding:14px 16px; border:1px solid rgba(255,255,255,0.07); border-radius:12px; background:linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%), var(--dsw-alias-bg-layer-1,#151922); box-shadow:0 1px 3px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.06); }
         .dsh-au-settings-subtitle { margin:3px 0 0; color:var(--dsw-alias-label-secondary,#94a3b8); font-size:12.5px; line-height:1.55; }
         .dsh-au-model-shortcut-trigger-card { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; padding:12px 16px; border:1px solid rgba(255,255,255,0.07); border-radius:12px; background:rgba(255,255,255,0.015); }
         .dsh-au-model-shortcut-trigger-main { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
         .dsh-au-model-shortcut-trigger-label { font-size:13px; font-weight:600; color:var(--dsw-alias-label-primary,#f1f5f9); }
         .dsh-au-model-shortcut-trigger-kbd { min-width:80px; padding:4px 10px; border-radius:7px; border:1px solid rgba(255,255,255,0.14); background:linear-gradient(180deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.02) 100%), #181d28; color:#f8fafc; font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:600; text-align:center; box-shadow:0 2px 4px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.12); }
         .dsh-au-model-shortcut-trigger-kbd.recording { border-color:#3b82f6; color:#60a5fa; box-shadow:0 0 12px rgba(59,130,246,0.4); animation:dsh-au-pulse 1.2s ease-in-out infinite; }
         .dsh-au-model-shortcut-trigger-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
         .dsh-au-model-shortcut-meta-header { display:flex; align-items:center; justify-content:space-between; padding:0 2px; }
         .dsh-au-model-shortcut-slots { display:flex; flex-direction:column; container:dsh-au-model-slots / inline-size; border:1px solid rgba(255,255,255,0.08); border-radius:14px; background:rgba(15,18,26,0.65); box-shadow:0 4px 20px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.04); overflow:hidden; }
         /* B 紧凑双行：首行编号、模型、握柄；次行厂商、短强度框、清除。 */
         .dsh-au-model-shortcut-row { display:grid; grid-template-columns:28px minmax(0,1fr) 44px; align-items:start; gap:10px 12px; min-height:62px; padding:14px; font-size:13px; border-left:3px solid transparent; transition:transform .18s cubic-bezier(0.16,1,0.3,1), background-color .18s ease, border-color .18s ease, box-shadow .18s ease; position:relative; }
         .dsh-au-model-shortcut-row, .dsh-au-model-shortcut-row * { box-sizing:border-box; }
         .dsh-au-model-shortcut-row + .dsh-au-model-shortcut-row { border-top:1px solid rgba(255,255,255,0.05); }
         .dsh-au-model-shortcut-row:hover { background:rgba(255,255,255,0.025); }
         .dsh-au-model-shortcut-row[data-empty="true"] { opacity:0.65; background:rgba(0,0,0,0.12); }
         .dsh-au-model-shortcut-row[data-empty="true"]:hover { opacity:0.95; background:rgba(255,255,255,0.02); }
         .dsh-au-model-shortcut-row[data-drop-target="true"] { border-top-color:#3b82f6; box-shadow:inset 0 2px 0 #3b82f6, 0 0 16px rgba(59,130,246,0.25); background:rgba(59,130,246,0.08); }
         .dsh-au-model-shortcut-row.is-dragging { background:rgba(59,130,246,0.16); box-shadow:0 8px 24px rgba(0,0,0,0.4), inset 0 0 0 1px rgba(59,130,246,0.4); z-index:2; }
         .dsh-au-model-shortcut-number { display:inline-flex; align-items:center; justify-content:center; width:28px; height:36px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; background:linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.02) 100%), #161a24; color:var(--dsw-alias-label-secondary,#94a3b8); font:12px/1 ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:600; font-variant-numeric:tabular-nums; box-shadow:0 1px 2px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.12); flex-shrink:0; box-sizing:border-box; }
         .dsh-au-model-shortcut-drag-handle { display:inline-flex; align-items:center; justify-content:center; width:44px; min-width:44px; height:44px; padding:0; border:1px solid transparent; border-radius:8px; background:transparent; color:var(--dsw-alias-label-tertiary,#64748b); cursor:grab; touch-action:none; user-select:none; transition:color .15s ease, background-color .15s ease, transform .15s ease; box-sizing:border-box; }
         .dsh-au-model-shortcut-drag-handle:hover { color:var(--dsw-alias-label-primary,#f1f5f9); background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.1); }
         .dsh-au-model-shortcut-drag-handle:active { cursor:grabbing; transform:scale(.92); }
         .dsh-au-model-shortcut-drag-handle:disabled { cursor:wait; opacity:.45; }
         .dsh-au-model-shortcut-drag-handle:focus-visible { outline:2px solid #3b82f6; outline-offset:2px; }
         .dsh-au-model-shortcut-drag-handle svg { width:16px; height:16px; }
         .dsh-au-model-shortcut-row > .dsh-au-model-shortcut-number { grid-column:1; grid-row:1; align-self:center; }
         .dsh-au-model-shortcut-row > .dsh-au-model-shortcut-drag-handle { grid-column:3; grid-row:1; }
         .dsh-au-model-shortcut-main { grid-column:2; grid-row:1; align-self:center; display:flex; flex-direction:column; min-width:0; width:100%; }
         .dsh-au-model-shortcut-select-label { display:block; min-width:0; width:100%; }
         .dsh-au-model-shortcut-select { display:block; width:100%; min-width:0; height:36px; padding:6px 10px; border:1px solid rgba(255,255,255,0.09); border-radius:8px; background:rgba(255,255,255,0.035); color:var(--dsw-alias-label-primary,#f1f5f9); font:inherit; font-size:13px; font-weight:500; text-align:left; cursor:pointer; transition:border-color .15s ease, background-color .15s ease, box-shadow .15s ease; text-overflow:ellipsis; box-sizing:border-box; }
         .dsh-au-model-shortcut-select:hover { border-color:rgba(255,255,255,0.18); background:rgba(255,255,255,0.065); }
         .dsh-au-model-shortcut-select:disabled { cursor:wait; opacity:.6; }
         .dsh-au-model-shortcut-select:focus-visible, .dsh-au-model-shortcut-option:focus-visible { outline:2px solid #3b82f6; outline-offset:2px; }
         .dsh-au-model-shortcut-select option { background:#161a25; color:#f1f5f9; padding:6px 10px; }
         .dsh-au-model-shortcut-select optgroup { background:#161a25; color:#94a3b8; font-style:normal; font-weight:600; padding:6px 10px; }
         .dsh-au-model-shortcut-meta-line { grid-column:2 / -1; grid-row:3; display:flex; flex-direction:column; align-items:flex-start; gap:6px; margin:0; min-width:0; min-height:18px; }
         .dsh-au-model-shortcut-id { display:inline-flex; align-items:center; gap:5px; padding:2px 7px; border-radius:5px; font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:500; border:1px solid transparent; width:fit-content; max-width:100%; min-width:0; white-space:normal; overflow-wrap:anywhere; transition:all .15s ease; }
         .dsh-au-vendor-dot { width:5px; height:5px; border-radius:50%; flex-shrink:0; }
         .dsh-au-model-shortcut-controls { grid-column:2 / -1; grid-row:2; display:grid; grid-template-columns:minmax(0,1fr) minmax(0,210px) auto; align-items:start; gap:12px; min-width:0; }
         .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-id { grid-column:1; margin-top:8px; }
         .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-effort { grid-column:2; }
         .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-row-clear { grid-column:3; }
         .dsh-au-model-shortcut-effort { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center; gap:6px 8px; min-width:0; width:100%; margin:0; padding:0; color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:11.5px; white-space:normal; }
         .dsh-au-model-shortcut-effort-select:hover { border-color:rgba(255,255,255,0.18); background:rgba(255,255,255,0.065); }
         .dsh-au-model-shortcut-effort-select:focus-visible { outline:2px solid var(--dsw-alias-brand-primary,#3b82f6); outline-offset:2px; }
         .dsh-au-model-shortcut-effort-tag { font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-secondary,#94a3b8); margin:0; user-select:none; }
         .dsh-au-model-shortcut-effort-hint { grid-column:1 / -1; font-size:11px; line-height:1.5; color:var(--dsw-alias-label-secondary,#94a3b8); white-space:normal; overflow-wrap:anywhere; }
         /* 显式清掉原生 select 的最小内容宽度，长档位值不能挤出操作栏。 */
         .dsh-au-model-shortcut-effort-select { display:block; width:100%; min-width:0; max-width:100%; height:40px; padding:6px 10px; border:1px solid rgba(255,255,255,0.09); border-radius:8px; background:rgba(255,255,255,0.035); color:var(--dsw-alias-label-primary,#f1f5f9); font:inherit; font-size:12px; cursor:pointer; text-overflow:ellipsis; transition:border-color .15s ease, background-color .15s ease; }
         .dsh-au-model-shortcut-effort-select option { background:#161a25; color:#f1f5f9; }
         .dsh-au-model-shortcut-effort-default { display:flex; align-items:center; min-height:40px; padding:6px 10px; border:1px dashed rgba(255,255,255,0.08); border-radius:8px; background:rgba(255,255,255,0.015); color:var(--dsw-alias-label-secondary,#94a3b8); font-size:11.5px; overflow-wrap:anywhere; }
         .dsh-au-model-shortcut-row-clear { margin:0; min-height:40px; padding:0 12px; border-radius:8px; font-size:11.5px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); color:var(--dsw-alias-label-tertiary,#94a3b8); transition:all .15s ease; box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; }
         .dsh-au-model-shortcut-row-clear:hover:not(:disabled) { border-color:rgba(244,63,94,0.4); background:rgba(244,63,94,0.12); color:#fda4af; }
         .dsh-au-model-shortcut-row-clear:disabled { opacity:0.35; cursor:not-allowed; }
         .dsh-au-model-shortcut-status { margin:0; color:var(--dsw-alias-label-secondary,#94a3b8); font-size:12px; line-height:1.5; }
         .dsh-au-model-shortcut-status[data-tone="warn"] { display:inline-flex; align-items:center; gap:5px; color:#fbbf24; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.22); padding:2px 7px; border-radius:6px; font-size:11px; width:fit-content; min-width:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; }
         .dsh-au-model-shortcut-warn-dot { width:5px; height:5px; border-radius:50%; background:#f59e0b; flex-shrink:0; }
         .dsh-au-model-shortcut-status[data-tone="error"] { color:var(--dsw-alias-state-error-primary,#f87171); }
         .dsh-au-model-shortcut-status.is-loading { display:inline-flex; align-items:center; gap:7px; color:var(--dsw-alias-state-business-primary,#60a5fa); }
         .dsh-au-model-shortcut-pulse-dot { width:6px; height:6px; border-radius:50%; background:#3b82f6; box-shadow:0 0 8px #3b82f6; animation:dsh-au-dot-pulse 1.2s ease-in-out infinite; flex-shrink:0; }
         @keyframes dsh-au-dot-pulse { 0%, 100% { opacity:0.35; transform:scale(0.85); } 50% { opacity:1; transform:scale(1.15); } }
         @keyframes dsh-au-fade-in { from { opacity:0; } to { opacity:1; } }
         @keyframes dsh-au-pulse { 0%, 100% { opacity:0.8; } 50% { opacity:1; } }

         /* ===== 厂商专属品牌色彩高光体系 ===== */
         /* OpenAI / Azure (翡翠绿高光) */
         .dsh-au-model-shortcut-row[data-vendor="openai"] { border-left-color:rgba(16,185,129,0.55); }
         .dsh-au-model-shortcut-row[data-vendor="openai"]:hover { background:rgba(16,185,129,0.035); }
         .dsh-au-model-shortcut-row[data-vendor="openai"] .dsh-au-model-shortcut-number { border-color:rgba(16,185,129,0.35); color:#34d399; }
         .dsh-au-model-shortcut-row[data-vendor="openai"] .dsh-au-vendor-dot { background:#10b981; box-shadow:0 0 6px rgba(16,185,129,0.6); }
         .dsh-au-model-shortcut-row[data-vendor="openai"] .dsh-au-model-shortcut-id { background:rgba(16,185,129,0.1); color:#34d399; border-color:rgba(16,185,129,0.25); }

         /* Anthropic / Claude (暖赤陶/琥珀橙高光) */
         .dsh-au-model-shortcut-row[data-vendor="anthropic"] { border-left-color:rgba(249,115,22,0.55); }
         .dsh-au-model-shortcut-row[data-vendor="anthropic"]:hover { background:rgba(249,115,22,0.035); }
         .dsh-au-model-shortcut-row[data-vendor="anthropic"] .dsh-au-model-shortcut-number { border-color:rgba(249,115,22,0.35); color:#fb923c; }
         .dsh-au-model-shortcut-row[data-vendor="anthropic"] .dsh-au-vendor-dot { background:#f97316; box-shadow:0 0 6px rgba(249,115,22,0.6); }
         .dsh-au-model-shortcut-row[data-vendor="anthropic"] .dsh-au-model-shortcut-id { background:rgba(249,115,22,0.1); color:#fb923c; border-color:rgba(249,115,22,0.25); }

         /* Google / Gemini (晶莹靛蓝/紫罗兰高光) */
         .dsh-au-model-shortcut-row[data-vendor="google"] { border-left-color:rgba(99,102,241,0.55); }
         .dsh-au-model-shortcut-row[data-vendor="google"]:hover { background:rgba(99,102,241,0.035); }
         .dsh-au-model-shortcut-row[data-vendor="google"] .dsh-au-model-shortcut-number { border-color:rgba(99,102,241,0.35); color:#818cf8; }
         .dsh-au-model-shortcut-row[data-vendor="google"] .dsh-au-vendor-dot { background:#6366f1; box-shadow:0 0 6px rgba(99,102,241,0.6); }
         .dsh-au-model-shortcut-row[data-vendor="google"] .dsh-au-model-shortcut-id { background:rgba(99,102,241,0.1); color:#a5b4fc; border-color:rgba(99,102,241,0.25); }

         /* DeepSeek (极光青/科技蓝高光) */
         .dsh-au-model-shortcut-row[data-vendor="deepseek"] { border-left-color:rgba(6,182,212,0.55); }
         .dsh-au-model-shortcut-row[data-vendor="deepseek"]:hover { background:rgba(6,182,212,0.035); }
         .dsh-au-model-shortcut-row[data-vendor="deepseek"] .dsh-au-model-shortcut-number { border-color:rgba(6,182,212,0.35); color:#22d3ee; }
         .dsh-au-model-shortcut-row[data-vendor="deepseek"] .dsh-au-vendor-dot { background:#06b6d4; box-shadow:0 0 6px rgba(6,182,212,0.6); }
         .dsh-au-model-shortcut-row[data-vendor="deepseek"] .dsh-au-model-shortcut-id { background:rgba(6,182,212,0.1); color:#38bdf8; border-color:rgba(6,182,212,0.25); }

         /* Qwen (洋红/玫瑰粉高光) */
         .dsh-au-model-shortcut-row[data-vendor="qwen"] { border-left-color:rgba(236,72,153,0.55); }
         .dsh-au-model-shortcut-row[data-vendor="qwen"] .dsh-au-model-shortcut-number { border-color:rgba(236,72,153,0.35); color:#f472b6; }
         .dsh-au-model-shortcut-row[data-vendor="qwen"] .dsh-au-vendor-dot { background:#ec4899; box-shadow:0 0 6px rgba(236,72,153,0.6); }
         .dsh-au-model-shortcut-row[data-vendor="qwen"] .dsh-au-model-shortcut-id { background:rgba(236,72,153,0.1); color:#f472b6; border-color:rgba(236,72,153,0.25); }

         /* 自定义 / 默认 */
         .dsh-au-model-shortcut-row[data-vendor="custom"] .dsh-au-vendor-dot { background:#94a3b8; }
         .dsh-au-model-shortcut-row[data-vendor="custom"] .dsh-au-model-shortcut-id { background:rgba(148,163,184,0.08); color:#cbd5e1; border-color:rgba(148,163,184,0.18); }

         /* 浮层 HUD 厂商标签 */
         .dsh-au-model-shortcut-vendor-tag { display:inline-flex; align-items:center; padding:1px 5px; border-radius:4px; font-weight:500; font-size:10.5px; border:1px solid transparent; }
         .dsh-au-model-shortcut-vendor-tag[data-vendor="openai"] { background:rgba(16,185,129,0.12); color:#34d399; border-color:rgba(16,185,129,0.25); }
         .dsh-au-model-shortcut-vendor-tag[data-vendor="anthropic"] { background:rgba(249,115,22,0.12); color:#fb923c; border-color:rgba(249,115,22,0.25); }
         .dsh-au-model-shortcut-vendor-tag[data-vendor="google"] { background:rgba(99,102,241,0.12); color:#a5b4fc; border-color:rgba(99,102,241,0.25); }
         .dsh-au-model-shortcut-vendor-tag[data-vendor="deepseek"] { background:rgba(6,182,212,0.12); color:#38bdf8; border-color:rgba(6,182,212,0.25); }
         .dsh-au-model-shortcut-vendor-tag[data-vendor="qwen"] { background:rgba(236,72,153,0.12); color:#f472b6; border-color:rgba(236,72,153,0.25); }
         .dsh-au-model-shortcut-vendor-tag[data-vendor="custom"] { background:rgba(148,163,184,0.1); color:#cbd5e1; border-color:rgba(148,163,184,0.18); }

         .dsh-au-model-shortcut-option[data-vendor="openai"]:hover:not(:disabled) { border-color:rgba(16,185,129,0.35); background:rgba(16,185,129,0.06); }
         .dsh-au-model-shortcut-option[data-vendor="anthropic"]:hover:not(:disabled) { border-color:rgba(249,115,22,0.35); background:rgba(249,115,22,0.06); }
         .dsh-au-model-shortcut-option[data-vendor="google"]:hover:not(:disabled) { border-color:rgba(99,102,241,0.35); background:rgba(99,102,241,0.06); }
         .dsh-au-model-shortcut-option[data-vendor="deepseek"]:hover:not(:disabled) { border-color:rgba(6,182,212,0.35); background:rgba(6,182,212,0.06); }

        .dsh-au-model-shortcut-overlay { position:fixed; inset:0; pointer-events:auto; z-index:10000; display:flex; align-items:center; justify-content:center; padding:20px; background:rgba(3,7,18,0.65); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); animation:dsh-au-fade-in .15s ease-out both; }
         .dsh-au-model-shortcut-dialog { display:flex; flex-direction:column; width:min(540px,96vw); max-height:min(680px,90dvh); overflow:hidden; padding:20px; border:1px solid rgba(255,255,255,0.1); border-radius:16px; background:linear-gradient(180deg, rgba(24,28,40,0.95) 0%, rgba(15,18,26,0.97) 100%); backdrop-filter:blur(28px) saturate(180%); -webkit-backdrop-filter:blur(28px) saturate(180%); color:var(--dsw-alias-label-primary,#f1f5f9); box-shadow:0 32px 72px -12px rgba(0,0,0,0.78), 0 0 0 1px rgba(255,255,255,0.08), inset 0 1px 0 rgba(255,255,255,0.15); animation:dsh-au-model-shortcut-in .2s cubic-bezier(0.16,1,0.3,1) both; }
         .dsh-au-model-shortcut-dialog[data-mode="settings"] { width:min(540px,96vw); max-height:min(86dvh,760px); }
         .dsh-au-model-shortcut-head { flex-shrink:0; display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding-bottom:14px; border-bottom:1px solid rgba(255,255,255,0.06); margin-bottom:12px; }
         .dsh-au-model-shortcut-head-info { display:flex; flex-direction:column; gap:3px; }
         .dsh-au-model-shortcut-dialog h3 { margin:0; font-size:17px; font-weight:600; letter-spacing:-0.01em; color:var(--dsw-alias-label-primary,#f8fafc); }
         .dsh-au-model-shortcut-keyhints { display:flex; align-items:center; gap:6px; padding:4px 9px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.07); color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:11px; white-space:nowrap; user-select:none; }
         .dsh-au-model-shortcut-keyhint { display:inline-flex; align-items:center; gap:4px; }
         .dsh-au-model-shortcut-keyhint kbd { display:inline-block; padding:1px 5px; min-width:16px; border:1px solid rgba(255,255,255,0.14); border-radius:4px; background:rgba(255,255,255,0.08); color:var(--dsw-alias-label-primary,#f1f5f9); font:11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:600; text-align:center; box-shadow:0 1px 1px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.15); }
         .dsh-au-model-shortcut-keyhint-dot { opacity:0.35; }
         .dsh-au-model-shortcut-desc { margin:0; color:var(--dsw-alias-label-secondary,#94a3b8); font-size:12.5px; line-height:1.5; }
         .dsh-au-model-shortcut-options { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:4px; }
         .dsh-au-model-shortcut-settings-body { flex:1; min-height:0; overflow-y:auto; padding-right:2px; }
         .dsh-au-model-shortcut-settings-body > .dsh-au-settings-group { margin:0; }
         .dsh-au-model-shortcut-settings-body > .dsh-au-settings-group > h3 { display:none; }
         .dsh-au-model-shortcut-group.is-compact { gap:8px; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-meta-header { padding:0 2px; gap:10px; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-meta-header .dsh-au-settings-hint { margin:0; font-size:12px; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-clear-all { display:inline-flex; align-items:center; gap:5px; padding:4px 10px; min-height:28px; font-size:11.5px; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-slots { display:flex; flex-direction:column; gap:5px; border:none; border-radius:0; background:transparent; box-shadow:none; overflow:visible; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row { display:grid; grid-template-columns:32px minmax(0,1fr) auto; align-items:center; gap:12px; min-height:54px; padding:8px 12px; border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-layer-2); }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row + .dsh-au-model-shortcut-row { border-top:1px solid var(--dsw-alias-border-l2); }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-empty="true"] { min-height:48px; padding:6px 12px; border-style:dashed; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row > .dsh-au-model-shortcut-number { grid-column:1; grid-row:1; width:28px; height:36px; font-size:12px; }
         .dsh-au-model-shortcut-card-main { grid-column:2; grid-row:1; display:flex; flex-direction:column; align-items:flex-start; gap:4px; min-width:0; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-select-label { width:auto; max-width:100%; }
         .dsh-au-model-shortcut-card-select { width:auto; max-width:100%; height:26px; padding:1px 6px; font-size:13.5px; font-weight:600; line-height:1.3; border-radius:6px; }
         .dsh-au-model-shortcut-card-meta { display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; }
         .dsh-au-model-shortcut-card-dot { opacity:0.55; font-size:11px; user-select:none; }
         .dsh-au-model-shortcut-card-effort { width:auto; max-width:132px; height:22px; min-height:22px; padding:0 6px; font:11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace; border-radius:5px; }
         .dsh-au-model-shortcut-card-aside { grid-column:3; grid-row:1; display:flex; align-items:center; gap:4px; flex-shrink:0; }
         .dsh-au-model-shortcut-row-clear.is-icon-only { width:26px; min-width:26px; height:26px; min-height:26px; padding:0; }
         .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-drag-handle { grid-column:auto; grid-row:auto; width:26px; min-width:26px; height:26px; }
         .dsh-au-model-shortcut-status[data-tone="ok"] { display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:var(--au-ui-radius-field,8px); background:var(--au-ok-soft,var(--dsw-alias-bg-layer-2)); color:var(--au-ok,var(--dsw-alias-state-success-primary)); font-size:12px; }
         .dsh-au-model-shortcut-option { display:grid; grid-template-columns:32px minmax(0,1fr) auto; align-items:center; gap:12px; width:100%; min-height:52px; padding:8px 12px; border:1px solid rgba(255,255,255,0.06); border-radius:10px; background:rgba(255,255,255,0.02); color:inherit; font:inherit; text-align:left; cursor:pointer; box-shadow:0 1px 2px rgba(0,0,0,0.15); transition:background-color .15s ease, border-color .15s ease, transform .12s cubic-bezier(0.16,1,0.3,1), box-shadow .15s ease; }
         .dsh-au-model-shortcut-option:hover:not(:disabled) { border-color:rgba(96,165,250,0.35); background:rgba(59,130,246,0.08); box-shadow:0 4px 12px -2px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.08); transform:translateY(-1px); }
         .dsh-au-model-shortcut-option:active:not(:disabled) { transform:translateY(0) scale(.995); }
         .dsh-au-model-shortcut-option[data-current="true"] { border-color:rgba(16,185,129,0.4); background:linear-gradient(90deg, rgba(16,185,129,0.12) 0%, rgba(16,185,129,0.03) 100%); box-shadow:inset 0 1px 0 rgba(16,185,129,0.2); }
         .dsh-au-model-shortcut-option[data-current="true"]:hover:not(:disabled) { border-color:rgba(16,185,129,0.55); background:linear-gradient(90deg, rgba(16,185,129,0.16) 0%, rgba(16,185,129,0.05) 100%); }
         .dsh-au-model-shortcut-option[data-unavailable="true"] { opacity:0.65; background:rgba(0,0,0,0.15); }
         .dsh-au-model-shortcut-option-main { display:flex; flex-direction:column; min-width:0; gap:3px; }
         .dsh-au-model-shortcut-option-main strong { overflow-wrap:anywhere; font-size:13.5px; font-weight:600; line-height:1.35; color:var(--dsw-alias-label-primary,#f8fafc); }
         .dsh-au-model-shortcut-option-meta { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary,#94a3b8); font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; opacity:0.9; }
         .dsh-au-model-shortcut-option-current { display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:999px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.28); color:#34d399; font-size:11px; font-weight:600; white-space:nowrap; }
         .dsh-au-model-shortcut-current-dot { width:6px; height:6px; border-radius:50%; background:#10b981; box-shadow:0 0 6px rgba(16,185,129,0.6); flex-shrink:0; }
         .dsh-au-model-shortcut-option-state { display:inline-flex; align-items:center; padding:2px 7px; border-radius:999px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:11px; white-space:nowrap; }
         .dsh-au-model-shortcut-option[data-unavailable="true"] .dsh-au-model-shortcut-option-state { background:rgba(244,63,94,0.08); border-color:rgba(244,63,94,0.2); color:#fda4af; }
         .dsh-au-model-shortcut-foot { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:14px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); }
         .dsh-au-model-shortcut-foot-tip { font-size:11.5px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
         .dsh-au-model-shortcut-foot-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
         .dsh-au-model-shortcut-settings-btn,
         .dsh-au-model-shortcut-close-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; padding:5px 12px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); color:var(--dsw-alias-label-secondary,#cbd5e1); font-size:12px; transition:all .15s ease; }
         .dsh-au-model-shortcut-settings-btn:hover,
         .dsh-au-model-shortcut-close-btn:hover { background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.2); color:#fff; }
         .dsh-au-model-shortcut-done-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; padding:5px 14px; border-radius:8px; font-size:12px; font-weight:500; }
         @keyframes dsh-au-model-shortcut-in { from { opacity:0; transform:translateY(6px) scale(.98); } to { opacity:1; transform:none; } }
         @media (prefers-reduced-motion: reduce) { .dsh-au-model-shortcut-dialog, .dsh-au-model-shortcut-row, .dsh-au-model-shortcut-option, .dsh-au-model-shortcut-drag-handle, .dsh-au-model-shortcut-trigger-kbd { animation:none; transition:none; } }
          @media (max-width: 640px) {
           .dsh-au-shortcut-row { grid-template-columns:minmax(0,1fr) auto; }
           .dsh-au-shortcut-actions { grid-column:1 / -1; flex-wrap:wrap; }
           .dsh-au-model-shortcut-dialog { max-height:calc(100dvh - 32px); padding:14px; }
           .dsh-au-model-shortcut-option { grid-template-columns:28px minmax(0,1fr) auto; }
           .dsh-au-model-shortcut-option-current { grid-column:3; grid-row:1 / span 2; }
           .dsh-au-model-shortcut-trigger-card { flex-direction:column; align-items:stretch; gap:10px; }
           .dsh-au-model-shortcut-trigger-actions { justify-content:flex-end; }
         }
        /* 根据设置区本身的宽度拆行：窄抽屉或放大显示也不能挤压控件。 */
         @container dsh-au-model-slots (max-width: 520px) {
           .dsh-au-model-shortcut-row { gap:8px; padding:10px; }
           .dsh-au-model-shortcut-controls { grid-template-columns:minmax(0,1fr) auto; gap:8px; }
           .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-id { grid-column:1 / -1; grid-row:1; margin-top:0; }
           .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-effort { grid-column:1; grid-row:2; }
           .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-row-clear { grid-column:2; grid-row:2; }
         }
         @container dsh-au-model-slots (max-width: 360px) {
           .dsh-au-model-shortcut-effort { display:flex; flex-direction:column; align-items:stretch; }
           .dsh-au-model-shortcut-controls > .dsh-au-model-shortcut-row-clear { align-self:start; margin-top:22px; }
         }
         .dsh-au-shortcut-error { color:#f87171; }

        /* 受控远端 iframe 隐藏内部侧栏与内部移动端悬浮抽屉按钮（桌面端与移动端统一复用主 DSH 单侧栏） */
        html[data-dsh-au-controlled-frame="true"] [class*="_sidebarCol"],
        html[data-dsh-au-controlled-frame="true"] [class*="sidebarCol"],
        html[data-dsh-au-controlled-frame="true"] aside[data-slot="sidebar"],
        html[data-dsh-au-controlled-frame="true"] [data-shell-leading],
        html[data-dsh-au-controlled-frame="true"] [data-slot="shell.leading"],
        html[data-dsh-au-controlled-frame="true"] [data-sidebar-header-controls],
        html[data-dsh-au-controlled-frame="true"] [class*="_handle"][data-side="sidebar"],
        html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-trigger,
        html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-backdrop,
        html[data-dsh-au-controlled-frame="true"] .dsh-au-mobile-edge-zone {
          display:none !important;
        }
        html[data-dsh-au-controlled-frame="true"] [class*="_frame"] {
          --dsh-frame-leading-clearance:0px !important;
          --dsh-windows-sidebar-width:0px !important;
        }
        html[data-dsh-au-controlled-frame="true"] [class*="_centerCol"] {
          grid-column:1 / 3 !important;
          border-left:none !important;
        }
        /* 远端舞台激活时压制本机侧栏非远端会话默认选中态背景，保留远端选中会话的原生高亮与悬停反馈 */
        html[data-dsh-au-remote-active="true"] [data-row-key^="session:"]:not([data-dsh-au-remote-session="1"]):not(:hover),
        html[data-dsh-au-remote-active="true"] [data-row-key^="session:"]:not([data-dsh-au-remote-session="1"]):not(:hover) > * {
          background:transparent !important;
          background-color:transparent !important;
        }
        /* 顶部「最近」分组已高亮当前对话时，仅从视觉层压制底部工作区树的重复选中底色，不动宿主主视图绑定 */
        html[data-dsh-au-recent-selected="true"] [data-row-key^="session:"]:not(:hover),
        html[data-dsh-au-recent-selected="true"] [data-row-key^="session:"]:not(:hover) > *,
        html[data-dsh-au-recent-selected="true"] .dsh-au-remote-session-row.selected:not(:hover) {
          background:transparent !important;
          background-color:transparent !important;
          box-shadow:none !important;
        }
        /* 原生工作区树内的远端工作区行标题与机器胶囊排布：保持 _projectText 为 flex:1 以将右侧操作按钮推至最右端 */
        [data-row-key^="workspace:dsh-au-remote-ws:"] [class*="_projectText"] {
          display:flex !important;
          flex-direction:row !important;
          align-items:center !important;
          gap:6px !important;
          flex:1 1 0% !important;
          min-width:0 !important;
        }
        [data-row-key^="workspace:dsh-au-remote-ws:"] [class*="_projectText"] > [class*="_title"] {
          flex:0 1 auto !important;
          min-width:0 !important;
          overflow:hidden !important;
          text-overflow:ellipsis !important;
          white-space:nowrap !important;
        }
        [data-row-key^="session:"]:hover .dsh-au-remote-flat-badge {
          display:none !important;
        }
        .dsh-au-remote-flat-badge {
          height:16px !important;
          padding:0 5px !important;
          font-size:10px !important;
          margin-right:4px !important;
        }
        .dsh-au-state-dot-error {
          background:var(--dsw-alias-state-error-primary,#ef4444) !important;
          background-color:var(--dsw-alias-state-error-primary,#ef4444) !important;
          color:var(--dsw-alias-state-error-primary,#ef4444) !important;
          box-shadow:0 0 6px rgba(239,68,68,.75) !important;
        }
        /* 左侧栏远端工作区原生 1:1 融合样式：display:contents 使工作区项直接作为原生工作区树 flex 子项参与时间排序 */
        .dsh-au-remote-ws-root { display:contents; }
        .dsh-au-remote-ws-item { display:flex; flex-direction:column; gap:2px; }
        .dsh-au-remote-ws-row { display:flex; align-items:center; gap:6px; height:34px; padding:0 8px; border-radius:var(--dsw-radius-md,8px); color:var(--dsw-alias-label-primary,#111827); font-size:14px; line-height:20px; cursor:pointer; user-select:none; box-sizing:border-box; transition:background-color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-remote-ws-row { color:var(--dsw-alias-label-primary,#e5e7eb); }
        .dsh-au-remote-ws-row:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.1)); }
        .dsh-au-remote-ws-row.active { color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2563eb)); }
        body[data-ds-dark-theme] .dsh-au-remote-ws-row.active { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-remote-ws-leading { width:16px; height:20px; flex:0 0 16px; display:inline-flex; align-items:center; justify-content:center; color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-remote-ws-leading.highlight { color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#60a5fa)); }
        .dsh-au-remote-ws-folder-icon { display:inline-flex; align-items:center; justify-content:center; }
        .dsh-au-remote-ws-chevron-icon { display:none; align-items:center; justify-content:center; color:var(--dsw-alias-label-caption,#94a3b8); transition:transform .15s var(--ds-ease-in-out,ease); }
        .dsh-au-remote-ws-chevron-icon.expanded { transform:rotate(90deg); }
        .dsh-au-remote-ws-row:hover .dsh-au-remote-ws-folder-icon { display:none; }
        .dsh-au-remote-ws-row:hover .dsh-au-remote-ws-chevron-icon { display:inline-flex; }
        .dsh-au-remote-ws-main { flex:1 1 0%; min-width:0; display:flex; align-items:center; gap:6px; }
        .dsh-au-remote-ws-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; font-weight:400; line-height:20px; color:inherit; }
        .dsh-au-remote-ws-badge { flex:0 0 auto; display:inline-flex; align-items:center; gap:4px; max-width:144px; height:18px; padding:0 6px; border-radius:999px; border:1px solid var(--dsw-alias-border-l1,rgba(15,23,42,.08)); background:var(--dsw-alias-bg-module-platform,rgba(15,23,42,.06)); color:var(--dsw-alias-label-secondary,#475569); font-size:10.5px; font-weight:500; line-height:1; }
        body[data-ds-dark-theme] .dsh-au-remote-ws-badge { border-color:var(--dsw-alias-border-l1,rgba(148,163,184,.22)); background:var(--dsw-alias-bg-module-platform,rgba(30,41,59,.65)); color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-menu-ws-badge { flex:0 0 auto; margin-left:6px; }
        /* 电脑信息只在分组标题出现一次，给同名项目和长名称留出空间。 */
        [data-dsh-au-picker-groups] .dsh-au-menu-ws-badge { display:none; }
        /* 新版 DSH Menu .viewport 设为限高 flex-column 滚动区，禁止分组标题因 overflow:hidden 被压成 0 高度。 */
        .dsh-au-menu-ws-group-heading {
          flex:0 0 auto;
          box-sizing:border-box;
          padding:10px 8px 4px;
          color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2563eb));
          font-size:13.5px;
          font-weight:600;
          line-height:20px;
          letter-spacing:0.01em;
          white-space:nowrap;
          overflow:hidden;
          text-overflow:ellipsis;
          user-select:none;
          -webkit-user-select:none;
          cursor:default;
        }
        body[data-ds-dark-theme] .dsh-au-menu-ws-group-heading {
          color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#60a5fa));
        }
        .dsh-au-menu-ws-group-heading:first-child,
        .dsh-au-menu-ws-group-heading[data-dsh-au-group-first="true"] {
          padding-top:4px;
        }
        /* 左侧栏工作区按设备（本机 / 各远端电脑）二级分组 */
        .dsh-au-ws-grouped-tree { display:flex; flex-direction:column; }
        button.dsh-au-ws-device-group {
          flex:0 0 auto; display:flex; align-items:center; gap:6px; width:100%; height:30px; margin:6px 0 2px; padding:0 8px;
          border:0; border-radius:var(--dsw-radius-md,8px); background:transparent;
          color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2563eb)); font-size:13.5px; font-weight:600; line-height:20px;
          cursor:pointer; user-select:none; box-sizing:border-box; text-align:left;
          transition:background-color .12s ease, color .12s ease;
        }
        button.dsh-au-ws-device-group[data-first-group="1"] { margin-top:0; }
        button.dsh-au-ws-device-group:hover {
          background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.1));
          color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 85%,#0f172a);
        }
        body[data-ds-dark-theme] button.dsh-au-ws-device-group { color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#60a5fa)); }
        body[data-ds-dark-theme] button.dsh-au-ws-device-group:hover { color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#60a5fa) 82%,#ffffff); }
        .dsh-au-ws-device-group-chevron {
          width:12px; height:12px; flex:0 0 12px; display:inline-flex; align-items:center; justify-content:center;
          color:var(--dsw-alias-label-caption,#94a3b8); transition:transform .15s var(--ds-ease-in-out,ease);
        }
        button.dsh-au-ws-device-group[aria-expanded="true"] .dsh-au-ws-device-group-chevron { transform:rotate(90deg); }
        .dsh-au-ws-device-group-icon {
          width:15px; height:15px; flex:0 0 15px; display:inline-flex; align-items:center; justify-content:center;
          opacity:.95;
        }
        .dsh-au-ws-device-group-label {
          flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
        }
        .dsh-au-ws-device-group-transport {
          flex:0 0 auto; font-size:10.5px; font-weight:500; opacity:.78;
        }
        .dsh-au-ws-device-group-count {
          flex:0 0 auto; font-size:11px; font-weight:500; color:var(--dsw-alias-label-tertiary,#94a3b8);
        }
        .dsh-au-ws-grouped-item { padding-left:12px; box-sizing:border-box; }
        .dsh-au-ws-group-hidden { display:none !important; }
        .dsh-au-ws-grouped-tree .dsh-au-remote-ws-badge { display:none; }
        .dsh-au-remote-ws-row.active .dsh-au-remote-ws-badge,
        [data-row-key^="workspace:"][aria-selected="true"] .dsh-au-remote-ws-badge,
        [data-row-key^="workspace:"][class*="_selected"] .dsh-au-remote-ws-badge,
        [data-row-key^="workspace:"][class*="_active"] .dsh-au-remote-ws-badge {
          border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3b82f6) 35%,transparent);
          color:var(--dsw-alias-state-business-primary,#2563eb);
          background:var(--dsw-alias-state-business-tertiary,rgba(59,130,246,.12));
        }
        body[data-ds-dark-theme] .dsh-au-remote-ws-row.active .dsh-au-remote-ws-badge,
        body[data-ds-dark-theme] [data-row-key^="workspace:"][aria-selected="true"] .dsh-au-remote-ws-badge,
        body[data-ds-dark-theme] [data-row-key^="workspace:"][class*="_selected"] .dsh-au-remote-ws-badge,
        body[data-ds-dark-theme] [data-row-key^="workspace:"][class*="_active"] .dsh-au-remote-ws-badge {
          border-color:rgba(96,165,250,.45);
          color:#93c5fd;
          background:rgba(59,130,246,.18);
        }
        .dsh-au-remote-ws-badge-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-remote-ws-badge-sep { opacity:.42; font-size:9.5px; flex:0 0 auto; margin:0 -1px; }
        .dsh-au-remote-ws-badge-transport { flex:0 0 auto; font-size:10px; font-weight:600; opacity:.92; }
        .dsh-au-remote-ws-badge-dot { width:6px; height:6px; border-radius:50%; flex:0 0 6px; }
        .dsh-au-remote-ws-badge-dot.busy, .dsh-au-remote-ws-badge-dot.running, .dsh-au-remote-session-dot.busy, .dsh-au-remote-session-dot.running { background:#f59e0b; box-shadow:0 0 6px rgba(245,158,11,.7); animation:dsh-au-pulse 1.2s ease-in-out infinite; }
        .dsh-au-remote-ws-badge-dot.waiting, .dsh-au-remote-session-dot.waiting { background:#f97316; box-shadow:0 0 6px rgba(249,115,22,.85); animation:dsh-au-pulse 1s ease-in-out infinite; }
        /* 暂时隐藏自定义完成态蓝灯（done 状态点） */
        .dsh-au-remote-ws-badge-dot.done, .dsh-au-remote-session-dot.done { display:none !important; }
        .dsh-au-remote-ws-badge-dot.error, .dsh-au-remote-session-dot.error { background:#ef4444; box-shadow:0 0 6px rgba(239,68,68,.85); }
        .dsh-au-remote-ws-actions { display:none; align-items:center; gap:2px; flex:0 0 auto; margin-left:auto; }
        .dsh-au-remote-ws-row:hover .dsh-au-remote-ws-actions { display:inline-flex; }
        .dsh-au-remote-ws-action-btn { width:22px; height:22px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; }
        body[data-ds-dark-theme] .dsh-au-remote-ws-action-btn { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-remote-ws-action-btn:hover { background:var(--dsw-alias-interactive-bg-active,rgba(148,163,184,.18)); color:var(--dsw-alias-label-primary,#111827); }
        body[data-ds-dark-theme] .dsh-au-remote-ws-action-btn:hover { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-remote-session-list { display:flex; flex-direction:column; gap:1px; }
        .dsh-au-remote-session-row { display:flex; align-items:center; gap:6px; height:32px; padding:0 8px 0 20px; border-radius:var(--dsw-radius-md,8px); color:var(--dsw-alias-label-secondary,#475569); font-size:14px; line-height:20px; cursor:pointer; user-select:none; box-sizing:border-box; transition:background-color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-remote-session-row { color:var(--dsw-alias-label-secondary,#cbd5e1); }
        .dsh-au-remote-session-row:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.1)); color:var(--dsw-alias-label-primary,#111827); }
        body[data-ds-dark-theme] .dsh-au-remote-session-row:hover { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-remote-session-row.selected { background:var(--dsw-alias-interactive-bg-selected,rgba(148,163,184,.16)); color:var(--dsw-alias-label-primary,#111827); font-weight:500; }
        body[data-ds-dark-theme] .dsh-au-remote-session-row.selected { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-remote-session-leading { width:16px; height:20px; flex:0 0 16px; display:inline-flex; align-items:center; justify-content:center; }
        .dsh-au-remote-session-dot { width:7px; height:7px; border-radius:50%; flex:0 0 7px; }
        /* 扩展条目「…」更多菜单：触发按钮悬停显示（不能悬停的设备常显），菜单沿用 DSH 原生菜单的主题变量 */
        .dsh-au-ext-row-more { flex:0 0 auto; display:none; align-items:center; justify-content:center; width:22px; height:22px; margin-left:2px; padding:0; border:0; border-radius:var(--dsw-radius-sm,6px); background:transparent; color:var(--dsw-alias-label-tertiary,#64748b); cursor:pointer; }
        .dsh-au-remote-session-row.has-menu:hover .dsh-au-ext-row-more, .dsh-au-ext-row-more.open { display:inline-flex; }
        .dsh-au-remote-session-row.has-menu:hover .dsh-au-remote-session-time, .dsh-au-remote-session-row.menu-open .dsh-au-remote-session-time { display:none; }
        .dsh-au-ext-row-more:hover, .dsh-au-ext-row-more.open { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.16)); color:var(--dsw-alias-label-primary,#111827); }
        @media (hover: none) { .dsh-au-remote-session-row.has-menu .dsh-au-ext-row-more { display:inline-flex; } .dsh-au-remote-session-row.has-menu .dsh-au-remote-session-time { display:none; } }
        /* 菜单使用实底色 --dsw-alias-bg-layer-2 而非半透明的 --dsw-menu-surface-fill，避免无毛玻璃垫底时透出下方文字 */
        .dsh-au-ext-row-menu { position:fixed; top:var(--dsh-au-row-menu-top,auto); bottom:var(--dsh-au-row-menu-bottom,auto); left:var(--dsh-au-row-menu-left,8px); z-index:1100; box-sizing:border-box; min-width:200px; max-width:min(320px, calc(100vw - 16px)); padding:4px; display:flex; flex-direction:column; border-radius:var(--dsw-radius-lg,12px); background:var(--dsw-alias-bg-layer-2,#fff); border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08)); --dsw-elevation-stroke-color:var(--dsw-alias-border-l1,rgba(0,0,0,.08)); box-shadow:var(--dsw-elevation-prominent, 0 8px 24px rgba(0,0,0,.18)); }
        body[data-ds-dark-theme] .dsh-au-ext-row-menu { background:var(--dsw-alias-bg-layer-2,#25262b); }
        .dsh-au-ext-row-menu-item { display:flex; align-items:center; gap:6px; width:100%; min-height:34px; padding:6px 8px; border:none; border-radius:var(--dsw-radius-md,8px); background:transparent; cursor:pointer; font:inherit; font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary,#111827); text-align:left; }
        .dsh-au-ext-row-menu-item:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.12)); }
        .dsh-au-ext-row-menu-item:disabled { opacity:.45; cursor:default; }
        .dsh-au-ext-row-menu-item.danger { color:var(--dsw-alias-state-error-primary,#dc2626); }
        .dsh-au-ext-row-menu-item.danger:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover-danger,rgba(220,38,38,.1)); }
        .dsh-au-ext-row-menu-icon { flex:0 0 auto; display:inline-flex; width:16px; justify-content:center; color:var(--dsw-alias-menu-icon, var(--dsw-alias-label-secondary,#475569)); }
        .dsh-au-ext-row-menu-label { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-ext-row-menu-sep { height:1px; margin:4px 8px; background:var(--dsw-alias-border-l2,rgba(148,163,184,.25)); }
        .dsh-au-remote-session-title { flex:1 1 0%; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; }
        .dsh-au-remote-session-time { flex:0 0 auto; font-size:10px; color:var(--dsw-alias-label-tertiary,#64748b); font-variant-numeric:tabular-nums; margin-left:4px; }
        .dsh-au-remote-ws-restore { display:flex; align-items:center; justify-content:flex-start; width:100%; height:26px; padding:0 8px 0 30px; border:0; border-radius:var(--dsw-radius-md,8px); background:transparent; color:var(--dsw-alias-label-tertiary,#64748b); font:inherit; font-size:11.5px; text-align:left; cursor:pointer; }
        .dsh-au-remote-ws-restore:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.08)); color:var(--dsw-alias-label-secondary,#475569); }
        body[data-ds-dark-theme] .dsh-au-remote-ws-restore:hover { color:var(--dsw-alias-label-secondary,#94a3b8); }
        /* 外部扩展转接会话（0000e870-）落盘前的短暂首页兜底：隐藏「选择工作区」一行，避免把外部会话改挂到本机工作区（空会话已补开场轮，正常不再进入首页） */
        [data-conversation-session^="0000e870-"][data-content-phase="hero"] [class*="_heroWorkspaceRow"] { display:none !important; }
        /* 数据驱动原生侧边栏扩展（sidebarTree）通用补充样式 */
        .dsh-au-ext-sidebar-wrap { display:flex; flex-direction:column; width:100%; }
        .dsh-au-ws-device-group-wrap { position:relative; flex:0 0 auto; display:flex; align-items:center; width:100%; height:30px; margin:6px 0 2px; border-radius:var(--dsw-radius-md,8px); transition:background-color .12s ease; box-sizing:border-box; }
        .dsh-au-ws-device-group-wrap[data-first-group="1"] { margin-top:0; }
        .dsh-au-ws-device-group-wrap:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.1)); }
        .dsh-au-ws-device-group-wrap > button.dsh-au-ws-device-group { flex:1 1 0%; min-width:0; height:30px; margin:0; }
        .dsh-au-ws-device-group-wrap > button.dsh-au-ws-device-group:hover { background:transparent; }
        .dsh-au-ws-device-group-actions { display:none; align-items:center; gap:2px; flex:0 0 auto; padding-right:6px; }
        .dsh-au-ws-device-group-wrap:hover .dsh-au-ws-device-group-actions,
        .dsh-au-ws-device-group-wrap:focus-within .dsh-au-ws-device-group-actions { display:inline-flex; }
        .dsh-au-ws-device-group-action-btn { width:22px; height:22px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; }
        body[data-ds-dark-theme] .dsh-au-ws-device-group-action-btn { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-ws-device-group-action-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-active,rgba(148,163,184,.18)); color:var(--dsw-alias-label-primary,#111827); }
        body[data-ds-dark-theme] .dsh-au-ws-device-group-action-btn:hover:not(:disabled) { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-ws-device-group-action-btn:disabled { opacity:.45; cursor:not-allowed; }
        .dsh-au-ext-action-row { display:flex; align-items:center; gap:6px; width:100%; height:32px; padding:0 8px 0 20px; border:0; border-radius:var(--dsw-radius-md,8px); background:transparent; color:var(--dsw-alias-label-secondary,#475569); font:inherit; font-size:13.5px; line-height:20px; text-align:left; cursor:pointer; user-select:none; box-sizing:border-box; transition:background-color .12s ease, color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-ext-action-row { color:var(--dsw-alias-label-secondary,#cbd5e1); }
        .dsh-au-ext-action-row:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.1)); color:var(--dsw-alias-label-primary,#111827); }
        body[data-ds-dark-theme] .dsh-au-ext-action-row:hover { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-ext-action-row-icon { width:16px; height:20px; flex:0 0 16px; display:inline-flex; align-items:center; justify-content:center; color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-ext-action-row-label { flex:1 1 0%; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-ext-empty-hint { padding:4px 8px 6px 26px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#64748b); user-select:none; }
        body[data-ds-dark-theme] .dsh-au-ext-empty-hint { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-ext-more-btn { display:flex; align-items:center; justify-content:flex-start; width:100%; height:28px; padding:0 8px 0 28px; border:0; border-radius:var(--dsw-radius-md,8px); background:transparent; color:var(--dsw-alias-label-tertiary,#64748b); font:inherit; font-size:12px; line-height:18px; text-align:left; cursor:pointer; box-sizing:border-box; transition:background-color .12s ease, color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-ext-more-btn { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-ext-more-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,.08)); color:var(--dsw-alias-label-secondary,#475569); }
        body[data-ds-dark-theme] .dsh-au-ext-more-btn:hover { color:var(--dsw-alias-label-secondary,#cbd5e1); }
        /* 共享会话选择器 (.dsh-au-sp-*) 与 Git / 跨设备新对话双模主题样式 */
        :root {
          --dsh-au-sp-r-modal:14px;
          --dsh-au-sp-r-card:10px;
          --dsh-au-sp-r-ctrl:7px;
          --dsh-au-sp-r-kbd:5px;
          --dsh-au-sp-r-pill:999px;
          --dsh-au-sp-font-sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
          --dsh-au-sp-font-mono:ui-monospace,SFMono-Regular,"JetBrains Mono",Menlo,Consolas,monospace;
          --dsh-au-sp-ease:cubic-bezier(0.16,1,0.3,1);
          --dsh-au-sp-sb-thumb:rgba(15,23,42,0.18);
          --dsh-au-sp-sb-thumb-hover:rgba(15,23,42,0.34);
          --dsh-au-sp-bg-1:var(--dsw-alias-bg-layer-1,#ffffff);
          --dsh-au-sp-bg-2:var(--dsw-alias-interactive-bg-hover-solid,#f1f3f5);
          --dsh-au-sp-bg-3:#e4e8f0;
          --dsh-au-sp-bg-input:#ffffff;
          --dsh-au-sp-bg-hover:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,0.055));
          --dsh-au-sp-border-1:var(--dsw-alias-border-l1,rgba(15,23,42,0.09));
          --dsh-au-sp-border-2:var(--dsw-alias-border-l2,rgba(15,23,42,0.16));
          --dsh-au-sp-text-1:var(--dsw-alias-label-primary,#0f172a);
          --dsh-au-sp-text-2:var(--dsw-alias-label-secondary,#475569);
          --dsh-au-sp-text-3:var(--dsw-alias-label-tertiary,#64748b);
          --dsh-au-sp-accent:var(--dsw-alias-state-business-primary,#2563eb);
          --dsh-au-sp-accent-strong:#1d4ed8;
          --dsh-au-sp-accent-soft:var(--dsw-alias-state-business-tertiary,rgba(37,99,235,0.10));
          --dsh-au-sp-accent-border:rgba(37,99,235,0.42);
          --dsh-au-sp-accent-text:#1d4ed8;
          --dsh-au-sp-clean-bg:var(--dsw-alias-state-success-tertiary,rgba(5,150,105,0.10));
          --dsh-au-sp-clean-bd:rgba(5,150,105,0.30);
          --dsh-au-sp-clean-fg:#047857;
          --dsh-au-sp-dirty-bg:rgba(217,119,6,0.11);
          --dsh-au-sp-dirty-bd:rgba(217,119,6,0.34);
          --dsh-au-sp-dirty-fg:#b45309;
          --dsh-au-sp-unpushed-bg:rgba(124,58,237,0.10);
          --dsh-au-sp-unpushed-bd:rgba(124,58,237,0.32);
          --dsh-au-sp-unpushed-fg:#6d28d9;
          --dsh-au-sp-err-bg:rgba(220,38,38,0.09);
          --dsh-au-sp-err-bd:rgba(220,38,38,0.32);
          --dsh-au-sp-err-fg:#b91c1c;
          --dsh-au-sp-shadow-modal:0 24px 60px -16px rgba(15,23,42,0.22),0 0 0 1px rgba(15,23,42,0.06);
          --dsh-au-sp-mask-bg:rgba(15,23,42,0.28);
          --dsh-au-sp-kbd-bg:#ffffff;
          --dsh-au-sp-kbd-bd:rgba(15,23,42,0.18);
          --dsh-au-sp-kbd-shadow:0 1px 0 rgba(15,23,42,0.12);
          --dsh-au-sp-vendor-openai:#059669;
          --dsh-au-sp-vendor-anthropic:#c2410c;
          --dsh-au-sp-vendor-google:#4f46e5;
          --dsh-au-sp-vendor-deepseek:#0284c7;
          --dsh-au-sp-vendor-qwen:#be185d;
          --dsh-au-sp-vendor-custom:#64748b;
        }
        body[data-ds-dark-theme] {
          --dsh-au-sp-sb-thumb:rgba(148,163,184,0.24);
          --dsh-au-sp-sb-thumb-hover:rgba(148,163,184,0.44);
          --dsh-au-sp-bg-1:var(--dsw-alias-bg-layer-1,#131720);
          --dsh-au-sp-bg-2:var(--dsw-alias-bg-layer-2,#181d28);
          --dsh-au-sp-bg-3:var(--dsw-alias-interactive-bg-hover-solid,#1e2433);
          --dsh-au-sp-bg-input:#0e121a;
          --dsh-au-sp-bg-hover:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,0.10));
          --dsh-au-sp-border-1:var(--dsw-alias-border-l1,rgba(148,163,184,0.14));
          --dsh-au-sp-border-2:var(--dsw-alias-border-l2,rgba(148,163,184,0.24));
          --dsh-au-sp-text-1:var(--dsw-alias-label-primary,#f1f5f9);
          --dsh-au-sp-text-2:var(--dsw-alias-label-secondary,#a8b3c4);
          --dsh-au-sp-text-3:var(--dsw-alias-label-tertiary,#7c879b);
          --dsh-au-sp-accent:#3b82f6;
          --dsh-au-sp-accent-strong:#2563eb;
          --dsh-au-sp-accent-soft:rgba(59,130,246,0.16);
          --dsh-au-sp-accent-border:rgba(59,130,246,0.48);
          --dsh-au-sp-accent-text:#93c5fd;
          --dsh-au-sp-clean-bg:rgba(16,185,129,0.14);
          --dsh-au-sp-clean-bd:rgba(16,185,129,0.34);
          --dsh-au-sp-clean-fg:#34d399;
          --dsh-au-sp-dirty-bg:rgba(245,158,11,0.15);
          --dsh-au-sp-dirty-bd:rgba(245,158,11,0.38);
          --dsh-au-sp-dirty-fg:#fbbf24;
          --dsh-au-sp-unpushed-bg:rgba(139,92,246,0.16);
          --dsh-au-sp-unpushed-bd:rgba(139,92,246,0.40);
          --dsh-au-sp-unpushed-fg:#c4b5fd;
          --dsh-au-sp-err-bg:rgba(239,68,68,0.14);
          --dsh-au-sp-err-bd:rgba(239,68,68,0.38);
          --dsh-au-sp-err-fg:#fca5a5;
          --dsh-au-sp-shadow-modal:0 24px 64px -12px rgba(2,6,16,0.78),0 0 0 1px rgba(255,255,255,0.05);
          --dsh-au-sp-mask-bg:rgba(4,7,14,0.68);
          --dsh-au-sp-kbd-bg:#1e2433;
          --dsh-au-sp-kbd-bd:rgba(255,255,255,0.16);
          --dsh-au-sp-kbd-shadow:0 1px 0 rgba(0,0,0,0.45),inset 0 1px 0 rgba(255,255,255,0.10);
          --dsh-au-sp-vendor-openai:#34d399;
          --dsh-au-sp-vendor-anthropic:#fb923c;
          --dsh-au-sp-vendor-google:#818cf8;
          --dsh-au-sp-vendor-deepseek:#38bdf8;
          --dsh-au-sp-vendor-qwen:#f472b6;
          --dsh-au-sp-vendor-custom:#94a3b8;
        }
        .dsh-au-sp-btn, .dsh-au-git-modal .dsh-au-btn, .dsh-au-handoff-modal .dsh-au-btn, .dsh-au-sp-launch-panel .dsh-au-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:30px; padding:5px 11px; border-radius:var(--dsh-au-sp-r-ctrl); border:1px solid var(--dsh-au-sp-border-2); background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); font-size:12.5px; font-weight:500; cursor:pointer; white-space:nowrap; box-sizing:border-box; transition:border-color .14s, background-color .14s, color .14s, transform .12s var(--dsh-au-sp-ease); }
        .dsh-au-sp-btn:hover:not(:disabled), .dsh-au-git-modal .dsh-au-btn:hover:not(:disabled), .dsh-au-handoff-modal .dsh-au-btn:hover:not(:disabled), .dsh-au-sp-launch-panel .dsh-au-btn:hover:not(:disabled) { border-color:var(--dsh-au-sp-accent-border); background:var(--dsh-au-sp-bg-hover); }
        .dsh-au-sp-btn:active:not(:disabled), .dsh-au-git-modal .dsh-au-btn:active:not(:disabled), .dsh-au-handoff-modal .dsh-au-btn:active:not(:disabled) { transform:scale(0.98); }
        .dsh-au-sp-btn:disabled, .dsh-au-git-modal .dsh-au-btn:disabled, .dsh-au-handoff-modal .dsh-au-btn:disabled { opacity:0.5; cursor:not-allowed; }
        .dsh-au-sp-btn.is-primary, .dsh-au-git-modal .dsh-au-btn.is-primary, .dsh-au-handoff-modal .dsh-au-btn.is-primary, .dsh-au-sp-launch-panel .dsh-au-btn.is-primary { background:var(--dsh-au-sp-accent-strong); border-color:var(--dsh-au-sp-accent); color:#f8fafc; font-weight:600; }
        .dsh-au-sp-btn.is-primary:hover:not(:disabled), .dsh-au-git-modal .dsh-au-btn.is-primary:hover:not(:disabled), .dsh-au-handoff-modal .dsh-au-btn.is-primary:hover:not(:disabled) { filter:brightness(1.07); background:var(--dsh-au-sp-accent-strong); color:#f8fafc; }
        .dsh-au-sp-btn.is-accent-soft, .dsh-au-git-modal .dsh-au-btn.is-accent-soft, .dsh-au-handoff-modal .dsh-au-btn.is-accent-soft { background:var(--dsh-au-sp-accent-soft); border-color:var(--dsh-au-sp-accent-border); color:var(--dsh-au-sp-accent-text); font-weight:600; }
        .dsh-au-sp-btn.is-accent-soft:hover:not(:disabled), .dsh-au-git-modal .dsh-au-btn.is-accent-soft:hover:not(:disabled), .dsh-au-handoff-modal .dsh-au-btn.is-accent-soft:hover:not(:disabled) { background:var(--dsh-au-sp-accent-strong); color:#f8fafc; }
        .dsh-au-sp-btn.is-ghost, .dsh-au-git-modal .dsh-au-btn.is-ghost, .dsh-au-handoff-modal .dsh-au-btn.is-ghost { border-color:transparent; background:transparent; color:var(--dsh-au-sp-text-2); }
        .dsh-au-sp-btn.is-ghost:hover:not(:disabled), .dsh-au-git-modal .dsh-au-btn.is-ghost:hover:not(:disabled), .dsh-au-handoff-modal .dsh-au-btn.is-ghost:hover:not(:disabled) { background:var(--dsh-au-sp-bg-hover); color:var(--dsh-au-sp-text-1); border-color:transparent; }
        .dsh-au-sp-btn.is-icon, .dsh-au-git-modal .dsh-au-btn.is-icon, .dsh-au-handoff-modal .dsh-au-btn.is-icon { width:30px; height:30px; padding:0; }
        .dsh-au-sp-btn svg, .dsh-au-git-modal .dsh-au-btn svg, .dsh-au-handoff-modal .dsh-au-btn svg { width:14px; height:14px; flex-shrink:0; }
        .dsh-au-sp-kbd, .dsh-au-git-modal .dsh-au-kbd, .dsh-au-handoff-modal .dsh-au-kbd { display:inline-flex; align-items:center; justify-content:center; min-width:18px; height:18px; padding:0 5px; border-radius:var(--dsh-au-sp-r-kbd); border:1px solid var(--dsh-au-sp-kbd-bd); background:var(--dsh-au-sp-kbd-bg); color:var(--dsh-au-sp-text-2); font:10.5px/1 var(--dsh-au-sp-font-mono); font-weight:600; box-shadow:var(--dsh-au-sp-kbd-shadow); font-variant-numeric:tabular-nums; flex-shrink:0; box-sizing:border-box; }
        .dsh-au-sp-input, .dsh-au-sp-select, .dsh-au-sp-textarea, .dsh-au-git-modal .dsh-au-input, .dsh-au-handoff-modal .dsh-au-input { width:100%; min-width:0; border-radius:var(--dsh-au-sp-r-ctrl); border:1px solid var(--dsh-au-sp-border-2); background:var(--dsh-au-sp-bg-input); color:var(--dsh-au-sp-text-1); font-size:12.5px; outline:none; box-sizing:border-box; transition:border-color .14s, box-shadow .14s; }
        .dsh-au-sp-input, .dsh-au-git-modal .dsh-au-input, .dsh-au-handoff-modal .dsh-au-input { height:32px; padding:0 10px; }
        .dsh-au-sp-select { height:32px; padding:0 10px; cursor:pointer; }
        .dsh-au-sp-select option, .dsh-au-sp-select optgroup { background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); }
        .dsh-au-sp-textarea { min-height:94px; max-height:190px; padding:9px 11px; resize:vertical; font:12px/1.55 var(--dsh-au-sp-font-mono); }
        .dsh-au-sp-input::placeholder, .dsh-au-sp-textarea::placeholder, .dsh-au-git-modal .dsh-au-input::placeholder { color:var(--dsh-au-sp-text-3); }
        .dsh-au-sp-input:focus, .dsh-au-sp-select:focus, .dsh-au-sp-textarea:focus, .dsh-au-git-modal .dsh-au-input:focus { border-color:var(--dsh-au-sp-accent); box-shadow:0 0 0 2px var(--dsh-au-sp-accent-soft); }
        .dsh-au-sp-alert, .dsh-au-alert { display:flex; align-items:flex-start; gap:8px; padding:9px 12px; border-radius:var(--dsh-au-sp-r-card); border:1px solid var(--dsh-au-sp-err-bd); background:var(--dsh-au-sp-err-bg); color:var(--dsh-au-sp-err-fg); font-size:12px; line-height:1.5; }
        .dsh-au-sp-check { display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--dsh-au-sp-text-2); cursor:pointer; user-select:none; }
        .dsh-au-sp-check:hover { color:var(--dsh-au-sp-text-1); }
        .dsh-au-sp-check input { width:14px; height:14px; accent-color:var(--dsh-au-sp-accent-strong); cursor:pointer; margin:0; }
        .dsh-au-sp-skel, .dsh-au-skel { border-radius:6px; background:linear-gradient(90deg,var(--dsh-au-sp-bg-2) 25%,var(--dsh-au-sp-bg-3) 50%,var(--dsh-au-sp-bg-2) 75%); background-size:200% 100%; animation:dsh-au-sp-shimmer 1.3s ease infinite; }
        @keyframes dsh-au-sp-shimmer { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }
        @keyframes dsh-au-sp-panel-in { from { opacity:0; transform:translateY(-4px); } to { opacity:1; transform:none; } }
        .dsh-au-sp-section { display:flex; flex-direction:column; gap:7px; min-width:0; }
        .dsh-au-sp-label-row { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:20px; }
        .dsh-au-sp-label { display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; color:var(--dsh-au-sp-text-2); }
        .dsh-au-sp-meta { font-size:11px; color:var(--dsh-au-sp-text-3); font-variant-numeric:tabular-nums; }
        .dsh-au-sp-link-btn { padding:2px 7px; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--dsh-au-sp-accent-text); font-size:11.5px; font-weight:500; cursor:pointer; transition:background .14s; }
        .dsh-au-sp-link-btn:hover:not(:disabled) { background:var(--dsh-au-sp-accent-soft); }
        .dsh-au-sp-link-btn:disabled { opacity:0.5; cursor:not-allowed; }
        .dsh-au-sp-device-row { display:flex; flex-wrap:wrap; gap:6px; }
        .dsh-au-sp-device-pill { display:inline-flex; align-items:center; gap:6px; min-height:30px; padding:4px 11px; border-radius:var(--dsh-au-sp-r-ctrl); border:1px solid var(--dsh-au-sp-border-2); background:var(--dsh-au-sp-bg-2); color:var(--dsh-au-sp-text-2); font-size:12px; font-weight:500; cursor:pointer; transition:border-color .14s, background .14s, color .14s; }
        .dsh-au-sp-device-pill:hover:not(:disabled) { border-color:var(--dsh-au-sp-accent-border); color:var(--dsh-au-sp-text-1); }
        .dsh-au-sp-device-pill.is-selected { border-color:var(--dsh-au-sp-accent); background:var(--dsh-au-sp-accent-soft); color:var(--dsh-au-sp-text-1); font-weight:600; }
        .dsh-au-sp-device-pill.is-offline, .dsh-au-sp-device-pill:disabled { opacity:0.45; cursor:not-allowed; }
        .dsh-au-sp-tag { padding:1px 5px; border-radius:4px; background:var(--dsh-au-sp-bg-3); color:var(--dsh-au-sp-text-3); font-size:10px; font-weight:600; }
        .dsh-au-sp-ws-card { display:flex; flex-direction:column; gap:6px; padding:8px; border-radius:var(--dsh-au-sp-r-card); border:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); }
        .dsh-au-sp-ws-search-wrap { position:relative; display:flex; align-items:center; }
        .dsh-au-sp-ws-search-wrap svg { position:absolute; left:9px; width:13px; height:13px; color:var(--dsh-au-sp-text-3); pointer-events:none; flex-shrink:0; }
        .dsh-au-sp-ws-search-wrap .dsh-au-sp-input, .dsh-au-sp-ws-search-wrap .dsh-au-input { padding-left:28px; height:30px; font-size:12px; }
        .dsh-au-sp-ws-list { display:flex; flex-direction:column; gap:2px; max-height:136px; overflow-y:auto; overscroll-behavior:contain; padding-right:4px; scrollbar-gutter:stable; }
        .dsh-au-sp-ws-card.is-compact .dsh-au-sp-ws-list { max-height:118px; }
        .dsh-au-sp-ws-list, .dsh-au-sp-catalog-list, .dsh-au-sp-launch-scroll, .dsh-au-handoff-left, .dsh-au-handoff-left .dsh-au-sp-model-grid, .dsh-au-git-body, .dsh-au-git-content, .dsh-au-sp-launch-panel, .dsh-au-handoff-body { scrollbar-width:thin; scrollbar-color:var(--dsh-au-sp-sb-thumb) transparent; }
        .dsh-au-sp-ws-list::-webkit-scrollbar, .dsh-au-sp-catalog-list::-webkit-scrollbar, .dsh-au-sp-launch-scroll::-webkit-scrollbar, .dsh-au-handoff-left::-webkit-scrollbar, .dsh-au-handoff-left .dsh-au-sp-model-grid::-webkit-scrollbar, .dsh-au-git-body::-webkit-scrollbar, .dsh-au-git-content::-webkit-scrollbar, .dsh-au-sp-launch-panel::-webkit-scrollbar, .dsh-au-handoff-body::-webkit-scrollbar { width:6px; height:6px; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-track, .dsh-au-sp-catalog-list::-webkit-scrollbar-track, .dsh-au-sp-launch-scroll::-webkit-scrollbar-track, .dsh-au-handoff-left::-webkit-scrollbar-track, .dsh-au-handoff-left .dsh-au-sp-model-grid::-webkit-scrollbar-track, .dsh-au-git-body::-webkit-scrollbar-track, .dsh-au-git-content::-webkit-scrollbar-track, .dsh-au-sp-launch-panel::-webkit-scrollbar-track, .dsh-au-handoff-body::-webkit-scrollbar-track { background:transparent; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-thumb, .dsh-au-sp-catalog-list::-webkit-scrollbar-thumb, .dsh-au-sp-launch-scroll::-webkit-scrollbar-thumb, .dsh-au-handoff-left::-webkit-scrollbar-thumb, .dsh-au-handoff-left .dsh-au-sp-model-grid::-webkit-scrollbar-thumb, .dsh-au-git-body::-webkit-scrollbar-thumb, .dsh-au-git-content::-webkit-scrollbar-thumb, .dsh-au-sp-launch-panel::-webkit-scrollbar-thumb, .dsh-au-handoff-body::-webkit-scrollbar-thumb { background:var(--dsh-au-sp-sb-thumb); border-radius:999px; border:1px solid transparent; background-clip:padding-box; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-thumb:hover, .dsh-au-sp-catalog-list::-webkit-scrollbar-thumb:hover, .dsh-au-sp-launch-scroll::-webkit-scrollbar-thumb:hover, .dsh-au-handoff-left::-webkit-scrollbar-thumb:hover, .dsh-au-handoff-left .dsh-au-sp-model-grid::-webkit-scrollbar-thumb:hover, .dsh-au-git-body::-webkit-scrollbar-thumb:hover, .dsh-au-git-content::-webkit-scrollbar-thumb:hover, .dsh-au-sp-launch-panel::-webkit-scrollbar-thumb:hover, .dsh-au-handoff-body::-webkit-scrollbar-thumb:hover { background:var(--dsh-au-sp-sb-thumb-hover); background-clip:padding-box; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-button, .dsh-au-sp-catalog-list::-webkit-scrollbar-button, .dsh-au-sp-launch-scroll::-webkit-scrollbar-button, .dsh-au-handoff-left::-webkit-scrollbar-button, .dsh-au-handoff-left .dsh-au-sp-model-grid::-webkit-scrollbar-button, .dsh-au-git-body::-webkit-scrollbar-button, .dsh-au-git-content::-webkit-scrollbar-button, .dsh-au-sp-launch-panel::-webkit-scrollbar-button, .dsh-au-handoff-body::-webkit-scrollbar-button { display:none; width:0; height:0; }
        .dsh-au-sp-ws-item { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; padding:6px 9px; border-radius:6px; border:1px solid transparent; background:transparent; color:var(--dsh-au-sp-text-2); font-size:12px; text-align:left; cursor:pointer; box-sizing:border-box; transition:background .12s, border-color .12s, color .12s; }
        .dsh-au-sp-ws-item:hover:not(:disabled) { background:var(--dsh-au-sp-bg-hover); color:var(--dsh-au-sp-text-1); }
        .dsh-au-sp-ws-item.is-selected { border-color:var(--dsh-au-sp-accent-border); background:var(--dsh-au-sp-accent-soft); color:var(--dsh-au-sp-text-1); font-weight:600; }
        .dsh-au-sp-ws-name { display:inline-flex; align-items:center; gap:6px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-sp-ws-path { flex:1 1 auto; min-width:0; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11px/1.3 var(--dsh-au-sp-font-mono); color:var(--dsh-au-sp-text-3); }
        .dsh-au-sp-ws-empty { padding:10px 8px; text-align:center; font-size:11.5px; color:var(--dsh-au-sp-text-3); }
        .dsh-au-sp-model-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(216px,1fr)); gap:7px; }
        .dsh-au-sp-model-chip { position:relative; display:flex; align-items:center; gap:8px; min-height:44px; padding:7px 10px; border-radius:var(--dsh-au-sp-r-ctrl); border:1px solid var(--dsh-au-sp-border-2); border-left-width:3px; border-left-color:var(--dsh-au-sp-vendor-color,var(--dsh-au-sp-border-2)); background:var(--dsh-au-sp-bg-2); color:var(--dsh-au-sp-text-1); font-size:12px; text-align:left; cursor:pointer; box-sizing:border-box; transition:border-color .14s, background .14s, transform .12s var(--dsh-au-sp-ease); min-width:0; }
        .dsh-au-sp-model-chip:hover:not(:disabled) { border-color:var(--dsh-au-sp-accent-border); border-left-color:var(--dsh-au-sp-vendor-color,var(--dsh-au-sp-accent)); background:var(--dsh-au-sp-bg-hover); }
        .dsh-au-sp-model-chip:active:not(:disabled) { transform:scale(0.985); }
        .dsh-au-sp-model-chip:disabled { opacity:0.5; cursor:not-allowed; }
        .dsh-au-sp-model-chip.is-selected { border-color:var(--dsh-au-sp-accent); border-left-color:var(--dsh-au-sp-accent); background:var(--dsh-au-sp-accent-soft); box-shadow:inset 0 0 0 1px var(--dsh-au-sp-accent-soft); }
        .dsh-au-sp-model-chip.is-selected .dsh-au-sp-kbd { border-color:var(--dsh-au-sp-accent-border); background:var(--dsh-au-sp-accent-strong); color:#f8fafc; box-shadow:none; }
        .dsh-au-sp-model-chip[data-vendor="openai"] { --dsh-au-sp-vendor-color:var(--dsh-au-sp-vendor-openai); }
        .dsh-au-sp-model-chip[data-vendor="anthropic"] { --dsh-au-sp-vendor-color:var(--dsh-au-sp-vendor-anthropic); }
        .dsh-au-sp-model-chip[data-vendor="google"] { --dsh-au-sp-vendor-color:var(--dsh-au-sp-vendor-google); }
        .dsh-au-sp-model-chip[data-vendor="deepseek"] { --dsh-au-sp-vendor-color:var(--dsh-au-sp-vendor-deepseek); }
        .dsh-au-sp-model-chip[data-vendor="qwen"] { --dsh-au-sp-vendor-color:var(--dsh-au-sp-vendor-qwen); }
        .dsh-au-sp-model-chip[data-vendor="custom"] { --dsh-au-sp-vendor-color:var(--dsh-au-sp-vendor-custom); }
        .dsh-au-sp-model-main { display:flex; flex-direction:column; min-width:0; flex:1 1 auto; gap:3px; }
        .dsh-au-sp-model-name { font-size:12.5px; font-weight:600; line-height:1.25; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-sp-model-sub-row { display:flex; align-items:center; gap:6px; min-width:0; }
        .dsh-au-sp-model-sub { font-size:11px; line-height:1.25; color:var(--dsh-au-sp-text-3); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
        .dsh-au-sp-effort-pill { flex-shrink:0; padding:1px 5px; border-radius:4px; background:var(--dsh-au-sp-bg-3); color:var(--dsh-au-sp-text-2); font:10px/1.3 var(--dsh-au-sp-font-mono); font-weight:600; }
        .dsh-au-sp-catalog-drawer { display:flex; flex-direction:column; gap:8px; padding:9px 10px; border-radius:var(--dsh-au-sp-r-card); border:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); animation:dsh-au-sp-panel-in .16s var(--dsh-au-sp-ease) both; }
        .dsh-au-sp-catalog-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px; }
        .dsh-au-sp-effort-bar { display:inline-flex; align-items:center; gap:2px; padding:2px; border-radius:var(--dsh-au-sp-r-ctrl); border:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-input); }
        .dsh-au-sp-effort-btn { padding:4px 9px; border:0; border-radius:5px; background:transparent; color:var(--dsh-au-sp-text-2); font-size:11.5px; font-weight:500; cursor:pointer; transition:background .12s, color .12s; }
        .dsh-au-sp-effort-btn:hover:not(:disabled) { color:var(--dsh-au-sp-text-1); }
        .dsh-au-sp-effort-btn.is-active { background:var(--dsh-au-sp-accent-strong); color:#f8fafc; font-weight:600; }
        .dsh-au-sp-remember-row { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding-top:2px; }
        .dsh-au-sp-launch-panel { flex-shrink:0; max-height:56%; overflow-y:auto; overscroll-behavior:contain; display:flex; flex-direction:column; gap:12px; padding:14px 18px; border-bottom:1px solid var(--dsh-au-sp-accent-border); background:linear-gradient(180deg,var(--dsh-au-sp-accent-soft) 0%,transparent 60%),var(--dsh-au-sp-bg-2); animation:dsh-au-sp-panel-in .18s var(--dsh-au-sp-ease) both; }
        .dsh-au-sp-launch-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
        .dsh-au-sp-launch-title { display:inline-flex; align-items:center; gap:8px; font-size:13.5px; font-weight:600; color:var(--dsh-au-sp-text-1); }
        .dsh-au-sp-launch-cmd { padding:2px 8px; border-radius:6px; background:var(--dsh-au-sp-accent-soft); border:1px solid var(--dsh-au-sp-accent-border); color:var(--dsh-au-sp-accent-text); font:12px/1.35 var(--dsh-au-sp-font-mono); font-weight:600; }
        .dsh-au-sp-launch-grid { display:grid; grid-template-columns:minmax(250px,0.92fr) minmax(380px,1.55fr); gap:14px 18px; align-items:start; }
        .dsh-au-sp-summary-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding-top:10px; border-top:1px solid var(--dsh-au-sp-border-1); }
        .dsh-au-sp-route-summary { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; font-size:11.5px; color:var(--dsh-au-sp-text-2); }
        .dsh-au-sp-route-pill { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:var(--dsh-au-sp-r-pill); background:var(--dsh-au-sp-bg-1); border:1px solid var(--dsh-au-sp-border-1); color:var(--dsh-au-sp-text-1); font-size:11.5px; font-weight:500; max-width:240px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-sp-foot-actions { display:inline-flex; align-items:center; gap:8px; flex-shrink:0; }
        .dsh-au-modal-shell { display:flex; flex-direction:column; border-radius:var(--dsh-au-sp-r-modal); border:1px solid var(--dsh-au-sp-border-2); background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); box-shadow:var(--dsh-au-sp-shadow-modal); overflow:hidden; font:13px/1.48 var(--dsh-au-sp-font-sans); color-scheme:light; box-sizing:border-box; }
        body[data-ds-dark-theme] .dsh-au-modal-shell { color-scheme:dark; }
        .dsh-au-modal-shell *, .dsh-au-modal-shell *::before, .dsh-au-modal-shell *::after { box-sizing:border-box; }
        .dsh-au-modal-head { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:14px 18px; border-bottom:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); }
        .dsh-au-modal-head-left { display:flex; align-items:center; gap:10px; flex-wrap:wrap; min-width:0; }
        .dsh-au-modal-title { margin:0; font-size:15.5px; font-weight:600; letter-spacing:-0.01em; color:var(--dsh-au-sp-text-1); }
        .dsh-au-modal-subtitle { margin:2px 0 0; font-size:12px; color:var(--dsh-au-sp-text-2); }
        .dsh-au-modal-foot { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 18px; border-top:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); font-size:11.5px; color:var(--dsh-au-sp-text-3); }
        .dsh-au-vsep, .dsh-au-sp-vsep { width:1px; height:18px; background:var(--dsh-au-sp-border-2); margin:0 2px; flex-shrink:0; }
        /* 私人扩展独立大弹窗容器（遵循 Au 设计系统变量，支持 Alt+5 / Ctrl+5 触发） */
        .dsh-au-ext-modal { width:min(1260px,95vw); height:min(860px,91dvh); max-width:96vw; max-height:92dvh; display:flex; flex-direction:column; border:1px solid var(--au-border-strong,var(--dsh-au-sp-border-2)); border-radius:var(--au-ui-radius-modal,16px); background:var(--au-surface-canvas,var(--dsh-au-sp-bg-1)); color:var(--au-text-primary,var(--dsh-au-sp-text-1)); box-shadow:var(--au-shadow-sheet,var(--dsh-au-sp-shadow-modal)); overflow:hidden; box-sizing:border-box; }
        .dsh-au-ext-modal > * { flex:1 1 auto; min-height:0; }
        /* Git 工作区只读状态监控弹窗 (.dsh-au-git-*) */
        .dsh-au-git-modal { width:min(940px,95vw); max-height:min(780px,90dvh); display:flex; flex-direction:column; border:1px solid var(--dsh-au-sp-border-2); border-radius:var(--dsh-au-sp-r-modal); background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); box-shadow:var(--dsh-au-sp-shadow-modal); overflow:hidden; font:13px/1.48 var(--dsh-au-sp-font-sans); color-scheme:light; box-sizing:border-box; }
        body[data-ds-dark-theme] .dsh-au-git-modal { color-scheme:dark; }
        .dsh-au-git-modal *, .dsh-au-git-modal *::before, .dsh-au-git-modal *::after { box-sizing:border-box; }
        .dsh-au-git-head { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:14px 18px; border-bottom:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); }
        .dsh-au-git-head-left { display:flex; align-items:center; gap:10px; flex-wrap:wrap; min-width:0; }
        .dsh-au-git-title { margin:0; font-size:15.5px; font-weight:600; letter-spacing:-0.01em; color:var(--dsh-au-sp-text-1); }
        .dsh-au-git-device-badge { display:inline-flex; align-items:center; gap:5px; padding:2px 8px; border-radius:var(--dsh-au-sp-r-pill); background:rgba(59,130,246,0.14); border:1px solid rgba(59,130,246,0.35); color:#60a5fa; font-size:11.5px; font-weight:600; max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-git-head-actions { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; flex-shrink:0; }
        .dsh-au-git-content { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
        .dsh-au-git-toolbar { flex-shrink:0; display:flex; flex-direction:column; gap:10px; padding:10px 18px; border-bottom:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-1); }
        .dsh-au-git-bar-row, .dsh-au-git-filter-row { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
        .dsh-au-git-filter-pills, .dsh-au-git-pills { display:inline-flex; align-items:center; gap:3px; padding:3px; border-radius:9px; background:var(--dsh-au-sp-bg-2); border:1px solid var(--dsh-au-sp-border-1); flex-wrap:wrap; }
        .dsh-au-git-filter-pill { display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border:0; border-radius:6px; background:transparent; color:var(--dsh-au-sp-text-2); font-size:12px; font-weight:500; cursor:pointer; transition:background .12s, color .12s; }
        .dsh-au-git-filter-pill:hover { color:var(--dsh-au-sp-text-1); }
        .dsh-au-git-filter-pill.is-active { background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); font-weight:600; box-shadow:0 1px 2px rgba(0,0,0,0.12); }
        .dsh-au-git-count, .dsh-au-git-stat { padding:0 6px; border-radius:var(--dsh-au-sp-r-pill); background:var(--dsh-au-sp-bg-3); color:var(--dsh-au-sp-text-2); font:10.5px/1.6 var(--dsh-au-sp-font-mono); font-variant-numeric:tabular-nums; }
        .dsh-au-git-count.is-dirty, .dsh-au-git-stat.is-dirty { background:var(--dsh-au-sp-dirty-bg); color:var(--dsh-au-sp-dirty-fg); }
        .dsh-au-git-count.is-unpushed, .dsh-au-git-stat.is-unpushed { background:var(--dsh-au-sp-unpushed-bg); color:var(--dsh-au-sp-unpushed-fg); }
        .dsh-au-git-count.is-clean, .dsh-au-git-stat.is-clean { background:var(--dsh-au-sp-clean-bg); color:var(--dsh-au-sp-clean-fg); }
        .dsh-au-git-count.is-error, .dsh-au-git-stat.is-error { background:var(--dsh-au-sp-err-bg); color:var(--dsh-au-sp-err-fg); }
        .dsh-au-git-bar-right { display:flex; align-items:center; gap:8px; flex:1 1 260px; justify-content:flex-end; }
        .dsh-au-git-search-wrap { position:relative; display:flex; align-items:center; width:min(260px,100%); flex:0 1 260px; }
        .dsh-au-git-search-wrap svg { position:absolute; left:9px; width:13px; height:13px; color:var(--dsh-au-sp-text-3); pointer-events:none; flex-shrink:0; }
        .dsh-au-git-search-wrap .dsh-au-sp-input, .dsh-au-git-search-wrap .dsh-au-input, .dsh-au-git-search { padding-left:28px; height:30px; }
        .dsh-au-git-add-drawer, .dsh-au-git-add-form { display:flex; align-items:center; gap:8px; padding:9px 10px; border-radius:var(--dsh-au-sp-r-card); border:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); animation:dsh-au-sp-panel-in .16s var(--dsh-au-sp-ease) both; }
        .dsh-au-git-add-drawer .dsh-au-sp-input, .dsh-au-git-add-drawer .dsh-au-input, .dsh-au-git-add-form .dsh-au-sp-input { flex:1 1 auto; }
        .dsh-au-git-notice { font-size:12px; color:var(--dsh-au-sp-dirty-fg); }
        .dsh-au-git-body { flex:1 1 auto; min-height:220px; overflow-y:auto; overscroll-behavior:contain; padding:14px 18px; display:flex; flex-direction:column; gap:12px; }
        .dsh-au-git-group { border:1px solid var(--dsh-au-sp-border-1); border-radius:var(--dsh-au-sp-r-card); background:var(--dsh-au-sp-bg-2); overflow:hidden; flex-shrink:0; }
        .dsh-au-git-group-head { display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); }
        .dsh-au-git-group.is-collapsed .dsh-au-git-group-head { border-bottom:0; }
        .dsh-au-git-collapse, .dsh-au-git-collapse-btn { width:24px; height:24px; padding:0; border:0; border-radius:6px; background:transparent; color:var(--dsh-au-sp-text-2); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; transition:background .12s, color .12s; }
        .dsh-au-git-collapse svg, .dsh-au-git-collapse-btn svg { width:14px; height:14px; flex-shrink:0; transition:transform .16s var(--dsh-au-sp-ease); }
        .dsh-au-git-collapse:hover, .dsh-au-git-collapse-btn:hover { background:var(--dsh-au-sp-bg-hover); color:var(--dsh-au-sp-text-1); }
        .dsh-au-git-group.is-collapsed .dsh-au-git-collapse svg, .dsh-au-git-group.is-collapsed .dsh-au-git-collapse-btn svg { transform:rotate(-90deg); }
        .dsh-au-git-dir, .dsh-au-git-group-dir { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:600 12px/1.4 var(--dsh-au-sp-font-mono); color:var(--dsh-au-sp-text-1); }
        .dsh-au-git-group-meta { flex-shrink:0; font-size:11.5px; color:var(--dsh-au-sp-text-3); font-variant-numeric:tabular-nums; }
        .dsh-au-git-group-meta.is-error { color:var(--dsh-au-sp-err-fg); }
        .dsh-au-git-repo-list { display:flex; flex-direction:column; background:var(--dsh-au-sp-bg-1); }
        .dsh-au-git-repo-empty { padding:12px 14px; font-size:12px; color:var(--dsh-au-sp-text-3); }
        .dsh-au-git-repo { display:grid; grid-template-columns:minmax(150px,1.2fr) minmax(110px,auto) minmax(170px,1.15fr); align-items:center; gap:8px 14px; padding:9px 14px; border-top:1px solid var(--dsh-au-sp-border-1); transition:background .12s; }
        .dsh-au-git-repo:first-child { border-top:0; }
        .dsh-au-git-repo:hover { background:var(--dsh-au-sp-bg-hover); }
        .dsh-au-git-repo-name { display:inline-flex; align-items:center; gap:7px; min-width:0; font:500 12.5px/1.35 var(--dsh-au-sp-font-mono); color:var(--dsh-au-sp-text-1); }
        .dsh-au-git-repo-name svg { width:14px; height:14px; flex-shrink:0; color:var(--dsh-au-sp-text-3); }
        .dsh-au-git-repo-name span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-git-branch { display:inline-flex; align-items:center; gap:5px; max-width:220px; padding:2px 8px; border-radius:6px; border:1px solid var(--dsh-au-sp-accent-border); background:var(--dsh-au-sp-accent-soft); color:var(--dsh-au-sp-accent-text); font:500 11.5px/1.4 var(--dsh-au-sp-font-mono); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; justify-self:start; }
        .dsh-au-git-branch svg { width:12px; height:12px; flex-shrink:0; }
        .dsh-au-git-branch-tag { padding:0 4px; border-radius:4px; background:var(--dsh-au-sp-dirty-bg); color:var(--dsh-au-sp-dirty-fg); font-size:10px; font-weight:600; font-family:inherit; }
        .dsh-au-git-repo-right { display:flex; align-items:center; justify-content:flex-end; gap:8px; flex-wrap:wrap; min-width:0; }
        .dsh-au-git-badge { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:var(--dsh-au-sp-r-pill); font-size:11px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
        .dsh-au-git-badge.is-clean { background:var(--dsh-au-sp-clean-bg); border:1px solid var(--dsh-au-sp-clean-bd); color:var(--dsh-au-sp-clean-fg); }
        .dsh-au-git-badge.is-dirty { background:var(--dsh-au-sp-dirty-bg); border:1px solid var(--dsh-au-sp-dirty-bd); color:var(--dsh-au-sp-dirty-fg); }
        .dsh-au-git-badge.is-unpushed { background:var(--dsh-au-sp-unpushed-bg); border:1px solid var(--dsh-au-sp-unpushed-bd); color:var(--dsh-au-sp-unpushed-fg); }
        .dsh-au-git-badge.is-error { background:var(--dsh-au-sp-err-bg); border:1px solid var(--dsh-au-sp-err-bd); color:var(--dsh-au-sp-err-fg); }
        .dsh-au-git-metrics { display:inline-flex; align-items:center; gap:5px; font:11px/1.3 var(--dsh-au-sp-font-mono); color:var(--dsh-au-sp-text-2); font-variant-numeric:tabular-nums; flex-wrap:wrap; }
        .dsh-au-git-metric-chip { padding:1px 5px; border-radius:4px; background:var(--dsh-au-sp-bg-2); border:1px solid var(--dsh-au-sp-border-1); }
        .dsh-au-git-metric-chip.is-unpushed { background:var(--dsh-au-sp-unpushed-bg); border-color:var(--dsh-au-sp-unpushed-bd); color:var(--dsh-au-sp-unpushed-fg); font-weight:600; }
        .dsh-au-git-metric-chip.is-behind { background:var(--dsh-au-sp-accent-soft); border-color:var(--dsh-au-sp-accent-border); color:var(--dsh-au-sp-accent-text); }
        .dsh-au-git-change-text { font-size:11.5px; color:var(--dsh-au-sp-text-2); overflow-wrap:anywhere; }
        .dsh-au-git-empty { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:36px 20px; text-align:center; border:1px dashed var(--dsh-au-sp-border-2); border-radius:var(--dsh-au-sp-r-card); color:var(--dsh-au-sp-text-2); }
        .dsh-au-git-empty strong { font-size:13.5px; color:var(--dsh-au-sp-text-1); }
        .dsh-au-git-empty p { margin:0; max-width:44ch; font-size:12px; color:var(--dsh-au-sp-text-3); line-height:1.55; }
        .dsh-au-git-foot { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 18px; border-top:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); font-size:11.5px; color:var(--dsh-au-sp-text-3); }
        /* 跨设备新对话弹窗升级版双模视觉样式 (.dsh-au-handoff-*) */
        .dsh-au-handoff-mask { position:fixed; inset:0; z-index:10010; display:flex; align-items:center; justify-content:center; padding:16px; background:var(--dsh-au-sp-mask-bg); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); animation:dsh-au-fade-in .15s ease-out both; }
        .dsh-au-handoff-modal { width:min(720px,95vw); max-height:min(790px,92dvh); display:flex; flex-direction:column; border-radius:var(--dsh-au-sp-r-modal); border:1px solid var(--dsh-au-sp-border-2); background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); box-shadow:var(--dsh-au-sp-shadow-modal); overflow:hidden; font:13px/1.48 var(--dsh-au-sp-font-sans); color-scheme:light; box-sizing:border-box; }
        body[data-ds-dark-theme] .dsh-au-handoff-modal { color-scheme:dark; }
        .dsh-au-handoff-modal *, .dsh-au-handoff-modal *::before, .dsh-au-handoff-modal *::after { box-sizing:border-box; }
        .dsh-au-handoff-head { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:14px 18px; border-bottom:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); }
        .dsh-au-handoff-title { margin:0; font-size:15.5px; font-weight:600; letter-spacing:-0.01em; color:var(--dsh-au-sp-text-1); }
        .dsh-au-handoff-subtitle { margin:2px 0 0; font-size:12px; color:var(--dsh-au-sp-text-2); }
        .dsh-au-handoff-body { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:14px 18px; display:flex; flex-direction:column; gap:14px; }
        .dsh-au-handoff-textarea { width:100%; min-width:0; min-height:94px; max-height:190px; padding:9px 11px; border-radius:var(--dsh-au-sp-r-ctrl); border:1px solid var(--dsh-au-sp-border-2); background:var(--dsh-au-sp-bg-input); color:var(--dsh-au-sp-text-1); resize:vertical; font:12px/1.55 var(--dsh-au-sp-font-mono); outline:none; transition:border-color .14s, box-shadow .14s; }
        .dsh-au-handoff-textarea::placeholder { color:var(--dsh-au-sp-text-3); }
        .dsh-au-handoff-textarea:focus { border-color:var(--dsh-au-sp-accent); box-shadow:0 0 0 2px var(--dsh-au-sp-accent-soft); }
        .dsh-au-handoff-foot { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 18px; border-top:1px solid var(--dsh-au-sp-border-1); background:var(--dsh-au-sp-bg-2); font-size:11.5px; color:var(--dsh-au-sp-text-3); }
        .dsh-au-handoff-foot-left { display:flex; flex-direction:column; gap:5px; min-width:0; flex:1 1 260px; }
        @media (max-width:720px) {
          .dsh-au-git-content { display:block; overflow-y:auto; overscroll-behavior:contain; }
          .dsh-au-sp-launch-panel { max-height:none; overflow:visible; }
          .dsh-au-git-body { overflow:visible; min-height:auto; }
          .dsh-au-sp-launch-grid { grid-template-columns:1fr; }
          .dsh-au-git-repo { grid-template-columns:1fr; gap:6px; }
          .dsh-au-git-repo-right { justify-content:flex-start; }
          .dsh-au-sp-catalog-row { grid-template-columns:1fr; }
          .dsh-au-git-head-actions { width:100%; justify-content:flex-start; }
          .dsh-au-git-search-wrap { width:100%; flex:1 1 100%; }
          .dsh-au-git-add-drawer, .dsh-au-git-add-form { flex-direction:column; align-items:stretch; }
        }
        @media (max-width:640px) {
          .dsh-au-handoff-mask { padding:0; }
          .dsh-au-git-modal, .dsh-au-handoff-modal, .dsh-au-ext-modal { width:100vw; max-height:100dvh; height:100dvh; border-radius:0; border:0; }
        }
        @media (prefers-reduced-motion:reduce) {
          .dsh-au-sp-btn, .dsh-au-sp-device-pill, .dsh-au-sp-ws-item, .dsh-au-sp-model-chip, .dsh-au-sp-effort-btn, .dsh-au-sp-catalog-drawer, .dsh-au-sp-launch-panel, .dsh-au-sp-skel, .dsh-au-skel, .dsh-au-git-filter-pill, .dsh-au-git-collapse, .dsh-au-git-collapse svg, .dsh-au-git-repo, .dsh-au-git-add-drawer, .dsh-au-handoff-mask { animation:none !important; transition:none !important; }
        }
        .dsh-au-ext-ws-create-disabled { opacity:0.35 !important; cursor:not-allowed !important; }
        /* 侧栏顶部「最近」置顶分组与底部会话固定入口（适配浅色与 body[data-ds-dark-theme] 深色，窄栏 240–280px） */
        .dsh-au-recent-root { display:flex; flex-direction:column; width:100%; margin:0 0 6px; padding:0; flex:0 0 auto; box-sizing:border-box; }
        .dsh-au-recent-root[hidden] { display:none !important; }
        .dsh-au-recent-section { display:flex; flex-direction:column; gap:2px; padding:0 0 6px; border-bottom:1px solid var(--dsw-alias-border-l1,rgba(15,23,42,.08)); border-radius:8px; transition:background-color .2s ease, box-shadow .2s ease; box-sizing:border-box; }
        body[data-ds-dark-theme] .dsh-au-recent-section { border-bottom-color:var(--dsw-alias-border-l1,rgba(148,163,184,.14)); }
        .dsh-au-recent-section[data-focus-flash="true"] { background:var(--dsw-alias-state-business-tertiary,rgba(65,118,230,.12)); box-shadow:0 0 0 1.5px var(--dsw-alias-state-business-primary,#4176e6); animation:dsh-au-recent-flash .9s ease-out both; }
        @keyframes dsh-au-recent-flash { 0% { box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary,#4176e6); } 100% { box-shadow:0 0 0 0 transparent; } }
        .dsh-au-recent-header { position:relative; display:flex; align-items:center; width:100%; height:30px; border-radius:var(--dsw-radius-md,8px); box-sizing:border-box; transition:background-color .12s ease; }
        .dsh-au-recent-header:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
        body[data-ds-dark-theme] .dsh-au-recent-header:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08)); }
        .dsh-au-recent-toggle { flex:1 1 0%; min-width:0; height:30px; display:flex; align-items:center; gap:6px; padding:0 8px; border:0; border-radius:var(--dsw-radius-md,8px); background:transparent; color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2563eb)); font:inherit; font-size:13.5px; font-weight:600; line-height:20px; text-align:left; cursor:pointer; user-select:none; box-sizing:border-box; }
        body[data-ds-dark-theme] .dsh-au-recent-toggle { color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#60a5fa)); }
        .dsh-au-recent-toggle:focus-visible, .dsh-au-recent-refresh:focus-visible, .dsh-au-recent-item:focus-visible, .dsh-au-recent-action-btn:focus-visible, .dsh-au-recent-prio:focus-visible, .dsh-au-recent-prio-opt:focus-visible, .dsh-au-recent-more-btn:focus-visible, .dsh-au-recent-pin-btn:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:1px; }
        .dsh-au-recent-chevron { width:12px; height:12px; flex:0 0 12px; display:inline-flex; align-items:center; justify-content:center; color:var(--dsw-alias-label-caption,#94a3b8); transition:transform .15s var(--ds-ease-in-out,ease); }
        .dsh-au-recent-toggle[aria-expanded="true"] .dsh-au-recent-chevron { transform:rotate(90deg); }
        .dsh-au-recent-icon { width:14px; height:14px; flex:0 0 14px; display:inline-flex; align-items:center; justify-content:center; opacity:.95; }
        .dsh-au-recent-heading { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-recent-count { flex:0 0 auto; font-size:11px; font-weight:500; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-tertiary,#8c929a); }
        body[data-ds-dark-theme] .dsh-au-recent-count { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-recent-refresh { display:none; align-items:center; justify-content:center; width:22px; height:22px; margin-right:4px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--dsw-alias-label-secondary,#61666b); cursor:pointer; flex:0 0 22px; }
        body[data-ds-dark-theme] .dsh-au-recent-refresh { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-recent-header:hover .dsh-au-recent-refresh, .dsh-au-recent-header:focus-within .dsh-au-recent-refresh { display:inline-flex; }
        .dsh-au-recent-refresh:hover { background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.12)); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-refresh:hover { background:var(--dsw-alias-interactive-bg-active,rgba(255,255,255,.14)); color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-notice { margin:2px 6px 4px; padding:4px 8px; border-radius:6px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 35%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 12%,transparent); color:var(--dsw-alias-label-primary,#0f1115); font-size:11px; line-height:1.4; }
        body[data-ds-dark-theme] .dsh-au-recent-notice { color:#fde68a; }
        .dsh-au-recent-list { display:flex; flex-direction:column; gap:2px; padding:2px 0 0; min-width:0; }
        .dsh-au-recent-item { position:relative; display:flex; flex-direction:column; justify-content:center; min-height:44px; padding:5px 8px; border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary,#0f1115); cursor:pointer; user-select:none; box-sizing:border-box; transition:background-color .12s ease; min-width:0; }
        body[data-ds-dark-theme] .dsh-au-recent-item { color:var(--dsw-alias-label-primary,#e5e7eb); }
        .dsh-au-recent-item:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
        body[data-ds-dark-theme] .dsh-au-recent-item:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08)); }
        .dsh-au-recent-item[data-selected="true"] { background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.10)); }
        body[data-ds-dark-theme] .dsh-au-recent-item[data-selected="true"] { background:var(--dsw-alias-interactive-bg-active,rgba(255,255,255,.12)); }
        .dsh-au-recent-item[data-selected="true"]::before { content:''; position:absolute; left:1px; top:7px; bottom:7px; width:2px; border-radius:2px; background:var(--dsw-alias-state-business-primary,#4176e6); }
        .dsh-au-recent-top { display:flex; align-items:center; gap:5px; min-width:0; height:20px; }
        /* 左侧状态灯容器：优先承载 DSH 原生 StateDot（转圈/绿灯/黄灯/红灯），不可用时自动退回同色系兜底圆点 */
        .dsh-au-recent-status { width:14px; height:14px; flex:0 0 14px; display:inline-flex; align-items:center; justify-content:center; }
        .dsh-au-recent-dot-fallback { width:6px; height:6px; border-radius:50%; display:inline-block; flex:0 0 auto; }
        .dsh-au-recent-dot-fallback[data-state="done"] { background:var(--dsw-alias-state-success-primary,#10b981); }
        .dsh-au-recent-dot-fallback[data-state="warning"] { background:var(--dsw-alias-state-warn-primary,#f59e0b); }
        .dsh-au-recent-dot-fallback[data-state="error"] { background:var(--dsw-alias-state-error-primary,#ef4444); }
        .dsh-au-recent-dot-fallback[data-state="ongoing"] { width:12px; height:12px; border:1.5px solid color-mix(in srgb,var(--dsw-alias-label-tertiary,#94a3b8) 30%,transparent); border-top-color:var(--dsw-alias-label-tertiary,#94a3b8); background:transparent; box-sizing:border-box; animation:dsh-au-spin 1.5s linear infinite; }
        .dsh-au-recent-prio { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; height:15px; padding:0 4px; border-radius:4px; border:1px solid transparent; font-size:10px; font-weight:700; line-height:1; cursor:pointer; }
        .dsh-au-recent-prio[data-priority="P0"] { background:rgba(220,38,38,.12); border-color:rgba(220,38,38,.28); color:#dc2626; }
        .dsh-au-recent-prio[data-priority="P1"] { background:rgba(217,119,6,.13); border-color:rgba(217,119,6,.30); color:#b45309; }
        .dsh-au-recent-prio[data-priority="P2"] { background:rgba(37,99,235,.12); border-color:rgba(37,99,235,.28); color:#2563eb; }
        body[data-ds-dark-theme] .dsh-au-recent-prio[data-priority="P0"] { background:rgba(239,68,68,.20); border-color:rgba(239,68,68,.38); color:#fca5a5; }
        body[data-ds-dark-theme] .dsh-au-recent-prio[data-priority="P1"] { background:rgba(245,158,11,.20); border-color:rgba(245,158,11,.38); color:#fcd34d; }
        body[data-ds-dark-theme] .dsh-au-recent-prio[data-priority="P2"] { background:rgba(59,130,246,.22); border-color:rgba(59,130,246,.42); color:#93c5fd; }
        .dsh-au-recent-pin-mark { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; color:var(--dsw-alias-state-business-primary,#4176e6); opacity:.85; }
        .dsh-au-recent-title { flex:1 1 0%; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; font-weight:500; line-height:18px; color:inherit; }
        .dsh-au-recent-item[data-selected="true"] .dsh-au-recent-title { font-weight:600; }
        /* 双击对话名触发的行内重命名输入框（对齐 DSH 浅/深双主题，不撑开条目高度） */
        .dsh-au-recent-rename-input { flex:1 1 0%; min-width:0; width:100%; height:20px; padding:0 5px; margin:0; box-sizing:border-box; border:1px solid var(--dsw-alias-state-business-primary,#4176e6); border-radius:4px; background:var(--dsw-alias-bg-layer-1,#ffffff); color:var(--dsw-alias-label-primary,#0f1115); font:inherit; font-size:12.5px; font-weight:500; line-height:18px; outline:none; box-shadow:0 0 0 2px var(--dsw-alias-state-business-tertiary,rgba(65,118,230,.18)); }
        body[data-ds-dark-theme] .dsh-au-recent-rename-input { background:var(--dsw-alias-bg-layer-2,#22252d); color:var(--dsw-alias-label-primary,#f9fafb); border-color:var(--dsw-alias-state-business-primary,#60a5fa); box-shadow:0 0 0 2px rgba(96,165,250,.22); }
        .dsh-au-recent-rename-input:disabled { opacity:.6; }
        .dsh-au-recent-item[data-editing="true"] { cursor:default; }
        .dsh-au-recent-time { flex:0 0 auto; margin-left:4px; font-size:10.5px; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-tertiary,#8c929a); white-space:nowrap; }
        body[data-ds-dark-theme] .dsh-au-recent-time { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-recent-actions { display:none; align-items:center; gap:2px; flex:0 0 auto; margin-left:auto; padding-left:4px; }
        .dsh-au-recent-item:hover .dsh-au-recent-actions,
        .dsh-au-recent-item:focus-within .dsh-au-recent-actions,
        .dsh-au-recent-item[data-prio-open="true"] .dsh-au-recent-actions { display:inline-flex; }
        .dsh-au-recent-action-btn { width:20px; height:20px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--dsw-alias-label-secondary,#61666b); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; flex:0 0 20px; transition:background-color .12s ease, color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-recent-action-btn { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-recent-action-btn:hover { background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.14)); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-action-btn:hover { background:var(--dsw-alias-interactive-bg-active,rgba(255,255,255,.16)); color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-action-btn[data-active="true"] { color:var(--dsw-alias-state-business-primary,#4176e6); background:var(--dsw-alias-state-business-tertiary,rgba(65,118,230,.12)); }
        .dsh-au-recent-action-btn:disabled { opacity:.45; cursor:wait; pointer-events:none; }
        .dsh-au-recent-action-btn.is-review:hover,
        .dsh-au-recent-action-btn.is-review[data-active="true"] { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 15%,transparent); color:#b45309; }
        body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-review:hover,
        body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-review[data-active="true"] { background:rgba(245,158,11,.20); color:#fbbf24; }
        .dsh-au-recent-action-btn.is-note:hover,
        .dsh-au-recent-action-btn.is-note[data-active="true"] { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 14%,transparent); color:#b45309; }
        body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-note:hover,
        body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-note[data-active="true"] { background:rgba(245,158,11,.18); color:#fcd34d; }
        .dsh-au-recent-action-btn.is-remove:hover { background:rgba(16,185,129,.15); color:#059669; }
        body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-remove:hover { color:#6ee7b7; }
        .dsh-au-recent-sub { display:flex; align-items:center; gap:4px; min-width:0; height:20px; margin-top:2px; font-size:11px; line-height:16px; color:var(--dsw-alias-label-secondary,#61666b); }
        body[data-ds-dark-theme] .dsh-au-recent-sub { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-recent-workspace { min-width:0; flex:0 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-recent-sep { flex:0 0 auto; opacity:.48; }
        .dsh-au-recent-device { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:10.5px; color:var(--dsw-alias-label-tertiary,#8c929a); }
        body[data-ds-dark-theme] .dsh-au-recent-device { color:var(--dsw-alias-label-tertiary,#7c879b); }
        .dsh-au-recent-device[data-remote="true"] { display:inline-flex; align-items:center; gap:3px; max-width:116px; height:16px; padding:0 5px; border-radius:999px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary,#4176e6) 24%,transparent); background:var(--dsw-alias-state-business-tertiary,rgba(65,118,230,.10)); color:var(--dsw-alias-state-business-primary,#2563eb); font-size:10px; font-weight:500; }
        body[data-ds-dark-theme] .dsh-au-recent-device[data-remote="true"] { border-color:rgba(96,165,250,.32); background:rgba(59,130,246,.16); color:#93c5fd; }
        .dsh-au-recent-device[data-remote="true"] span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-recent-device[data-remote="true"] svg { flex:0 0 auto; }
        .dsh-au-recent-prio-popover { display:flex; align-items:center; gap:4px; margin-top:5px; padding-top:4px; border-top:1px dashed var(--dsw-alias-border-l2,rgba(15,23,42,.12)); }
        body[data-ds-dark-theme] .dsh-au-recent-prio-popover { border-top-color:var(--dsw-alias-border-l2,rgba(148,163,184,.18)); }
        .dsh-au-recent-prio-opt { flex:1 1 0; height:20px; padding:0 4px; border:1px solid var(--dsw-alias-border-l2,rgba(15,23,42,.12)); border-radius:4px; background:var(--dsw-alias-bg-layer-1,#ffffff); color:var(--dsw-alias-label-secondary,#61666b); font:inherit; font-size:10.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; }
        body[data-ds-dark-theme] .dsh-au-recent-prio-opt { border-color:var(--dsw-alias-border-l2,rgba(148,163,184,.22)); background:var(--dsw-alias-bg-layer-2,#2c2c2e); color:var(--dsw-alias-label-secondary,#cfd3d6); }
        .dsh-au-recent-prio-opt:hover { border-color:var(--dsw-alias-state-business-primary,#4176e6); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-prio-opt:hover { color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-prio-opt[data-active="true"][data-priority="P0"] { background:#dc2626; border-color:#dc2626; color:#ffffff; }
        .dsh-au-recent-prio-opt[data-active="true"][data-priority="P1"] { background:#d97706; border-color:#d97706; color:#ffffff; }
        .dsh-au-recent-prio-opt[data-active="true"][data-priority="P2"] { background:#2563eb; border-color:#2563eb; color:#ffffff; }
        .dsh-au-recent-prio-opt[data-active="true"][data-priority=""] { background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.14)); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-prio-opt[data-active="true"][data-priority=""] { color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-divider { height:1px; margin:3px 6px; background:var(--dsw-alias-border-l2,rgba(15,23,42,.10)); }
        body[data-ds-dark-theme] .dsh-au-recent-divider { background:var(--dsw-alias-border-l2,rgba(148,163,184,.16)); }
        .dsh-au-recent-more-row { display:flex; align-items:center; gap:4px; width:100%; margin-top:2px; }
        .dsh-au-recent-more-btn { flex:1 1 auto; min-width:0; display:flex; align-items:center; justify-content:center; height:24px; padding:0 8px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-tertiary,#61666b); font:inherit; font-size:11.5px; white-space:nowrap; cursor:pointer; transition:background-color .12s ease, color .12s ease; }
        .dsh-au-recent-more-btn.is-collapse-inline { flex:0 0 auto; padding:0 8px; }
        body[data-ds-dark-theme] .dsh-au-recent-more-btn { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-recent-more-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-more-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08)); color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-empty, .dsh-au-recent-loading { padding:8px 10px; font-size:11.5px; color:var(--dsw-alias-label-tertiary,#8c929a); text-align:center; }
        /* 「最近」条目右键菜单补充样式（复用 .dsh-au-ext-row-menu 壳层，深浅双主题自适应） */
        .dsh-au-recent-ctx-menu { min-width:216px; }
        body[data-ds-dark-theme] .dsh-au-recent-ctx-menu .dsh-au-ext-row-menu-item { color:var(--dsw-alias-label-primary,#f3f4f6); }
        body[data-ds-dark-theme] .dsh-au-recent-ctx-menu .dsh-au-ext-row-menu-item.danger { color:var(--dsw-alias-state-error-primary,#f87171); }
        body[data-ds-dark-theme] .dsh-au-recent-ctx-menu .dsh-au-ext-row-menu-icon { color:var(--dsw-alias-menu-icon,var(--dsw-alias-label-secondary,#9ca3af)); }
        .dsh-au-recent-ctx-new-label { display:flex; align-items:center; justify-content:space-between; gap:8px; }
        .dsh-au-recent-ctx-dir { flex:0 1 auto; min-width:0; max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; color:var(--dsw-alias-label-tertiary,#8c929a); }
        body[data-ds-dark-theme] .dsh-au-recent-ctx-dir { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        .dsh-au-recent-ctx-prio-row { display:flex; align-items:center; gap:4px; padding:4px 8px 6px; }
        .dsh-au-recent-ctx-prio-label { flex:0 0 auto; margin-right:2px; font-size:11.5px; color:var(--dsw-alias-label-secondary,#61666b); }
        body[data-ds-dark-theme] .dsh-au-recent-ctx-prio-label { color:var(--dsw-alias-label-secondary,#94a3b8); }
        /* 「待验收」可折叠独立分区样式（参考置顶分区，复用宿主与 Au 语义变量） */
        .dsh-au-recent-review-group { display:flex; flex-direction:column; gap:2px; margin:3px 0; padding:3px 2px 4px; border-radius:8px; background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 6%,transparent); border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 18%,transparent); box-sizing:border-box; }
        body[data-ds-dark-theme] .dsh-au-recent-review-group { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 8%,transparent); border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 20%,transparent); }
        .dsh-au-recent-review-header { display:flex; align-items:center; gap:5px; width:100%; height:24px; padding:0 6px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-state-warn-primary,#b45309); font:inherit; font-size:11.5px; font-weight:600; line-height:16px; text-align:left; cursor:pointer; user-select:none; box-sizing:border-box; transition:background-color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-recent-review-header { color:#fbbf24; }
        .dsh-au-recent-review-header:hover { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 12%,transparent); }
        .dsh-au-recent-review-header:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:1px; }
        .dsh-au-recent-review-chevron { width:10px; height:10px; flex:0 0 10px; display:inline-flex; align-items:center; justify-content:center; opacity:.82; transition:transform .15s var(--ds-ease-in-out,ease); }
        .dsh-au-recent-review-header[aria-expanded="true"] .dsh-au-recent-review-chevron { transform:rotate(90deg); }
        .dsh-au-recent-review-icon { width:12px; height:12px; flex:0 0 12px; display:inline-flex; align-items:center; justify-content:center; }
        .dsh-au-recent-review-label { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-recent-review-count { flex:0 0 auto; font-size:10.5px; font-weight:600; font-variant-numeric:tabular-nums; opacity:.85; }
        .dsh-au-recent-review-list { display:flex; flex-direction:column; gap:2px; min-width:0; }
        /* 对话备注角标与紧凑行内编辑条 */
        .dsh-au-recent-note-badge { flex:0 0 auto; display:inline-flex; align-items:center; gap:2px; height:16px; padding:0 5px; margin-left:3px; border-radius:999px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 30%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 12%,transparent); color:#b45309; font:inherit; font-size:10px; font-weight:600; line-height:1; cursor:pointer; transition:background-color .12s ease, border-color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-recent-note-badge { border-color:rgba(251,191,36,.38); background:rgba(245,158,11,.18); color:#fcd34d; }
        .dsh-au-recent-note-badge:hover { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 20%,transparent); border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 46%,transparent); }
        .dsh-au-recent-note-badge:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:1px; }
        .dsh-au-recent-note-editor { display:flex; flex-direction:column; gap:5px; margin-top:5px; padding-top:5px; border-top:1px dashed var(--dsw-alias-border-l2,rgba(15,23,42,.12)); }
        body[data-ds-dark-theme] .dsh-au-recent-note-editor { border-top-color:var(--dsw-alias-border-l2,rgba(148,163,184,.18)); }
        .dsh-au-recent-note-input { width:100%; height:24px; padding:0 6px; box-sizing:border-box; border:1px solid var(--dsw-alias-state-business-primary,#4176e6); border-radius:5px; background:var(--dsw-alias-bg-layer-1,#ffffff); color:var(--dsw-alias-label-primary,#0f1115); font:inherit; font-size:11.5px; line-height:22px; outline:none; }
        body[data-ds-dark-theme] .dsh-au-recent-note-input { background:var(--dsw-alias-bg-layer-2,#22252d); color:var(--dsw-alias-label-primary,#f9fafb); border-color:var(--dsw-alias-state-business-primary,#60a5fa); }
        .dsh-au-recent-note-editor-actions { display:flex; align-items:center; justify-content:flex-end; gap:4px; }
        .dsh-au-recent-note-btn { height:20px; padding:0 8px; border:1px solid var(--dsw-alias-border-l2,rgba(15,23,42,.14)); border-radius:4px; background:var(--dsw-alias-bg-layer-1,#ffffff); color:var(--dsw-alias-label-secondary,#61666b); font:inherit; font-size:10.5px; font-weight:500; cursor:pointer; }
        body[data-ds-dark-theme] .dsh-au-recent-note-btn { border-color:var(--dsw-alias-border-l2,rgba(148,163,184,.22)); background:var(--dsw-alias-bg-layer-2,#2c2c2e); color:var(--dsw-alias-label-secondary,#cfd3d6); }
        .dsh-au-recent-note-btn:hover { border-color:var(--dsw-alias-state-business-primary,#4176e6); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-note-btn:hover { color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-note-btn.is-primary,
        body[data-ds-dark-theme] .dsh-au-recent-note-btn.is-primary { background:var(--dsw-alias-state-business-primary,#2563eb); border-color:var(--dsw-alias-state-business-primary,#2563eb); color:#ffffff; font-weight:600; }
        .dsh-au-recent-note-btn.is-primary:hover,
        body[data-ds-dark-theme] .dsh-au-recent-note-btn.is-primary:hover { filter:brightness(1.08); color:#ffffff; }
        /* 底部原生会话行一键「固定到最近」按钮：默认悬停/聚焦显示，已固定时常显微高亮 */
        .dsh-au-recent-pin-btn { display:none; align-items:center; justify-content:center; width:20px; height:20px; flex:0 0 20px; margin:0 2px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--dsw-alias-label-tertiary,#8c929a); cursor:pointer; transition:background-color .12s ease, color .12s ease; }
        body[data-ds-dark-theme] .dsh-au-recent-pin-btn { color:var(--dsw-alias-label-tertiary,#94a3b8); }
        [data-row-key^="session:"]:hover .dsh-au-recent-pin-btn,
        [data-row-key^="session:"]:focus-within .dsh-au-recent-pin-btn,
        .dsh-au-recent-pin-btn[data-pinned="true"] { display:inline-flex; }
        .dsh-au-recent-pin-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.10)); color:var(--dsw-alias-label-primary,#0f1115); }
        body[data-ds-dark-theme] .dsh-au-recent-pin-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.14)); color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-recent-pin-btn[data-pinned="true"] { color:var(--dsw-alias-state-business-primary,#4176e6); background:var(--dsw-alias-state-business-tertiary,rgba(65,118,230,.12)); }
        body[data-ds-dark-theme] .dsh-au-recent-pin-btn[data-pinned="true"] { color:#93c5fd; background:rgba(59,130,246,.20); }
        @media (hover: none) {
          .dsh-au-recent-item[data-selected="true"] .dsh-au-recent-actions { display:inline-flex; }
          .dsh-au-recent-pin-btn { display:inline-flex; opacity:.65; }
          .dsh-au-recent-pin-btn[data-pinned="true"] { opacity:1; }
        }
        @media (prefers-reduced-motion:reduce) {
          .dsh-au-recent-section, .dsh-au-recent-chevron, .dsh-au-recent-review-chevron, .dsh-au-recent-item, .dsh-au-recent-action-btn, .dsh-au-recent-pin-btn, .dsh-au-recent-dot-fallback { animation:none !important; transition:none !important; }
        }

        /* ===== Au 设计系统双维主题（2 套风格 × 明暗模式）局部扩展槽与全量换皮层（优先于宿主 body[data-ds-dark-theme]） ===== */
        html[data-au-theme],
        html[data-au-theme] body,
        html[data-au-theme] body[data-ds-dark-theme] {
          --dsh-au-bg:var(--au-bg);
          --dsh-au-panel:var(--au-panel);
          --dsh-au-sidebar:var(--au-sidebar);
          --dsh-au-surface2:var(--au-surface2);
          --dsh-au-surface3:var(--au-surface3);
          --dsh-au-input-bg:var(--au-surface-input);
          --dsh-au-pill-bg:var(--au-surface-pill);
          --dsh-au-text:var(--au-ink);
          --dsh-au-text-sub:var(--au-sub);
          --dsh-au-muted:var(--au-faint);
          --dsh-au-border:var(--au-line);
          --dsh-au-border-strong:var(--au-line-strong);
          --dsh-au-divider:var(--au-border-divider);
          --dsh-au-accent:var(--au-accent);
          --dsh-au-accent-hover:var(--au-accent-hover);
          --dsh-au-accent-soft:var(--au-accent-soft);
          --dsh-au-on-accent:var(--au-on-accent);
          --dsh-au-ok:var(--au-ok);
          --dsh-au-ok-soft:var(--au-ok-soft);
          --dsh-au-warn:var(--au-warn);
          --dsh-au-warn-soft:var(--au-warn-soft);
          --dsh-au-danger:var(--au-danger);
          --dsh-au-danger-soft:var(--au-danger-soft);
          --dsh-au-info:var(--au-info);
          --dsh-au-info-soft:var(--au-info-soft);
          --dsh-au-biz:var(--au-biz);
          --dsh-au-biz-soft:var(--au-biz-soft);
          --dsh-au-scrim:var(--au-surface-scrim);
          --dsh-au-shadow:var(--au-shadow-card);
          --dsh-au-shadow-pop:var(--au-shadow-pop);
          --dsh-au-dot-off:var(--au-faint);
          --dsh-au-sp-font-sans:var(--au-font-sans);
          --dsh-au-sp-font-mono:var(--au-font-mono);
          --dsh-au-sp-sb-thumb:color-mix(in srgb,var(--au-faint) 42%,transparent);
          --dsh-au-sp-sb-thumb-hover:color-mix(in srgb,var(--au-sub) 60%,transparent);
          --dsh-au-sp-bg-1:var(--au-panel);
          --dsh-au-sp-bg-2:var(--au-surface2);
          --dsh-au-sp-bg-3:var(--au-surface3);
          --dsh-au-sp-bg-input:var(--au-surface-input);
          --dsh-au-sp-bg-hover:var(--au-surface-pill);
          --dsh-au-sp-border-1:var(--au-line);
          --dsh-au-sp-border-2:var(--au-line-strong);
          --dsh-au-sp-text-1:var(--au-ink);
          --dsh-au-sp-text-2:var(--au-sub);
          --dsh-au-sp-text-3:var(--au-faint);
          --dsh-au-sp-accent:var(--au-accent);
          --dsh-au-sp-accent-strong:var(--au-accent);
          --dsh-au-sp-accent-soft:var(--au-accent-soft);
          --dsh-au-sp-accent-border:color-mix(in srgb,var(--au-accent) 48%,transparent);
          --dsh-au-sp-accent-text:var(--au-accent);
          --dsh-au-sp-clean-bg:var(--au-ok-soft);
          --dsh-au-sp-clean-bd:color-mix(in srgb,var(--au-ok) 38%,transparent);
          --dsh-au-sp-clean-fg:var(--au-ok);
          --dsh-au-sp-dirty-bg:var(--au-warn-soft);
          --dsh-au-sp-dirty-bd:color-mix(in srgb,var(--au-warn) 40%,transparent);
          --dsh-au-sp-dirty-fg:var(--au-warn);
          --dsh-au-sp-unpushed-bg:var(--au-biz-soft);
          --dsh-au-sp-unpushed-bd:color-mix(in srgb,var(--au-biz) 40%,transparent);
          --dsh-au-sp-unpushed-fg:var(--au-biz);
          --dsh-au-sp-err-bg:var(--au-danger-soft);
          --dsh-au-sp-err-bd:color-mix(in srgb,var(--au-danger) 40%,transparent);
          --dsh-au-sp-err-fg:var(--au-danger);
          --dsh-au-sp-r-modal:var(--au-ui-radius-modal);
          --dsh-au-sp-r-card:var(--au-ui-radius-card);
          --dsh-au-sp-r-ctrl:var(--au-ui-radius-field);
          --dsh-au-sp-r-kbd:var(--au-ui-radius-kbd);
          --dsh-au-sp-r-pill:var(--au-ui-radius-chip);
          --dsh-au-sp-shadow-modal:var(--au-shadow-sheet), var(--au-ui-card-inset);
          --dsh-au-sp-mask-bg:var(--au-surface-scrim);
          --dsh-au-sp-kbd-bg:var(--au-surface-pill);
          --dsh-au-sp-kbd-bd:var(--au-line-strong);
          --dsh-au-sp-kbd-shadow:0 1.5px 0 var(--au-line-strong);
        }
        html[data-au-theme="journal-light"],
        html[data-au-theme="journal-light"] body,
        html[data-au-theme="journal-light"] body[data-ds-dark-theme] {
          --dsh-au-log-bg:#F6F0E6;
          --dsh-au-log-fg:#3E352D;
          --dsh-au-log-border:#DFD4C3;
          --dsh-au-log-cmd:#4B683B;
          --dsh-au-dot-off:#A69A8D;
        }
        html[data-au-theme="journal-dark"],
        html[data-au-theme="journal-dark"] body,
        html[data-au-theme="journal-dark"] body[data-ds-dark-theme] {
          --dsh-au-log-bg:#14110F;
          --dsh-au-log-fg:#EAE0D5;
          --dsh-au-log-border:#352E28;
          --dsh-au-log-cmd:#B8D9A3;
          --dsh-au-dot-off:#7D7165;
        }
        html[data-au-theme="dsh-light"],
        html[data-au-theme="dsh-light"] body,
        html[data-au-theme="dsh-light"] body[data-ds-dark-theme] {
          --dsh-au-log-bg:#F5F6F7;
          --dsh-au-log-fg:#0F1115;
          --dsh-au-log-border:#E6E9EE;
          --dsh-au-log-cmd:#2E5CC4;
          --dsh-au-dot-off:#81858C;
        }
        html[data-au-theme="dsh-dark"],
        html[data-au-theme="dsh-dark"] body,
        html[data-au-theme="dsh-dark"] body[data-ds-dark-theme] {
          --dsh-au-log-bg:#111113;
          --dsh-au-log-fg:#E5E7EB;
          --dsh-au-log-border:#2F3033;
          --dsh-au-log-cmd:#7AAAFF;
          --dsh-au-dot-off:#81858C;
        }
        html[data-au-theme-scheme="light"] body .dsh-au-modal-shell,
        html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-modal-shell,
        html[data-au-theme-scheme="light"] body .dsh-au-git-modal,
        html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-git-modal,
        html[data-au-theme-scheme="light"] body .dsh-au-handoff-modal,
        html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-handoff-modal { color-scheme:light; }
        html[data-au-theme-scheme="dark"] body .dsh-au-modal-shell,
        html[data-au-theme-scheme="dark"] body .dsh-au-git-modal,
        html[data-au-theme-scheme="dark"] body .dsh-au-handoff-modal { color-scheme:dark; }

        /* 顶栏、设备标签、状态胶囊、IP 徽章与按钮（深度消费 --au-ui-* 双风格造型与微动效契约） */
        html[data-au-theme] .dsh-au-topbar { background:color-mix(in srgb,var(--au-sidebar) 88%,transparent); color:var(--au-ink); border-bottom:1px solid var(--au-line); backdrop-filter:var(--au-ui-topbar-blur); -webkit-backdrop-filter:var(--au-ui-topbar-blur); font-family:var(--au-font-sans); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-tab { background:var(--au-panel); color:var(--au-sub); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); box-shadow:var(--au-ui-card-inset); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-tab:hover { background:var(--au-surface2); color:var(--au-ink); border-color:var(--au-accent); }
        html[data-au-theme] .dsh-au-tab:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-tab:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-tab.active { background:var(--au-accent-soft); color:var(--au-ink); border-color:var(--au-accent); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-badge { background:var(--au-surface-pill); color:var(--au-sub); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-tab.active .dsh-au-badge { background:color-mix(in srgb,var(--au-accent) 16%,var(--au-panel)); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-action-divider { background:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-status-capsule { background:var(--au-panel); color:var(--au-sub); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); box-shadow:var(--au-shadow-pill), var(--au-ui-card-inset); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-status-capsule:hover { border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-status-capsule:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-status-capsule:focus-visible,
        html[data-au-theme] .dsh-au-icon-btn:focus-visible,
        html[data-au-theme] .dsh-au-btn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-ip-badge.is-v6 { background:var(--au-ok-soft); color:var(--au-ok); border-color:color-mix(in srgb,var(--au-ok) 48%,transparent); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-ip-badge.is-v4 { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb,var(--au-warn) 48%,transparent); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-dot.idle { background:var(--au-ok); box-shadow:0 0 6px color-mix(in srgb,var(--au-ok) 55%,transparent); }
        html[data-au-theme] .dsh-au-dot.busy { background:var(--au-warn); box-shadow:0 0 7px color-mix(in srgb,var(--au-warn) 60%,transparent); }
        html[data-au-theme] .dsh-au-dot.done { background:var(--au-info); box-shadow:0 0 7px color-mix(in srgb,var(--au-info) 60%,transparent); }
        html[data-au-theme] .dsh-au-dot.waiting { background:var(--au-biz); box-shadow:0 0 7px color-mix(in srgb,var(--au-biz) 60%,transparent); }
        html[data-au-theme] .dsh-au-dot.error { background:var(--au-danger); box-shadow:0 0 7px color-mix(in srgb,var(--au-danger) 60%,transparent); }
        html[data-au-theme] .dsh-au-dot.preloading { background:var(--au-info); box-shadow:0 0 7px color-mix(in srgb,var(--au-info) 65%,transparent); }
        html[data-au-theme] .dsh-au-dot.needs_auth,
        html[data-au-theme] .dsh-au-dot.unknown,
        html[data-au-theme] .dsh-au-dot.offline { background:var(--au-faint); }
        html[data-au-theme] .dsh-au-icon-btn { background:var(--au-panel); color:var(--au-sub); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); box-shadow:var(--au-shadow-pill), var(--au-ui-card-inset); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-icon-btn:hover { background:var(--au-surface2); color:var(--au-ink); border-color:var(--au-accent); }
        html[data-au-theme] .dsh-au-icon-btn:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-icon-btn.primary { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); box-shadow:var(--au-shadow-pill), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-icon-btn.primary:hover { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-icon-btn.dsh-au-theme-btn.is-open { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-topbar.compact-mobile.mobile-tools-open .dsh-au-actions { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); scrollbar-color:var(--dsh-au-sp-sb-thumb) transparent; }
        html[data-au-theme] .dsh-au-topbar.compact-mobile .dsh-au-mobile-menu[aria-expanded="true"] { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-btn { background:var(--au-panel); color:var(--au-ink); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); box-shadow:var(--au-shadow-pill), var(--au-ui-card-inset); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-btn:hover:not(.primary):not(.is-primary):not(.dsh-au-btn-primary) { background:var(--au-surface2); border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-btn:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-btn.primary { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-btn.primary:hover:not(:disabled) { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-btn.on { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 45%,transparent); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-btn.off { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 45%,transparent); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-btn-primary { background:var(--au-accent) !important; border-color:var(--au-accent) !important; color:var(--au-on-accent) !important; }
        html[data-au-theme] .dsh-au-btn-primary:hover { background:var(--au-accent-hover) !important; border-color:var(--au-accent-hover) !important; color:var(--au-on-accent) !important; }

        /* 顶栏主题切换轻浮层与设置页双维风格卡片（含 body[data-ds-dark-theme] 防穿透） */
        .dsh-au-theme-popover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-popover { position:fixed; z-index:10030; min-width:252px; max-width:min(296px,calc(100vw - 16px)); padding:8px; border-radius:var(--au-ui-radius-card,var(--au-radius-md,12px)); background:var(--au-panel,#ffffff); color:var(--au-ink,#111827); border:var(--au-ui-card-border,1px solid var(--au-line-strong,rgba(15,23,42,.16))); box-shadow:var(--au-shadow-sheet,0 12px 32px rgba(0,0,0,.22)), var(--au-ui-card-inset,inset 0 0 0 transparent); display:flex; flex-direction:column; gap:6px; font-family:var(--au-font-sans,system-ui,sans-serif); box-sizing:border-box; }
        .dsh-au-theme-popover-head,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-popover-head { padding:2px 4px 6px; font-size:11px; font-weight:600; letter-spacing:var(--au-ui-title-tracking,0.01em); color:var(--au-faint,#64748b); border-bottom:1px var(--au-ui-divider-style,solid) var(--au-ui-divider-color,var(--au-line,rgba(148,163,184,.2))); display:flex; align-items:center; justify-content:space-between; gap:8px; }
        .dsh-au-theme-pop-section { display:flex; flex-direction:column; gap:5px; }
        .dsh-au-theme-pop-label { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 4px; font-size:11px; font-weight:600; color:var(--au-sub,#475569); }
        .dsh-au-theme-pop-meta { font-size:10.5px; font-weight:400; color:var(--au-faint,#64748b); }
        .dsh-au-theme-pop-divider { height:0; border-top:1px var(--au-ui-divider-style,solid) var(--au-ui-divider-color,var(--au-line,rgba(148,163,184,.2))); margin:1px 0; }
        .dsh-au-theme-family-list { display:flex; flex-direction:column; gap:3px; }
        .dsh-au-theme-seg,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-seg { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:3px; padding:3px; border-radius:var(--au-ui-radius-nav,var(--au-radius-sm,8px)); background:var(--au-surface2,rgba(148,163,184,.12)); border:1px solid var(--au-line,rgba(148,163,184,.2)); box-sizing:border-box; }
        .dsh-au-theme-seg-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-seg-btn { appearance:none; border:1px solid transparent; background:transparent; color:var(--au-sub,#475569); border-radius:calc(var(--au-ui-radius-nav,8px) - 3px); padding:5px 8px; font:600 11.5px/1.25 var(--au-font-sans,system-ui,sans-serif); text-align:center; white-space:nowrap; cursor:pointer; transition:var(--au-ui-transition-press), var(--au-ui-transition-state); box-sizing:border-box; }
        .dsh-au-theme-seg-btn:hover:not(.is-active),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-seg-btn:hover:not(.is-active) { color:var(--au-ink,#111827); background:color-mix(in srgb,var(--au-panel,#ffffff) 55%,transparent); }
        .dsh-au-theme-seg-btn:active { transform:scale(var(--au-ui-press-scale,0.97)); }
        .dsh-au-theme-seg-btn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-theme-seg-btn.is-active,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-seg-btn.is-active { background:var(--au-panel,#ffffff); color:var(--au-accent,#2563eb); border-color:color-mix(in srgb,var(--au-accent,#2563eb) 36%,var(--au-line,rgba(148,163,184,.24))); box-shadow:var(--au-shadow-chip,0 1px 2px rgba(0,0,0,.08)), var(--au-ui-card-inset,inset 0 0 0 transparent); }
        .dsh-au-theme-option,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-option { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; padding:7px 9px; border:1px solid transparent; border-radius:var(--au-ui-radius-nav,var(--au-radius-sm,8px)); background:transparent; color:var(--au-ink,#111827); cursor:pointer; text-align:left; font:inherit; font-size:12.5px; transition:var(--au-ui-transition-press), var(--au-ui-transition-state); box-sizing:border-box; }
        .dsh-au-theme-option:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-option:hover { background:var(--au-surface2,rgba(148,163,184,.12)); }
        .dsh-au-theme-option:active { transform:scale(var(--au-ui-press-scale,0.97)); }
        .dsh-au-theme-option:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-theme-option.is-active,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-option.is-active { background:var(--au-accent-soft,rgba(37,99,235,.12)); border-color:color-mix(in srgb,var(--au-accent,#2563eb) 48%,transparent); color:var(--au-accent,#2563eb); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); font-weight:600; }
        .dsh-au-theme-opt-main { display:flex; flex-direction:column; gap:1px; min-width:0; }
        .dsh-au-theme-opt-title { font-size:12.5px; line-height:1.3; }
        .dsh-au-theme-opt-sub { font-size:10.5px; color:var(--au-faint,#64748b); font-weight:400; line-height:1.3; }
        .dsh-au-theme-option.is-active .dsh-au-theme-opt-sub { color:var(--au-sub,#475569); }
        .dsh-au-theme-swatches { display:inline-flex; align-items:center; gap:3px; flex-shrink:0; }
        .dsh-au-theme-swatch { width:11px; height:11px; border-radius:50%; border:1px solid color-mix(in srgb,var(--au-ink,#000) 18%,transparent); box-sizing:border-box; }
        .dsh-au-theme-mode-bar,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-mode-bar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; padding:10px 12px; border-radius:var(--au-ui-radius-group,var(--au-radius-sm,8px)); border:var(--au-ui-card-border,1px solid var(--au-line-strong,rgba(148,163,184,.25))); background:var(--au-surface2,rgba(148,163,184,.08)); color:var(--au-ink,#111827); box-shadow:var(--au-ui-card-inset); }
        .dsh-au-theme-mode-info { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1 1 220px; }
        .dsh-au-theme-mode-info strong { font-size:13px; color:var(--au-ink,#111827); }
        .dsh-au-theme-mode-info span { font-size:11.5px; line-height:1.45; color:var(--au-sub,#64748b); }
        .dsh-au-theme-mode-bar .dsh-au-theme-seg { min-width:216px; flex-shrink:0; }
        .dsh-au-theme-settings-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin-top:8px; }
        @media (max-width:640px) { .dsh-au-theme-settings-grid { grid-template-columns:1fr; } }
        .dsh-au-theme-card,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-card { display:flex; flex-direction:column; gap:8px; padding:11px 12px; border-radius:var(--au-ui-radius-card,var(--au-radius-md,12px)); border:var(--au-ui-card-border,1.5px solid var(--au-line-strong,rgba(148,163,184,.28))); background:var(--au-panel,#ffffff); color:var(--au-ink,#111827); box-shadow:var(--au-ui-card-shadow); cursor:pointer; text-align:left; font:inherit; transition:var(--au-ui-transition-press), var(--au-ui-transition-state); box-sizing:border-box; }
        .dsh-au-theme-card:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-card:hover { border-color:var(--au-accent,#2563eb); transform:translateY(var(--au-ui-card-hover-y,-1px)); box-shadow:var(--au-shadow-pop), var(--au-ui-card-inset); }
        .dsh-au-theme-card:active { transform:scale(var(--au-ui-press-scale,0.97)); }
        .dsh-au-theme-card:focus-visible { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring), var(--au-ui-card-shadow); }
        .dsh-au-theme-card.is-active,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-theme-card.is-active { border-color:var(--au-accent,#2563eb); background:color-mix(in srgb,var(--au-accent-soft,rgba(37,99,235,.12)) 55%,var(--au-panel,#ffffff)); box-shadow:0 0 0 2px color-mix(in srgb,var(--au-accent,#2563eb) 22%,transparent), var(--au-ui-card-inset); }
        .dsh-au-theme-card-preview { display:flex; align-items:center; justify-content:space-between; gap:6px; height:44px; padding:7px 9px; border-radius:var(--au-ui-radius-field,8px); border:1px solid rgba(128,128,128,.22); box-sizing:border-box; }
        .dsh-au-theme-card-preview[data-preview-family="journal"] { background-image:radial-gradient(circle, rgba(143,176,122,.28) 1px, transparent 1.2px); background-size:10px 10px; border-radius:12px; }
        .dsh-au-theme-card-preview[data-preview-family="dsh"] { background-image:none; border-radius:8px; }
        .dsh-au-theme-card-preview-bars { display:flex; align-items:center; gap:5px; }
        .dsh-au-theme-card-preview-pill { width:30px; height:11px; border-radius:var(--au-ui-radius-chip,999px); }
        .dsh-au-theme-card-preview-dot { width:10px; height:10px; border-radius:50%; }
        .dsh-au-theme-card-head { display:flex; align-items:center; justify-content:space-between; gap:6px; }
        .dsh-au-theme-card-name { font-size:13.5px; font-weight:600; color:var(--au-ink,#111827); }
        .dsh-au-theme-card-badge { font-size:10.5px; font-weight:600; padding:1px 7px; border-radius:var(--au-ui-radius-chip,999px); background:var(--au-surface-pill,rgba(148,163,184,.16)); color:var(--au-sub,#475569); }
        .dsh-au-theme-card.is-active .dsh-au-theme-card-badge { background:var(--au-accent,#2563eb); color:var(--au-on-accent,#ffffff); }
        .dsh-au-theme-card-desc { font-size:11.5px; line-height:1.45; color:var(--au-faint,#64748b); }
        .dsh-au-theme-card-foot { display:flex; align-items:center; justify-content:space-between; gap:6px; margin-top:auto; padding-top:6px; border-top:1px var(--au-ui-divider-style,solid) var(--au-ui-divider-color,var(--au-line,rgba(148,163,184,.2))); }
        .dsh-au-theme-card-trait { font-size:10.5px; font-weight:600; padding:1px 7px; border-radius:var(--au-ui-radius-chip,999px); background:var(--au-surface2,rgba(148,163,184,.12)); color:var(--au-sub,#475569); border:1px solid var(--au-line,rgba(148,163,184,.18)); }
        .dsh-au-theme-card.is-active .dsh-au-theme-card-trait { background:var(--au-accent-soft,rgba(37,99,235,.12)); color:var(--au-accent,#2563eb); border-color:color-mix(in srgb,var(--au-accent,#2563eb) 32%,transparent); }
        .dsh-au-theme-card-scheme-tag { font-size:10.5px; color:var(--au-faint,#64748b); }
        .dsh-au-theme-auto-bar { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:9px 12px; border-radius:var(--au-ui-radius-group,var(--au-radius-sm,8px)); border:var(--au-ui-card-border,1px solid var(--au-line-strong,rgba(148,163,184,.25))); background:var(--au-surface2,rgba(148,163,184,.08)); color:var(--au-ink,#111827); box-shadow:var(--au-ui-card-inset); }
        .dsh-au-theme-auto-bar.is-active { border-color:color-mix(in srgb,var(--au-accent,#2563eb) 48%,transparent); background:var(--au-accent-soft,rgba(37,99,235,.1)); }
        .dsh-au-theme-auto-info { display:flex; flex-direction:column; gap:2px; min-width:0; }
        .dsh-au-theme-auto-info strong { font-size:13px; color:var(--au-ink,#111827); }
        .dsh-au-theme-auto-info span { font-size:11.5px; color:var(--au-sub,#64748b); }

        /* 舞台、遮罩、远程管理弹窗、表单输入框（消费 --au-ui-* 底纹材质、圆角阶梯与光环） */
        html[data-au-theme] .dsh-au-stage,
        html[data-au-theme] .dsh-au-iframe { background:var(--au-bg); }
        html[data-au-theme-scheme="light"] .dsh-au-iframe { color-scheme:light; }
        html[data-au-theme-scheme="dark"] .dsh-au-iframe { color-scheme:dark; }
        html[data-au-theme] .dsh-au-loading { background:color-mix(in srgb,var(--au-bg) 82%,transparent); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-stage-transition-mask { background:var(--au-surface-scrim); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-stage-transition-pill { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); box-shadow:var(--au-shadow-pop), var(--au-ui-card-inset); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-ext-native-loading { background:var(--au-bg); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-ext-native-loading-text { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-ext-native-loading-title { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-spinner { border-color:var(--au-line-strong); border-top-color:var(--au-accent); }
        html[data-au-theme] .dsh-au-mask,
        html[data-au-theme] .dsh-au-modal-mask { background:var(--au-surface-scrim); }
        html[data-au-theme] .dsh-au-card { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-modal); color:var(--au-ink); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-input { background:var(--au-surface-input); border-color:var(--au-border-input); color:var(--au-ink); border-radius:var(--au-ui-radius-field); transition:var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-input:focus { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-input::placeholder { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-remote-manager { box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); background-color:var(--au-bg); background-image:var(--au-ui-surface-texture); background-size:var(--au-ui-surface-texture-size); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-modal); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-remote-manager-head { background:var(--au-sidebar); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-remote-manager-title strong { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-remote-manager-title span { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-remote-list { background-color:var(--au-bg); background-image:var(--au-ui-surface-texture); background-size:var(--au-ui-surface-texture-size); }
        html[data-au-theme] .dsh-au-remote-device { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-remote-device:hover { border-color:var(--au-accent); box-shadow:var(--au-shadow-pop), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-lan-control { background:var(--au-surface2); }
        html[data-au-theme] .dsh-au-remote-device-head { background:var(--au-surface2); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-remote-row { color:var(--au-ink); border-radius:var(--au-ui-radius-nav); transition:var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-remote-row:hover { background:var(--au-surface2); border-color:var(--au-line); }
        html[data-au-theme] button.dsh-au-remote-row-edit:hover .dsh-au-remote-row-name { color:var(--au-accent); }
        html[data-au-theme] button.dsh-au-remote-row-edit:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-remote-row-name { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-remote-row-name svg,
        html[data-au-theme] .dsh-au-remote-row-url,
        html[data-au-theme] .dsh-au-remote-row-state,
        html[data-au-theme] .dsh-au-remote-empty { color:var(--au-sub); }

        /* 统一工作台弹窗：顶栏、左导航、画布底纹、悬浮卡片网格、虚线/实线分隔、右侧检查器与日志终端 */
        html[data-au-theme] .dsh-au-wb-modal { background-color:var(--au-bg); background-image:var(--au-ui-surface-texture); background-size:var(--au-ui-surface-texture-size); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-modal); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); color:var(--au-ink); font-family:var(--au-font-sans); }
        html[data-au-theme] .dsh-au-wb-head { background:color-mix(in srgb,var(--au-sidebar) 92%,transparent); backdrop-filter:var(--au-ui-topbar-blur); -webkit-backdrop-filter:var(--au-ui-topbar-blur); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-wb-search { background:var(--au-surface-input); border-color:var(--au-border-input); color:var(--au-ink); border-radius:var(--au-ui-radius-field); transition:var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-wb-search::placeholder { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-wb-search:focus { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-wb-nav { background:var(--au-sidebar); border-right:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-wb-navbtn { color:var(--au-sub); border-radius:var(--au-ui-radius-nav); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-wb-navbtn:hover { background:var(--au-surface2); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-wb-navbtn:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-wb-navbtn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-wb-navbtn.active { background:var(--au-accent-soft); border-color:color-mix(in srgb,var(--au-accent) 55%,transparent); color:var(--au-accent); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-nav-count { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-wb-navbtn:hover .dsh-au-nav-count { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-wb-navbtn.active .dsh-au-nav-count { color:var(--au-accent); }
        .dsh-au-nav-section { display:flex; align-items:center; justify-content:space-between; gap:6px; margin:6px 4px 2px; padding-top:8px; border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); font-size:10.5px; font-weight:600; letter-spacing:.04em; color:var(--au-faint); user-select:none; }
        .dsh-au-nav-section-count { font-size:10px; font-weight:500; font-variant-numeric:tabular-nums; opacity:.75; }
        .dsh-au-nav-divider { height:1px; margin:4px 4px 6px; background:var(--au-ui-divider-color); opacity:.7; }
        .dsh-au-nav-tail { display:inline-flex; align-items:center; gap:5px; flex:0 0 auto; }
        .dsh-au-nav-custom-tag { display:inline-flex; align-items:center; padding:1px 5px; border-radius:var(--au-ui-radius-chip); border:1px solid var(--au-line); background:var(--au-surface-pill); color:var(--au-faint); font-size:10px; font-weight:500; line-height:1.35; white-space:nowrap; }
        .dsh-au-wb-navbtn .dsh-au-nav-custom-tag { padding:0 4px; font-size:9.5px; }
        .dsh-au-wb-navbtn:hover .dsh-au-nav-custom-tag { color:var(--au-sub); border-color:var(--au-line-strong); }
        .dsh-au-wb-navbtn.active .dsh-au-nav-custom-tag { background:var(--au-accent-soft); border-color:color-mix(in srgb,var(--au-accent) 42%,transparent); color:var(--au-accent); }
        html[data-au-theme-family="dsh"] .dsh-au-wb-navbtn.active .dsh-au-nav-custom-tag { color:var(--au-ink); border-color:var(--au-line-strong); }
        html[data-au-theme] .dsh-au-wb-center { background-color:var(--au-bg); background-image:var(--au-ui-surface-texture); background-size:var(--au-ui-surface-texture-size); }
        html[data-au-theme] .dsh-au-wb-card { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); color:var(--au-ink); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-wb-card:hover { background:var(--au-panel); border-color:var(--au-accent); transform:translateY(var(--au-ui-card-hover-y)); box-shadow:var(--au-shadow-pop), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-wb-card:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-wb-card:focus-visible { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring), var(--au-ui-card-shadow); }
        html[data-au-theme] .dsh-au-wb-card.selected { border-color:var(--au-accent); background:color-mix(in srgb,var(--au-accent-soft) 72%,var(--au-panel)); box-shadow:var(--au-shadow-card), var(--au-ui-card-inset), 0 0 0 1px color-mix(in srgb,var(--au-accent) 36%,transparent); }
        html[data-au-theme] .dsh-au-card-id,
        html[data-au-theme] .dsh-au-card-ver { color:var(--au-faint); font-family:var(--au-font-mono); }
        html[data-au-theme] .dsh-au-card-title { color:var(--au-ink); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-card-desc { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-card-foot { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-card-btn { background:var(--au-surface-pill); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-btn); color:var(--au-sub); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-card-btn:hover { background:var(--au-surface2); border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-card-btn:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-card-btn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-card-btn[data-tone="on"] { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 45%,transparent); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-card-btn[data-tone="off"],
        html[data-au-theme] .dsh-au-card-btn[data-tone="danger"] { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 45%,transparent); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-wb-inspector { background:var(--au-sidebar); border-left:1px var(--au-ui-divider-style) var(--au-ui-divider-color); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-wb-term { background:var(--dsh-au-log-bg); border-color:var(--dsh-au-log-border); color:var(--dsh-au-log-fg); font-family:var(--au-font-mono); border-radius:var(--au-ui-radius-field); }
        html[data-au-theme] .dsh-au-wb-pill { background:var(--au-surface-pill); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-btn); color:var(--au-sub); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-wb-pill:hover:not(:disabled) { background:var(--au-surface2); border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-wb-pill:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-wb-pill:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-wb-pill.on { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 50%,transparent); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-wb-pill.sel { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-wb-foot { background:var(--au-sidebar); border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); color:var(--au-faint); }
        html[data-au-theme] .dsh-au-insp-name { color:var(--au-ink); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-insp-id,
        html[data-au-theme] .dsh-au-act-hint { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-insp-desc,
        html[data-au-theme] .dsh-au-insp-file-label,
        html[data-au-theme] .dsh-au-wb-inspector .dsh-au-quota-shell { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-insp-files { border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-insp-file { color:var(--au-ink); font-family:var(--au-font-mono); }
        html[data-au-theme] .dsh-au-chip { background:var(--au-surface-pill); color:var(--au-sub); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-chip[data-tone="emerald"] { background:var(--au-ok-soft); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-chip[data-tone="amber"] { background:var(--au-warn-soft); color:var(--au-warn); }
        html[data-au-theme] .dsh-au-chip[data-tone="blue"] { background:var(--au-info-soft); color:var(--au-info); }
        html[data-au-theme] .dsh-au-chip[data-tone="violet"] { background:var(--au-biz-soft); color:var(--au-biz); }
        html[data-au-theme] .dsh-au-chip[data-tone="muted"] { background:var(--au-surface-pill); color:var(--au-faint); }
        html[data-au-theme] .dsh-au-kv { border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-kv:hover { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-link { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-link:hover { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-link[data-tone="danger"] { color:var(--au-danger); }
        html[data-au-theme] .dsh-au-note { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-note[data-tone="busy"] { color:var(--au-info); }
        html[data-au-theme] .dsh-au-note[data-tone="ok"] { color:var(--au-ok); }
        html[data-au-theme] .dsh-au-note[data-tone="err"] { color:var(--au-warn); }
        html[data-au-theme] .dsh-au-svc-spinner { border-color:var(--au-info); border-top-color:transparent; }
        html[data-au-theme] .dsh-au-quota-shell { background:var(--au-surface2); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-group); box-shadow:var(--au-ui-card-inset); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-quota-card { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-quota-card:hover { transform:translateY(var(--au-ui-card-hover-y)); border-color:var(--au-accent); box-shadow:var(--au-shadow-pop), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-quota-head { color:var(--au-ink); border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-quota-row { border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-quota-row > span:first-child { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-result-tile { border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-tile-label,
        html[data-au-theme] .dsh-au-tile-badge { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-tile-value { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-tile-value[data-tone="emerald"] { color:var(--au-ok); }
        html[data-au-theme] .dsh-au-tile-value[data-tone="blue"] { color:var(--au-info); }
        html[data-au-theme] .dsh-au-tile-value[data-tone="amber"] { color:var(--au-warn); }
        html[data-au-theme] .dsh-au-tile-value[data-tone="rose"] { color:var(--au-danger); }
        html[data-au-theme] .dsh-au-tone-badge { border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-tone-badge[data-tone="emerald"] { background:var(--au-ok-soft); color:var(--au-ok); border-color:color-mix(in srgb,var(--au-ok) 40%,transparent); }
        html[data-au-theme] .dsh-au-tone-badge[data-tone="blue"] { background:var(--au-info-soft); color:var(--au-info); border-color:color-mix(in srgb,var(--au-info) 40%,transparent); }
        html[data-au-theme] .dsh-au-tone-badge[data-tone="amber"] { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb,var(--au-warn) 40%,transparent); }
        html[data-au-theme] .dsh-au-tone-badge[data-tone="rose"] { background:var(--au-danger-soft); color:var(--au-danger); border-color:color-mix(in srgb,var(--au-danger) 40%,transparent); }
        html[data-au-theme] .dsh-au-tone-badge[data-tone="violet"] { background:var(--au-biz-soft); color:var(--au-biz); border-color:color-mix(in srgb,var(--au-biz) 40%,transparent); }
        html[data-au-theme] .dsh-au-log-sec,
        html[data-au-theme] .dsh-au-log-done { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 40%,transparent); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-log-err { background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 42%,transparent); color:var(--au-warn); }
        @media (max-width:1024px) { html[data-au-theme] .dsh-au-wb-inspector { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); } }
        @media (max-width:720px) {
          html[data-au-theme] .dsh-au-wb-nav { border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); }
          html[data-au-theme] .dsh-au-wb-inspector { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        }

        /* 设置页（4 分段页签 + 紧凑分组卡片）、40x22 标准开关、自动续跑、快捷键、凹槽分段云同步与模型快捷浮层 */
        html[data-au-theme] .dsh-au-settings-page { background-color:transparent; background-image:none; color:var(--au-ink); font-family:var(--au-font-sans); border:none; border-radius:0; padding:2px 0 28px; box-sizing:border-box; }
        /* 仅跨明暗反色（如深宿主强开浅主题、或浅宿主强开深主题）时兜底纯色底板，避免文字与宿主底色撞色 */
        html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-settings-page,
        html[data-au-theme-scheme="dark"] body:not([data-ds-dark-theme]) .dsh-au-settings-page { background-color:var(--au-bg); background-image:none; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); padding:18px 22px 28px; }
        html[data-au-theme] .dsh-au-settings-tabs { background:var(--au-surface2); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-group); box-shadow:var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-settings-tab { color:var(--au-sub); border-radius:calc(var(--au-ui-radius-group) - 4px); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-settings-tab:hover { color:var(--au-ink); background:color-mix(in srgb, var(--au-panel) 55%, transparent); }
        html[data-au-theme] .dsh-au-settings-tab:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-settings-tab:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-settings-tab.is-active { background:var(--au-panel); color:var(--au-ink); border-color:var(--au-line); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-settings-tab-hint { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-settings-tab.is-active .dsh-au-settings-tab-hint { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-settings-card-label { color:var(--au-faint); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-settings-card { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); }
        html[data-au-theme] .dsh-au-settings-card > .dsh-au-settings-group + .dsh-au-settings-group,
        html[data-au-theme] .dsh-au-settings-group > .dsh-au-settings-item + .dsh-au-settings-item { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-settings-category-hint,
        html[data-au-theme] .dsh-au-settings-hint { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-settings-desc,
        html[data-au-theme] .dsh-au-settings-subtitle { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-settings-title { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-settings-badge { background:var(--au-surface-pill); border-color:var(--au-line); color:var(--au-sub); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-settings-item .dsh-au-settings-hint { background:var(--au-surface2); color:var(--au-sub); border-radius:var(--au-ui-radius-field); }
        html[data-au-theme] .dsh-au-settings-item-actions .dsh-au-btn:not(.primary):not(.dsh-au-btn-primary) { background:var(--au-panel); color:var(--au-ink); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); }
        html[data-au-theme] .dsh-au-settings-item-actions .dsh-au-btn:hover:not(.primary):not(.dsh-au-btn-primary) { background:var(--au-surface2); border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-switch { width:var(--au-switch-width,40px); height:var(--au-switch-height,22px); border-radius:999px; background:var(--au-control-switch-off); transition:background-color var(--au-motion-duration-state) var(--au-motion-easing-state), box-shadow var(--au-motion-duration-state) var(--au-motion-easing-state); }
        html[data-au-theme] .dsh-au-switch[aria-checked="true"] { background:var(--au-accent); }
        html[data-au-theme] .dsh-au-switch:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-switch-knob { width:18px; height:18px; border-radius:999px; background:var(--au-bar-ink); box-shadow:0 1px 3px var(--au-effect-shadow-color); transition:transform var(--au-motion-duration-state) var(--au-motion-easing-state); }
        html[data-au-theme] .dsh-au-switch[aria-checked="true"] .dsh-au-switch-knob { transform:translateX(18px); }
        html[data-au-theme] .dsh-au-auto-continue-config,
        html[data-au-theme] .dsh-au-auto-continue-summary-bar { background:var(--au-surface2); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-group); box-shadow:var(--au-ui-card-inset); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-ac-rule-card,
        html[data-au-theme] .dsh-au-ac-truncate-card { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); color:var(--au-ink); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-ac-rule-card:hover { transform:translateY(var(--au-ui-card-hover-y)); border-color:var(--au-accent); box-shadow:var(--au-shadow-pop), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-auto-continue-label,
        html[data-au-theme] .dsh-au-auto-continue-checkbox-label,
        html[data-au-theme] .dsh-au-ac-rule-params-row { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-auto-continue-unit,
        html[data-au-theme] .dsh-au-auto-continue-summary-text,
        html[data-au-theme] .dsh-au-ac-rule-field-label { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-auto-continue-number-input,
        html[data-au-theme] .dsh-au-auto-continue-text-input,
        html[data-au-theme] .dsh-au-ac-rule-name-input,
        html[data-au-theme] .dsh-au-ac-select { background:var(--au-surface-input); border-color:var(--au-border-input); color:var(--au-ink); border-radius:var(--au-ui-radius-field); transition:var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-auto-continue-number-input:focus,
        html[data-au-theme] .dsh-au-auto-continue-text-input:focus,
        html[data-au-theme] .dsh-au-ac-rule-name-input:focus,
        html[data-au-theme] .dsh-au-ac-select:focus { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-auto-continue-btn { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); border-radius:var(--au-ui-radius-btn); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-auto-continue-btn:hover:not(.secondary):not(.danger):not(:disabled) { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); opacity:1; }
        html[data-au-theme] .dsh-au-auto-continue-btn:active:not(:disabled),
        html[data-au-theme] .dsh-au-auto-continue-trigger-btn:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-auto-continue-btn:focus-visible,
        html[data-au-theme] .dsh-au-auto-continue-trigger-btn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-auto-continue-btn.secondary,
        html[data-au-theme] .dsh-au-auto-continue-trigger-btn { background:var(--au-panel); color:var(--au-ink); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); }
        html[data-au-theme] .dsh-au-auto-continue-btn.secondary:hover,
        html[data-au-theme] .dsh-au-auto-continue-trigger-btn:hover { background:var(--au-surface2); border-color:var(--au-accent); }
        html[data-au-theme] .dsh-au-auto-continue-btn.danger { color:var(--au-danger); border-color:color-mix(in srgb,var(--au-danger) 42%,transparent); }
        html[data-au-theme] .dsh-au-auto-continue-saved-badge { color:var(--au-ok); }
        html[data-au-theme] .dsh-au-ac-badge-code { background:var(--au-danger-soft); color:var(--au-danger); border-color:color-mix(in srgb,var(--au-danger) 35%,transparent); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-ac-badge-code.code-4xx { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb,var(--au-warn) 35%,transparent); }
        html[data-au-theme] .dsh-au-ac-badge-action { background:var(--au-info-soft); color:var(--au-info); border-color:color-mix(in srgb,var(--au-info) 35%,transparent); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-shortcut-list { border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-group); box-shadow:var(--au-ui-card-inset); background:var(--au-panel); }
        html[data-au-theme] .dsh-au-shortcut-row + .dsh-au-shortcut-row { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-shortcut-label { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-kbd { background:var(--au-surface-pill); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-kbd); box-shadow:0 1.5px 0 var(--au-line-strong); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-kbd.recording { border-color:var(--au-accent); color:var(--au-accent); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-kbd.empty { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-shortcut-error { color:var(--au-danger); }

        html[data-au-theme] .dsh-au-cloud-sync-modal,
        html[data-au-theme] .dsh-au-cs-modal { background-color:var(--au-bg); background-image:var(--au-ui-surface-texture); background-size:var(--au-ui-surface-texture-size); border:var(--au-ui-card-border); color:var(--au-ink); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); border-radius:var(--au-ui-radius-modal); }
        html[data-au-theme] .dsh-au-cloud-sync-modal-header,
        html[data-au-theme] .dsh-au-cs-header { background:var(--au-sidebar); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-cloud-sync-modal-header h3,
        html[data-au-theme] .dsh-au-cs-title,
        html[data-au-theme] .dsh-au-cloud-sync-item-title,
        html[data-au-theme] .dsh-au-cloud-sync-row-title,
        html[data-au-theme] .dsh-au-cs-diff-row-name,
        html[data-au-theme] .dsh-au-cs-group-title,
        html[data-au-theme] .dsh-au-cs-model-row-left { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-cloud-sync-modal-header p,
        html[data-au-theme] .dsh-au-cs-sub,
        html[data-au-theme] .dsh-au-cloud-sync-toolbar-note,
        html[data-au-theme] .dsh-au-cloud-sync-item-diff,
        html[data-au-theme] .dsh-au-cs-group-desc,
        html[data-au-theme] .dsh-au-cs-status-ok-meta { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-cloud-sync-modal-close { color:var(--au-sub); border-radius:var(--au-ui-radius-btn); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-cloud-sync-modal-close:hover { background:var(--au-surface2); color:var(--au-ink); border-color:var(--au-line-strong); }
        html[data-au-theme] .dsh-au-cloud-sync-modal-close:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-cloud-sync-toolbar,
        html[data-au-theme] .dsh-au-cloud-sync-modal-footer,
        html[data-au-theme] .dsh-au-cs-footer,
        html[data-au-theme] .dsh-au-startup-sync-footer { background:var(--au-sidebar); border-color:var(--au-ui-divider-color); border-style:var(--au-ui-divider-style); border-left-style:none; border-right-style:none; color:var(--au-sub); }
        html[data-au-theme] .dsh-au-cloud-sync-tabs,
        html[data-au-theme] .dsh-au-cloud-sync-seg { padding:3px; border-radius:var(--au-ui-radius-nav); background:var(--au-surface2); border:1px solid var(--au-line); }
        html[data-au-theme] .dsh-au-cloud-sync-tab,
        html[data-au-theme] .dsh-au-cloud-sync-seg-btn { color:var(--au-sub); border:1px solid transparent; border-radius:calc(var(--au-ui-radius-nav) - 3px); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-cloud-sync-tab:hover,
        html[data-au-theme] .dsh-au-cloud-sync-seg-btn:hover { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-cloud-sync-tab:active,
        html[data-au-theme] .dsh-au-cloud-sync-seg-btn:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-cloud-sync-tab:focus-visible,
        html[data-au-theme] .dsh-au-cloud-sync-seg-btn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-cloud-sync-tab.is-active,
        html[data-au-theme] .dsh-au-cloud-sync-seg-btn.is-active { background:var(--au-panel); color:var(--au-ink); border-color:var(--au-line); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); font-weight:600; }
        html[data-au-theme] .dsh-au-cloud-sync-item,
        html[data-au-theme] .dsh-au-cloud-sync-rowlist,
        html[data-au-theme] .dsh-au-cs-group-card,
        html[data-au-theme] .dsh-au-cs-diff-item { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); }
        html[data-au-theme] .dsh-au-cloud-sync-compare-box,
        html[data-au-theme] .dsh-au-cloud-sync-row-panel,
        html[data-au-theme] .dsh-au-cs-diff-compare,
        html[data-au-theme] .dsh-au-cs-group-detail { background:var(--au-surface2); border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-cloud-sync-profile-select { background:var(--au-surface-input); border-color:var(--au-border-input); color:var(--au-ink); border-radius:var(--au-ui-radius-field); }
        html[data-au-theme] .dsh-au-cloud-sync-profile-select:focus { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-cloud-sync-diff-banner,
        html[data-au-theme] .dsh-au-cloud-sync-compare-diff-note,
        html[data-au-theme] .dsh-au-startup-sync-alert.is-warn,
        html[data-au-theme] .dsh-au-cs-diff-panel { background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 38%,transparent); border-radius:var(--au-ui-radius-group); color:var(--au-warn); }
        html[data-au-theme] .dsh-au-startup-sync-alert.is-info { background:var(--au-info-soft); border-color:color-mix(in srgb,var(--au-info) 38%,transparent); border-radius:var(--au-ui-radius-group); color:var(--au-info); }
        html[data-au-theme] .dsh-au-cs-status-ok { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 38%,transparent); border-radius:var(--au-ui-radius-group); }
        html[data-au-theme] .dsh-au-cs-status-ok-left { color:var(--au-ok); }
        html[data-au-theme] .dsh-au-cs-mini-btn:not(.primary),
        html[data-au-theme] .dsh-au-cs-btn-close-footer,
        html[data-au-theme] .dsh-au-startup-sync-footer .dsh-au-btn:not(.primary):not(.dsh-au-btn-primary) { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-btn); color:var(--au-ink); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-cs-mini-btn:hover:not(.primary),
        html[data-au-theme] .dsh-au-cs-btn-close-footer:hover,
        html[data-au-theme] .dsh-au-startup-sync-footer .dsh-au-btn:hover:not(.primary):not(.dsh-au-btn-primary) { background:var(--au-surface2); border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-cs-mini-btn:active:not(:disabled),
        html[data-au-theme] .dsh-au-cs-btn-close-footer:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-cs-mini-btn:focus-visible,
        html[data-au-theme] .dsh-au-cs-btn-close-footer:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-cs-mini-btn.primary { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-cs-mini-btn.primary:hover:not(:disabled),
        html[data-au-theme] .dsh-au-cloud-sync-mini-btn:hover:not(:disabled) { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); filter:none; }
        html[data-au-theme] .dsh-au-cs-chip,
        html[data-au-theme] .dsh-au-cs-model-row,
        html[data-au-theme] .dsh-au-cs-provider-tag,
        html[data-au-theme] .dsh-au-cs-compare-col { background:var(--au-panel); border-color:var(--au-line); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-cs-chip,
        html[data-au-theme] .dsh-au-cs-provider-tag { border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-cs-chip.selected,
        html[data-au-theme] .dsh-au-cs-model-row.selected { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-cs-chip.selected .dsh-au-cs-chip-check,
        html[data-au-theme] .dsh-au-cs-switch.on { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-cs-switch { width:var(--au-switch-width,40px); height:var(--au-switch-height,22px); border-radius:999px; background:var(--au-control-switch-off); transition:background-color var(--au-motion-duration-state) var(--au-motion-easing-state); }
        html[data-au-theme] .dsh-au-cs-switch::after { top:2px; left:2px; width:18px; height:18px; border-radius:999px; background:var(--au-bar-ink); box-shadow:0 1px 3px var(--au-effect-shadow-color); transition:transform var(--au-motion-duration-state) var(--au-motion-easing-state); }
        html[data-au-theme] .dsh-au-cs-switch.on::after { transform:translateX(18px); }
        html[data-au-theme] .dsh-au-cs-switch.partial::after { transform:translateX(9px); }
        html[data-au-theme] .dsh-au-cs-always-shared-note { background:var(--au-surface2); border-style:var(--au-ui-divider-style); border-color:var(--au-ui-divider-color); border-radius:var(--au-ui-radius-field); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-model-shortcut-hero,
        html[data-au-theme] .dsh-au-model-shortcut-trigger-card,
        html[data-au-theme] .dsh-au-model-shortcut-slots { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-row + .dsh-au-model-shortcut-row { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-model-shortcut-row:hover { background:var(--au-surface2); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-empty="true"] { background:var(--au-surface-soft); opacity:0.86; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-empty="true"]:hover { background:var(--au-surface2); opacity:1; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-drop-target="true"] { border-top-color:var(--au-accent); box-shadow:inset 0 2px 0 var(--au-accent); background:var(--au-accent-soft); }
        html[data-au-theme] .dsh-au-model-shortcut-row.is-dragging { background:var(--au-accent-soft); box-shadow:var(--au-shadow-chip), inset 0 0 0 1px var(--au-accent); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="openai"] { border-left-color:var(--au-ok); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="anthropic"] { border-left-color:var(--au-warn); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="google"] { border-left-color:var(--au-info); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="deepseek"] { border-left-color:var(--au-biz); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="qwen"] { border-left-color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="openai"] .dsh-au-model-shortcut-number { border-color:color-mix(in srgb,var(--au-ok) 42%,transparent); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="anthropic"] .dsh-au-model-shortcut-number { border-color:color-mix(in srgb,var(--au-warn) 42%,transparent); color:var(--au-warn); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="google"] .dsh-au-model-shortcut-number { border-color:color-mix(in srgb,var(--au-info) 42%,transparent); color:var(--au-info); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="deepseek"] .dsh-au-model-shortcut-number { border-color:color-mix(in srgb,var(--au-biz) 42%,transparent); color:var(--au-biz); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="qwen"] .dsh-au-model-shortcut-number { border-color:color-mix(in srgb,var(--au-danger) 42%,transparent); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="openai"] .dsh-au-model-shortcut-id,
        html[data-au-theme] .dsh-au-model-shortcut-vendor-tag[data-vendor="openai"] { background:var(--au-ok-soft); color:var(--au-ok); border-color:color-mix(in srgb,var(--au-ok) 32%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="openai"] .dsh-au-vendor-dot { background:var(--au-ok); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="anthropic"] .dsh-au-model-shortcut-id,
        html[data-au-theme] .dsh-au-model-shortcut-vendor-tag[data-vendor="anthropic"] { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb,var(--au-warn) 32%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="anthropic"] .dsh-au-vendor-dot { background:var(--au-warn); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="google"] .dsh-au-model-shortcut-id,
        html[data-au-theme] .dsh-au-model-shortcut-vendor-tag[data-vendor="google"] { background:var(--au-info-soft); color:var(--au-info); border-color:color-mix(in srgb,var(--au-info) 32%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="google"] .dsh-au-vendor-dot { background:var(--au-info); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="deepseek"] .dsh-au-model-shortcut-id,
        html[data-au-theme] .dsh-au-model-shortcut-vendor-tag[data-vendor="deepseek"] { background:var(--au-biz-soft); color:var(--au-biz); border-color:color-mix(in srgb,var(--au-biz) 32%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="deepseek"] .dsh-au-vendor-dot { background:var(--au-biz); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="qwen"] .dsh-au-model-shortcut-id,
        html[data-au-theme] .dsh-au-model-shortcut-vendor-tag[data-vendor="qwen"] { background:var(--au-danger-soft); color:var(--au-danger); border-color:color-mix(in srgb,var(--au-danger) 32%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="qwen"] .dsh-au-vendor-dot { background:var(--au-danger); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="custom"] .dsh-au-model-shortcut-id,
        html[data-au-theme] .dsh-au-model-shortcut-vendor-tag[data-vendor="custom"] { background:var(--au-surface-pill); color:var(--au-sub); border-color:var(--au-line); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-vendor="custom"] .dsh-au-vendor-dot { background:var(--au-sub); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-drag-handle { color:var(--au-sub); border-radius:var(--au-ui-radius-field); }
        html[data-au-theme] .dsh-au-model-shortcut-drag-handle:hover { background:var(--au-surface2); border-color:var(--au-line-strong); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-row-clear:hover:not(:disabled) { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 42%,transparent); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-status[data-tone="warn"] { background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 36%,transparent); color:var(--au-warn); border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] .dsh-au-model-shortcut-warn-dot { background:var(--au-warn); }
        html[data-au-theme] .dsh-au-model-shortcut-status[data-tone="error"] { color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-status.is-loading { color:var(--au-info); }
        html[data-au-theme] .dsh-au-model-shortcut-pulse-dot { background:var(--au-info); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-number,
        html[data-au-theme] .dsh-au-model-shortcut-trigger-kbd { background:var(--au-surface-pill); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-kbd); color:var(--au-ink); box-shadow:0 1.5px 0 var(--au-line-strong); }
        html[data-au-theme] .dsh-au-model-shortcut-select,
        html[data-au-theme] .dsh-au-model-shortcut-effort-select,
        html[data-au-theme] .dsh-au-model-shortcut-effort-default,
        html[data-au-theme] .dsh-au-model-shortcut-row-clear { background:var(--au-surface-input); border-color:var(--au-border-input); border-radius:var(--au-ui-radius-field); color:var(--au-ink); transition:var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-model-shortcut-select:focus,
        html[data-au-theme] .dsh-au-model-shortcut-effort-select:focus { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-model-shortcut-select option,
        html[data-au-theme] .dsh-au-model-shortcut-select optgroup,
        html[data-au-theme] .dsh-au-model-shortcut-effort-select option { background:var(--au-panel); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-overlay { background:var(--au-surface-scrim); }
        html[data-au-theme] .dsh-au-model-shortcut-dialog { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-modal); color:var(--au-ink); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-model-shortcut-head { border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-model-shortcut-dialog h3,
        html[data-au-theme] .dsh-au-model-shortcut-option-main strong { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-desc,
        html[data-au-theme] .dsh-au-model-shortcut-option-meta,
        html[data-au-theme] .dsh-au-model-shortcut-foot-tip { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-model-shortcut-keyhints { background:var(--au-surface2); border-color:var(--au-line); border-radius:var(--au-ui-radius-field); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-model-shortcut-keyhint kbd { background:var(--au-panel); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-kbd); color:var(--au-ink); box-shadow:0 1.5px 0 var(--au-line-strong); }
        html[data-au-theme] .dsh-au-model-shortcut-option { background:var(--au-surface2); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); color:var(--au-ink); box-shadow:var(--au-ui-card-inset); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-model-shortcut-option:hover:not(:disabled) { background:var(--au-accent-soft); border-color:var(--au-accent); transform:translateY(var(--au-ui-card-hover-y)); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-model-shortcut-option:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-model-shortcut-option[data-current="true"] { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 50%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-option-current { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 45%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-model-shortcut-current-dot { background:var(--au-ok); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-option[data-unavailable="true"] { background:var(--au-surface-soft); opacity:0.72; }
        html[data-au-theme] .dsh-au-model-shortcut-option[data-unavailable="true"] .dsh-au-model-shortcut-option-state { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 36%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-slots { background:transparent; border:none; box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row { background:var(--au-surface2); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-inset); color:var(--au-ink); transition:var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row + .dsh-au-model-shortcut-row { border-top:var(--au-ui-card-border); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row:hover { border-color:var(--au-line-strong); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-current="true"] { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 50%,transparent); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-unavailable="true"] { background:var(--au-surface-soft); opacity:0.78; }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-unavailable="true"] .dsh-au-model-shortcut-option-state { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 36%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-empty="true"] { background:var(--au-surface-soft); border-style:dashed; border-color:var(--au-border-dashed); opacity:0.84; }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-empty="true"]:hover { opacity:1; border-color:var(--au-accent); }
        html[data-au-theme] .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row > .dsh-au-model-shortcut-number { border-color:var(--au-line-strong); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-card-select { background:var(--au-surface-input); border-color:var(--au-line); border-radius:var(--au-ui-radius-field); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-card-select:hover { border-color:var(--au-line-strong); background:var(--au-panel); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-empty="true"] .dsh-au-model-shortcut-card-select { background:transparent; border-color:transparent; color:var(--au-sub); font-weight:500; }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-empty="true"] .dsh-au-model-shortcut-card-select:hover { background:var(--au-surface-input); border-color:var(--au-line); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-card-effort { background:var(--au-surface-pill); border-color:var(--au-line); border-radius:var(--au-ui-radius-kbd); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-model-shortcut-card-effort:hover { border-color:var(--au-line-strong); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-model-shortcut-card-aside .dsh-au-model-shortcut-row-clear.is-icon-only { background:transparent; border-color:transparent; color:var(--au-faint); box-shadow:none; }
        html[data-au-theme] .dsh-au-model-shortcut-card-aside .dsh-au-model-shortcut-row-clear.is-icon-only:hover:not(:disabled) { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 42%,transparent); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-model-shortcut-foot { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-model-shortcut-settings-btn,
        html[data-au-theme] .dsh-au-model-shortcut-close-btn { background:var(--au-surface2); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-btn); color:var(--au-ink); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-model-shortcut-settings-btn:hover,
        html[data-au-theme] .dsh-au-model-shortcut-close-btn:hover { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-model-shortcut-settings-btn:active,
        html[data-au-theme] .dsh-au-model-shortcut-close-btn:active { transform:scale(var(--au-ui-press-scale)); }

        /* 全局 Toast（双写 body[data-ds-dark-theme] 防止宿主暗色穿透浅色独立主题） */
        html[data-au-theme] body .dsh-au-global-toast,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast { background:var(--au-panel); color:var(--au-ink); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); }
        html[data-au-theme] body .dsh-au-global-toast.is-ok,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-ok { border-left:3.5px solid var(--au-ok); }
        html[data-au-theme] body .dsh-au-global-toast.is-info,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-info { border-left:3.5px solid var(--au-info); }
        html[data-au-theme] body .dsh-au-global-toast.is-warn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-warn { border-left:3.5px solid var(--au-warn); }
        html[data-au-theme] body .dsh-au-global-toast.is-error,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-error { border-left:3.5px solid var(--au-danger); }
        html[data-au-theme] .dsh-au-global-toast.is-ok .dsh-au-global-toast-icon { background:var(--au-ok-soft); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-global-toast.is-info .dsh-au-global-toast-icon { background:var(--au-info-soft); color:var(--au-info); }
        html[data-au-theme] .dsh-au-global-toast.is-warn .dsh-au-global-toast-icon { background:var(--au-warn-soft); color:var(--au-warn); }
        html[data-au-theme] .dsh-au-global-toast.is-error .dsh-au-global-toast-icon { background:var(--au-danger-soft); color:var(--au-danger); }
        html[data-au-theme] body .dsh-au-global-toast-title,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-title { color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-global-toast-msg,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-msg { color:var(--au-sub); }
        html[data-au-theme] body .dsh-au-global-toast-action,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-action { background:var(--au-surface2); color:var(--au-ink); border:1px solid var(--au-line-strong); border-radius:var(--au-ui-radius-btn); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] body .dsh-au-global-toast-action:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-action:hover { background:var(--au-surface-pill); border-color:color-mix(in srgb,var(--au-ink) 28%,transparent); color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-global-toast.is-warn .dsh-au-global-toast-action,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-warn .dsh-au-global-toast-action { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb,var(--au-warn) 38%,transparent); }
        html[data-au-theme] body .dsh-au-global-toast.is-warn .dsh-au-global-toast-action:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-warn .dsh-au-global-toast-action:hover { background:color-mix(in srgb,var(--au-warn-soft) 72%,var(--au-panel)); border-color:color-mix(in srgb,var(--au-warn) 56%,transparent); }
        html[data-au-theme] body .dsh-au-global-toast.is-error .dsh-au-global-toast-action,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-error .dsh-au-global-toast-action { background:var(--au-danger-soft); color:var(--au-danger); border-color:color-mix(in srgb,var(--au-danger) 38%,transparent); }
        html[data-au-theme] body .dsh-au-global-toast.is-error .dsh-au-global-toast-action:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast.is-error .dsh-au-global-toast-action:hover { background:color-mix(in srgb,var(--au-danger-soft) 72%,var(--au-panel)); border-color:color-mix(in srgb,var(--au-danger) 56%,transparent); }
        html[data-au-theme] body .dsh-au-global-toast-action:active,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-action:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] body .dsh-au-global-toast-close,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-close { color:var(--au-sub); border-radius:var(--au-ui-radius-btn); }
        html[data-au-theme] body .dsh-au-global-toast-close:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-global-toast-close:hover { background:var(--au-surface2); color:var(--au-ink); }

        /* 远端工作区标签、侧边栏行与菜单（含 body[data-ds-dark-theme] 防穿透覆写） */
        html[data-au-theme] body .dsh-au-remote-ws-row,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-row { color:var(--au-ink); border-radius:var(--au-ui-radius-nav); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] body .dsh-au-remote-ws-row:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-row:hover { background:var(--au-surface2); }
        html[data-au-theme] body .dsh-au-remote-ws-row.active,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-row.active { color:var(--au-accent); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] body .dsh-au-remote-ws-leading,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-leading { color:var(--au-faint); }
        html[data-au-theme] body .dsh-au-remote-ws-leading.highlight,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-leading.highlight { color:var(--au-accent); }
        html[data-au-theme] body .dsh-au-remote-ws-badge,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-badge { background:var(--au-surface-pill); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-chip); color:var(--au-sub); }
        html[data-au-theme] body .dsh-au-remote-ws-row.active .dsh-au-remote-ws-badge,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-row.active .dsh-au-remote-ws-badge,
        html[data-au-theme] body [data-row-key^="workspace:"][aria-selected="true"] .dsh-au-remote-ws-badge,
        html[data-au-theme] body[data-ds-dark-theme] [data-row-key^="workspace:"][aria-selected="true"] .dsh-au-remote-ws-badge,
        html[data-au-theme] body [data-row-key^="workspace:"][class*="_selected"] .dsh-au-remote-ws-badge,
        html[data-au-theme] body[data-ds-dark-theme] [data-row-key^="workspace:"][class*="_selected"] .dsh-au-remote-ws-badge,
        html[data-au-theme] body [data-row-key^="workspace:"][class*="_active"] .dsh-au-remote-ws-badge,
        html[data-au-theme] body[data-ds-dark-theme] [data-row-key^="workspace:"][class*="_active"] .dsh-au-remote-ws-badge { background:var(--au-accent-soft); border-color:color-mix(in srgb,var(--au-accent) 45%,transparent); color:var(--au-accent); }
        html[data-au-theme] body .dsh-au-menu-ws-group-heading,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-menu-ws-group-heading,
        html[data-au-theme] body button.dsh-au-ws-device-group,
        html[data-au-theme] body[data-ds-dark-theme] button.dsh-au-ws-device-group { color:var(--au-accent); border-radius:var(--au-ui-radius-nav); }
        html[data-au-theme] body button.dsh-au-ws-device-group:hover,
        html[data-au-theme] body[data-ds-dark-theme] button.dsh-au-ws-device-group:hover { background:var(--au-surface2); color:var(--au-accent-hover); }
        html[data-au-theme] body .dsh-au-remote-session-row,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-session-row,
        html[data-au-theme] body .dsh-au-ext-action-row,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-action-row { color:var(--au-sub); border-radius:var(--au-ui-radius-nav); }
        html[data-au-theme] body .dsh-au-remote-session-row:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-session-row:hover,
        html[data-au-theme] body .dsh-au-ext-action-row:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-action-row:hover { background:var(--au-surface2); color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-remote-session-row.selected,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-session-row.selected { background:var(--au-accent-soft); color:var(--au-ink); box-shadow:var(--au-shadow-chip); }
        html[data-au-theme] body .dsh-au-ext-row-menu,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu { background:var(--au-panel); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); }
        html[data-au-theme] body .dsh-au-ext-row-menu-item,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu-item { color:var(--au-ink); border-radius:var(--au-ui-radius-nav); }
        html[data-au-theme] body .dsh-au-ext-row-menu-item:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu-item:hover:not(:disabled) { background:var(--au-surface2); }
        html[data-au-theme] body .dsh-au-ext-row-menu-item.danger,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu-item.danger { color:var(--au-danger); }
        html[data-au-theme] body .dsh-au-ext-row-menu-item.danger:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu-item.danger:hover:not(:disabled) { background:var(--au-danger-soft); }
        html[data-au-theme] body .dsh-au-ext-row-menu-icon,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu-icon { color:var(--au-sub); }
        html[data-au-theme] body .dsh-au-ext-row-menu-sep,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-row-menu-sep { height:0; background:transparent; border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] body .dsh-au-remote-ws-action-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-action-btn,
        html[data-au-theme] body .dsh-au-ws-device-group-action-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ws-device-group-action-btn { color:var(--au-sub); border-radius:var(--au-ui-radius-btn); }
        html[data-au-theme] body .dsh-au-remote-ws-action-btn:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-action-btn:hover,
        html[data-au-theme] body .dsh-au-ws-device-group-action-btn:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ws-device-group-action-btn:hover:not(:disabled) { background:var(--au-surface2); color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-remote-ws-restore,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-restore,
        html[data-au-theme] body .dsh-au-ext-empty-hint,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-empty-hint,
        html[data-au-theme] body .dsh-au-ext-more-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-more-btn { color:var(--au-faint); }
        html[data-au-theme] body .dsh-au-remote-ws-restore:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-remote-ws-restore:hover,
        html[data-au-theme] body .dsh-au-ext-more-btn:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ext-more-btn:hover { background:var(--au-surface2); color:var(--au-ink); }

        /* 待办面板（侧栏「最近」分组：透明融入宿主侧栏对齐常规 DSH 对话，仅保留分隔线、字体与交互语义色） */
        html[data-au-theme] body .dsh-au-recent-section,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-section { background-color:transparent; background-image:none; border-bottom-style:var(--au-ui-divider-style); border-bottom-color:var(--au-ui-divider-color); border-radius:0; color:var(--au-ink); font-family:var(--au-font-sans); }
        html[data-au-theme] body .dsh-au-recent-section[data-focus-flash="true"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-section[data-focus-flash="true"] { background:var(--au-accent-soft); border-radius:var(--au-ui-radius-group); box-shadow:0 0 0 1.5px var(--au-accent); }
        html[data-au-theme] body .dsh-au-recent-header,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-header { border-radius:var(--au-ui-radius-nav); }
        html[data-au-theme] body .dsh-au-recent-header:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-header:hover { background:var(--au-surface2); }
        html[data-au-theme] body .dsh-au-recent-toggle,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-toggle { color:var(--au-accent); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] body .dsh-au-recent-count,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-count,
        html[data-au-theme] body .dsh-au-recent-time,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-time,
        html[data-au-theme] body .dsh-au-recent-device,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-device,
        html[data-au-theme] body .dsh-au-recent-ctx-dir,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-ctx-dir { color:var(--au-faint); }
        html[data-au-theme] body .dsh-au-recent-refresh,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-refresh,
        html[data-au-theme] body .dsh-au-recent-action-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-action-btn,
        html[data-au-theme] body .dsh-au-recent-sub,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-sub,
        html[data-au-theme] body .dsh-au-recent-ctx-prio-label,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-ctx-prio-label,
        html[data-au-theme] body .dsh-au-recent-more-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-more-btn,
        html[data-au-theme] body .dsh-au-recent-pin-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-pin-btn { color:var(--au-sub); }
        html[data-au-theme] body .dsh-au-recent-refresh:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-refresh:hover,
        html[data-au-theme] body .dsh-au-recent-action-btn:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-action-btn:hover,
        html[data-au-theme] body .dsh-au-recent-more-btn:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-more-btn:hover,
        html[data-au-theme] body .dsh-au-recent-pin-btn:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-pin-btn:hover { background:var(--au-surface2); color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-recent-notice,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-notice { background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 38%,transparent); border-radius:var(--au-ui-radius-field); color:var(--au-warn); }
        html[data-au-theme] body .dsh-au-recent-review-group,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-review-group { border-radius:var(--au-ui-radius-group); background:color-mix(in srgb,var(--au-warn-soft) 50%,var(--au-panel)); border-color:color-mix(in srgb,var(--au-warn) 34%,transparent); }
        html[data-au-theme] body .dsh-au-recent-review-header,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-review-header { color:var(--au-warn); border-radius:var(--au-ui-radius-nav); }
        html[data-au-theme] body .dsh-au-recent-note-badge,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-badge { border-radius:var(--au-ui-radius-chip); background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 40%,transparent); color:var(--au-warn); }
        html[data-au-theme] body .dsh-au-recent-note-editor,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-editor { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] body .dsh-au-recent-note-input,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-input { background:var(--au-surface-input); border-color:var(--au-border-input); border-radius:var(--au-ui-radius-field); color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-recent-note-input:focus,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-input:focus { border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] body .dsh-au-recent-note-btn,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-btn { background:var(--au-panel); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-btn); color:var(--au-sub); }
        html[data-au-theme] body .dsh-au-recent-note-btn.is-primary,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-btn.is-primary { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); }
        html[data-au-theme] body .dsh-au-recent-note-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-note-btn.is-primary:hover:not(:disabled) { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); filter:none; }
        html[data-au-theme] body .dsh-au-recent-item,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-item { color:var(--au-ink); border-radius:var(--au-ui-radius-nav); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] body .dsh-au-recent-item:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-item:hover { background:var(--au-surface2); }
        html[data-au-theme] body .dsh-au-recent-item[data-selected="true"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-item[data-selected="true"] { background:var(--au-accent-soft); color:var(--au-ink); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] body .dsh-au-recent-item[data-selected="true"]::before,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-item[data-selected="true"]::before { background:var(--au-accent); }
        html[data-au-theme] body .dsh-au-recent-prio,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio { border-radius:var(--au-ui-radius-chip); }
        html[data-au-theme] body .dsh-au-recent-prio[data-priority="P0"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio[data-priority="P0"] { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 40%,transparent); color:var(--au-danger); }
        html[data-au-theme] body .dsh-au-recent-prio[data-priority="P1"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio[data-priority="P1"] { background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 40%,transparent); color:var(--au-warn); }
        html[data-au-theme] body .dsh-au-recent-prio[data-priority="P2"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio[data-priority="P2"] { background:var(--au-info-soft); border-color:color-mix(in srgb,var(--au-info) 40%,transparent); color:var(--au-info); }
        html[data-au-theme] body .dsh-au-recent-device[data-remote="true"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-device[data-remote="true"] { background:var(--au-info-soft); border-color:color-mix(in srgb,var(--au-info) 38%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-info); }
        html[data-au-theme] body .dsh-au-recent-rename-input,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-rename-input { background:var(--au-surface-input); border-color:var(--au-border-focus); border-radius:var(--au-ui-radius-field); color:var(--au-ink); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] body .dsh-au-recent-prio-popover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-popover { border-top-style:var(--au-ui-divider-style); border-top-color:var(--au-ui-divider-color); }
        html[data-au-theme] body .dsh-au-recent-prio-opt,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt { background:var(--au-panel); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-btn); color:var(--au-sub); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] body .dsh-au-recent-prio-opt:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt:hover { border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] body .dsh-au-recent-prio-opt:active,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt:active { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] body .dsh-au-recent-prio-opt[data-active="true"][data-priority="P0"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt[data-active="true"][data-priority="P0"] { background:var(--au-danger); border-color:var(--au-danger); color:var(--au-on-accent); }
        html[data-au-theme] body .dsh-au-recent-prio-opt[data-active="true"][data-priority="P1"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt[data-active="true"][data-priority="P1"] { background:var(--au-warn); border-color:var(--au-warn); color:var(--au-on-accent); }
        html[data-au-theme] body .dsh-au-recent-prio-opt[data-active="true"][data-priority="P2"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt[data-active="true"][data-priority="P2"] { background:var(--au-info); border-color:var(--au-info); color:var(--au-on-accent); }
        html[data-au-theme] body .dsh-au-recent-prio-opt[data-active="true"][data-priority=""],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-prio-opt[data-active="true"][data-priority=""] { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-accent); }
        html[data-au-theme] body .dsh-au-recent-divider,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-divider { height:0; background:transparent; border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] body .dsh-au-recent-pin-btn[data-pinned="true"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-pin-btn[data-pinned="true"],
        html[data-au-theme] body .dsh-au-recent-action-btn[data-active="true"],
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-action-btn[data-active="true"] { background:var(--au-accent-soft); color:var(--au-accent); }
        html[data-au-theme] body .dsh-au-recent-action-btn.is-export:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-export:hover { background:var(--au-info-soft); color:var(--au-info); }
        html[data-au-theme] body .dsh-au-recent-action-btn.is-remove:hover,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-remove:hover { background:var(--au-ok-soft); color:var(--au-ok); }

        /* 共享会话选择器、Git 监视弹窗与跨对话交接弹窗（消费 --au-ui-* 双风格造型与微动效） */
        html[data-au-theme] .dsh-au-git-modal,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-git-modal,
        html[data-au-theme] .dsh-au-handoff-modal,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-modal,
        html[data-au-theme] .dsh-au-modal-shell,
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-modal-shell { background-color:var(--au-bg); background-image:var(--au-ui-surface-texture); background-size:var(--au-ui-surface-texture-size); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-modal); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-sp-btn,
        html[data-au-theme] .dsh-au-git-modal .dsh-au-btn,
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-btn,
        html[data-au-theme] .dsh-au-sp-launch-panel .dsh-au-btn { border-radius:var(--au-ui-radius-btn); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-sp-btn:active:not(:disabled),
        html[data-au-theme] .dsh-au-git-modal .dsh-au-btn:active:not(:disabled),
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-btn:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-sp-btn:focus-visible,
        html[data-au-theme] .dsh-au-git-modal .dsh-au-btn:focus-visible,
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-btn:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-sp-input:focus,
        html[data-au-theme] .dsh-au-sp-select:focus,
        html[data-au-theme] .dsh-au-sp-textarea:focus,
        html[data-au-theme] .dsh-au-handoff-textarea:focus,
        html[data-au-theme] .dsh-au-git-modal .dsh-au-input:focus,
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-input:focus { border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        html[data-au-theme] .dsh-au-git-device-badge { background:var(--au-info-soft); border-color:color-mix(in srgb,var(--au-info) 40%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-info); }
        html[data-au-theme] .dsh-au-sp-btn.is-primary,
        html[data-au-theme] .dsh-au-git-modal .dsh-au-btn.is-primary,
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-btn.is-primary,
        html[data-au-theme] .dsh-au-sp-launch-panel .dsh-au-btn.is-primary,
        html[data-au-theme] .dsh-au-sp-effort-btn.is-active,
        html[data-au-theme] .dsh-au-sp-model-chip.is-selected .dsh-au-sp-kbd { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-sp-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-sp-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] .dsh-au-git-modal .dsh-au-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-git-modal .dsh-au-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-modal .dsh-au-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] .dsh-au-sp-launch-panel .dsh-au-btn.is-primary:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-sp-launch-panel .dsh-au-btn.is-primary:hover:not(:disabled) { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); filter:none; }
        html[data-au-theme] .dsh-au-sp-btn.is-accent-soft:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-sp-btn.is-accent-soft:hover:not(:disabled),
        html[data-au-theme] .dsh-au-git-modal .dsh-au-btn.is-accent-soft:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-git-modal .dsh-au-btn.is-accent-soft:hover:not(:disabled),
        html[data-au-theme] .dsh-au-handoff-modal .dsh-au-btn.is-accent-soft:hover:not(:disabled),
        html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-modal .dsh-au-btn.is-accent-soft:hover:not(:disabled) { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); }
        /* DSH 原生极简风（dsh-light / dsh-dark）克制细节打磨：零底纹、细边轻投影、柔和选中边框与柔白主按钮高对比 */
        html[data-au-theme-family="dsh"] .dsh-au-remote-manager,
        html[data-au-theme-family="dsh"] .dsh-au-remote-list,
        html[data-au-theme-family="dsh"] .dsh-au-wb-modal,
        html[data-au-theme-family="dsh"] .dsh-au-wb-center,
        html[data-au-theme-family="dsh"] .dsh-au-settings-page,
        html[data-au-theme-family="dsh"] .dsh-au-cloud-sync-modal,
        html[data-au-theme-family="dsh"] .dsh-au-cs-modal,
        html[data-au-theme-family="dsh"] .dsh-au-git-modal,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-git-modal,
        html[data-au-theme-family="dsh"] .dsh-au-handoff-modal,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-handoff-modal,
        html[data-au-theme-family="dsh"] .dsh-au-modal-shell,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-modal-shell { background-image:none; }
        html[data-au-theme-family="dsh"] .dsh-au-wb-modal { border-top:var(--au-ui-card-border); }
        html[data-au-theme-family="dsh"] .dsh-au-topbar { border-bottom-color:var(--au-line); }
        html[data-au-theme-family="dsh"] .dsh-au-tab:hover,
        html[data-au-theme-family="dsh"] .dsh-au-tab.active,
        html[data-au-theme-family="dsh"] .dsh-au-icon-btn:hover,
        html[data-au-theme-family="dsh"] .dsh-au-icon-btn.dsh-au-theme-btn.is-open,
        html[data-au-theme-family="dsh"] .dsh-au-btn:hover,
        html[data-au-theme-family="dsh"] .dsh-au-status-capsule:hover,
        html[data-au-theme-family="dsh"] .dsh-au-card-btn:hover,
        html[data-au-theme-family="dsh"] .dsh-au-wb-pill:hover:not(:disabled),
        html[data-au-theme-family="dsh"] .dsh-au-wb-pill.sel,
        html[data-au-theme-family="dsh"] .dsh-au-wb-navbtn.active,
        html[data-au-theme-family="dsh"] .dsh-au-wb-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-quota-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-remote-device:hover,
        html[data-au-theme-family="dsh"] .dsh-au-ac-rule-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-theme-option.is-active,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-option.is-active,
        html[data-au-theme-family="dsh"] .dsh-au-theme-seg-btn.is-active,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-seg-btn.is-active,
        html[data-au-theme-family="dsh"] .dsh-au-theme-auto-bar.is-active,
        html[data-au-theme-family="dsh"] .dsh-au-theme-card:hover,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-cs-chip.selected,
        html[data-au-theme-family="dsh"] .dsh-au-cs-model-row.selected,
        html[data-au-theme-family="dsh"] .dsh-au-model-shortcut-option:hover:not(:disabled),
        html[data-au-theme-family="dsh"] body .dsh-au-recent-prio-opt:hover,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-recent-prio-opt:hover { border-color:color-mix(in srgb,var(--au-accent) 42%,var(--au-line-strong)); }
        html[data-au-theme-family="dsh"] .dsh-au-wb-card.selected { border-color:color-mix(in srgb,var(--au-accent) 42%,var(--au-line-strong)); background:color-mix(in srgb,var(--au-accent-soft) 55%,var(--au-panel)); box-shadow:var(--au-shadow-chip); }
        html[data-au-theme-family="dsh"] .dsh-au-theme-card.is-active,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-card.is-active { border-color:color-mix(in srgb,var(--au-accent) 42%,var(--au-line-strong)); background:color-mix(in srgb,var(--au-accent-soft) 52%,var(--au-panel)); box-shadow:0 0 0 1px color-mix(in srgb,var(--au-accent) 20%,transparent), var(--au-shadow-chip); }
        html[data-au-theme-family="dsh"] .dsh-au-wb-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-quota-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-theme-card:hover,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-card:hover,
        html[data-au-theme-family="dsh"] .dsh-au-ac-rule-card:hover { transform:none; box-shadow:var(--au-shadow-card); }
        html[data-au-theme-family="dsh"] .dsh-au-tab.active .dsh-au-badge { background:var(--au-surface-pill); color:var(--au-ink); }
        html[data-au-theme-family="dsh"] .dsh-au-wb-navbtn.active { color:var(--au-ink); box-shadow:none; }
        html[data-au-theme-family="dsh"] .dsh-au-wb-navbtn.active .dsh-au-nav-count { color:var(--au-sub); }
        html[data-au-theme-family="dsh"] .dsh-au-theme-option.is-active,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-option.is-active { color:var(--au-ink); box-shadow:none; }
        html[data-au-theme-family="dsh"] .dsh-au-theme-seg-btn.is-active,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-seg-btn.is-active { color:var(--au-ink); }
        html[data-au-theme-family="dsh"] .dsh-au-theme-card.is-active .dsh-au-theme-card-trait,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-theme-card.is-active .dsh-au-theme-card-trait { color:var(--au-ink); border-color:color-mix(in srgb,var(--au-accent) 32%,var(--au-line-strong)); }
        html[data-au-theme-family="dsh"] .dsh-au-icon-btn.primary,
        html[data-au-theme-family="dsh"] .dsh-au-btn.primary,
        html[data-au-theme-family="dsh"] .dsh-au-btn-primary { background:var(--au-accent); border-color:var(--au-accent); color:var(--au-on-accent); box-shadow:var(--au-shadow-pill); }
        html[data-au-theme-family="dsh"] .dsh-au-icon-btn.primary:hover,
        html[data-au-theme-family="dsh"] .dsh-au-btn.primary:hover,
        html[data-au-theme-family="dsh"] .dsh-au-btn-primary:hover { background:var(--au-accent-hover); border-color:var(--au-accent-hover); color:var(--au-on-accent); }
        html[data-au-theme-family="dsh"] .dsh-au-switch[aria-checked="true"] .dsh-au-switch-knob,
        html[data-au-theme-family="dsh"] .dsh-au-cs-switch.on::after { background:var(--au-on-accent); }
        html[data-au-theme-family="dsh"] body .dsh-au-recent-item[data-selected="true"]::before,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-recent-item[data-selected="true"]::before { background:color-mix(in srgb,var(--au-accent) 52%,var(--au-line-strong)); }
        html[data-au-theme-family="dsh"] body .dsh-au-remote-ws-row.active,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-remote-ws-row.active { color:var(--au-ink); background:var(--au-accent-soft); box-shadow:none; }
        html[data-au-theme-family="dsh"] body .dsh-au-remote-ws-row.active .dsh-au-remote-ws-badge,
        html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-remote-ws-row.active .dsh-au-remote-ws-badge { border-color:color-mix(in srgb,var(--au-accent) 42%,var(--au-line-strong)); color:var(--au-ink); }
        /* 通用模型管理底座（多厂商聚合栏 + 工具头 + 可选额度卡 + 模型列表 + 折叠备注检查器，100% 消费 Au 设计系统变量） */
        .dsh-au-wb-head-title { display:flex; align-items:baseline; gap:10px; min-width:0; }
        .dsh-au-wb-head-title strong { font-size:15px; font-weight:600; color:var(--au-ink); }
        .dsh-au-wb-head-sub { font-size:12px; color:var(--au-sub); }
        .dsh-au-mm-provider-bar { position:sticky; top:0; z-index:2; flex:0 0 auto; display:flex; align-items:center; gap:6px; flex-wrap:nowrap; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; padding:4px; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-group); background:var(--au-surface2); box-shadow:var(--au-ui-card-inset); }
        .dsh-au-mm-provider-bar::-webkit-scrollbar { display:none; height:0; }
        .dsh-au-mm-provider-pill { display:inline-flex; align-items:center; gap:7px; flex:0 0 auto; white-space:nowrap; padding:6px 12px; border:1px solid transparent; border-radius:calc(var(--au-ui-radius-group) - 4px); background:transparent; color:var(--au-sub); font:inherit; font-size:12.5px; font-weight:500; cursor:pointer; transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        .dsh-au-mm-provider-pill:hover { color:var(--au-ink); background:color-mix(in srgb, var(--au-panel) 60%, transparent); }
        .dsh-au-mm-provider-pill:active { transform:scale(var(--au-ui-press-scale)); }
        .dsh-au-mm-provider-pill:focus-visible { outline:none; box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-mm-provider-pill.is-active { background:var(--au-panel); color:var(--au-ink); border-color:var(--au-line); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); font-weight:600; }
        .dsh-au-mm-provider-icon { display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; flex:0 0 14px; }
        .dsh-au-mm-provider-icon svg { width:14px; height:14px; }
        .dsh-au-mm-provider-count { padding:1px 6px; border-radius:var(--au-ui-radius-chip); background:var(--au-surface-pill); color:var(--au-sub); font-size:11px; font-variant-numeric:tabular-nums; }
        .dsh-au-mm-provider-pill.is-active .dsh-au-mm-provider-count { background:var(--au-accent-soft); color:var(--au-accent); }
        .dsh-au-mm-dot { width:6px; height:6px; border-radius:999px; flex:0 0 6px; background:var(--au-faint); }
        .dsh-au-mm-dot.is-online { background:var(--au-ok); }
        .dsh-au-mm-dot.is-loading { background:var(--au-info); }
        .dsh-au-mm-dot.is-offline { background:var(--au-faint); }
        .dsh-au-mm-stack { display:flex; flex-direction:column; gap:10px; flex:0 0 auto; }
        .dsh-au-mm-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:9px 11px; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); background:var(--au-panel); box-shadow:var(--au-ui-card-shadow); }
        .dsh-au-mm-toolbar-left { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; }
        .dsh-au-mm-toolbar-acts { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; }
        .dsh-au-mm-slot-btn { display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:var(--au-ui-radius-btn); border:var(--au-ui-card-border); background:var(--au-surface2); color:var(--au-sub); font-size:12px; cursor:pointer; transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        .dsh-au-mm-slot-btn:hover:not(:disabled) { border-color:var(--au-accent); color:var(--au-ink); }
        .dsh-au-mm-slot-btn.is-active { border-color:var(--au-accent); background:var(--au-accent-soft); color:var(--au-ink); font-weight:600; }
        .dsh-au-mm-slot-btn:disabled { opacity:.55; cursor:not-allowed; }
        .dsh-au-mm-meta-badge { display:inline-flex; align-items:center; gap:6px; padding:4px 9px; border-radius:var(--au-ui-radius-chip); border:1px solid var(--au-line); background:var(--au-surface2); color:var(--au-sub); font-size:11.8px; }
        .dsh-au-mm-summary { font-size:11.8px; color:var(--au-faint); font-variant-numeric:tabular-nums; }
        .dsh-au-mm-notice { padding:8px 11px; border-radius:var(--au-ui-radius-field); font-size:12px; line-height:1.5; border:1px solid transparent; }
        .dsh-au-mm-notice.is-ok { background:var(--au-ok-soft); border-color:color-mix(in srgb, var(--au-ok) 38%, transparent); color:var(--au-ok); }
        .dsh-au-mm-notice.is-err { background:var(--au-danger-soft); border-color:color-mix(in srgb, var(--au-danger) 38%, transparent); color:var(--au-danger); }
        .dsh-au-mm-notice.is-warn { background:var(--au-warn-soft); border-color:color-mix(in srgb, var(--au-warn) 38%, transparent); color:var(--au-warn); }
        .dsh-au-mm-quota-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:9px; }
        .dsh-au-mm-quota-card { padding:10px 12px; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); background:var(--au-panel); box-shadow:var(--au-ui-card-shadow); display:flex; flex-direction:column; gap:6px; min-width:0; }
        .dsh-au-mm-quota-head { display:flex; align-items:baseline; justify-content:space-between; gap:6px 10px; flex-wrap:wrap; }
        .dsh-au-mm-quota-title { font-size:11.8px; color:var(--au-sub); font-weight:500; min-width:0; }
        .dsh-au-mm-quota-val { font-size:15px; font-weight:700; color:var(--au-ink); font-variant-numeric:tabular-nums; white-space:nowrap; flex-shrink:0; }
        .dsh-au-mm-track { height:5px; border-radius:999px; background:var(--au-surface2); overflow:hidden; border:1px solid var(--au-line); }
        .dsh-au-mm-fill { height:100%; border-radius:999px; transition:width .2s ease; background:var(--au-info); }
        .dsh-au-mm-fill.is-ok { background:var(--au-ok); }
        .dsh-au-mm-fill.is-warn { background:var(--au-warn); }
        .dsh-au-mm-quota-sub { display:flex; justify-content:space-between; align-items:center; gap:4px 10px; flex-wrap:wrap; font-size:11.2px; color:var(--au-faint); font-variant-numeric:tabular-nums; }
        .dsh-au-mm-quota-sub > span { white-space:nowrap; }
        .dsh-au-mm-filter { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
        .dsh-au-mm-filter-group { display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap; }
        .dsh-au-mm-search { min-width:160px; flex:1; max-width:280px; padding:6px 10px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-border-input); background:var(--au-surface-input); color:var(--au-ink); font-size:12.5px; outline:none; transition:var(--au-ui-transition-state); }
        .dsh-au-mm-search::placeholder { color:var(--au-faint); }
        .dsh-au-mm-search:focus { border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-mm-list { flex:0 0 auto; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); background:var(--au-panel); box-shadow:var(--au-ui-card-shadow); overflow:hidden; }
        .dsh-au-mm-row { display:grid; grid-template-columns:minmax(160px,1fr) minmax(0,auto) auto auto; align-items:center; gap:10px; padding:9px 12px; border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); cursor:pointer; transition:var(--au-ui-transition-state); }
        .dsh-au-mm-row:last-child { border-bottom:0; }
        .dsh-au-mm-row:hover { background:var(--au-surface2); }
        .dsh-au-mm-row.is-selected { background:var(--au-accent-soft); box-shadow:inset 2.5px 0 0 var(--au-accent); }
        .dsh-au-mm-row-main { min-width:0; }
        .dsh-au-mm-row-head { display:flex; align-items:center; gap:6px; min-width:0; flex-wrap:wrap; }
        .dsh-au-mm-row-name { font-size:13px; font-weight:600; color:var(--au-ink); line-height:1.35; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .dsh-au-mm-badges { display:inline-flex; align-items:center; gap:4px; flex-wrap:wrap; min-width:0; }
        .dsh-au-mm-badge { display:inline-flex; align-items:center; padding:1px 6px; border-radius:var(--au-ui-radius-chip); font-size:10.5px; font-weight:600; line-height:1.35; white-space:nowrap; border:1px solid transparent; }
        .dsh-au-mm-badge.is-accent { background:var(--au-accent-soft); color:var(--au-accent); border-color:color-mix(in srgb, var(--au-accent) 32%, transparent); }
        .dsh-au-mm-badge.is-ok { background:var(--au-ok-soft); color:var(--au-ok); border-color:color-mix(in srgb, var(--au-ok) 32%, transparent); }
        .dsh-au-mm-badge.is-info { background:var(--au-info-soft); color:var(--au-info); border-color:color-mix(in srgb, var(--au-info) 32%, transparent); }
        .dsh-au-mm-badge.is-warn { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb, var(--au-warn) 32%, transparent); }
        .dsh-au-mm-badge.is-muted { background:var(--au-surface-pill); color:var(--au-sub); border-color:var(--au-line); }
        .dsh-au-mm-row-id { font-size:11px; font-family:var(--au-font-mono); color:var(--au-faint); line-height:1.3; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:1px; }
        .dsh-au-mm-row-spec { font-size:11.5px; font-variant-numeric:tabular-nums; color:var(--au-sub); line-height:1.35; white-space:nowrap; text-align:right; flex-shrink:0; }
        .dsh-au-mm-row-spec-sub { font-size:10.5px; color:var(--au-faint); }
        .dsh-au-mm-row-status { display:flex; justify-content:flex-end; min-width:58px; }
        .dsh-au-mm-tag { display:inline-flex; align-items:center; padding:2px 8px; border-radius:var(--au-ui-radius-chip); font-size:11px; font-weight:600; white-space:nowrap; border:1px solid transparent; }
        .dsh-au-mm-tag.is-ok { background:var(--au-ok-soft); color:var(--au-ok); border-color:color-mix(in srgb, var(--au-ok) 35%, transparent); }
        .dsh-au-mm-tag.is-info { background:var(--au-info-soft); color:var(--au-info); border-color:color-mix(in srgb, var(--au-info) 35%, transparent); }
        .dsh-au-mm-tag.is-warn { background:var(--au-warn-soft); color:var(--au-warn); border-color:color-mix(in srgb, var(--au-warn) 35%, transparent); }
        .dsh-au-mm-tag.is-muted { background:var(--au-surface-pill); color:var(--au-sub); border-color:var(--au-line); }
        .dsh-au-mm-row-acts { display:inline-flex; align-items:center; gap:5px; justify-content:flex-end; flex-shrink:0; }
        .dsh-au-mm-mini { padding:3px 8px; border-radius:var(--au-ui-radius-btn); border:1px solid var(--au-line); background:var(--au-surface2); color:var(--au-sub); font-size:11.5px; white-space:nowrap; cursor:pointer; transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        .dsh-au-mm-mini:hover:not(:disabled) { border-color:var(--au-accent); color:var(--au-ink); background:var(--au-panel); }
        .dsh-au-mm-mini.is-danger:hover:not(:disabled),
        .dsh-au-mm-mini.is-confirm { border-color:var(--au-danger); background:var(--au-danger-soft); color:var(--au-danger); }
        .dsh-au-mm-mini:disabled { opacity:.5; cursor:not-allowed; }
        .dsh-au-mm-empty { padding:24px 16px; text-align:center; color:var(--au-faint); font-size:12.5px; }
        .dsh-au-mm-insp { display:flex; flex-direction:column; gap:10px; min-height:100%; }
        .dsh-au-mm-insp-empty { display:flex; flex-direction:column; gap:6px; padding:8px 2px; }
        .dsh-au-mm-insp-empty-title { font-size:13.5px; font-weight:600; color:var(--au-ink); }
        .dsh-au-mm-insp-empty-desc { font-size:12px; color:var(--au-sub); line-height:1.6; }
        .dsh-au-mm-kv { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:7px; }
        .dsh-au-mm-kv-box { padding:7px 9px; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-field); background:var(--au-surface2); }
        .dsh-au-mm-kv-k { font-size:10.8px; color:var(--au-faint); }
        .dsh-au-mm-kv-v { font-size:12.5px; font-weight:600; color:var(--au-ink); margin-top:2px; font-variant-numeric:tabular-nums; }
        .dsh-au-mm-note-box { padding:8px 10px; border:1px solid var(--au-line); border-radius:var(--au-ui-radius-field); background:var(--au-surface2); display:flex; flex-direction:column; gap:4px; }
        .dsh-au-mm-note-text { font-size:12px; color:var(--au-sub); line-height:1.55; }
        .dsh-au-mm-note-text.is-clamped { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
        .dsh-au-mm-note-toggle { align-self:flex-start; padding:0; border:0; background:transparent; color:var(--au-accent); font-size:11.5px; font-weight:500; cursor:pointer; }
        .dsh-au-mm-note-toggle:hover { text-decoration:underline; }
        .dsh-au-mm-form { display:flex; flex-direction:column; gap:9px; }
        .dsh-au-mm-row2 { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
        .dsh-au-mm-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
        .dsh-au-mm-label { font-size:11.5px; font-weight:500; color:var(--au-sub); }
        .dsh-au-mm-input { width:100%; box-sizing:border-box; padding:6px 9px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-border-input); background:var(--au-surface-input); color:var(--au-ink); font-size:12.5px; font-family:inherit; outline:none; transition:var(--au-ui-transition-state); }
        .dsh-au-mm-input:focus { border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-mm-input:disabled { opacity:.6; cursor:not-allowed; }
        .dsh-au-mm-checks { display:flex; flex-wrap:wrap; gap:6px; }
        .dsh-au-mm-check { display:inline-flex; align-items:center; gap:5px; padding:4px 9px; border-radius:var(--au-ui-radius-btn); border:1px solid var(--au-line); background:var(--au-surface2); color:var(--au-sub); font-size:11.5px; cursor:pointer; user-select:none; transition:var(--au-ui-transition-state); }
        .dsh-au-mm-check.is-checked { border-color:var(--au-accent); background:var(--au-accent-soft); color:var(--au-ink); font-weight:500; }
        .dsh-au-mm-check input { margin:0; accent-color:var(--au-accent); }
        .dsh-au-mm-tiers { display:flex; flex-direction:column; gap:6px; }
        .dsh-au-mm-tier-row { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:6px 8px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-line); background:var(--au-surface2); transition:var(--au-ui-transition-state); }
        .dsh-au-mm-tier-row.is-checked { border-color:var(--au-accent); background:var(--au-accent-soft); }
        .dsh-au-mm-tier-toggle { display:inline-flex; align-items:center; gap:6px; padding:0; border:0; background:transparent; color:var(--au-sub); font-size:12px; cursor:pointer; text-align:left; }
        .dsh-au-mm-tier-toggle.is-checked { color:var(--au-ink); font-weight:600; }
        .dsh-au-mm-tier-toggle:disabled { opacity:.55; cursor:not-allowed; }
        .dsh-au-mm-tier-dot { display:inline-flex; align-items:center; justify-content:center; width:15px; height:15px; border-radius:4px; border:1px solid var(--au-border-input); background:var(--au-surface-input); color:var(--au-ink); font-size:10.5px; line-height:1; flex-shrink:0; }
        .dsh-au-mm-tier-toggle.is-checked .dsh-au-mm-tier-dot,
        .dsh-au-mm-toggle-btn.is-checked .dsh-au-mm-tier-dot { border-color:var(--au-accent); background:var(--au-accent); color:var(--au-on-accent, var(--au-panel)); }
        .dsh-au-mm-tier-label { font-size:12px; }
        .dsh-au-mm-tier-sub { font-size:10.8px; color:var(--au-faint); font-weight:400; }
        .dsh-au-mm-tier-efforts { display:inline-flex; align-items:center; gap:4px; flex-wrap:wrap; }
        .dsh-au-mm-tier-ef { padding:2px 7px; border-radius:var(--au-ui-radius-chip); border:1px solid var(--au-line); background:var(--au-panel); color:var(--au-sub); font-size:11px; cursor:pointer; transition:var(--au-ui-transition-state); }
        .dsh-au-mm-tier-ef:hover:not(:disabled) { border-color:var(--au-accent); color:var(--au-ink); }
        .dsh-au-mm-tier-ef.is-active { border-color:var(--au-accent); background:var(--au-accent); color:var(--au-on-accent, var(--au-panel)); font-weight:600; }
        .dsh-au-mm-tier-ef:disabled { opacity:.5; cursor:not-allowed; }
        .dsh-au-mm-tier-cur { font-size:11px; color:var(--au-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
        .dsh-au-mm-toggle-btn { display:inline-flex; align-items:center; gap:7px; width:100%; padding:6px 9px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-line); background:var(--au-surface2); color:var(--au-sub); font-size:12px; cursor:pointer; text-align:left; transition:var(--au-ui-transition-state); }
        .dsh-au-mm-toggle-btn.is-checked { border-color:var(--au-accent); background:var(--au-accent-soft); color:var(--au-ink); font-weight:500; }
        .dsh-au-mm-toggle-btn:disabled { opacity:.55; cursor:not-allowed; }
        .dsh-au-mm-insp-foot { margin-top:auto; padding-top:10px; border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); display:flex; flex-direction:column; gap:6px; position:sticky; bottom:0; background:var(--au-panel); }
        .dsh-au-mm-insp-acts { display:flex; gap:8px; flex-wrap:wrap; }
        .dsh-au-mm-danger { border-color:color-mix(in srgb, var(--au-danger) 42%, transparent); color:var(--au-danger); }
        .dsh-au-mm-danger:hover:not(:disabled),
        .dsh-au-mm-danger-confirm { border-color:var(--au-danger); background:var(--au-danger-soft); color:var(--au-danger); }
        .dsh-au-mm-insp-hint { font-size:11px; color:var(--au-faint); line-height:1.5; }
        html[data-au-theme-family="dsh"] .dsh-au-mm-provider-pill.is-active,
        html[data-au-theme-family="dsh"] .dsh-au-mm-slot-btn.is-active,
        html[data-au-theme-family="dsh"] .dsh-au-mm-check.is-checked,
        html[data-au-theme-family="dsh"] .dsh-au-mm-tier-row.is-checked,
        html[data-au-theme-family="dsh"] .dsh-au-mm-toggle-btn.is-checked,
        html[data-au-theme-family="dsh"] .dsh-au-ft-editor-card { border-color:color-mix(in srgb,var(--au-accent) 42%,var(--au-line-strong)); }
        html[data-au-theme-family="dsh"] .dsh-au-mm-badge.is-accent { color:var(--au-ink); border-color:color-mix(in srgb,var(--au-accent) 38%,var(--au-line)); }
        html[data-au-theme-family="dsh"] .dsh-au-mm-provider-pill.is-active .dsh-au-mm-provider-count { color:var(--au-ink); }
        html[data-au-theme-family="dsh"] .dsh-au-mm-row.is-selected { box-shadow:inset 2px 0 0 color-mix(in srgb,var(--au-accent) 55%,var(--au-line-strong)); }
        /* Alt+M 模型使用管理：双 Tab 与家族三档配置面板 */
        .dsh-au-model-shortcut-tabs { display:inline-flex; align-items:center; gap:4px; padding:3px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-line); background:var(--au-surface2); align-self:flex-start; }
        .dsh-au-model-shortcut-tab { padding:5px 12px; border:1px solid transparent; border-radius:calc(var(--au-ui-radius-field) - 2px); background:transparent; color:var(--au-sub); font-size:12px; font-weight:500; cursor:pointer; transition:var(--au-ui-transition-state); white-space:nowrap; }
        .dsh-au-model-shortcut-tab:hover:not(.is-active) { color:var(--au-ink); background:var(--au-surface-pill); }
        .dsh-au-model-shortcut-tab.is-active { background:var(--au-panel); color:var(--au-ink); border-color:var(--au-line-strong); font-weight:600; box-shadow:var(--au-ui-card-shadow); }
        .dsh-au-ft-panel { display:flex; flex-direction:column; gap:10px; }
        .dsh-au-ft-panel.is-compact { gap:8px; }
        .dsh-au-ft-policy-bar { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:9px 12px; border-radius:var(--au-ui-radius-card); border:var(--au-ui-card-border); background:var(--au-surface2); }
        .dsh-au-ft-policy-info { display:flex; flex-direction:column; gap:2px; min-width:0; }
        .dsh-au-ft-policy-title { font-size:12.5px; font-weight:600; color:var(--au-ink); }
        .dsh-au-ft-policy-sub { font-size:11.5px; color:var(--au-sub); line-height:1.45; }
        .dsh-au-ft-seg { display:inline-flex; align-items:center; gap:3px; padding:2px; border-radius:var(--au-ui-radius-btn); border:1px solid var(--au-line); background:var(--au-panel); flex-shrink:0; }
        .dsh-au-ft-seg-btn { padding:4px 9px; border:0; border-radius:calc(var(--au-ui-radius-btn) - 2px); background:transparent; color:var(--au-sub); font-size:11.5px; font-weight:500; cursor:pointer; transition:var(--au-ui-transition-state); white-space:nowrap; }
        .dsh-au-ft-seg-btn.is-active { background:var(--au-accent-soft); color:var(--au-ink); font-weight:600; }
        .dsh-au-ft-seg-btn:disabled { opacity:.5; cursor:not-allowed; }
        .dsh-au-ft-grid { display:flex; flex-direction:column; gap:8px; }
        .dsh-au-ft-card { display:flex; flex-direction:column; gap:7px; padding:10px 12px; border-radius:var(--au-ui-radius-card); border:var(--au-ui-card-border); background:var(--au-surface2); }
        .dsh-au-ft-editor-card { border-color:var(--au-accent); background:var(--au-accent-soft); }
        .dsh-au-ft-section-bar { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:2px 2px 0; }
        .dsh-au-ft-section-title { font-size:12px; font-weight:600; color:var(--au-sub); }
        .dsh-au-ft-add-btn { padding:4px 10px; min-height:28px; font-size:11.5px; }
        .dsh-au-ft-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
        .dsh-au-ft-card-meta { display:inline-flex; align-items:baseline; gap:8px; flex-wrap:wrap; min-width:0; }
        .dsh-au-ft-card-acts { display:inline-flex; align-items:center; gap:5px; flex-shrink:0; }
        .dsh-au-ft-editor-row { display:grid; grid-template-columns:minmax(0, 1fr) auto auto; align-items:center; gap:6px; }
        .dsh-au-ft-card-title { font-size:12.5px; font-weight:600; color:var(--au-ink); }
        .dsh-au-ft-card-sub { font-size:11px; color:var(--au-faint); }
        .dsh-au-ft-rows { display:flex; flex-direction:column; gap:6px; }
        .dsh-au-ft-tier-row { display:grid; grid-template-columns:42px minmax(0,1fr) auto auto; align-items:center; gap:7px; }
        .dsh-au-ft-tier-row > .dsh-au-mm-badge { justify-content:center; }
        .dsh-au-ft-sel-model { min-width:0; }
        .dsh-au-ft-sel-model .dsh-au-select-trigger.is-compact { width:100%; }
        .dsh-au-ft-sel-effort { min-width:86px; }
        .dsh-au-ft-sel-effort .dsh-au-select-trigger.is-compact { width:100%; }
        .dsh-au-ft-clr { padding:4px 8px; min-height:28px; font-size:11.5px; }
        @media (max-width:720px) {
          .dsh-au-mm-quota-grid, .dsh-au-mm-row2 { grid-template-columns:1fr; }
          .dsh-au-mm-row { grid-template-columns:minmax(0,1fr) auto; }
          .dsh-au-mm-row-spec { display:none; }
          .dsh-au-ft-tier-row { grid-template-columns:38px minmax(0,1fr) auto; }
        }
        /* Au 通用下拉选择器（替代原生 <select>）与通用分段条适配，100% 消费 --au-* 变量 */
        .dsh-au-select-trigger { display:inline-flex; align-items:center; justify-content:space-between; gap:8px; width:100%; min-width:0; min-height:34px; padding:6px 10px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-border-input); background:var(--au-surface-input); color:var(--au-ink); font:inherit; font-size:12.5px; text-align:left; cursor:pointer; box-sizing:border-box; transition:var(--au-ui-transition-state); }
        .dsh-au-select-trigger:hover:not(:disabled) { border-color:var(--au-line-strong); background:var(--au-surface2); }
        .dsh-au-select-trigger:focus-visible,
        .dsh-au-select-trigger.is-open { outline:none; border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-select-trigger:disabled { opacity:.55; cursor:not-allowed; }
        .dsh-au-select-trigger.is-compact { min-height:28px; padding:3px 8px; font-size:11.8px; gap:5px; width:auto; }
        .dsh-au-select-trigger.is-placeholder .dsh-au-select-val { color:var(--au-faint); }
        .dsh-au-select-val { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-select-caret { flex:0 0 auto; color:var(--au-faint); transition:transform .14s ease, color .14s ease; }
        .dsh-au-select-trigger.is-open .dsh-au-select-caret { transform:rotate(180deg); color:var(--au-ink); }
        .dsh-au-select-menu { position:fixed; z-index:2147483640; display:flex; flex-direction:column; border-radius:var(--au-ui-radius-card); border:var(--au-ui-card-border); background:var(--au-panel); color:var(--au-ink); box-shadow:var(--au-shadow-pop); overflow:hidden; font-family:var(--au-font-sans); animation:dsh-au-fade-in .12s ease-out both; }
        @media (prefers-reduced-motion: reduce) { .dsh-au-select-menu { animation:none; } }
        .dsh-au-select-search-wrap { padding:6px; border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        .dsh-au-select-search { width:100%; box-sizing:border-box; padding:5px 8px; border-radius:var(--au-ui-radius-field); border:1px solid var(--au-border-input); background:var(--au-surface-input); color:var(--au-ink); font-size:12px; outline:none; }
        .dsh-au-select-search:focus { border-color:var(--au-border-focus); box-shadow:var(--au-ui-focus-ring); }
        .dsh-au-select-list { overflow-y:auto; padding:4px; display:flex; flex-direction:column; gap:1px; }
        .dsh-au-select-group { display:flex; flex-direction:column; gap:1px; padding-top:4px; }
        .dsh-au-select-group:first-child { padding-top:0; }
        .dsh-au-select-group-label { padding:4px 8px 3px; font-size:10.5px; font-weight:600; color:var(--au-faint); letter-spacing:.03em; user-select:none; }
        .dsh-au-select-opt { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; padding:6px 8px; border:0; border-radius:var(--au-ui-radius-nav); background:transparent; color:var(--au-ink); font:inherit; font-size:12.5px; text-align:left; cursor:pointer; transition:var(--au-ui-transition-state); }
        .dsh-au-select-menu.is-compact .dsh-au-select-opt { padding:5px 8px; font-size:12px; }
        .dsh-au-select-opt:hover:not(:disabled) { background:var(--au-surface2); }
        .dsh-au-select-opt.is-selected { background:var(--au-accent-soft); color:var(--au-ink); font-weight:600; }
        .dsh-au-select-opt:disabled { opacity:.45; cursor:not-allowed; }
        .dsh-au-select-opt-text { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-select-check { flex:0 0 auto; color:var(--au-accent); }
        .dsh-au-seg-full { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; width:100%; box-sizing:border-box; }
        .dsh-au-seg-full .au-segmented-item { padding:5px 8px; }
        /* 模型快捷切换原地编辑：保持与切换态 1:1 同高同间距，覆写 AuSelect 默认大触发器尺寸 */
        .dsh-au-model-shortcut-group.is-compact { gap:6px; }
        .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-slots { gap:4px; }
        .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row { min-height:52px; padding:8px 12px; gap:12px; }
        .dsh-au-model-shortcut-group.is-compact .dsh-au-model-shortcut-row[data-empty="true"] { min-height:44px; padding:6px 12px; }
        .dsh-au-model-shortcut-card-main { gap:3px; }
        .dsh-au-model-shortcut-card-meta { gap:5px; line-height:1.2; }
        .dsh-au-select-trigger.dsh-au-model-shortcut-card-select { width:auto; max-width:100%; height:22px; min-height:22px; padding:0 6px; gap:5px; border-radius:6px; font-size:13.5px; font-weight:600; line-height:1.3; }
        .dsh-au-select-trigger.dsh-au-model-shortcut-card-select .dsh-au-select-caret { width:12px; height:12px; }
        .dsh-au-select-trigger.is-compact.dsh-au-model-shortcut-card-effort { width:auto; max-width:120px; height:19px; min-height:19px; padding:0 5px; gap:3px; border-radius:5px; font:11px/1.25 ui-monospace,SFMono-Regular,Menlo,monospace; }
        .dsh-au-select-trigger.is-compact.dsh-au-model-shortcut-card-effort .dsh-au-select-caret { width:10px; height:10px; }
        html[data-au-theme] .dsh-au-select-trigger.dsh-au-model-shortcut-card-select { background:color-mix(in srgb,var(--au-surface-input) 72%,transparent); border-color:color-mix(in srgb,var(--au-line-strong) 70%,transparent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-select-trigger.dsh-au-model-shortcut-card-select:hover:not(:disabled),
        html[data-au-theme] .dsh-au-select-trigger.dsh-au-model-shortcut-card-select.is-open { background:var(--au-panel); border-color:var(--au-border-focus); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-empty="true"] .dsh-au-select-trigger.dsh-au-model-shortcut-card-select { height:24px; min-height:24px; font-size:12.5px; font-weight:500; background:transparent; border-color:transparent; color:var(--au-sub); }
        html[data-au-theme] .dsh-au-model-shortcut-row[data-empty="true"] .dsh-au-select-trigger.dsh-au-model-shortcut-card-select:hover:not(:disabled) { background:var(--au-surface-input); border-color:var(--au-line); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-select-trigger.is-compact.dsh-au-model-shortcut-card-effort { background:color-mix(in srgb,var(--au-surface-pill) 85%,transparent); border-color:color-mix(in srgb,var(--au-line) 85%,transparent); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-select-trigger.is-compact.dsh-au-model-shortcut-card-effort:hover:not(:disabled),
        html[data-au-theme] .dsh-au-select-trigger.is-compact.dsh-au-model-shortcut-card-effort.is-open { background:var(--au-panel); border-color:var(--au-line-strong); color:var(--au-ink); }
        /* 共享工作区/模型选择器、Loading、Alt+4 弹窗与新对话左右双栏 — Au 设计系统重构（全量 --au-* 语义变量） */
        .dsh-au-sp-loading-box { min-height:136px; width:100%; box-sizing:border-box; }
        .dsh-au-sp-loading-box.is-compact { min-height:112px; padding:14px 16px; }
        .dsh-au-sp-device-row { min-height:30px; align-items:center; }
        .dsh-au-sp-inner-loading { flex:1 1 0%; min-height:0; display:flex; align-items:center; justify-content:center; gap:8px; color:var(--au-sub,var(--dsh-au-sp-text-2)); font-size:12px; }
        .dsh-au-sp-inner-loading.is-model { min-height:180px; }
        .dsh-au-git-body > .dsh-au-sp-loading-box { flex:1 1 auto; min-height:220px; }
        .dsh-au-sp-section { height:100%; }
        .dsh-au-sp-launch-grid { grid-template-columns:minmax(280px,0.96fr) minmax(420px,1.44fr); gap:14px 16px; align-items:stretch; }
        .dsh-au-sp-launch-grid .dsh-au-sp-ws-card,
        .dsh-au-sp-launch-grid .dsh-au-sp-model-card { height:236px; flex:0 0 236px; }
        .dsh-au-sp-launch-grid .dsh-au-sp-ws-list,
        .dsh-au-sp-launch-grid .dsh-au-sp-model-grid,
        .dsh-au-sp-launch-grid .dsh-au-sp-catalog-list { flex:1 1 0%; min-height:0; max-height:none; overflow-y:auto; align-content:start; }
        .dsh-au-sp-ws-card,
        .dsh-au-sp-model-card { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; gap:8px; padding:10px; border:var(--au-ui-card-border,1px solid var(--dsh-au-sp-border-1)); border-radius:var(--au-ui-radius-card,var(--dsh-au-sp-r-card)); background:var(--au-surface-card,var(--dsh-au-sp-bg-1)); box-shadow:var(--au-ui-card-shadow,none); }
        .dsh-au-sp-ws-list { flex:1 1 0%; min-height:124px; max-height:224px; gap:3px; }
        .dsh-au-sp-ws-card.is-compact .dsh-au-sp-ws-list { min-height:116px; max-height:176px; }
        .dsh-au-sp-ws-item { padding:7px 10px; border-radius:var(--au-ui-radius-nav,8px); gap:10px; }
        .dsh-au-sp-ws-name { flex:0 1 auto; max-width:58%; min-width:0; }
        .dsh-au-sp-ws-title-text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-sp-ws-path { flex:1 1 42%; min-width:0; text-align:right; }
        .dsh-au-sp-tag { flex-shrink:0; border-radius:var(--au-ui-radius-chip,999px); padding:1px 6px; }
        .dsh-au-sp-tag.is-current { background:var(--au-accent,var(--dsh-au-sp-accent-strong)); color:var(--au-on-accent,var(--dsh-au-sp-bg-1)); }
        .dsh-au-sp-model-grid { grid-template-columns:repeat(auto-fill,minmax(196px,1fr)); gap:7px; }
        .dsh-au-sp-model-chip { border-left-width:1px; border-radius:var(--au-ui-radius-field,10px); min-height:46px; padding:7px 10px; }
        .dsh-au-sp-model-card .dsh-au-sp-catalog-drawer { margin-top:auto; padding:8px 0 0; border:0; border-top:1px var(--au-ui-divider-style,solid) var(--au-ui-divider-color,var(--dsh-au-sp-border-1)); border-radius:0; background:transparent; }
        .dsh-au-sp-catalog-list { flex:1 1 0%; min-height:116px; max-height:176px; overflow-y:auto; overscroll-behavior:contain; display:flex; flex-direction:column; gap:4px; padding-right:4px; scrollbar-gutter:stable; scrollbar-width:thin; scrollbar-color:var(--dsh-au-sp-sb-thumb) transparent; }
        .dsh-au-sp-catalog-group { display:flex; flex-direction:column; gap:2px; padding-top:4px; }
        .dsh-au-sp-catalog-group:first-child { padding-top:0; }
        .dsh-au-sp-catalog-group-title { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:2px 8px; font-size:11px; font-weight:600; color:var(--au-faint,var(--dsh-au-sp-text-3)); }
        .dsh-au-sp-catalog-item { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; padding:6px 10px; border-radius:var(--au-ui-radius-nav,8px); border:1px solid transparent; background:transparent; color:var(--au-sub,var(--dsh-au-sp-text-2)); font-size:12px; text-align:left; cursor:pointer; box-sizing:border-box; transition:var(--au-ui-transition-state,background .12s); }
        .dsh-au-sp-catalog-item:hover:not(:disabled) { background:var(--au-surface2,var(--dsh-au-sp-bg-hover)); color:var(--au-ink,var(--dsh-au-sp-text-1)); }
        .dsh-au-sp-catalog-item.is-selected { background:var(--au-accent-soft,var(--dsh-au-sp-accent-soft)); border-color:color-mix(in srgb,var(--au-accent,var(--dsh-au-sp-accent)) 48%,var(--au-line-strong,var(--dsh-au-sp-border-2))); color:var(--au-ink,var(--dsh-au-sp-text-1)); font-weight:600; box-shadow:var(--au-shadow-chip,none); }
        .dsh-au-sp-catalog-item-main { display:inline-flex; align-items:center; gap:6px; flex:0 1 auto; max-width:60%; min-width:0; }
        .dsh-au-sp-catalog-item-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-sp-catalog-item-sub { flex:1 1 40%; min-width:0; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11px/1.3 var(--au-font-mono,var(--dsh-au-sp-font-mono)); color:var(--au-faint,var(--dsh-au-sp-text-3)); }
        .dsh-au-sp-link-btn.is-active { background:var(--au-accent-soft,var(--dsh-au-sp-accent-soft)); border-color:color-mix(in srgb,var(--au-accent,var(--dsh-au-sp-accent)) 36%,transparent); }
        .dsh-au-sp-collapse-trigger { flex:1 1 auto; min-width:0; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:4px 2px; border:0; border-radius:var(--au-ui-radius-field,8px); background:transparent; color:inherit; font:inherit; cursor:pointer; text-align:left; transition:var(--au-ui-transition-state,background .12s); }
        .dsh-au-sp-collapse-trigger.is-collapsed { padding:8px 10px; border:var(--au-ui-card-border,1px solid var(--dsh-au-sp-border-1)); border-radius:var(--au-ui-radius-card,12px); background:var(--au-surface-card,var(--dsh-au-sp-bg-1)); box-shadow:var(--au-ui-card-shadow,none); }
        .dsh-au-sp-collapse-trigger:hover { background:var(--au-surface2,var(--dsh-au-sp-bg-hover)); }
        .dsh-au-sp-collapse-right { display:inline-flex; align-items:center; gap:6px; min-width:0; flex-shrink:1; }
        .dsh-au-sp-collapse-val { max-width:176px; padding:2px 8px; border-radius:var(--au-ui-radius-chip,999px); background:var(--au-accent-soft,var(--dsh-au-sp-accent-soft)); border:1px solid color-mix(in srgb,var(--au-accent,var(--dsh-au-sp-accent)) 36%,transparent); color:var(--au-ink,var(--dsh-au-sp-text-1)); font-size:11.5px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .dsh-au-sp-collapse-chev { flex-shrink:0; color:var(--au-faint,var(--dsh-au-sp-text-3)); transition:transform .16s ease; }
        .dsh-au-sp-collapse-chev.is-collapsed { transform:rotate(-90deg); }
        .dsh-au-git-modal { width:min(1060px,95vw); height:min(840px,92dvh); max-height:92dvh; }
        .dsh-au-sp-launch-panel { max-height:60%; padding:12px 18px 0; gap:10px; overflow:hidden; }
        .dsh-au-sp-launch-scroll { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; display:flex; flex-direction:column; gap:10px; padding-bottom:4px; scrollbar-width:thin; scrollbar-color:var(--dsh-au-sp-sb-thumb) transparent; }
        .dsh-au-sp-launch-panel .dsh-au-sp-summary-foot { flex-shrink:0; padding:10px 0 12px; }
        .dsh-au-git-body { flex:1 1 0%; min-height:180px; padding:12px 18px 16px; }
        .dsh-au-handoff-modal { width:min(1120px,95vw); height:min(760px,91dvh); max-height:92dvh; }
        .dsh-au-handoff-body { flex:1 1 0%; min-height:0; overflow:hidden; display:grid; grid-template-columns:minmax(420px,1.08fr) minmax(360px,0.92fr); gap:16px; padding:14px 18px; }
        .dsh-au-handoff-modal { width:min(1140px,95vw); height:min(820px,92dvh); max-height:92dvh; }
        .dsh-au-handoff-left { display:flex; flex-direction:column; gap:10px; min-width:0; min-height:0; overflow:hidden; padding-right:0; }
        .dsh-au-handoff-left .dsh-au-sp-section { height:auto; flex:0 0 auto; }
        .dsh-au-handoff-left .dsh-au-sp-section:has(.dsh-au-sp-ws-card) { flex:1 1 0%; min-height:156px; }
        .dsh-au-handoff-left .dsh-au-sp-ws-list { flex:1 1 0%; min-height:116px; max-height:none; }
        .dsh-au-handoff-left .dsh-au-sp-section:has(.dsh-au-sp-model-card) { flex:0 0 auto; }
        .dsh-au-handoff-left .dsh-au-sp-model-card { flex:0 0 236px; height:236px; }
        .dsh-au-handoff-left .dsh-au-sp-model-card .dsh-au-sp-inner-loading.is-model { min-height:0; }
        .dsh-au-handoff-left .dsh-au-sp-model-grid { flex:1 1 0%; min-height:0; max-height:none; overflow-y:auto; overscroll-behavior:contain; align-content:start; padding-right:4px; scrollbar-width:thin; scrollbar-color:var(--dsh-au-sp-sb-thumb) transparent; }
        .dsh-au-handoff-left .dsh-au-sp-catalog-list { flex:1 1 0%; min-height:0; max-height:none; }
        .dsh-au-handoff-left .dsh-au-sp-model-chip { min-height:42px; padding:6px 9px; }
        .dsh-au-handoff-right { display:flex; flex-direction:column; gap:10px; min-width:0; min-height:0; }
        .dsh-au-handoff-prompt-section { flex:1 1 0%; min-height:0; height:100%; }
        .dsh-au-handoff-prompt-head-right { display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap; }
        .dsh-au-handoff-textarea { flex:1 1 0%; min-height:260px; max-height:none; height:100%; padding:12px 14px; resize:none; font:13px/1.6 var(--au-font-mono,var(--dsh-au-sp-font-mono)); }
        .dsh-au-handoff-md-preview { flex:1 1 0%; min-height:260px; overflow-y:auto; overscroll-behavior:contain; padding:14px 16px; border:var(--au-ui-card-border,1px solid var(--dsh-au-sp-border-1)); border-radius:var(--au-ui-radius-card,var(--dsh-au-sp-r-card)); background:var(--au-surface-card,var(--dsh-au-sp-bg-1)); box-shadow:var(--au-ui-card-shadow,none); color:var(--au-ink,var(--dsh-au-sp-text-1)); font-size:13px; line-height:1.68; word-break:break-word; }
        .dsh-au-handoff-md-h { margin:0 0 8px; font-weight:700; color:var(--au-ink,var(--dsh-au-sp-text-1)); line-height:1.35; }
        .dsh-au-handoff-md-h1 { font-size:16px; }
        .dsh-au-handoff-md-h2 { font-size:14.5px; margin-top:10px; }
        .dsh-au-handoff-md-h3, .dsh-au-handoff-md-h4 { font-size:13.5px; margin-top:8px; }
        .dsh-au-handoff-md-p { margin:0 0 8px; }
        .dsh-au-handoff-md-p:last-child, .dsh-au-handoff-md-list:last-child, .dsh-au-handoff-md-pre:last-child, .dsh-au-handoff-md-quote:last-child { margin-bottom:0; }
        .dsh-au-handoff-md-list { margin:0 0 8px; padding-left:20px; display:flex; flex-direction:column; gap:4px; }
        .dsh-au-handoff-md-quote { margin:0 0 8px; padding:6px 10px; border-left:3px solid var(--au-accent,var(--dsh-au-sp-accent)); border-radius:0 var(--au-ui-radius-field,8px) var(--au-ui-radius-field,8px) 0; background:var(--au-surface2,var(--dsh-au-sp-bg-2)); color:var(--au-sub,var(--dsh-au-sp-text-2)); }
        .dsh-au-handoff-md-code { padding:1px 5px; border-radius:4px; background:var(--au-surface2,var(--dsh-au-sp-bg-2)); border:1px solid var(--au-line,var(--dsh-au-sp-border-1)); font:12px/1.4 var(--au-font-mono,var(--dsh-au-sp-font-mono)); }
        .dsh-au-handoff-md-pre { margin:0 0 8px; padding:10px 12px; border-radius:var(--au-ui-radius-field,8px); background:var(--au-surface2,var(--dsh-au-sp-bg-2)); border:1px solid var(--au-line,var(--dsh-au-sp-border-1)); overflow-x:auto; font:12px/1.55 var(--au-font-mono,var(--dsh-au-sp-font-mono)); white-space:pre-wrap; }
        html[data-au-theme] .dsh-au-git-modal,
        html[data-au-theme] .dsh-au-handoff-modal { background:var(--au-surface-canvas); color:var(--au-ink); border:1px solid var(--au-border-strong); border-radius:var(--au-ui-radius-modal); box-shadow:var(--au-shadow-sheet), var(--au-ui-card-inset); font-family:var(--au-font-sans); }
        html[data-au-theme] .dsh-au-git-head,
        html[data-au-theme] .dsh-au-git-foot,
        html[data-au-theme] .dsh-au-handoff-head,
        html[data-au-theme] .dsh-au-handoff-foot { background:var(--au-surface-panel); border-color:var(--au-border-subtle); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-git-title,
        html[data-au-theme] .dsh-au-handoff-title,
        html[data-au-theme] .dsh-au-sp-launch-title { color:var(--au-ink); letter-spacing:var(--au-ui-title-tracking); }
        html[data-au-theme] .dsh-au-sp-launch-panel { background:var(--au-surface-panel); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-sp-launch-cmd { background:var(--au-accent-soft); border-color:color-mix(in srgb,var(--au-accent) 40%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-sp-label { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-sp-meta { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-sp-link-btn { color:var(--au-accent); border-radius:var(--au-ui-radius-btn); }
        html[data-au-theme] .dsh-au-sp-link-btn:hover:not(:disabled) { background:var(--au-accent-soft); }
        html[data-au-theme] .dsh-au-sp-kbd { background:var(--au-surface2); border-color:var(--au-border-strong); border-radius:var(--au-ui-radius-kbd); color:var(--au-text-pill); box-shadow:none; }
        html[data-au-theme] .dsh-au-sp-input,
        html[data-au-theme] .dsh-au-sp-select,
        html[data-au-theme] .dsh-au-handoff-textarea { background:var(--au-surface-input); border-color:var(--au-border-input); border-radius:var(--au-ui-radius-field); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-handoff-textarea { background:var(--au-surface-card); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); }
        html[data-au-theme] .dsh-au-sp-ws-item { color:var(--au-sub); }
        html[data-au-theme] .dsh-au-sp-ws-item:hover:not(:disabled) { background:var(--au-surface2); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-sp-ws-item.is-selected { background:var(--au-accent-soft); border-color:color-mix(in srgb,var(--au-accent) 48%,var(--au-line-strong)); color:var(--au-ink); box-shadow:var(--au-shadow-chip); }
        html[data-au-theme] .dsh-au-sp-ws-path { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-sp-tag { background:var(--au-surface-pill); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-sp-tag.is-current { background:var(--au-accent); color:var(--au-on-accent); }
        html[data-au-theme] .dsh-au-sp-device-pill { background:var(--au-surface-card); border-color:var(--au-line-strong); border-radius:var(--au-ui-radius-btn); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-sp-device-pill:hover:not(:disabled) { border-color:var(--au-accent); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-sp-device-pill.is-selected { background:var(--au-accent-soft); border-color:var(--au-accent); color:var(--au-ink); box-shadow:var(--au-shadow-chip); }
        html[data-au-theme] .dsh-au-sp-model-chip { background:var(--au-surface2); border:1px solid var(--au-line); border-radius:var(--au-ui-radius-field); color:var(--au-ink); transition:var(--au-ui-transition-press), var(--au-ui-transition-state); }
        html[data-au-theme] .dsh-au-sp-model-chip:hover:not(:disabled) { background:var(--au-surface-card); border-color:var(--au-accent); box-shadow:var(--au-shadow-chip); }
        html[data-au-theme] .dsh-au-sp-model-chip:active:not(:disabled) { transform:scale(var(--au-ui-press-scale)); }
        html[data-au-theme] .dsh-au-sp-model-chip.is-selected { background:var(--au-accent-soft); border-color:var(--au-accent); box-shadow:var(--au-shadow-chip), var(--au-ui-card-inset); }
        html[data-au-theme] .dsh-au-sp-model-sub { color:var(--au-faint); }
        html[data-au-theme] .dsh-au-sp-effort-pill { background:var(--au-surface-pill); color:var(--au-sub); border-radius:var(--au-ui-radius-chip); padding:1px 6px; }
        html[data-au-theme] .dsh-au-sp-effort-bar { background:var(--au-surface2); border:1px solid var(--au-line); border-radius:var(--au-ui-radius-btn); padding:2px; }
        html[data-au-theme] .dsh-au-sp-effort-btn { border-radius:calc(var(--au-ui-radius-btn) - 2px); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-sp-effort-btn:hover:not(:disabled) { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-sp-route-pill { background:var(--au-surface-card); border-color:var(--au-line); border-radius:var(--au-ui-radius-chip); color:var(--au-ink); }
        html[data-au-theme] .dsh-au-sp-summary-foot { border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-git-toolbar { background:var(--au-surface-canvas); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-git-filter-pills { background:var(--au-surface2); border-color:var(--au-line); border-radius:var(--au-ui-radius-btn); }
        html[data-au-theme] .dsh-au-git-filter-pill { color:var(--au-sub); border-radius:calc(var(--au-ui-radius-btn) - 2px); }
        html[data-au-theme] .dsh-au-git-filter-pill.is-active { background:var(--au-surface-card); color:var(--au-ink); box-shadow:var(--au-shadow-chip); }
        html[data-au-theme] .dsh-au-git-body { background:var(--au-surface-canvas); }
        html[data-au-theme] .dsh-au-git-group { background:var(--au-surface-card); border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); box-shadow:var(--au-ui-card-shadow); }
        html[data-au-theme] .dsh-au-git-group-head { background:var(--au-surface2); border-bottom:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-git-repo-list { background:var(--au-surface-card); }
        html[data-au-theme] .dsh-au-git-repo { border-top:1px var(--au-ui-divider-style) var(--au-ui-divider-color); }
        html[data-au-theme] .dsh-au-git-repo:hover { background:var(--au-surface2); }
        html[data-au-theme] .dsh-au-git-repo-name,
        html[data-au-theme] .dsh-au-git-dir { color:var(--au-ink); }
        html[data-au-theme] .dsh-au-git-branch { background:var(--au-accent-soft); border-color:color-mix(in srgb,var(--au-accent) 42%,transparent); border-radius:var(--au-ui-radius-chip); color:var(--au-accent); }
        html[data-au-theme] .dsh-au-git-badge.is-clean,
        html[data-au-theme] .dsh-au-git-count.is-clean { background:var(--au-ok-soft); border-color:color-mix(in srgb,var(--au-ok) 38%,transparent); color:var(--au-ok); }
        html[data-au-theme] .dsh-au-git-badge.is-dirty,
        html[data-au-theme] .dsh-au-git-count.is-dirty { background:var(--au-warn-soft); border-color:color-mix(in srgb,var(--au-warn) 38%,transparent); color:var(--au-warn); }
        html[data-au-theme] .dsh-au-git-badge.is-unpushed,
        html[data-au-theme] .dsh-au-git-count.is-unpushed,
        html[data-au-theme] .dsh-au-git-metric-chip.is-unpushed { background:var(--au-info-soft); border-color:color-mix(in srgb,var(--au-info) 38%,transparent); color:var(--au-info); }
        html[data-au-theme] .dsh-au-git-badge.is-error,
        html[data-au-theme] .dsh-au-git-count.is-error { background:var(--au-danger-soft); border-color:color-mix(in srgb,var(--au-danger) 38%,transparent); color:var(--au-danger); }
        html[data-au-theme] .dsh-au-git-metric-chip { background:var(--au-surface2); border-color:var(--au-line); border-radius:var(--au-ui-radius-chip); color:var(--au-sub); }
        html[data-au-theme] .dsh-au-sp-skel,
        html[data-au-theme] .dsh-au-skel { border-radius:var(--au-ui-radius-field); background:linear-gradient(90deg,color-mix(in srgb,var(--au-surface2) 92%,var(--au-line)) 25%,color-mix(in srgb,var(--au-surface-pill) 78%,var(--au-line-strong)) 50%,color-mix(in srgb,var(--au-surface2) 92%,var(--au-line)) 75%); background-size:200% 100%; }
        @media (max-width:880px) {
          .dsh-au-handoff-body { display:flex; flex-direction:column; gap:14px; overflow-y:auto; overscroll-behavior:contain; }
          .dsh-au-handoff-left,
          .dsh-au-handoff-right { flex:0 0 auto; height:auto; overflow:visible; padding-right:0; }
          .dsh-au-handoff-left .dsh-au-sp-section:has(.dsh-au-sp-ws-card),
          .dsh-au-handoff-left .dsh-au-sp-section:has(.dsh-au-sp-model-card),
          .dsh-au-handoff-prompt-section { flex:0 0 auto; height:auto; min-height:auto; }
          .dsh-au-handoff-left .dsh-au-sp-ws-list { flex:0 0 auto; max-height:156px; min-height:84px; }
          .dsh-au-handoff-left .dsh-au-sp-model-card { flex:0 0 auto; height:auto; }
          .dsh-au-handoff-left .dsh-au-sp-model-grid { flex:0 0 auto; max-height:192px; overflow-y:auto; }
          .dsh-au-handoff-left .dsh-au-sp-catalog-list { flex:0 0 auto; max-height:184px; }
          .dsh-au-handoff-textarea,
          .dsh-au-handoff-md-preview { flex:0 0 auto; min-height:180px; max-height:320px; height:auto; }
        }
        @media (max-width:720px) {
          .dsh-au-git-content { display:block; overflow-y:auto; overscroll-behavior:contain; }
          .dsh-au-sp-launch-panel { max-height:none; overflow:visible; padding:12px 14px 0; }
          .dsh-au-sp-launch-scroll { overflow:visible; flex:0 0 auto; }
          .dsh-au-sp-launch-grid { grid-template-columns:1fr; gap:12px; }
          .dsh-au-sp-launch-grid .dsh-au-sp-ws-card,
          .dsh-au-sp-launch-grid .dsh-au-sp-model-card { height:auto; flex:0 0 auto; }
          .dsh-au-sp-launch-grid .dsh-au-sp-ws-list { flex:0 0 auto; max-height:148px; }
          .dsh-au-sp-launch-grid .dsh-au-sp-model-grid { flex:0 0 auto; max-height:188px; }
          .dsh-au-sp-launch-grid .dsh-au-sp-catalog-list { flex:0 0 auto; max-height:180px; }
          .dsh-au-sp-model-grid { grid-template-columns:1fr; }
          .dsh-au-sp-catalog-row { grid-template-columns:1fr; gap:6px; }
          .dsh-au-git-repo { grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"name branch" "right right"; gap:6px 10px; padding:10px 12px; }
          .dsh-au-git-repo-name { grid-area:name; font-weight:600; }
          .dsh-au-git-branch { grid-area:branch; justify-self:end; max-width:148px; }
          .dsh-au-git-repo-right { grid-area:right; justify-content:space-between; align-items:center; width:100%; gap:6px; }
          .dsh-au-git-body { overflow:visible; min-height:auto; padding:12px 14px 16px; }
          .dsh-au-git-toolbar { padding:10px 14px; }
          .dsh-au-git-head, .dsh-au-git-foot, .dsh-au-handoff-head, .dsh-au-handoff-foot { padding:10px 14px; }
        }
        @media (max-width:640px) {
          .dsh-au-modal-mask, .dsh-au-handoff-mask { padding:0; }
          .dsh-au-git-modal, .dsh-au-handoff-modal, .dsh-au-ext-modal { width:100vw; max-width:100vw; height:100dvh; max-height:100dvh; border-radius:0; border:0; }
        }
        @media (prefers-reduced-motion: reduce) {
          html[data-au-theme] .dsh-au-tab,
          html[data-au-theme] .dsh-au-icon-btn,
          html[data-au-theme] .dsh-au-btn,
          html[data-au-theme] .dsh-au-card-btn,
          html[data-au-theme] .dsh-au-wb-pill,
          html[data-au-theme] .dsh-au-wb-navbtn,
          html[data-au-theme] .dsh-au-wb-card,
          html[data-au-theme] .dsh-au-quota-card,
          html[data-au-theme] .dsh-au-theme-card,
          html[data-au-theme] .dsh-au-theme-option,
          html[data-au-theme] .dsh-au-theme-seg-btn,
          html[data-au-theme] .dsh-au-switch,
          html[data-au-theme] .dsh-au-cs-switch,
          html[data-au-theme] .dsh-au-model-shortcut-option { transition:none !important; transform:none !important; }
          /* 开关圆钮靠 translateX 定位开/关态，减弱动效时仅取消过渡动画，严禁清除 transform */
          html[data-au-theme] .dsh-au-switch-knob,
          html[data-au-theme] .dsh-au-cs-switch::after { transition:none !important; }
        }
      `;
    }
