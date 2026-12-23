#!/usr/bin/env node
/**
 * 私人工作台扩展双主题实渲预览脚本（零第三方依赖）：
 * 自动加载 dsh-au 受管 Au 设计系统样式 + 扩展 styles.css + 扩展 client.js，
 * 使用标准 data-au-theme="dsh-dark" 与 data-au-theme="journal-light" 同时产出双主题预览页与无头浏览器截图，
 * 并顺手执行 runPrivateExtensionsDoctor 输出确定性静态巡检结果。
 *
 * 用法：
 *   node scripts/preview-extension.mjs --ext <extId> [--sync-repo <path>] [--out-dir <dir>] [--themes dsh-dark,journal-light]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { build } from './build-client.js';
import {
  invokePrivateExtensionAction,
  listPrivateExtensionsForClient,
  runPrivateExtensionsDoctor,
} from '../lib/private-extensions.js';

const THEME_MAP = {
  'dsh-dark': { family: 'dsh', bg: '#151517' },
  'dsh-light': { family: 'dsh', bg: '#ffffff' },
  'journal-light': { family: 'journal', bg: '#fff9f0' },
  'journal-dark': { family: 'journal', bg: '#1a1614' },
};

function parseArgs(argv) {
  const opts = { extId: '', syncRepoRoot: '', outDir: tmpdir(), themes: ['dsh-dark', 'journal-light'] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ext' && i + 1 < argv.length) opts.extId = argv[++i].trim();
    else if (arg.startsWith('--ext=')) opts.extId = arg.slice(6).trim();
    else if (arg === '--sync-repo' && i + 1 < argv.length) opts.syncRepoRoot = argv[++i].trim();
    else if (arg.startsWith('--sync-repo=')) opts.syncRepoRoot = arg.slice(12).trim();
    else if (arg === '--out-dir' && i + 1 < argv.length) opts.outDir = argv[++i].trim();
    else if (arg.startsWith('--out-dir=')) opts.outDir = arg.slice(10).trim();
    else if (arg === '--themes' && i + 1 < argv.length) opts.themes = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith('--themes=')) opts.themes = arg.slice(9).split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (!opts.extId) throw new Error('请指定 --ext <extId>');
  return opts;
}

function makeReact() {
  const states = [];
  let cursor = 0;
  return {
    reset: () => { cursor = 0; },
    React: {
      Fragment: Symbol('Fragment'),
      createElement: (type, props, ...children) => ({
        type,
        props: { ...(props || {}) },
        children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
      }),
      useState: (init) => {
        const idx = cursor++;
        if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
        return [states[idx], (v) => { states[idx] = typeof v === 'function' ? v(states[idx]) : v; }];
      },
      useEffect: (fn) => { fn(); },
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useRef: (v) => {
        const idx = cursor++;
        if (!(idx in states)) states[idx] = { current: v };
        return states[idx];
      },
    },
  };
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderVNode(node, selectValue = null) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return esc(node);
  if (Array.isArray(node)) return node.map((c) => renderVNode(c, selectValue)).join('');
  if (typeof node.type === 'symbol') return renderVNode(node.children, selectValue);
  if (typeof node.type === 'function') return renderVNode(node.type(node.props), selectValue);
  const tag = node.type;
  const attrs = [];
  let rawHtml = null;
  const nextSelectValue = tag === 'select' ? String(node.props?.value ?? '') : selectValue;
  for (const [k, v] of Object.entries(node.props || {})) {
    if (k === 'key' || k === 'children' || typeof v === 'function' || v === false || v === undefined || v === null) continue;
    if (k === 'dangerouslySetInnerHTML') { rawHtml = v.__html || ''; continue; }
    if (k === 'className') { attrs.push(`class="${esc(v)}"`); continue; }
    if (k === 'style' && typeof v === 'object') {
      const css = Object.entries(v).map(([sk, sv]) => `${sk.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${sv}`).join(';');
      attrs.push(`style="${esc(css)}"`);
      continue;
    }
    if (v === true) { attrs.push(k); continue; }
    attrs.push(`${k}="${esc(v)}"`);
  }
  if (tag === 'option' && selectValue !== null && String(node.props?.value ?? '') === selectValue) {
    attrs.push('selected');
  }
  const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
  if (tag === 'input') return `<input${attrStr} />`;
  const inner = rawHtml !== null ? rawHtml : renderVNode(node.children, nextSelectValue);
  return `<${tag}${attrStr}>${inner}</${tag}>`;
}

function findHeadlessBrowser() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      ]
    : [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/usr/bin/chromium',
        '/usr/bin/google-chrome',
      ];
  return candidates.find((p) => existsSync(p)) || '';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pathOpts = opts.syncRepoRoot ? { syncRepoRoot: opts.syncRepoRoot } : {};

  const doctor = await runPrivateExtensionsDoctor({ ...pathOpts, extId: opts.extId });
  const docEntry = doctor.extensions[0];
  console.log(`[doctor] ${opts.extId}: status=${docEntry?.status || 'unknown'} issues=${docEntry?.issues?.length || 0} warnings=${docEntry?.warnings?.length || 0}`);
  for (const issue of docEntry?.issues || []) console.log(`  [FAIL] ${issue}`);
  for (const warn of docEntry?.warnings || []) console.log(`  [WARN] ${warn}`);

  const exts = listPrivateExtensionsForClient(pathOpts);
  const ext = exts.find((e) => e.id === opts.extId);
  if (!ext) throw new Error(`未找到前端工作台扩展: ${opts.extId}`);

  const RETURN_ANCHOR = "    return { name: 'dsh-au', inject, apply, mobile: mobileClient.helpers, shortcuts: shortcutHelpers };";
  const code = build().replace(RETURN_ANCHOR, "    return { name: 'dsh-au', ModelManagerCenter, ModelManagerInspector, ensureStyles };");
  const styleCapture = [];
  const win = { name: '', addEventListener() {}, removeEventListener() {}, __ModuleLoader__: { load: (def) => { win.__def = def; } } };
  const doc = {
    getElementById: () => null,
    createElement: () => ({ id: '', set textContent(v) { styleCapture.push(v); } }),
    head: { appendChild() {} },
    documentElement: { setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, appendChild() {} },
    body: { hasAttribute: () => false },
  };
  const uiEnv = makeReact();
  new Function('window', 'document', 'localStorage', code)(win, doc, { getItem: () => null, setItem() {}, removeItem() {} });
  const ui = win.__def.factory((id) => (id === 'react' ? uiEnv.React : { createPortal: (el) => el }));
  ui.ensureStyles();
  const baseCss = styleCapture.join('\n');

  const env = makeReact();
  const factory = new Function('React', 'h', ext.clientScript)(env.React, env.React.createElement);
  const useExt = typeof factory === 'function' ? factory : factory.useExtension;
  let pending;
  const callExt = (subAction, payload = {}) => {
    pending = invokePrivateExtensionAction(ext.id, subAction, payload, {}, pathOpts);
    return pending;
  };
  env.reset();
  useExt({ id: ext.id, title: ext.title, active: true, callExt });
  if (pending) await pending;
  await new Promise((r) => setTimeout(r, 30));
  env.reset();
  const rt = useExt({ id: ext.id, title: ext.title, active: true, callExt });

  uiEnv.reset();
  const centerHtml = rt?.modelManager
    ? renderVNode(ui.ModelManagerCenter({ spec: rt.modelManager }))
    : renderVNode(rt?.renderCenter ? rt.renderCenter() : null);
  uiEnv.reset();
  const inspHtml = rt?.modelManager
    ? renderVNode(ui.ModelManagerInspector({ spec: rt.modelManager }))
    : renderVNode(rt?.renderInspector ? rt.renderInspector() : null);

  mkdirSync(opts.outDir, { recursive: true });
  const browser = findHeadlessBrowser();
  for (const themeId of opts.themes) {
    const meta = THEME_MAP[themeId] || THEME_MAP['dsh-dark'];
    const htmlPath = path.join(opts.outDir, `preview-${opts.extId}-${themeId}.html`);
    const pngPath = path.join(opts.outDir, `preview-${opts.extId}-${themeId}.png`);
    const html = `<!doctype html>
<html lang="zh-CN" data-au-theme="${themeId}" data-au-theme-family="${meta.family}">
<head><meta charset="utf-8" /><style>
${baseCss}
${ext.styleText || ''}
body { margin:0; padding:18px; background:var(--au-bg, ${meta.bg}); color:var(--au-ink); font-family:var(--au-font-sans, "Segoe UI","PingFang SC",system-ui,sans-serif); }
.preview-grid { display:grid; grid-template-columns:560px 350px; gap:14px; width:924px; margin:0 auto; align-items:start; }
.preview-center { min-width:0; }
.preview-insp { padding:14px; border:var(--au-ui-card-border); border-radius:var(--au-ui-radius-card); background:var(--au-panel); box-shadow:var(--au-ui-card-shadow); }
</style></head>
<body>
  <div class="preview-grid">
    <div class="preview-center">${centerHtml}</div>
    <div class="preview-insp">${inspHtml}</div>
  </div>
</body></html>`;
    writeFileSync(htmlPath, html, 'utf8');
    if (browser) {
      const fileUrl = `file:///${htmlPath.replace(/\\/g, '/').replace(/^\/+/, '')}`;
      spawnSync(browser, ['--headless', '--disable-gpu', '--window-size=980,780', `--screenshot=${pngPath}`, fileUrl], {
        windowsHide: true,
        timeout: 20000,
      });
      if (existsSync(pngPath)) console.log(`[screenshot] ${themeId}: ${pngPath}`);
    } else {
      console.log(`[html] ${themeId}: ${htmlPath}`);
    }
  }
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
