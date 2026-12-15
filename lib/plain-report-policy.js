import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveSyncLayers, resolveSyncRepoRoot } from './sync-repo.js';

export const DEFAULT_PLAIN_REPORT_TITLES = Object.freeze({
  doneTitle: '任务完成汇报',
  readonlyTitle: '只读结论',
});

/** 构造开源中性的结构化汇报与步骤卡片提示词。 */
export function buildDefaultPlainReportGuidance({
  doneTitle = DEFAULT_PLAIN_REPORT_TITLES.doneTitle,
  readonlyTitle = DEFAULT_PLAIN_REPORT_TITLES.readonlyTitle,
} = {}) {
  const safeDone = String(doneTitle || DEFAULT_PLAIN_REPORT_TITLES.doneTitle).trim() || DEFAULT_PLAIN_REPORT_TITLES.doneTitle;
  const safeReadonly = String(readonlyTitle || DEFAULT_PLAIN_REPORT_TITLES.readonlyTitle).trim() || DEFAULT_PLAIN_REPORT_TITLES.readonlyTitle;
  return [
    '当前 DSH 宿主已开启 dsh-au「结构化汇报与步骤卡片」渲染能力。输出步骤清单、任务完成汇报、只读结论或下一步选项时，请使用以下专属围栏格式（极短一两句普通问答除外，围栏内部严禁再嵌套 ``` 代码块）：',
    '1. 多步任务（≥3 步）在确定任务准备开工时提前输出 `au-steps` 围栏（标 `[~]` 进行中与 `[ ]` 待执行），收口时按需再输出一版更新为 `[x]` / `[!]` 终态（单点 1~2 步小改省略）；每完成一步用极简 `au-step` 围栏以胶囊标签播报进度（如 `第 1 步完成：符合预期，无需调整`；发现需微调步骤时写 `第 2 步微调：<原因> → <调整>，继续推进` 且不中断任务）：',
    '   ```au-steps',
    '   标题：预计 N 步 · 进行中 / 全部完成',
    '   1. [x] 步骤描述（状态支持 [x] 已完成 / [~] 进行中 / [!] 失败 / [ ] 待执行）',
    '   ```',
    '   ```au-step',
    '   第 1 步完成：符合预期，无需调整',
    '   ```',
    '2. 总结汇报统一使用 `au-report` 围栏（≤5 条简洁要点，主条与细节均用简洁直白的话表达，不堆砌类名、函数名等内部实现术语）：',
    '   - 常规改代码不强行罗列源码文件名；仅当用户明确要求生成或修改可见产物（如蓝图、对比截图、预览页或指定文档）时，以 `[文件名](<路径>)` 直接外显在主条中，便于一键在右侧栏打开，不藏进折叠细节里。',
    '   - 细节区 `>` 按条目类型二选一按需填写精简槽位，无内容不硬凑；支持 `  > - 子项` 二级分行（渲染时位于待拍板问题盒上方）：',
    '     - 方案/待拍板条：`现状与依据` / `选项利弊` / `默认假设`',
    '     - 已完成验货条：`具体改了哪` / `实测结果` / `未覆盖盲区`（有副作用补 `风险提醒`）',
    '   - 若某条目存在待确认分叉题，可直接在该主条下方使用纯数字编号内嵌 `  ? **1. 问题？**` 与缩进选项（`- **A（推荐）**：...`），卡片会常显问题盒（不折叠）并支持点击选项一键上屏（如 `1A`）：',
    '   ```au-report',
    `   标题：${safeDone}（只读结论用：${safeReadonly}）`,
    '   模式：done（只读结论用 readonly）',
    '   - **标签**：一两句简洁结论，关键产物见 [文件名](<路径#L行号>)',
    '     > **现状与依据**：按需写核心判断依据（已完成条可用 具体改了哪 / 实测结果 / 未覆盖盲区）',
    '     > **选项利弊**：',
    '     > - 选 A：优点与代价',
    '     > - 选 B：优点与代价',
    '     ? **1. 问题？**',
    '       - **A（推荐）**：推荐方案及简要理由',
    '       - **B**：备选方案及权衡',
    '   ```',
    '3. 文末「下一步」行动收口在开启卡片时使用 `au-options` 围栏，题号紧接汇报内待拍板问题顺延编号（例如汇报问了 `1.`、`2.`，下一步从 `3.` 开始），点击选项直接上屏输入框（如 `3A`）：',
    '   ```au-options',
    '   标题：下一步',
    '   3. 下一步怎么走？',
    '   - **A（推荐）**：确认执行 — 按上述方案开始处理',
    '   - **B**：先看示例 — 给出简短示例后再决定',
    '   > 点击选项直接上屏输入框，也可手动补充想法。',
    '   ```',
    '4. 仓库文件引用统一使用标准 Markdown 链接 `[文件名](<路径#L行号>)`，点击可直接在 DSH 右侧栏打开。',
  ].join('\n');
}

export const PLAIN_REPORT_GUIDANCE = buildDefaultPlainReportGuidance();

export const DEFAULT_PLAIN_REPORT_PROFILE = Object.freeze({
  doneTitle: DEFAULT_PLAIN_REPORT_TITLES.doneTitle,
  readonlyTitle: DEFAULT_PLAIN_REPORT_TITLES.readonlyTitle,
  guidance: PLAIN_REPORT_GUIDANCE,
});

