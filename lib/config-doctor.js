import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveSyncLayers, resolveSyncRepoRoot } from './sync-repo.js';
import { isValidGitWatchActionRecord, resolveLayerActionsManifestPath } from './git-watch-actions.js';
import { resolveLayerPlainReportPath } from './plain-report-policy.js';
import { resolveLayerMenuJsonPath } from './menu-runner.js';

/**
 * 只读体检「AI 提示词接入」落盘的三类同步层声明文件：Git 弹窗动作、汇报卡片标题模板、统一命令菜单，
 * 以及本机配置里的 gitWatchActions。只读文件、不写盘，结果供 scripts/doctor.mjs 打印。
 */

// 三类声明文件：dsh-profiles.json 中的声明字段、未声明时的默认文件名、加载器实际使用的路径解析函数。
const KINDS = [
  { key: 'gitWatchActions', label: 'Git 弹窗动作', field: 'gitWatchActionsFile', defaultName: 'git-watch-actions.json', resolve: resolveLayerActionsManifestPath },
  { key: 'plainReport', label: '汇报卡片模板', field: 'plainReportFile', defaultName: 'plain-report.json', resolve: resolveLayerPlainReportPath },
  { key: 'menu', label: '统一命令菜单', field: 'menuFile', defaultName: 'menu.json', resolve: resolveLayerMenuJsonPath },
];

function readJson(filePath) {
  try {
    return { ok: true, value: JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/** 读取本层 cloud/dsh-profiles.json 中声明的原始字段值，供判断「声明了却没生效」。 */
function readDeclaredField(layer, field) {
  const manifestPath = path.join(layer.syncDir, 'cloud', 'dsh-profiles.json');
  if (!existsSync(manifestPath)) return '';
  const parsed = readJson(manifestPath);
  if (!parsed.ok) return '';
  const raw = parsed.value?.[field];
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Git 动作：数组或 { actions: [] }；逐条按运行时规则校验，不合法的会被静默丢弃，这里把它们点名出来。 */
function checkGitWatchActionsContent(value) {
  const items = Array.isArray(value) ? value : (Array.isArray(value?.actions) ? value.actions : null);
  if (!items) return { issues: ['内容必须是数组或 {"actions": [...]}'], count: 0 };
  const issues = [];
  items.forEach((item, idx) => {
    if (!isValidGitWatchActionRecord(item)) {
      issues.push(`第 ${idx + 1} 条无效（id 须为小写字母/数字/连字符，label 必填；terminal 须有 target 或 scriptPath）`);
    }
  });
  return { issues, count: items.length };
}

/** 汇报卡片：必须是对象，标题为非空字符串，guidance 为字符串或字符串数组。 */
function checkPlainReportContent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { issues: ['内容必须是 JSON 对象'], count: 0 };
  const issues = [];
  for (const key of ['doneTitle', 'readonlyTitle']) {
    if (key in value && (typeof value[key] !== 'string' || !value[key].trim())) issues.push(`${key} 必须是非空字符串`);
  }
  const g = value.guidance;
  if (g !== undefined && typeof g !== 'string' && !(Array.isArray(g) && g.every((line) => typeof line === 'string'))) {
    issues.push('guidance 必须是字符串或字符串数组');
  }
  return { issues, count: 1 };
}

/** 统一命令菜单：groups -> items，每项须有 code、label、script，同层 code 不可重复。 */
function checkMenuContent(value) {
  if (!Array.isArray(value?.groups)) return { issues: ['缺少 groups 数组'], count: 0 };
  const issues = [];
  const seen = new Set();
  let count = 0;
  value.groups.forEach((group, gIdx) => {
    (Array.isArray(group?.items) ? group.items : []).forEach((item, iIdx) => {
      count += 1;
      const where = `groups[${gIdx}].items[${iIdx}]`;
      const code = item?.code != null ? String(item.code).trim() : '';
      if (!code) issues.push(`${where} 缺少 code`);
      else if (seen.has(code)) issues.push(`${where} code「${code}」重复`);
      else seen.add(code);
      if (!String(item?.label || '').trim()) issues.push(`${where} 缺少 label`);
      if (!String(item?.script || '').trim()) issues.push(`${where} 缺少 script`);
    });
  });
  return { issues, count };
}

const CONTENT_CHECKERS = {
  gitWatchActions: checkGitWatchActionsContent,
  plainReport: checkPlainReportContent,
  menu: checkMenuContent,
};

/** 体检单层单类文件：status 为 pass / warn / fail / absent（未配置，不算问题）。 */
function checkLayerKind(layer, kind) {
  const declared = readDeclaredField(layer, kind.field);
  const resolved = kind.resolve(layer) || '';
  const entry = { layer: layer.layer, kind: kind.key, label: kind.label, declared, path: resolved, status: 'absent', issues: [] };

  // 声明路径被拒（绝对路径或 .. 越界）或声明的文件不存在：运行时会静默不加载，必须报出来。
  if (declared && !resolved) {
    entry.status = 'fail';
    entry.issues.push(`${kind.field}「${declared}」被拒绝：必须是相对同步仓库根目录（syncRepoRoot）的路径，且不能含 .. 或绝对路径`);
    return entry;
  }
  if (!resolved || !existsSync(resolved)) {
    if (declared) {
      entry.status = 'fail';
      entry.issues.push(`${kind.field}「${declared}」指向的文件不存在：${resolved}（路径从同步仓库根目录算起，不是从 dsh-sync 目录算起）`);
    }
    return entry;
  }

  const parsed = readJson(resolved);
  if (!parsed.ok) {
    entry.status = 'fail';
    entry.issues.push(`JSON 解析失败，运行时会当作没有配置：${parsed.error}`);
    return entry;
  }
  const { issues, count } = CONTENT_CHECKERS[kind.key](parsed.value);
  entry.count = count;
  entry.issues.push(...issues);
  entry.status = issues.length > 0 ? 'fail' : 'pass';

  // 菜单的默认文件优先于声明路径：两者同时存在时声明不生效，给出提醒。
  if (kind.key === 'menu' && declared && path.basename(resolved) === kind.defaultName && !declared.endsWith(kind.defaultName)) {
    entry.issues.push(`同时存在 ${kind.defaultName}，${kind.field}「${declared}」不会生效`);
    if (entry.status === 'pass') entry.status = 'warn';
  }
  return entry;
}

/**
 * 运行配置体检。localConfig 为本机 dsh-au.config.json 解析结果（可选），用于检查本机 gitWatchActions。
 */
export function runConfigFilesDoctor({ localConfig = null, pathOpts = {} } = {}) {
  const entries = [];

  const localActions = localConfig?.gitWatchActions;
  if (localActions !== undefined) {
    const { issues, count } = checkGitWatchActionsContent(Array.isArray(localActions) ? localActions : null);
    entries.push({ layer: 'local', kind: 'gitWatchActions', label: 'Git 弹窗动作', declared: '', path: '本机配置 gitWatchActions', status: issues.length ? 'fail' : 'pass', issues, count });
  }

  const repoRoot = resolveSyncRepoRoot(pathOpts);
  if (repoRoot) {
    const layers = resolveSyncLayers(pathOpts).filter((layer) => layer.layer !== 'plugin');
    for (const layer of layers) {
      for (const kind of KINDS) entries.push(checkLayerKind(layer, kind));
    }
  }

  const reported = entries.filter((entry) => entry.status !== 'absent');
  return {
    ok: reported.every((entry) => entry.status !== 'fail'),
    syncRepoRoot: repoRoot || '',
    entries: reported,
  };
}
