#!/usr/bin/env node
/**
 * Au 设计系统 v0.1.11 双维主题（2 套风格 × 明暗模式）完整预览与截图导出脚本（零三方依赖）。
 * 加载真实 client/client.js 全部生产样式（含 au-tokens.css + au-components.css + dsh-au 样式）、
 * 受管按需裁剪 L1 SVG Sprite（AU_DESIGN_ICONS_SVG）与真实 14c-plain-report.js 渲染器，
 * 输出 4 份独立主题验收 HTML、1 份双维实时交互体验页，并调用无头浏览器截出 1440x1200 PNG。
 *
 * 用法：
 *   node scripts/preview-au-themes.mjs --out-dir <目录> [--html-only] [--shots-dir <png目录>]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BUNDLE_PATH = path.join(REPO_ROOT, 'client', 'client.js');

const FAMILIES = [
  { id: 'dsh', label: 'DSH 风格', shortLabel: 'DSH', trait: '原生留白', desc: '原生极简留白与石墨炭灰' },
  { id: 'journal', label: '手账', shortLabel: '手账', trait: '纸感胶囊', desc: '暖纸点阵与全胶囊虚线' },
];

const SCHEME_MODES = [
  { id: 'auto', label: '跟随宿主' },
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
];

const THEMES = [
  { id: 'journal-light', family: 'journal', scheme: 'light', label: '手账浅', fullLabel: '手账 · 浅色', tag: '纸感胶囊', swatches: ['#FFF9F0', '#FFFFFF', '#8FB07A', '#6F86C9'] },
  { id: 'journal-dark', family: 'journal', scheme: 'dark', label: '手账深', fullLabel: '手账 · 深色', tag: '纸感胶囊', swatches: ['#1A1614', '#25201C', '#9AC084', '#8AA4E6'] },
  { id: 'dsh-light', family: 'dsh', scheme: 'light', label: 'DSH 浅', fullLabel: 'DSH 风格 · 浅色', tag: '原生留白', swatches: ['#FFFFFF', '#F5F6F7', '#0F1115', '#4176E6'] },
  { id: 'dsh-dark', family: 'dsh', scheme: 'dark', label: 'DSH 深', fullLabel: 'DSH 风格 · 深色', tag: '原生留白', swatches: ['#151517', '#232324', '#F9FAFB', '#7AAAFF'] },
];

function getSwatches(familyId, scheme) {
  return THEMES.find((item) => item.family === familyId && item.scheme === scheme)?.swatches || ['#FFFFFF', '#F5F6F7', '#0F1115', '#4176E6'];
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RETURN_ANCHOR = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createStaticRenderHarness({ defaultExpandAll = true } = {}) {
  let states = [];
  let cursor = 0;
  function createElement(type, props, ...children) {
    const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true);
    if (typeof type === 'function') {
      return type({ ...(props || {}), children: flat.length === 1 ? flat[0] : (flat.length > 1 ? flat : undefined) });
    }
    return { type, props: props || {}, children: flat };
  }
  function useState(init) {
    const idx = cursor++;
    if (!(idx in states)) {
      let val = typeof init === 'function' ? init() : init;
      if (defaultExpandAll && val instanceof Set && val.size === 0) {
        val = new Set(['item-0', 'item-1', 'item-2']);
      }
      states[idx] = val;
    }
    return [states[idx], (next) => { states[idx] = typeof next === 'function' ? next(states[idx]) : next; }];
  }
  function useRef(init) {
    const idx = cursor++;
    if (!(idx in states)) states[idx] = { current: init };
    return states[idx];
  }
  return {
    Fragment: Symbol('Fragment'),
    createElement,
    useState,
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef,
    renderHtml(Component, props) {
      states = [];
      cursor = 0;
      return nodeToHtml(Component(props || {}));
    },
  };
}

function nodeToHtml(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return escHtml(node);
  if (Array.isArray(node)) return node.map(nodeToHtml).join('');
  if (typeof node !== 'object' || !node.type) return '';
  if (typeof node.type === 'symbol') return (node.children || []).map(nodeToHtml).join('');
  const tag = String(node.type);
  const attrs = [];
  for (const [k, v] of Object.entries(node.props || {})) {
    if (v === undefined || v === null || v === false || k === 'children' || k === 'key' || k === 'ref' || k.startsWith('on')) continue;
    if (k === 'style' && typeof v === 'object') {
      const cssText = Object.entries(v)
        .filter(([, sv]) => sv !== undefined && sv !== null && sv !== '')
        .map(([sk, sv]) => `${sk.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${sv}`)
        .join(';');
      if (cssText) attrs.push(`style="${escHtml(cssText)}"`);
      continue;
    }
    const attrName = k === 'className' ? 'class' : (k === 'strokeWidth' ? 'stroke-width' : (k === 'strokeLinecap' ? 'stroke-linecap' : (k === 'strokeLinejoin' ? 'stroke-linejoin' : k)));
    if (v === true) attrs.push(attrName);
    else attrs.push(`${attrName}="${escHtml(v)}"`);
  }
  const open = attrs.length > 0 ? `<${tag} ${attrs.join(' ')}>` : `<${tag}>`;
  if (VOID_TAGS.has(tag)) return open;
  return `${open}${(node.children || []).map(nodeToHtml).join('')}</${tag}>`;
}

function loadProductionAssets() {
  const bundleCode = readFileSync(BUNDLE_PATH, 'utf8');
  if (!bundleCode.includes(RETURN_ANCHOR)) {
    throw new Error('client/client.js 缺少标准导出锚点，请先运行 npm run build:client');
  }
  const harness = createStaticRenderHarness({ defaultExpandAll: true });
  const styles = new Map();
  const fakeDoc = {
    getElementById: (id) => styles.get(id) || null,
    createElement: () => ({ id: '', textContent: '' }),
    head: { appendChild: (el) => { if (el?.id) styles.set(el.id, el); return el; } },
    documentElement: {
      setAttribute() {},
      hasAttribute() { return false; },
      appendChild: (el) => { if (el?.id) styles.set(el.id, el); return el; },
    },
    body: { hasAttribute() { return false; } },
  };
  const fakeWin = {
    name: '',
    innerWidth: 1440,
    innerHeight: 1200,
    navigator: { userAgent: 'Mozilla/5.0' },
    addEventListener() {},
    removeEventListener() {},
    __ModuleLoader__: { load: (def) => { fakeWin.__def = def; } },
  };
  const patched = bundleCode
    .replace('helpers: {\n          isMobileViewport,', 'helpers: {\n          ensureMobileStyles,\n          isMobileViewport,')
    .replace('helpers: {\n                extractCodeBlockText,', 'helpers: {\n                ensureSessionHandoffStyles,\n                extractCodeBlockText,')
    .replace(
      RETURN_ANCHOR,
      "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers, ensureStyles, plainReportClient, sessionHandoffClient, publishFeatures, AU_DESIGN_ICONS_SVG, icons: { AuManagedIcon, PluginIcon, ServicesIcon, CommandMenuIcon, RemoteListIcon, AddRemoteIcon, ThemeIcon, DeviceBarChevron, StarIcon, SidebarWorkbenchIcon } };",
    );
  new Function('window', 'document', 'navigator', patched)(fakeWin, fakeDoc, fakeWin.navigator);
  const mod = fakeWin.__def.factory((id) => {
    if (id === 'react') return harness;
    if (id === 'react-dom') return { createPortal: (el) => el };
    throw new Error(`Unexpected dependency: ${id}`);
  });
  mod.publishFeatures({ plainReportCard: true, loaded: true });
  mod.ensureStyles();
  mod.sessionHandoffClient.helpers.ensureSessionHandoffStyles?.(fakeDoc);
  mod.plainReportClient.ensureStyles();
  mod.mobile.ensureMobileStyles();

  const cssBlocks = ['dsh-au-style', 'dsh-au-handoff-style', 'dsh-au-plain-report-style', 'dsh-au-mobile-style']
    .map((id) => `/* === ${id} === */\n${styles.get(id)?.textContent || ''}`)
    .join('\n\n');

  const icons = {
    plugin: harness.renderHtml(mod.icons.PluginIcon),
    services: harness.renderHtml(mod.icons.ServicesIcon),
    commandMenu: harness.renderHtml(mod.icons.CommandMenuIcon),
    remoteList: harness.renderHtml(mod.icons.RemoteListIcon),
    addRemote: harness.renderHtml(mod.icons.AddRemoteIcon),
    theme: harness.renderHtml(mod.icons.ThemeIcon),
    chevronUp: harness.renderHtml(mod.icons.DeviceBarChevron, { expanded: true }),
    star: harness.renderHtml(mod.icons.StarIcon),
    workbench: harness.renderHtml(mod.icons.SidebarWorkbenchIcon, { size: 16 }),
    clock: harness.renderHtml(mod.icons.AuManagedIcon, { id: 'auTimer', size: 14 }),
    chevronRight: harness.renderHtml(mod.icons.AuManagedIcon, { id: 'navChevronRight', size: 10 }),
    pin: harness.renderHtml(mod.icons.AuManagedIcon, { id: 'actionPin', size: 11 }),
  };

  const noop = () => true;
  const stepsHtml = harness.renderHtml(mod.plainReportClient.StepsFenceLayer, {
    lang: 'au-steps',
    code: '标题：预计 3 步 · 全部完成\n\n1. [x] 同步 Au 设计系统 v0.1.11 受管产物与受管图标库\n2. [x] 重构主题运行时与顶栏/设置页为「2 套风格 × 明暗模式」双维分离交互\n3. [x] 跑通单测并生成 2 套主题浅/深 1440×1200 验货截图与双维交互体验页',
    openFile: noop,
  });
  const stepNoteHtml = harness.renderHtml(mod.plainReportClient.StepNoteFenceLayer, {
    lang: 'au-step',
    code: [
      '第 1 步完成：v0.1.11 受管组件 CSS 与按需裁剪图标 Sprite 已同步',
      '第 2 步完成：支持「DSH 风格 / 手账 + 跟随宿主」昼夜自动切换，并兼容旧偏好平滑回退',
    ].join('\n'),
    openFile: noop,
  });
  const reportHtml = harness.renderHtml(mod.plainReportClient.FenceLayer, {
    lang: 'au-report',
    code: [
      '标题：Au 设计系统 v0.1.11 双维主题重构验收结论',
      '模式：done',
      '- **顶栏主题浮层与设置页外观已彻底升级为「2 套风格 × 明暗模式」双维分离交互**，产物见 [client.js](<client/client.js>)',
      '  > **具体改了哪**：拆分为上方「明暗模式」三段凹槽条（跟随宿主 / 浅色 / 深色）+ 下方 2 张风格大卡片（DSH 风格 / 手账），实时跟随当前生效明暗展示色板。',
      '  > **实测结果**：支持 `journal:auto` / `dsh:auto`，选「手账 + 跟随宿主」即可白天手账浅、晚上手账深，并平滑回退旧版蓝科技偏好。',
      '  > **未覆盖盲区**：极旧内核浏览器对 color-mix 的降级需在实际宿主版本复核。',
      '  > **风险提醒**：client/au-design-managed 目录为只读受管产物，禁止手改。',
      '  ? **1. 双维分离交互与 2 张风格大卡片的层次节奏是否符合预期？**',
      '    - **A（推荐）**：确认双维交互，保持 2 套风格 × 3 档明暗独立控制',
      '    - **B**：继续微调卡片高度或浮层间距',
    ].join('\n'),
    openFile: noop,
  });
  const optionsHtml = harness.renderHtml(mod.plainReportClient.OptionsFenceLayer, {
    lang: 'au-options',
    code: [
      '标题：下一步',
      '2. 验货 2 套主题浅/深截图与双维交互体验页后如何推进？',
      '- **A（推荐）**：确认定稿并汇报改动路径与实测结果',
      '- **B**：继续微调某套风格的细节或对比度',
      '> 点击选项直接上屏输入框，5 秒内再点直接发送。',
    ].join('\n'),
    openFile: noop,
  });

  return {
    cssBlocks,
    iconsSvg: mod.AU_DESIGN_ICONS_SVG || '',
    icons,
    stepsHtml,
    stepNoteHtml,
    reportHtml,
    optionsHtml,
  };
}

function buildThemeHtml(theme, assets, { interactive = false } = {}) {
  const { icons } = assets;
  const initialSchemeMode = interactive ? 'auto' : theme.scheme;
  const initialHostDark = interactive ? false : (theme.scheme === 'light');
  const initialPref = initialSchemeMode === 'auto'
    ? (theme.family === 'dsh' ? 'auto' : `${theme.family}:auto`)
    : theme.id;
  const schemeText = theme.scheme === 'dark' ? '深色' : '浅色';
  const hostSchemeText = initialHostDark ? '深色' : '浅色';
  const activeFamilyMeta = FAMILIES.find((f) => f.id === theme.family) || FAMILIES[0];

  const schemeSegButtonsHtml = SCHEME_MODES.map((mode) => `
    <button type="button" role="radio" aria-checked="${mode.id === initialSchemeMode}" class="dsh-au-theme-seg-btn${mode.id === initialSchemeMode ? ' is-active' : ''}" data-theme-scheme-mode="${mode.id}">${escHtml(mode.label)}</button>`).join('');

  const themeMenuFamiliesHtml = FAMILIES.map((fam) => {
    const sw = getSwatches(fam.id, theme.scheme);
    const active = fam.id === theme.family;
    return `<button type="button" role="radio" aria-checked="${active}" class="dsh-au-theme-option${active ? ' is-active' : ''}" data-theme-family="${fam.id}"><span class="dsh-au-theme-opt-main"><span class="dsh-au-theme-opt-title">${escHtml(fam.label)}</span><span class="dsh-au-theme-opt-sub">${escHtml(fam.desc)}</span></span><span class="dsh-au-theme-swatches"><span class="dsh-au-theme-swatch" data-swatch-role="bg" style="background:${sw[0]}"></span><span class="dsh-au-theme-swatch" data-swatch-role="accent" style="background:${sw[2]}"></span><span class="dsh-au-theme-swatch" data-swatch-role="accent2" style="background:${sw[3]}"></span></span></button>`;
  }).join('');

  const themeCardsHtml = FAMILIES.map((fam) => {
    const sw = getSwatches(fam.id, theme.scheme);
    const active = fam.id === theme.family;
    return `
    <button type="button" role="radio" aria-checked="${active}" class="dsh-au-theme-card${active ? ' is-active' : ''}" data-theme-family="${fam.id}">
      <div class="dsh-au-theme-card-preview" data-preview-family="${fam.id}" data-preview-scheme="${theme.scheme}" style="background-color:${sw[0]}">
        <span class="dsh-au-theme-card-preview-pill" style="background:${sw[1]};border:1px solid ${sw[2]}"></span>
        <span class="dsh-au-theme-card-preview-bars"><span class="dsh-au-theme-card-preview-dot" data-dot-role="accent" style="background:${sw[2]}"></span><span class="dsh-au-theme-card-preview-dot" data-dot-role="accent2" style="background:${sw[3]}"></span></span>
      </div>
      <div class="dsh-au-theme-card-head"><span class="dsh-au-theme-card-name">${escHtml(fam.label)}</span><span class="dsh-au-theme-card-badge">${active ? '当前' : schemeText}</span></div>
      <span class="dsh-au-theme-card-desc">${escHtml(fam.desc)}</span>
      <div class="dsh-au-theme-card-foot"><span class="dsh-au-theme-card-trait">${escHtml(fam.trait)}</span><span class="dsh-au-theme-card-scheme-tag">${escHtml(fam.shortLabel)} · ${schemeText}</span></div>
    </button>`;
  }).join('');

  const interactiveControls = interactive ? `
    <div class="preview-switcher">
      <div class="dsh-au-theme-seg preview-top-seg" role="radiogroup" aria-label="设计风格">
        ${FAMILIES.map((fam) => `<button type="button" role="radio" aria-checked="${fam.id === theme.family}" class="dsh-au-theme-seg-btn${fam.id === theme.family ? ' is-active' : ''}" data-theme-family="${fam.id}">${escHtml(fam.label)}</button>`).join('')}
      </div>
      <div class="dsh-au-theme-seg preview-top-seg" role="radiogroup" aria-label="明暗模式">
        ${schemeSegButtonsHtml}
      </div>
      <label class="preview-host-toggle"><input type="checkbox" id="toggle-host-dark"${initialHostDark ? ' checked' : ''}><span>模拟暗色宿主</span></label>
    </div>` : `<span>${theme.scheme === 'light' ? '跨极性校验：暗色宿主 body[data-ds-dark-theme] 下浅色独立主题零穿透' : '深色独立主题：双风格底纹/零底纹、圆角阶梯、柔和选中边框与低眩光层次校验'}</span>`;

  const interactiveScript = interactive ? `