function normalizeGuidanceText(raw) {
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw.map((line) => (typeof line === 'string' ? line : '')).join('\n').trim();
  }
  return '';
}

/** 清洗本机汇报卡片标题覆写：仅保留非空 trim 字符串（最多 80 字符），无效或空对象返回 null。 */
export function normalizePlainReportOverride(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  if (typeof raw.doneTitle === 'string') {
    const trimmed = raw.doneTitle.trim().slice(0, 80);
    if (trimmed) out.doneTitle = trimmed;
  }
  if (typeof raw.readonlyTitle === 'string') {
    const trimmed = raw.readonlyTitle.trim().slice(0, 80);
    if (trimmed) out.readonlyTitle = trimmed;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** 安全解析同步层清单声明的相对路径，拒绝绝对路径与 .. 越界。 */
function resolveLayerRelativeFile(repoRoot, rawRelPath) {
  if (!repoRoot || typeof rawRelPath !== 'string') return '';
  const trimmed = rawRelPath.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('\\') || path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) {
    return '';
  }
  const parts = trimmed.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((seg) => seg === '..')) return '';
  const resolved = path.resolve(repoRoot, ...parts);
  const rel = path.relative(path.resolve(repoRoot), resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return resolved;
}

/** 优先读取同步层 dsh-profiles.json 声明的 plainReportFile，未声明时兼容回退 plain-report.json。 */
export function resolveLayerPlainReportPath(layer) {
  const manifestPath = path.join(layer.syncDir, 'cloud', 'dsh-profiles.json');
  if (existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
      const declared = typeof manifest?.plainReportFile === 'string' ? manifest.plainReportFile.trim() : '';
      if (declared) return resolveLayerRelativeFile(layer.repoRoot, declared);
    } catch { /* 清单解析失败时回退默认文件名 */ }
  }
  return path.join(layer.syncDir, 'plain-report.json');
}

/**
 * 合并同步层（base → overlay）声明配置与本机覆写（cfg.plainReport）；标题按「本机 > overlay > base > 出厂默认」取值，提示词正文仅来自同步层。
 * 未配置 syncRepoRoot 与本机覆写时返回开源中性默认值。
 */
export function loadPlainReportProfile(pathOpts = {}) {
  const localOverride = normalizePlainReportOverride(pathOpts?.localProfile);
  let doneTitle = DEFAULT_PLAIN_REPORT_TITLES.doneTitle;
  let readonlyTitle = DEFAULT_PLAIN_REPORT_TITLES.readonlyTitle;
  let customGuidance = '';

  const baseRepoRoot = resolveSyncRepoRoot(pathOpts);
  if (baseRepoRoot) {
    const layers = resolveSyncLayers(pathOpts).filter((layer) => layer.layer !== 'plugin');
    for (const layer of layers) {
      const cfgPath = resolveLayerPlainReportPath(layer);
      if (!cfgPath || !existsSync(cfgPath)) continue;
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      if (typeof parsed.doneTitle === 'string' && parsed.doneTitle.trim()) {
        doneTitle = parsed.doneTitle.trim();
      }
      if (typeof parsed.readonlyTitle === 'string' && parsed.readonlyTitle.trim()) {
        readonlyTitle = parsed.readonlyTitle.trim();
      }
      const nextGuidance = normalizeGuidanceText(parsed.guidance);
      if (nextGuidance) {
        customGuidance = nextGuidance;
      }
    }
  }

  // 本机在设置页直改的标题优先级最高：最后覆盖同步层（base → overlay）声明的标题，避免「已保存」却被同步层盖回。
  if (localOverride?.doneTitle) doneTitle = localOverride.doneTitle;
  if (localOverride?.readonlyTitle) readonlyTitle = localOverride.readonlyTitle;

  return {
    doneTitle,
    readonlyTitle,
    guidance: customGuidance || buildDefaultPlainReportGuidance({ doneTitle, readonlyTitle }),
  };
}

/** 下发给前端的脱敏默认标题配置（不暴露本机路径或提示词正文）。 */
export function getPlainReportClientProfile(pathOpts = {}) {
  const profile = loadPlainReportProfile(pathOpts);
  return {
    doneTitle: profile.doneTitle,
    readonlyTitle: profile.readonlyTitle,
  };
}

/** 仅在 plainReportCard 开启时动态注入卡片格式提示；未启用或宿主无 systemPrompt 服务时静默无副作用。 */
export function installPlainReportPolicy(ctx, getConfig, pathOpts = {}) {
  if (!ctx || typeof ctx.inject !== 'function') return;
  ctx.inject(['systemPrompt'], (hostCtx) => {
    if (typeof hostCtx.systemPrompt?.context !== 'function') return;
    hostCtx.effect(() => hostCtx.systemPrompt.context({
      name: 'dsh-au:plain-report-card',
      order: 260,
      text: () => (
        getConfig()?.features?.plainReportCard === true
          ? loadPlainReportProfile({ ...pathOpts, localProfile: getConfig()?.plainReport }).guidance
          : ''
      ),
    }), 'dsh-au: plain report card guidance');
  });
}
