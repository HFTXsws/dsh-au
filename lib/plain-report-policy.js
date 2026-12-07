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
    '当前 DSH 宿主已开启 dsh-au「结构化汇报与步骤卡片」渲染能力。输出任务完成汇报或只读结论时，请使用以下专属围栏格式（极短一两句普通问答除外，围栏内部严禁再嵌套 ``` 代码块）：',
    '1. 多步任务（≥3 步）收口时，在汇报卡片正上方输出 `au-steps` 围栏呈现步骤与最终状态（单点 1~2 步小改省略）：',
    '   ```au-steps',
    '   标题：预计 N 步 · 全部完成',
    '   1. [x] 步骤描述（状态支持 [x] 已完成 / [~] 进行中 / [!] 失败 / [ ] 待执行）',
    '   ```',
    '2. 总结汇报统一使用 `au-report` 围栏（≤5 条简洁要点，避免堆砌源码与内部术语）：',
    '   ```au-report',
    `   标题：${safeDone}（只读结论用：${safeReadonly}）`,
    '   模式：done（只读结论用 readonly）',
    '   - **标签**：一两句简洁结论',
    '     > **补充说明**：按需选填 1~3 条依据、影响边界、验证结果或风险提示；无补充信息的主条直接不写 `>` 行',
    '   ```',
    '3. 细节区引用仓库文件时优先使用标准 Markdown 链接 `[文件名](<路径#L行号>)`，点击可直接在 DSH 右侧栏打开。',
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