<script>
(() => {
  const FAMILIES = ${JSON.stringify(FAMILIES)};
  const THEMES = ${JSON.stringify(THEMES)};
  const root = document.documentElement;
  const body = document.body;
  const titleBadge = document.getElementById('preview-theme-title');
  const hostToggle = document.getElementById('toggle-host-dark');
  const popHeadMeta = document.getElementById('preview-pop-head-meta');
  const popHostMeta = document.getElementById('preview-pop-host-meta');
  const popPaletteMeta = document.getElementById('preview-pop-palette-meta');
  const settingsModeDesc = document.getElementById('preview-settings-mode-desc');
  const termActiveLine = document.getElementById('preview-term-active-line');
  let state = { family: ${JSON.stringify(theme.family)}, schemeMode: ${JSON.stringify(initialSchemeMode)}, hostDark: ${JSON.stringify(initialHostDark)} };

  function swatchesFor(familyId, scheme) {
    return (THEMES.find((t) => t.family === familyId && t.scheme === scheme) || THEMES[0]).swatches;
  }

  function renderState() {
    const scheme = state.schemeMode === 'auto' ? (state.hostDark ? 'dark' : 'light') : state.schemeMode;
    const themeId = state.family + '-' + scheme;
    const pref = state.schemeMode === 'auto' ? (state.family === 'dsh' ? 'auto' : state.family + ':auto') : themeId;
    const famMeta = FAMILIES.find((f) => f.id === state.family) || FAMILIES[0];
    const schemeZh = scheme === 'dark' ? '深色' : '浅色';
    const hostZh = state.hostDark ? '深色' : '浅色';

    root.setAttribute('data-au-theme', themeId);
    root.setAttribute('data-au-theme-family', state.family);
    root.setAttribute('data-au-theme-scheme', scheme);
    root.setAttribute('data-au-theme-scheme-mode', state.schemeMode);
    root.setAttribute('data-au-theme-pref', pref);

    if (state.hostDark) body.setAttribute('data-ds-dark-theme', '');
    else body.removeAttribute('data-ds-dark-theme');

    if (titleBadge) {
      titleBadge.textContent = famMeta.label + ' · ' + (state.schemeMode === 'auto' ? ('跟随宿主（' + schemeZh + '）') : schemeZh) + ' · ' + pref;
    }
    if (popHeadMeta) {
      popHeadMeta.textContent = state.schemeMode === 'auto' ? ('跟随宿主 · ' + schemeZh) : (schemeZh + '生效');
    }
    if (popHostMeta) popHostMeta.textContent = '宿主' + hostZh;
    if (popPaletteMeta) popPaletteMeta.textContent = schemeZh + '色板';
    if (settingsModeDesc) {
      settingsModeDesc.textContent = state.schemeMode === 'auto'
        ? ('当前宿主为' + hostZh + '，已自动生效「' + famMeta.label + ' · ' + schemeZh + '」，随宿主昼夜实时切换。')
        : ('当前宿主为' + hostZh + '，已锁定' + schemeZh + '模式（不受宿主明暗影响）。');
    }
    if (termActiveLine) {
      termActiveLine.textContent = '[info] Au v0.1.11 dual-axis theme active: ' + themeId + ' (pref=' + pref + ')';
    }

    document.querySelectorAll('[data-theme-scheme-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-theme-scheme-mode') === state.schemeMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    document.querySelectorAll('[data-theme-family]').forEach((btn) => {
      const famId = btn.getAttribute('data-theme-family');
      const active = famId === state.family;
      const meta = FAMILIES.find((f) => f.id === famId) || FAMILIES[0];
      const sw = swatchesFor(famId, scheme);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));

      if (btn.classList.contains('dsh-au-theme-option')) {
        const bgDot = btn.querySelector('[data-swatch-role="bg"]');
        const acDot = btn.querySelector('[data-swatch-role="accent"]');
        const ac2Dot = btn.querySelector('[data-swatch-role="accent2"]');
        if (bgDot) bgDot.style.background = sw[0];
        if (acDot) acDot.style.background = sw[2];
        if (ac2Dot) ac2Dot.style.background = sw[3];
      }
      if (btn.classList.contains('dsh-au-theme-card')) {
        const preview = btn.querySelector('.dsh-au-theme-card-preview');
        const pill = btn.querySelector('.dsh-au-theme-card-preview-pill');
        const dot1 = btn.querySelector('[data-dot-role="accent"]');
        const dot2 = btn.querySelector('[data-dot-role="accent2"]');
        const badge = btn.querySelector('.dsh-au-theme-card-badge');
        const schemeTag = btn.querySelector('.dsh-au-theme-card-scheme-tag');
        if (preview) {
          preview.style.backgroundColor = sw[0];
          preview.setAttribute('data-preview-scheme', scheme);
        }
        if (pill) {
          pill.style.background = sw[1];
          pill.style.borderColor = sw[2];
        }
        if (dot1) dot1.style.background = sw[2];
        if (dot2) dot2.style.background = sw[3];
        if (badge) badge.textContent = active ? '当前' : schemeZh;
        if (schemeTag) schemeTag.textContent = meta.shortLabel + ' · ' + schemeZh;
      }
    });
  }

  document.addEventListener('click', (ev) => {
    const famBtn = ev.target.closest?.('[data-theme-family]');
    if (famBtn) {
      state = { ...state, family: famBtn.getAttribute('data-theme-family') };
      renderState();
      return;
    }
    const modeBtn = ev.target.closest?.('[data-theme-scheme-mode]');
    if (modeBtn) {
      state = { ...state, schemeMode: modeBtn.getAttribute('data-theme-scheme-mode') };
      renderState();
      return;
    }
    const sw = ev.target.closest?.('.dsh-au-switch');
    if (sw) sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    const seg = ev.target.closest?.('.dsh-au-cloud-sync-seg-btn');
    if (seg && seg.parentElement) {
      seg.parentElement.querySelectorAll('.dsh-au-cloud-sync-seg-btn').forEach((el) => el.classList.toggle('is-active', el === seg));
    }
  });
  hostToggle?.addEventListener('change', () => {
    state = { ...state, hostDark: Boolean(hostToggle.checked) };
    renderState();
  });
  renderState();
})();
</script>` : '';

  return `<!DOCTYPE html>
