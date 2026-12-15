#!/usr/bin/env node
/**
 * 开发期一键亮/暗色卡片渲染截图自检脚本（零三方依赖，不打进 npm 发布包）。
 * 直接运行真实 client/src/14c-plain-report.js 组件与样式，生成亮/暗双栏对比截图。
 *
 * 用法：
 *   node scripts/preview-plain-report.mjs [--out <png路径>] [--html-only]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SOURCE_PATH = path.join(REPO_ROOT, 'client', 'src', '14c-plain-report.js');

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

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
      // 预览图默认展开所有细节以便一眼核验微胶囊、二级子列表与语义高亮。
      if (defaultExpandAll && val instanceof Set && idx === 0) {
        val = new Set(['item-0', 'item-1', 'item-2', 'item-3', 'item-4']);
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
    createElement,
    useState,
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useRef,
    renderHtml(Component, props) {
      states = [];
      cursor = 0;
      const tree = Component(props || {});
      return nodeToHtml(tree);
    },
  };
}

function nodeToHtml(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return escHtml(node);
  if (Array.isArray(node)) return node.map(nodeToHtml).join('');
  if (typeof node !== 'object' || !node.type) return '';
  const tag = String(node.type);
  const attrs = [];
  for (const [k, v] of Object.entries(node.props || {})) {
    if (v === undefined || v === null || v === false || k === 'children' || k === 'key' || k === 'ref' || k.startsWith('on')) continue;
    const attrName = k === 'className' ? 'class' : (k === 'strokeWidth' ? 'stroke-width' : (k === 'strokeLinecap' ? 'stroke-linecap' : (k === 'strokeLinejoin' ? 'stroke-linejoin' : k)));
    if (v === true) attrs.push(attrName);
    else attrs.push(`${attrName}="${escHtml(v)}"`);
  }
  const open = attrs.length > 0 ? `<${tag} ${attrs.join(' ')}>` : `<${tag}>`;
  if (VOID_TAGS.has(tag)) return open;
  return `${open}${(node.children || []).map(nodeToHtml).join('')}</${tag}>`;
}

function loadRealClient(harness) {
  const source = readFileSync(SOURCE_PATH, 'utf8');
  const styles = [];
  const fakeDoc = {
    getElementById: (id) => styles.find((s) => s.id === id) || null,
    createElement: () => ({ id: '', textContent: '' }),
    head: { appendChild: (el) => { styles.push(el); } },
  };
  const fn = new Function(
    'React', 'h', 'useState', 'useEffect', 'useMemo', 'useRef',
    'useFeatures', 'fallbackCopyText', 'document', 'navigator',
    `${source}\nreturn plainReportClient;`,
  );
  const client = fn(
    harness, harness.createElement, harness.useState, harness.useEffect,
    harness.useMemo, harness.useRef, () => ({ plainReportCard: true }),
    () => true, fakeDoc, {},
  );
  client.ensureStyles();
  const css = styles.map((s) => s.textContent || '').join('\n');
  return { client, css };
}

function buildShowcaseHtml() {
  const harness = createStaticRenderHarness({ defaultExpandAll: true });
  const { client, css } = loadRealClient(harness);
  const noop = () => true;

  const stepsHtml = harness.renderHtml(client.StepsFenceLayer, {
    lang: 'au-steps',
    code: '标题：预计 3 步 · 进行中\n\n1. [x] 完成方案对齐与接口摸底\n2. [~] 实现报表导出与异步通知\n3. [ ] 补充边界单测与真机验收',
    openFile: noop,
  });
  const stepNoteHtml = harness.renderHtml(client.StepNoteFenceLayer, {
    lang: 'au-step',
    code: [
      '第 1 步完成：符合预期，无需调整',
      '第 2 步微调：超长说明测试用来验证右侧正文折成两行甚至三行时左侧胶囊标签绝对不会收缩变形继续推进',
    ].join('\n'),
    openFile: noop,
  });
  const reportHtml = harness.renderHtml(client.FenceLayer, {
    lang: 'au-report',
    code: [
      '标题：先用小白都能听懂的方式说结论',
      '模式：readonly',
      '- **导出文件格式有两条路线可选**，最终效果见 [预览页](<docs/preview.html>)',
      '  > **现状与依据**：现有导出库同时支持两种格式，大白话直陈差异不塞代码黑话。',
      '  > **选项利弊**：',
      '  > - 选 A（CSV）：轻量生成快，适合脚本自动处理',
      '  > - 选 B（Excel）：带表头样式与列宽，运营打开即看',
      '  > **未覆盖盲区**：尚未在超十万行数据下实测导出耗时。',
      '  > **风险提醒**：同步导出超过五千行可能触发请求超时。',
      '  ? **1. 首期报表导出格式用哪种？**',
      '    - **A（推荐）**：CSV（轻量通用、生成最快，超长文案测试右边缘与右上角绿色推荐标零重叠）',
      '    - **B**：Excel（带表头样式，运营免二次转换）',
      '- **默认范围已落定**：默认导出最近 30 天，不满意可直接对本条划词批注。',
      '  > **实测结果**：最近 30 天查询全走索引，响应时间稳定在 100 毫秒内。',
    ].join('\n'),
    openFile: noop,
  });
  const optionsHtml = harness.renderHtml(client.OptionsFenceLayer, {
    lang: 'au-options',
    code: [
      '标题：下一步',
      '2. 确认以上方案后怎么走？',
      '- **A（推荐）**：直接开干（点一次上屏 2A，5 秒内再点直接发送）',
      '- **B**：再调整一下细节',
      '> 点击选项直接上屏输入框，5 秒内再次点击同一选项直接发送。',
    ].join('\n'),
    openFile: noop,
  });

  const stack = `<div class="demo-stack">${stepsHtml}${stepNoteHtml}${reportHtml}${optionsHtml}</div>`;
  // 将暗色样式从 body[data-ds-dark-theme] 额外映射一份给 .theme-dark 容器，实现单页左右亮暗同框渲染。
  const dualThemeCss = css.replace(/body\[data-ds-dark-theme\]/g, '.theme-dark');
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>dsh-au 卡片亮暗渲染自检</title><style>
* { box-sizing: border-box; }
body { margin: 0; padding: 18px; font-family: "PingFang SC","Microsoft YaHei",system-ui,sans-serif; background: #e5e7eb; }
.board { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; max-width: 1520px; margin: 0 auto; }
.pane { border-radius: 16px; padding: 18px; }
.pane-title { margin: 0 0 12px; font-size: 13px; font-weight: 700; opacity: 0.72; }
.theme-light { background: #f3f4f6; color: #111827; border: 1px solid #d1d5db; }
.theme-dark { background: #0f141e; color: #f1f5f9; border: 1px solid #1e293b; }
.demo-stack { display: flex; flex-direction: column; gap: 12px; }
${dualThemeCss}
</style></head><body><div class="board">
  <div class="pane theme-light"><div class="pane-title">☀ 亮色模式（真实组件渲染）</div>${stack}</div>
  <div class="pane theme-dark"><div class="pane-title">🌙 暗色模式（真实组件渲染）</div>${stack}</div>
</div></body></html>`;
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
  let outPath = '';
  let htmlOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) outPath = path.resolve(args[++i]);
    else if (args[i] === '--html-only') htmlOnly = true;
    else if (args[i] === '--help' || args[i] === '-h') {
      console.log('用法: node scripts/preview-plain-report.mjs [--out <png或html路径>] [--html-only]');
      process.exit(0);
    }
  }
  const stamp = Date.now();
  const html = buildShowcaseHtml();
  const tmpHtml = htmlOnly && outPath ? outPath : path.join(os.tmpdir(), `dsh-au-plain-report-preview-${stamp}.html`);
  mkdirSync(path.dirname(tmpHtml), { recursive: true });
  writeFileSync(tmpHtml, html, 'utf8');

  if (htmlOnly) {
    console.log(JSON.stringify({ success: true, data: { htmlPath: tmpHtml }, error: null }, null, 2));
    return;
  }

  const browser = findHeadlessBrowser();
  if (!browser) {
    console.log(JSON.stringify({ success: false, data: { htmlPath: tmpHtml }, error: '未找到本机 Edge/Chrome，仅生成 HTML 预览文件' }, null, 2));
    return;
  }

  const pngPath = outPath || path.join(os.tmpdir(), `dsh-au-plain-report-preview-${stamp}.png`);
  mkdirSync(path.dirname(pngPath), { recursive: true });
  const profileDir = path.join(os.tmpdir(), `dsh-au-headless-prof-${stamp}`);
  const fileUrl = `file:///${tmpHtml.replace(/\\/g, '/').replace(/^\/+/, '')}`;
  try {
    execFileSync(browser, [
      '--headless=new',
      '--disable-gpu',
      `--user-data-dir=${profileDir}`,
      '--window-size=1560,1140',
      `--screenshot=${pngPath}`,
      fileUrl,
    ], { stdio: 'ignore', timeout: 30000 });
    rmSync(tmpHtml, { force: true });
    rmSync(profileDir, { recursive: true, force: true });
    const ok = existsSync(pngPath);
    console.log(JSON.stringify({ success: ok, data: { pngPath, browser }, error: ok ? null : '截图生成失败' }, null, 2));
  } catch (err) {
    rmSync(profileDir, { recursive: true, force: true });
    console.log(JSON.stringify({ success: false, data: { htmlPath: tmpHtml }, error: err?.message || String(err) }, null, 2));
  }
}

try {
  main();
} catch (err) {
  console.log(JSON.stringify({ success: false, data: null, error: err?.message || String(err) }, null, 2));
}
