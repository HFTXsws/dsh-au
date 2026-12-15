    function ensureStyles(sidebarLeadingInset = 0) {
      if (typeof document === 'undefined') return;
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.appendChild(style);
      }
      // 每次加载或 HMR 热更新时同步刷新样式：顶部常驻栏 + 舞台保活容器占满中心列剩余高度
      style.textContent = `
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
        .dsh-au-mobile-controls { display:flex; align-items:center; order:3; flex-shrink:0; -webkit-app-region:no-drag; }
        /* 双 class 才能压过后面的 .dsh-au-icon-btn { display:inline-flex }，否则桌面也会露出汉堡菜单。 */
        .dsh-au-icon-btn.dsh-au-mobile-menu { display:none; }
        .dsh-au-mobile-collapse { min-width:30px; width:30px; padding:0; }
        /* 以顶栏为悬浮菜单锚点；展开时不改变顶栏高度或远程舞台几何。 */
        .dsh-au-topbar.compact-mobile { position:relative; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:5px 8px; padding:5px 8px; min-height:38px; }
        .dsh-au-topbar.compact-mobile .dsh-au-mobile-controls { display:flex; order:0; gap:5px; }
        .dsh-au-topbar.compact-mobile .dsh-au-icon-btn.dsh-au-mobile-menu { display:inline-flex; }
        .dsh-au-topbar.compact-mobile .dsh-au-mobile-controls .dsh-au-icon-btn { min-width:44px; width:44px; height:44px; padding:0; }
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
        @media (prefers-reduced-motion: reduce) { .dsh-au-icon-btn { transition:none; } .dsh-au-toolbar-spin { animation:none; } }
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
        @media (prefers-reduced-motion: reduce) { .dsh-au-btn:active, .dsh-au-wb-pill:active { transform:none; } .dsh-au-svc-spinner { animation:none; border-top-color:#60a5fa; } }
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
        /* 设置分区沿用 DSH 设置页排版：大类可折叠，组内标题 + 说明 + 右侧开关，配色走 DSW 主题变量。 */
        .dsh-au-settings-page { display:flex; flex-direction:column; gap:2px; width:min(100%, 880px); padding:2px 0 28px; color:var(--dsw-alias-label-primary,#e5e7eb); }
        .dsh-au-settings-category + .dsh-au-settings-category { border-top:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-settings-category-toggle { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; gap:10px 12px; width:100%; margin:0; padding:13px 2px; border:0; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; -webkit-app-region:no-drag; }
        .dsh-au-settings-category-toggle:hover .dsh-au-settings-category-title { color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#7aaaff) 82%, #fff); }
        .dsh-au-settings-category-toggle:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#7aaaff); outline-offset:2px; border-radius:6px; }
        /* 大类标题用宿主强调蓝，和正文白字、右侧灰摘要分开。 */
        .dsh-au-settings-category-title { font-size:16px; font-weight:600; line-height:1.3; color:var(--dsw-alias-state-business-primary,#7aaaff); }
        .dsh-au-settings-category-hint { color:var(--dsw-alias-label-tertiary,#8b98ad); font-size:12px; line-height:1.4; white-space:nowrap; }
        .dsh-au-settings-category-toggle svg { width:16px; height:16px; color:var(--dsw-alias-label-secondary,#9ca3af); }
        .dsh-au-settings-category-body { display:flex; flex-direction:column; gap:14px; padding:0 2px 16px; }
        .dsh-au-settings-category-body[hidden] { display:none; }
        /* 大类标题承担分组；组内 h3 只留给读屏，避免和开关标题叠两层。 */
        .dsh-au-settings-category .dsh-au-settings-group > h3 { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
        .dsh-au-settings-group { display:flex; flex-direction:column; gap:10px; }
        .dsh-au-settings-group + .dsh-au-settings-group { padding-top:14px; border-top:1px solid var(--dsw-alias-border-l1,#262f40); }
        .dsh-au-settings-group h3 { margin:0; font-size:14px; font-weight:600; line-height:1.4; }
        .dsh-au-settings-row { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
        .dsh-au-settings-desc { margin:0; min-width:0; color:var(--dsw-alias-label-secondary,#9ca3af); font-size:13px; line-height:1.7; }
        .dsh-au-settings-title { display:block; margin:0 0 3px; color:var(--dsw-alias-label-primary,#e5e7eb); font-weight:600; }
        .dsh-au-settings-row > .dsh-au-switch,
        .dsh-au-settings-row > .dsh-au-cloud-sync-controls { margin-top:1px; }
        .dsh-au-settings-hint { margin:0; color:var(--dsw-alias-label-tertiary,#8b98ad); font-size:12px; line-height:1.6; font-variant-numeric:tabular-nums; }
        /* 条目固定四层：标题与开关一行，说明、注释、按钮各下一行。长按钮不再挤标题。 */
        .dsh-au-settings-item { display:flex; flex-direction:column; gap:4px; min-width:0; }
        .dsh-au-settings-item-head { display:flex; align-items:center; justify-content:space-between; gap:16px; min-width:0; }
        .dsh-au-settings-item-head .dsh-au-settings-title { min-width:0; margin:0; line-height:22px; }
        .dsh-au-settings-item-head > .dsh-au-switch { flex:0 0 auto; }
        .dsh-au-settings-item .dsh-au-settings-desc { margin:0; line-height:1.6; }
        /* 状态行用浅底和说明正文分开，避免两段灰字连成一段。 */
        .dsh-au-settings-item .dsh-au-settings-hint { margin:6px 0 0; padding:6px 10px; border-radius:6px; background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 6%, transparent); }
        .dsh-au-settings-item-extra { min-width:0; }
        .dsh-au-settings-item-actions { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:8px; margin-top:4px; }
        .dsh-au-settings-item-actions .dsh-au-btn { min-height:32px; padding:6px 12px; font-size:13px; font-weight:500; background:var(--dsw-alias-bg-layer-2,#2c2c2e); color:var(--dsw-alias-label-primary,#f9fafb); border-color:var(--dsw-alias-border-l2,#ffffff1f); }
        .dsh-au-settings-item-actions .dsh-au-btn:hover { border-color:var(--dsw-alias-state-business-primary,#7aaaff); background:var(--dsw-alias-interactive-bg-hover-solid,#353638); color:var(--dsw-alias-label-primary,#f9fafb); }
        .dsh-au-settings-item-actions .dsh-au-btn:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#7aaaff); outline-offset:2px; }
        .dsh-au-settings-group > .dsh-au-settings-item + .dsh-au-settings-item { margin-top:8px; }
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
        /* 全局自动云同步非阻塞 Toast 提示，兼容浅色与暗色主题 */
        .dsh-au-global-toast { position:fixed; right:20px; bottom:20px; z-index:2147483640; max-width:360px; min-width:240px; display:flex; align-items:flex-start; gap:10px; padding:12px 14px; border-radius:10px; border:1px solid var(--dsw-alias-border-primary,rgba(15,23,42,0.12)); border-left:4px solid var(--dsw-alias-border-primary,rgba(15,23,42,0.28)); background:var(--dsw-alias-bg-elevated,#ffffff); color:var(--dsw-alias-label-primary,#111827); box-shadow:0 12px 32px -6px rgba(15,23,42,0.18), 0 2px 8px rgba(15,23,42,0.08); box-sizing:border-box; animation:dshAuToastIn .22s cubic-bezier(0.16,1,0.3,1) both; }
        body[data-ds-dark-theme] .dsh-au-global-toast { border-color:var(--dsw-alias-border-primary,#2e3646); background:var(--dsw-alias-bg-elevated,#1a1f2c); color:var(--dsw-alias-label-primary,#f1f5f9); box-shadow:0 14px 36px -6px rgba(0,0,0,0.55), 0 2px 10px rgba(0,0,0,0.3); }
        .dsh-au-global-toast.is-ok { border-left-color:var(--dsw-alias-state-success-primary,#10b981); }
        .dsh-au-global-toast.is-warn { border-left-color:var(--dsw-alias-state-warn-primary,#f59e0b); }
        .dsh-au-global-toast-icon { flex:0 0 18px; width:18px; height:18px; margin-top:1px; border-radius:999px; display:inline-flex; align-items:center; justify-content:center; font-size:11px; font-weight:700; line-height:1; }
        .dsh-au-global-toast.is-ok .dsh-au-global-toast-icon { background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#10b981) 16%,transparent); color:var(--dsw-alias-state-success-primary,#10b981); }
        .dsh-au-global-toast.is-warn .dsh-au-global-toast-icon { background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 18%,transparent); color:var(--dsw-alias-state-warn-primary,#f59e0b); }
        .dsh-au-global-toast-body { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:3px; }
        .dsh-au-global-toast-title { font-size:13px; font-weight:600; line-height:1.4; color:var(--dsw-alias-label-primary,#111827); overflow-wrap:anywhere; }
        body[data-ds-dark-theme] .dsh-au-global-toast-title { color:var(--dsw-alias-label-primary,#f8fafc); }
        .dsh-au-global-toast-msg { font-size:12px; line-height:1.5; color:var(--dsw-alias-label-secondary,#475569); white-space:pre-wrap; overflow-wrap:anywhere; }
        body[data-ds-dark-theme] .dsh-au-global-toast-msg { color:var(--dsw-alias-label-secondary,#cbd5e1); }
        .dsh-au-global-toast-close { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; margin:-2px -4px 0 2px; padding:0; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary,#64748b); cursor:pointer; font-size:16px; line-height:1; transition:background-color .15s, color .15s; }
        body[data-ds-dark-theme] .dsh-au-global-toast-close { color:var(--dsw-alias-label-secondary,#94a3b8); }
        .dsh-au-global-toast-close:hover { background:var(--dsw-alias-interactive-bg-hover-solid,rgba(148,163,184,0.16)); color:var(--dsw-alias-label-primary,#111827); }
        body[data-ds-dark-theme] .dsh-au-global-toast-close:hover { color:var(--dsw-alias-label-primary,#f8fafc); }
        @keyframes dshAuToastIn { from { opacity:0; transform:translateY(10px) scale(0.98); } to { opacity:1; transform:translateY(0) scale(1); } }
        @media (prefers-reduced-motion: reduce) { .dsh-au-global-toast { animation:none; } }
        @media (max-width: 640px) { .dsh-au-global-toast { right:12px; left:12px; bottom:12px; max-width:none; min-width:0; } }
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
         .dsh-au-model-shortcut-dialog { width:min(540px,96vw); max-height:min(680px,90dvh); overflow-y:auto; padding:20px; border:1px solid rgba(255,255,255,0.1); border-radius:16px; background:linear-gradient(180deg, rgba(24,28,40,0.95) 0%, rgba(15,18,26,0.97) 100%); backdrop-filter:blur(28px) saturate(180%); -webkit-backdrop-filter:blur(28px) saturate(180%); color:var(--dsw-alias-label-primary,#f1f5f9); box-shadow:0 32px 72px -12px rgba(0,0,0,0.78), 0 0 0 1px rgba(255,255,255,0.08), inset 0 1px 0 rgba(255,255,255,0.15); animation:dsh-au-model-shortcut-in .2s cubic-bezier(0.16,1,0.3,1) both; }
         .dsh-au-model-shortcut-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding-bottom:14px; border-bottom:1px solid rgba(255,255,255,0.06); margin-bottom:12px; }
         .dsh-au-model-shortcut-head-info { display:flex; flex-direction:column; gap:3px; }
         .dsh-au-model-shortcut-dialog h3 { margin:0; font-size:17px; font-weight:600; letter-spacing:-0.01em; color:var(--dsw-alias-label-primary,#f8fafc); }
         .dsh-au-model-shortcut-keyhints { display:flex; align-items:center; gap:6px; padding:4px 9px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.07); color:var(--dsw-alias-label-tertiary,#94a3b8); font-size:11px; white-space:nowrap; user-select:none; }
         .dsh-au-model-shortcut-keyhint { display:inline-flex; align-items:center; gap:4px; }
         .dsh-au-model-shortcut-keyhint kbd { display:inline-block; padding:1px 5px; min-width:16px; border:1px solid rgba(255,255,255,0.14); border-radius:4px; background:rgba(255,255,255,0.08); color:var(--dsw-alias-label-primary,#f1f5f9); font:11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace; font-weight:600; text-align:center; box-shadow:0 1px 1px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.15); }
         .dsh-au-model-shortcut-keyhint-dot { opacity:0.35; }
         .dsh-au-model-shortcut-desc { margin:0; color:var(--dsw-alias-label-secondary,#94a3b8); font-size:12.5px; line-height:1.5; }
         .dsh-au-model-shortcut-options { display:flex; flex-direction:column; gap:4px; }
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
         .dsh-au-model-shortcut-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:14px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); }
         .dsh-au-model-shortcut-foot-tip { font-size:11.5px; color:var(--dsw-alias-label-tertiary,#94a3b8); }
         .dsh-au-model-shortcut-close-btn { padding:5px 12px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); color:var(--dsw-alias-label-secondary,#cbd5e1); font-size:12px; transition:all .15s ease; }
         .dsh-au-model-shortcut-close-btn:hover { background:rgba(255,255,255,0.08); border-color:rgba(255,255,255,0.2); color:#fff; }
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
        .dsh-au-menu-ws-group-heading {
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
          display:flex; align-items:center; gap:6px; width:100%; height:30px; margin:6px 0 2px; padding:0 8px;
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
        .dsh-au-ws-device-group-wrap { position:relative; display:flex; align-items:center; width:100%; height:30px; margin:6px 0 2px; border-radius:var(--dsw-radius-md,8px); transition:background-color .12s ease; box-sizing:border-box; }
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
        .dsh-au-sp-ws-list, .dsh-au-git-body, .dsh-au-git-content, .dsh-au-sp-launch-panel, .dsh-au-handoff-body { scrollbar-width:thin; scrollbar-color:var(--dsh-au-sp-sb-thumb) transparent; }
        .dsh-au-sp-ws-list::-webkit-scrollbar, .dsh-au-git-body::-webkit-scrollbar, .dsh-au-git-content::-webkit-scrollbar, .dsh-au-sp-launch-panel::-webkit-scrollbar, .dsh-au-handoff-body::-webkit-scrollbar { width:6px; height:6px; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-track, .dsh-au-git-body::-webkit-scrollbar-track, .dsh-au-git-content::-webkit-scrollbar-track, .dsh-au-sp-launch-panel::-webkit-scrollbar-track, .dsh-au-handoff-body::-webkit-scrollbar-track { background:transparent; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-thumb, .dsh-au-git-body::-webkit-scrollbar-thumb, .dsh-au-git-content::-webkit-scrollbar-thumb, .dsh-au-sp-launch-panel::-webkit-scrollbar-thumb, .dsh-au-handoff-body::-webkit-scrollbar-thumb { background:var(--dsh-au-sp-sb-thumb); border-radius:999px; border:1px solid transparent; background-clip:padding-box; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-thumb:hover, .dsh-au-git-body::-webkit-scrollbar-thumb:hover, .dsh-au-git-content::-webkit-scrollbar-thumb:hover, .dsh-au-sp-launch-panel::-webkit-scrollbar-thumb:hover, .dsh-au-handoff-body::-webkit-scrollbar-thumb:hover { background:var(--dsh-au-sp-sb-thumb-hover); background-clip:padding-box; }
        .dsh-au-sp-ws-list::-webkit-scrollbar-button, .dsh-au-git-body::-webkit-scrollbar-button, .dsh-au-git-content::-webkit-scrollbar-button, .dsh-au-sp-launch-panel::-webkit-scrollbar-button, .dsh-au-handoff-body::-webkit-scrollbar-button { display:none; width:0; height:0; }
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
        .dsh-au-handoff-toast { position:fixed; right:20px; bottom:20px; z-index:10020; max-width:380px; display:flex; align-items:center; gap:9px; padding:10px 14px; border-radius:var(--dsh-au-sp-r-card); border:1px solid var(--dsh-au-sp-border-2); border-left:3px solid var(--dsh-au-sp-clean-fg); background:var(--dsh-au-sp-bg-1); color:var(--dsh-au-sp-text-1); box-shadow:var(--dsh-au-sp-shadow-modal); font-size:12.5px; font-weight:500; animation:dsh-au-sp-panel-in .18s var(--dsh-au-sp-ease) both; }
        .dsh-au-handoff-toast.is-info { border-left-color:var(--dsh-au-sp-accent); }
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
          .dsh-au-git-modal, .dsh-au-handoff-modal { width:100vw; max-height:100dvh; height:100dvh; border-radius:0; border:0; }
        }
        @media (prefers-reduced-motion:reduce) {
          .dsh-au-sp-btn, .dsh-au-sp-device-pill, .dsh-au-sp-ws-item, .dsh-au-sp-model-chip, .dsh-au-sp-effort-btn, .dsh-au-sp-catalog-drawer, .dsh-au-sp-launch-panel, .dsh-au-sp-skel, .dsh-au-skel, .dsh-au-git-filter-pill, .dsh-au-git-collapse, .dsh-au-git-collapse svg, .dsh-au-git-repo, .dsh-au-git-add-drawer, .dsh-au-handoff-mask, .dsh-au-handoff-toast { animation:none !important; transition:none !important; }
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
        .dsh-au-recent-action-btn.is-export:hover { background:var(--dsw-alias-state-business-tertiary,rgba(65,118,230,.14)); color:var(--dsw-alias-state-business-primary,#2563eb); }
        body[data-ds-dark-theme] .dsh-au-recent-action-btn.is-export:hover { background:rgba(59,130,246,.20); color:#93c5fd; }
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
          .dsh-au-recent-section, .dsh-au-recent-chevron, .dsh-au-recent-item, .dsh-au-recent-action-btn, .dsh-au-recent-pin-btn, .dsh-au-recent-dot-fallback { animation:none !important; transition:none !important; }
        }
      `;
    }