<html lang="zh-CN" data-au-theme="${theme.id}" data-au-theme-scheme="${theme.scheme}" data-au-theme-scheme-mode="${initialSchemeMode}" data-au-theme-family="${theme.family}" data-au-theme-pref="${initialPref}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>dsh-au · ${interactive ? 'Au 设计系统 v0.1.11 双维主题交互验货台' : `${escHtml(theme.fullLabel)} (${theme.id})`}</title>
<style>
* { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0;
  width: ${interactive ? '100%' : '1440px'};
  min-width: ${interactive ? '1280px' : '1440px'};
  min-height: 1200px;
  background-color: var(--au-bg);
  background-image: var(--au-ui-surface-texture);
  background-size: var(--au-ui-surface-texture-size);
  color: var(--au-ink);
  font-family: var(--au-font-sans);
}
.preview-shell { display: flex; flex-direction: column; min-height: 1200px; }
.preview-topbar-wrap { position: relative; }
.preview-grid { display: grid; grid-template-columns: 286px 460px 1fr; gap: 14px; padding: 12px 16px 16px; align-items: start; }
.preview-col { display: flex; flex-direction: column; gap: 11px; min-width: 0; }
.preview-panel { background: var(--au-sidebar); border: var(--au-ui-card-border); border-radius: var(--au-ui-radius-card); padding: 9px; box-shadow: var(--au-ui-card-shadow); }
.preview-code-card { background: var(--au-panel); border: var(--au-ui-card-border); border-radius: var(--au-ui-radius-card); overflow: hidden; box-shadow: var(--au-ui-card-shadow); }
.preview-code-head { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: var(--au-surface2); border-bottom: 1px var(--au-ui-divider-style) var(--au-ui-divider-color); font-size: 11.5px; color: var(--au-sub); }
.preview-code-pre { margin: 0; padding: 9px 12px; background: var(--dsh-au-log-bg); color: var(--dsh-au-log-fg); font: 11.5px/1.5 var(--au-font-mono); overflow: hidden; }
.preview-wb-inline { width: 100% !important; height: 590px !important; max-width: none !important; max-height: none !important; }
.preview-wb-inline .dsh-au-wb-body { grid-template-columns: 152px 1fr !important; grid-template-rows: 1fr auto; }
.preview-wb-inline .dsh-au-wb-nav { grid-row: 1 / span 2; }
.preview-wb-inline .dsh-au-wb-inspector { grid-column: 2; border-left: 0; border-top: 1px var(--au-ui-divider-style) var(--au-ui-divider-color); max-height: 235px; }
.preview-wb-inline .dsh-au-wb-grid { grid-template-columns: 1fr 1fr; }
.preview-settings-card { padding: 12px 14px; border: var(--au-ui-card-border); border-radius: var(--au-ui-radius-modal); box-shadow: var(--au-ui-card-shadow); display: flex; flex-direction: column; gap: 10px; }
.preview-settings-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.preview-toast-static { position: static !important; max-width: none !important; min-width: 0 !important; animation: none !important; }
.preview-theme-pop-inline { position: static !important; width: 100% !important; max-width: none !important; min-width: 0 !important; }
.preview-tag-strip { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 16px; background: var(--au-surface2); border-bottom: 1px var(--au-ui-divider-style) var(--au-ui-divider-color); font-size: 12px; color: var(--au-sub); }
.preview-tag-strip strong { color: var(--au-ink); }
.preview-switcher { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.preview-top-seg { min-width: 210px; }
.preview-host-toggle { display: inline-flex; align-items: center; gap: 5px; margin-left: 4px; font-size: 11.5px; color: var(--au-sub); cursor: pointer; user-select: none; }
${assets.cssBlocks}
</style>
</head>
<body${initialHostDark ? ' data-ds-dark-theme' : ''}>
${assets.iconsSvg}
<div class="preview-shell">
  <div class="preview-tag-strip">
    <span><strong>Au 设计系统 v0.1.11 · <span id="preview-theme-title">${escHtml(theme.fullLabel)} · ${initialPref}</span></strong>（2 套风格 × 明暗模式双维分离）</span>
    ${interactiveControls}
  </div>
  <div class="preview-topbar-wrap">
    <header class="dsh-au-topbar">
      <div class="dsh-au-tabs">
        <button type="button" class="dsh-au-tab active"><span class="dsh-au-dot idle"></span><span class="dsh-au-tab-name">mac-studio</span><span class="dsh-au-badge">本机</span></button>
        <button type="button" class="dsh-au-tab"><span class="dsh-au-dot busy"></span><span class="dsh-au-tab-name">win-desktop</span><span class="dsh-au-badge">LAN</span></button>
        <button type="button" class="dsh-au-tab"><span class="dsh-au-dot done"></span><span class="dsh-au-tab-name">yoga-pro</span><span class="dsh-au-badge">IPv6</span></button>
        <button type="button" class="dsh-au-tab"><span class="dsh-au-dot waiting"></span><span class="dsh-au-tab-name">cloud-box</span><span class="dsh-au-badge">穿透</span></button>
      </div>
      <div id="dsh-au-topbar-tools" class="dsh-au-actions">
        <div class="dsh-au-action-group">
          <button type="button" class="dsh-au-icon-btn">${icons.plugin}<span class="dsh-au-tool-label">插件</span></button>
          <button type="button" class="dsh-au-icon-btn">${icons.services}<span class="dsh-au-tool-label">服务</span></button>
          <button type="button" class="dsh-au-icon-btn">${icons.commandMenu}<span class="dsh-au-tool-label">脚本菜单</span></button>
        </div>
        <span class="dsh-au-action-divider"></span>
        <div class="dsh-au-action-group">
          <button type="button" class="dsh-au-icon-btn">${icons.remoteList}<span class="dsh-au-tool-label">远程</span></button>
          <button type="button" class="dsh-au-icon-btn primary">${icons.addRemote}<span class="dsh-au-tool-label">新增</span></button>
        </div>
      </div>
      <div class="dsh-au-mobile-controls">
        <button type="button" class="dsh-au-icon-btn dsh-au-theme-btn is-open">${icons.theme}<span class="dsh-au-tool-label">主题</span></button>
        <button type="button" class="dsh-au-icon-btn dsh-au-mobile-collapse" aria-label="收起设备栏">${icons.chevronUp}</button>
      </div>
    </header>
  </div>
  <main class="preview-grid">
    <section class="preview-col">
      <div class="dsh-au-theme-popover preview-theme-pop-inline" role="dialog" aria-label="顶栏主题菜单">
        <div class="dsh-au-theme-popover-head"><span>外观与主题</span><span id="preview-pop-head-meta">${initialSchemeMode === 'auto' ? `跟随宿主 · ${schemeText}` : `${schemeText}生效`}</span></div>
        <div class="dsh-au-theme-pop-section">
          <div class="dsh-au-theme-pop-label"><span>明暗模式</span><span class="dsh-au-theme-pop-meta" id="preview-pop-host-meta">宿主${hostSchemeText}</span></div>
          <div class="dsh-au-theme-seg" role="radiogroup" aria-label="明暗模式">${schemeSegButtonsHtml}</div>
        </div>
        <div class="dsh-au-theme-pop-divider" role="separator"></div>
        <div class="dsh-au-theme-pop-section">
          <div class="dsh-au-theme-pop-label"><span>设计风格（2 套）</span><span class="dsh-au-theme-pop-meta" id="preview-pop-palette-meta">${schemeText}色板</span></div>
          <div class="dsh-au-theme-family-list" role="radiogroup" aria-label="设计风格">${themeMenuFamiliesHtml}</div>
        </div>
      </div>
      <div class="preview-panel">
        <div class="dsh-au-recent-section" style="padding:4px 4px 6px">
          <div class="dsh-au-recent-header"><button type="button" class="dsh-au-recent-toggle" aria-expanded="true"><span class="dsh-au-recent-chevron">${icons.chevronRight}</span><span class="dsh-au-recent-icon">${icons.clock}</span><span class="dsh-au-recent-heading">最近待办</span><span class="dsh-au-recent-count">3</span></button></div>
          <div class="dsh-au-recent-list">
            <div class="dsh-au-recent-item" data-selected="true">
              <div class="dsh-au-recent-top"><span class="dsh-au-recent-status"><span class="dsh-au-recent-dot-fallback" data-state="warning"></span></span><span class="dsh-au-recent-pin-mark">${icons.pin}</span><span class="dsh-au-recent-prio" data-priority="P0">P0</span><span class="dsh-au-recent-title">双维主题 v0.1.11 验收</span><span class="dsh-au-recent-time">刚刚</span></div>
              <div class="dsh-au-recent-sub"><span class="dsh-au-recent-workspace">dsh-au</span><span class="dsh-au-recent-sep">·</span><span class="dsh-au-recent-device">本机</span></div>
              <div class="dsh-au-recent-prio-popover"><button type="button" class="dsh-au-recent-prio-opt" data-active="true" data-priority="P0">P0</button><button type="button" class="dsh-au-recent-prio-opt" data-priority="P1">P1</button><button type="button" class="dsh-au-recent-prio-opt" data-priority="P2">P2</button><button type="button" class="dsh-au-recent-prio-opt" data-priority="">清除</button></div>
            </div>
            <div class="dsh-au-recent-divider"></div>
            <div class="dsh-au-recent-item">
              <div class="dsh-au-recent-top"><span class="dsh-au-recent-status"><span class="dsh-au-recent-dot-fallback" data-state="done"></span></span><span class="dsh-au-recent-prio" data-priority="P1">P1</span><span class="dsh-au-recent-title">同步受管组件与 L1 图标库</span><span class="dsh-au-recent-time">12m</span></div>
              <div class="dsh-au-recent-sub"><span class="dsh-au-recent-workspace">au-workspace</span><span class="dsh-au-recent-sep">·</span><span class="dsh-au-recent-device" data-remote="true"><span>win-desktop</span></span></div>
            </div>
            <div class="dsh-au-recent-item">
              <div class="dsh-au-recent-top"><span class="dsh-au-recent-status"><span class="dsh-au-recent-dot-fallback" data-state="error"></span></span><span class="dsh-au-recent-prio" data-priority="P2">P2</span><span class="dsh-au-recent-title">检查远端隧道自动切换</span><span class="dsh-au-recent-time">2h</span></div>
              <div class="dsh-au-recent-sub"><span class="dsh-au-recent-workspace">au-cloud</span><span class="dsh-au-recent-sep">·</span><span class="dsh-au-recent-device" data-remote="true"><span>yoga-pro</span></span></div>
            </div>
          </div>
        </div>
        <div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">
          <div class="dsh-au-remote-ws-row active"><span class="dsh-au-remote-ws-main"><span class="dsh-au-remote-ws-title">dsh-au</span><span class="dsh-au-remote-ws-badge">mac-studio · 本机</span></span></div>
          <div class="dsh-au-remote-ws-row"><span class="dsh-au-remote-ws-main"><span class="dsh-au-remote-ws-title">au-design-system</span><span class="dsh-au-remote-ws-badge">win · LAN</span></span></div>
        </div>
      </div>
      <div class="preview-code-card">
        <div class="preview-code-head" data-code-block-banner><span>shell · 代码块交接按钮</span><div><button type="button" class="dsh-au-handoff-btn">↗ 发到新对话</button></div></div>
        <pre class="preview-code-pre">npm run build:client &amp;&amp; npm test</pre>
      </div>
      <div class="dsh-au-global-toast is-ok preview-toast-static">
        <span class="dsh-au-global-toast-icon">✓</span>
        <div class="dsh-au-global-toast-body"><div class="dsh-au-global-toast-title">云端配置已自动同步</div><div class="dsh-au-global-toast-msg">Au 组件基座与 18 枚受管 L1 图标已全部对齐。</div></div>
        <button type="button" class="dsh-au-global-toast-close">×</button>
      </div>
    </section>
    <section class="preview-col">${assets.stepsHtml}${assets.stepNoteHtml}${assets.reportHtml}${assets.optionsHtml}</section>
    <section class="preview-col">
      <div class="dsh-au-wb-modal preview-wb-inline" role="dialog">
        <header class="dsh-au-wb-head">
          <input class="dsh-au-wb-search" value="服务" readonly>
          <div style="display:flex;align-items:center;gap:6px">
            <button type="button" class="dsh-au-wb-pill on">系统识别: Windows</button>
            <button type="button" class="dsh-au-btn primary">主按钮</button>
            <button type="button" class="dsh-au-btn">次按钮</button>
          </div>
        </header>
        <div class="dsh-au-wb-body">
          <nav class="dsh-au-wb-nav">
            <button type="button" class="dsh-au-wb-navbtn active"><span class="dsh-au-nav-main">${icons.services}<span class="dsh-au-nav-label">后台服务管理</span></span><span class="dsh-au-nav-count">6</span></button>
            <button type="button" class="dsh-au-wb-navbtn"><span class="dsh-au-nav-main">${icons.plugin}<span class="dsh-au-nav-label">插件管理</span></span><span class="dsh-au-nav-count">9</span></button>
            <button type="button" class="dsh-au-wb-navbtn"><span class="dsh-au-nav-main">${icons.star}<span class="dsh-au-nav-label">常用扩展</span></span><span class="dsh-au-nav-count">4</span></button>
            <button type="button" class="dsh-au-wb-navbtn"><span class="dsh-au-nav-main">${icons.commandMenu}<span class="dsh-au-nav-label">扩展脚本管理</span></span><span class="dsh-au-nav-count">28</span></button>
            <button type="button" class="dsh-au-wb-navbtn"><span class="dsh-au-nav-main">${icons.workbench}<span class="dsh-au-nav-label">系统偏好</span></span><span class="dsh-au-nav-count">5</span></button>
          </nav>
          <div class="dsh-au-wb-center">
            <div class="dsh-au-quota-shell">
              <strong>本机服务 · 运行中 4/6 项</strong>
              <span style="color:var(--dsh-au-text-sub,#94a3b8);font-size:12px">画布底纹 + 卡片悬浮护边 + 虚线/实线分隔线随双维母题实时切换。</span>
            </div>
            <div class="dsh-au-wb-grid">
              <article class="dsh-au-wb-card selected">
                <div class="dsh-au-card-head"><span class="dsh-au-card-id">dsh-bridge</span><span class="dsh-au-chip" data-tone="emerald">运行中</span></div>
                <div class="dsh-au-card-title">DSH 跨机桥接服务</div>
                <div class="dsh-au-card-desc">维护本机与远程工作区实时心跳与会话状态同步。</div>
                <div class="dsh-au-card-foot"><button type="button" class="dsh-au-card-btn" data-tone="on">重启</button><button type="button" class="dsh-au-card-btn" data-tone="off">停止</button></div>
              </article>
              <article class="dsh-au-wb-card">
                <div class="dsh-au-card-head"><span class="dsh-au-card-id">cloudflared</span><span class="dsh-au-chip" data-tone="blue">开机自启</span></div>
                <div class="dsh-au-card-title">内网穿透守护进程</div>
                <div class="dsh-au-card-desc">自动保持公网隧道在线并在切换网络后无缝重连。</div>
                <div class="dsh-au-card-foot"><button type="button" class="dsh-au-card-btn">详情</button><button type="button" class="dsh-au-card-btn" data-tone="on">启动</button></div>
              </article>
            </div>
          </div>
          <aside class="dsh-au-wb-inspector">
            <div class="dsh-au-insp-head"><span class="dsh-au-insp-name">DSH 跨机桥接服务</span><span class="dsh-au-insp-id">dsh-bridge</span></div>
            <div class="dsh-au-chips"><span class="dsh-au-chip" data-tone="emerald">● 运行中</span><span class="dsh-au-chip" data-tone="blue">本机已启用</span><span class="dsh-au-chip" data-tone="amber">延迟 12ms</span><span class="dsh-au-chip" data-tone="violet">云同步</span></div>
            <div class="dsh-au-wb-term">
              <div class="dsh-au-log-sec">▸ 服务运行日志预览</div>
              <div style="color:var(--dsh-au-log-cmd,#10b981);font-weight:700">$ node scripts/build-client.js --check</div>
              <div id="preview-term-active-line">[info] Au v0.1.11 dual-axis theme active: ${theme.id} (pref=${initialPref})</div>
              <div class="dsh-au-log-done">✓ [完成] client/client.js 与源文件一致（退出码: 0）</div>
            </div>
          </aside>
        </div>
        <footer class="dsh-au-wb-foot"><span>dsh-au 统一工作台 · Au 设计系统 v0.1.11</span><span>--au-ui-* 2 套风格 × 明暗模式已激活</span></footer>
      </div>

      <div class="dsh-au-settings-page preview-settings-card">
        <div class="dsh-au-settings-group">
          <div class="dsh-au-theme-mode-bar">
            <div class="dsh-au-theme-mode-info">
              <strong>明暗模式</strong>
              <span id="preview-settings-mode-desc">${initialSchemeMode === 'auto'
                ? `当前宿主为${hostSchemeText}，已自动生效「${activeFamilyMeta.label} · ${schemeText}」，随宿主昼夜实时切换。`
                : `当前宿主为${hostSchemeText}，已锁定${schemeText}模式（不受宿主明暗影响）。`}</span>
            </div>
            <div class="dsh-au-theme-seg" role="radiogroup" aria-label="选择明暗模式">${schemeSegButtonsHtml}</div>
          </div>
          <div class="dsh-au-theme-settings-grid" role="radiogroup" aria-label="选择设计风格">${themeCardsHtml}</div>
        </div>
        <div class="dsh-au-settings-group">
          <div class="dsh-au-shortcut-list" style="border-width:1px;border-style:solid;overflow:hidden">
            <div class="dsh-au-shortcut-row" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px">
              <span class="dsh-au-shortcut-label" style="font-size:12.5px">启用说人话与步骤卡片（<span class="dsh-au-kbd">Alt+1</span>）</span>
              <button type="button" class="dsh-au-switch" role="switch" aria-checked="true" aria-label="开启开关"><span class="dsh-au-switch-knob"></span></button>
            </div>
            <div class="dsh-au-shortcut-row" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-top-width:1px">
              <span class="dsh-au-shortcut-label" style="font-size:12.5px">自动同步多机工作区（<span class="dsh-au-kbd">Alt+4</span>）</span>
              <button type="button" class="dsh-au-switch" role="switch" aria-checked="false" aria-label="关闭开关"><span class="dsh-au-switch-knob"></span></button>
            </div>
          </div>
        </div>
      </div>
    </section>
  </main>
</div>
${interactiveScript}
</body>
</html>`;
}

function findHeadlessBrowser() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        ]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return candidates.find((p) => existsSync(p)) || '';
}

function main() {
  const args = process.argv.slice(2);
  let outDir = '';
  let shotsDir = '';
  let htmlOnly = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out-dir' && args[i + 1]) outDir = path.resolve(args[++i]);
    else if (args[i] === '--shots-dir' && args[i + 1]) shotsDir = path.resolve(args[++i]);
    else if (args[i] === '--html-only') htmlOnly = true;
    else if (args[i] === '--help' || args[i] === '-h') {
      console.log('用法: node scripts/preview-au-themes.mjs [--out-dir <目录>] [--shots-dir <PNG目录>] [--html-only]');
      process.exit(0);
    }
  }

  const targetDir = outDir || path.join(os.tmpdir(), 'dsh-au-v3-shots');
  const pngTargetDir = shotsDir || targetDir;
  mkdirSync(targetDir, { recursive: true });
  mkdirSync(pngTargetDir, { recursive: true });

  const assets = loadProductionAssets();
  const htmlFiles = [];
  for (const theme of THEMES) {
    const htmlPath = path.join(targetDir, `${theme.id}.html`);
    writeFileSync(htmlPath, buildThemeHtml(theme, assets), 'utf8');
    htmlFiles.push({ theme: theme.id, htmlPath });
  }
  const interactivePath = path.join(targetDir, 'dsh-au-preview-interactive.html');
  const defaultInteractiveTheme = THEMES.find((t) => t.id === 'dsh-light') || THEMES[0];
  writeFileSync(interactivePath, buildThemeHtml(defaultInteractiveTheme, assets, { interactive: true }), 'utf8');

  if (htmlOnly) {
    console.log(JSON.stringify({ success: true, data: { outDir: targetDir, htmlFiles, interactivePath, pngFiles: [] }, error: null }, null, 2));
    return;
  }

  const browser = findHeadlessBrowser();
  if (!browser) {
    console.log(JSON.stringify({ success: true, data: { outDir: targetDir, htmlFiles, interactivePath, pngFiles: [], note: '未找到本机 Edge/Chrome，仅导出 HTML' }, error: null }, null, 2));
    return;
  }

  const pngFiles = [];
  const profileDir = path.join(os.tmpdir(), `dsh-au-theme-shot-prof-${Date.now()}`);
  try {
    for (const item of htmlFiles) {
      const pngPath = path.join(pngTargetDir, `${item.theme}.png`);
      const fileUrl = `file:///${item.htmlPath.replace(/\\/g, '/').replace(/^\/+/, '')}`;
      execFileSync(browser, [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        `--user-data-dir=${profileDir}`,
        '--window-size=1440,1200',
        `--screenshot=${pngPath}`,
        fileUrl,
      ], { stdio: 'ignore', timeout: 30000 });
      pngFiles.push({ theme: item.theme, pngPath, ok: existsSync(pngPath) });
    }
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
  console.log(JSON.stringify({ success: pngFiles.every((f) => f.ok), data: { outDir: targetDir, browser, htmlFiles, interactivePath, pngFiles }, error: null }, null, 2));
}

try {
  main();
} catch (err) {
  console.error(JSON.stringify({ success: false, data: null, error: err?.message || String(err) }, null, 2));
  process.exit(1);
}
