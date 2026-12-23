import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { getRepoRoot, resolveSyncDir } from './sync-repo.js';

export const FAMILY_TIERS_SCHEMA_VERSION = 1;
export const DEFAULT_FAMILY_IDS = ['gemini', 'gpt', 'claude', 'deepseek'];
export const FAMILY_IDS = DEFAULT_FAMILY_IDS;
export const TIER_IDS = ['light', 'medium', 'heavy'];
export const VALID_EFFORTS = ['off', 'low', 'medium', 'high', 'xhigh', 'max'];
export const DEFAULT_TIER_LABELS = Object.freeze({
  light: { short: '轻', hint: '明确简单 / 默认子代理' },
  medium: { short: '中', hint: '日常主力 / 难度不明' },
  heavy: { short: '重', hint: '复杂攻坚 / 深度规划' },
});
export const DEFAULT_FAMILY_LABELS = Object.freeze({
  gemini: 'Gemini',
  gpt: 'GPT',
  claude: 'Claude',
  deepseek: 'DeepSeek',
});
export const DEFAULT_FAMILY_KEYWORDS = Object.freeze({
  gemini: ['gemini', 'helium', 'neon', 'carbon', 'argon', 'hydrogen'],
  gpt: ['gpt', 'codex', 'luna', 'sol', 'astra', 'terra'],
  claude: ['claude', 'opus', 'sonnet', 'haiku', 'fable'],
  deepseek: ['deepseek'],
});
const FAMILY_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

const SENSITIVE_FIELD = /(?:password|passwd|token|secret|api[_-]?key|apikey|credential|cookie|authorization|access[_-]?key|private[_-]?key|auth)/i;
const indentOf = (line) => line.length - line.trimStart().length;
const isBlankOrComment = (line) => {
  const trimmed = line.trim();
  return trimmed === '' || trimmed.startsWith('#');
};

function dshHomeDir(override = '') {
  if (typeof override === 'string' && override.trim()) return path.resolve(override.trim());
  return path.resolve(process.env.DSH_HOME || path.join(homedir(), '.dsh'));
}

function timestampTag() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}`;
}

function readJsonSafe(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function writeFileAtomic(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  if (existsSync(file) && readFileSync(file, 'utf8') === content) {
    return { status: 'unchanged', file };
  }
  const tmp = `${file}.family-tiers-${process.pid}-${Date.now()}.tmp`;
  writeFileSync(tmp, content, 'utf8');
  if (process.platform === 'win32') {
    copyFileSync(tmp, file);
    rmSync(tmp, { force: true });
  } else {
    renameSync(tmp, file);
  }
  return { status: 'updated', file };
}

export class FamilyTiersError extends Error {
  constructor(message, code = 'INVALID', status = 400) {
    super(message);
    this.name = 'FamilyTiersError';
    this.code = code;
    this.status = status;
  }
}

export function resolveFamilyTiersPath({ filePath = '', repoRoot = '', dshHome = '' } = {}) {
  if (typeof filePath === 'string' && filePath.trim()) return path.resolve(filePath.trim());
  if (process.env.DSH_AU_FAMILY_TIERS_PATH) return path.resolve(process.env.DSH_AU_FAMILY_TIERS_PATH);
  const root = typeof repoRoot === 'string' && repoRoot.trim() ? path.resolve(repoRoot.trim()) : getRepoRoot();
  if (root) {
    const modelsDir = path.join(root, 'app-config', 'models');
    const repoFile = path.join(modelsDir, 'family-tiers.json');
    if (existsSync(repoFile) || existsSync(modelsDir)) return repoFile;
  }
  return path.join(dshHomeDir(dshHome), 'family-tiers.json');
}

export function createDefaultFamilyTiers() {
  const families = {};
  for (const fid of FAMILY_IDS) {
    families[fid] = {
      label: DEFAULT_FAMILY_LABELS[fid],
      tiers: { light: null, medium: null, heavy: null },
    };
  }
  return {
    schemaVersion: FAMILY_TIERS_SCHEMA_VERSION,
    description: '按模型家族（Gemini / GPT / Claude / DeepSeek）划分轻/中/重三档（模型 + 思考强度）的配置；保存后同步 DSH 子代理白名单与新对话默认模型。',
    tierOrder: [...TIER_IDS],
    tierLabels: {
      light: { ...DEFAULT_TIER_LABELS.light },
      medium: { ...DEFAULT_TIER_LABELS.medium },
      heavy: { ...DEFAULT_TIER_LABELS.heavy },
    },
    subagentPolicy: 'all_tiers',
    defaultChat: null,
    families,
  };
}

function normalizeSlot(raw, strict = false) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    if (strict) throw new FamilyTiersError('档位配置必须是对象或 null');
    return null;
  }
  for (const key of Object.keys(raw)) {
    if (SENSITIVE_FIELD.test(key)) throw new FamilyTiersError('档位配置含有不允许的字段', 'SENSITIVE_FIELD');
  }
  const provider = String(raw.provider || '').trim();
  const model = String(raw.model || '').trim();
  if (!provider || !model) {
    if (strict) throw new FamilyTiersError('档位配置缺少有效的 provider/model');
    return null;
  }
  const rawEf = String(raw.reasoningEffort || 'medium').trim().toLowerCase();
  const reasoningEffort = VALID_EFFORTS.includes(rawEf) ? rawEf : 'medium';
  return { provider, model, reasoningEffort };
}

function normalizeKeywords(rawKeywords, fid, label) {
  let list = [];
  if (Array.isArray(rawKeywords)) {
    list = rawKeywords.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean);
  } else if (typeof rawKeywords === 'string' && rawKeywords.trim()) {
    list = rawKeywords.split(/[,，\s]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
  } else if (DEFAULT_FAMILY_KEYWORDS[fid]) {
    list = [...DEFAULT_FAMILY_KEYWORDS[fid]];
  } else {
    list = [fid.toLowerCase(), String(label || '').trim().toLowerCase()].filter(Boolean);
  }
  return [...new Set(list)].slice(0, 20);
}

export function normalizeFamilyTiers(raw, { strict = false } = {}) {
  const base = createDefaultFamilyTiers();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (strict) throw new FamilyTiersError('家族三档配置必须是 JSON 对象');
    return base;
  }
  for (const key of Object.keys(raw)) {
    if (SENSITIVE_FIELD.test(key)) throw new FamilyTiersError('配置含有不允许的字段', 'SENSITIVE_FIELD');
  }
  const subagentPolicy = raw.subagentPolicy === 'light_only' ? 'light_only' : 'all_tiers';
  const defaultChat = normalizeSlot(raw.defaultChat, strict);
  const families = {};
  const hasExplicitFamilies = Object.hasOwn(raw, 'families') && raw.families && typeof raw.families === 'object' && !Array.isArray(raw.families);
  if (Object.hasOwn(raw, 'families') && !hasExplicitFamilies) {
    if (strict) throw new FamilyTiersError('families 必须是对象');
  }
  const sourceEntries = hasExplicitFamilies
    ? Object.entries(raw.families)
    : DEFAULT_FAMILY_IDS.map((fid) => [fid, null]);

  for (const [rawFid, src] of sourceEntries) {
    const fid = String(rawFid || '').trim().toLowerCase();
    if (!FAMILY_ID_RE.test(fid)) {
      if (strict) throw new FamilyTiersError(`无效的家族标识: ${rawFid}`);
      continue;
    }
    if (SENSITIVE_FIELD.test(fid)) throw new FamilyTiersError('家族标识含有不允许的字段', 'SENSITIVE_FIELD');
    if (src && typeof src === 'object') {
      for (const k of Object.keys(src)) {
        if (SENSITIVE_FIELD.test(k)) throw new FamilyTiersError('家族配置含有不允许的字段', 'SENSITIVE_FIELD');
      }
    }
    const label = String(src?.label || DEFAULT_FAMILY_LABELS[fid] || fid).trim() || fid;
    const tiers = {};
    for (const tid of TIER_IDS) {
      tiers[tid] = normalizeSlot(src?.tiers?.[tid], strict);
    }
    const entry = { label, tiers };
    if (src && (Array.isArray(src.keywords) || typeof src.keywords === 'string')) {
      entry.keywords = normalizeKeywords(src.keywords, fid, label);
    } else if (!DEFAULT_FAMILY_KEYWORDS[fid]) {
      entry.keywords = normalizeKeywords(null, fid, label);
    }
    families[fid] = entry;
  }
  return {
    ...base,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description : base.description,
    subagentPolicy,
    defaultChat,
    families,
  };
}

export function collectAllowedSubagentModels(tiersData, { allowedProviders = null } = {}) {
  const normalized = normalizeFamilyTiers(tiersData);
  const tierScope = normalized.subagentPolicy === 'light_only' ? ['light'] : TIER_IDS;
  const out = [];
  const seen = new Set();
  for (const fam of Object.values(normalized.families || {})) {
    if (!fam) continue;
    for (const tid of tierScope) {
      const slot = fam.tiers[tid];
      if (!slot) continue;
      if (allowedProviders && allowedProviders.size > 0 && !allowedProviders.has(slot.provider)) continue;
      const key = `${slot.provider}\0${slot.model}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ provider: slot.provider, model: slot.model });
    }
  }
  return out;
}

function findTopLevelBlock(lines, blockId) {
  const re = new RegExp(`^-\\s+id:\\s*["']?${blockId}["']?\\s*(?:#.*)?$`);
  const start = lines.findIndex((line) => indentOf(line) === 0 && re.test(line.trim()));
  if (start === -1) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (!isBlankOrComment(lines[i]) && indentOf(lines[i]) === 0) {
      end = i;
      break;
    }
  }
  return { start, end };
}

function findDeclaredProvidersInPatch(lines) {
  const providers = new Set();
  const llm = findTopLevelBlock(lines, 'llm-pi-ai');
  if (!llm) return providers;
  let providersIdx = -1;
  for (let i = llm.start + 1; i < llm.end; i += 1) {
    if (!isBlankOrComment(lines[i]) && /^providers:\s*(?:#.*)?$/.test(lines[i].trim())) {
      providersIdx = i;
      break;
    }
  }
  if (providersIdx === -1) return providers;
  const baseIndent = indentOf(lines[providersIdx]);
  let childIndent = null;
  for (let i = providersIdx + 1; i < llm.end; i += 1) {
    if (isBlankOrComment(lines[i])) continue;
    const ind = indentOf(lines[i]);
    if (ind <= baseIndent) break;
    if (childIndent === null) childIndent = ind;
    if (ind === childIndent) {
      const m = /^([A-Za-z0-9._-]+):\s*(?:#.*)?$/.exec(lines[i].trim());
      if (m) providers.add(m[1]);
    }
  }
  return providers;
}

function replaceAllowedModelsInLines(lines, allowedModels) {
  const block = findTopLevelBlock(lines, 'subagent-model-selection-settings');
  if (!block) return { lines, changed: false };
  let amIdx = -1;
  for (let i = block.start + 1; i < block.end; i += 1) {
    if (!isBlankOrComment(lines[i]) && /^allowedModels:\s*(?:\[\s*\])?\s*(?:#.*)?$/.test(lines[i].trim())) {
      amIdx = i;
      break;
    }
  }
  if (amIdx === -1) return { lines, changed: false };
  const amIndent = indentOf(lines[amIdx]);
  let amEnd = block.end;
  for (let i = amIdx + 1; i < block.end; i += 1) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) <= amIndent) {
      amEnd = i;
      break;
    }
  }
  while (amEnd > amIdx + 1 && lines[amEnd - 1].trim() === '') amEnd -= 1;

  const pad = ' '.repeat(amIndent);
  const itemPad = ' '.repeat(amIndent + 2);
  const propPad = ' '.repeat(amIndent + 4);
  const nextBlock = allowedModels.length > 0
    ? [
      `${pad}allowedModels:`,
      ...allowedModels.flatMap((entry) => [
        `${itemPad}- provider: ${entry.provider}`,
        `${propPad}model: ${entry.model}`,
      ]),
    ]
    : [`${pad}allowedModels: []`];

  const oldBlock = lines.slice(amIdx, amEnd);
  const changed = oldBlock.length !== nextBlock.length || oldBlock.some((line, idx) => line !== nextBlock[idx]);
  if (!changed) return { lines, changed: false };
  const nextLines = [...lines];
  nextLines.splice(amIdx, amEnd - amIdx, ...nextBlock);
  return { lines: nextLines, changed: true };
}

function replaceDefaultChatInLines(lines, defaultChat, declaredProviders) {
  if (!defaultChat || !defaultChat.provider || !defaultChat.model) return { lines, changed: false };
  if (declaredProviders.size > 0 && !declaredProviders.has(defaultChat.provider)) return { lines, changed: false };
  const block = findTopLevelBlock(lines, 'agent-default-model');
  if (!block) return { lines, changed: false };
  let cfgIdx = -1;
  for (let i = block.start + 1; i < block.end; i += 1) {
    if (!isBlankOrComment(lines[i]) && /^config:\s*(?:#.*)?$/.test(lines[i].trim())) {
      cfgIdx = i;
      break;
    }
  }
  if (cfgIdx === -1) return { lines, changed: false };
  const cfgIndent = indentOf(lines[cfgIdx]);
  let cfgEnd = block.end;
  for (let i = cfgIdx + 1; i < block.end; i += 1) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) <= cfgIndent) {
      cfgEnd = i;
      break;
    }
  }
  while (cfgEnd > cfgIdx + 1 && lines[cfgEnd - 1].trim() === '') cfgEnd -= 1;

  const fieldPad = ' '.repeat(cfgIndent + 2);
  const nextBlock = [
    `${' '.repeat(cfgIndent)}config:`,
    `${fieldPad}provider: ${defaultChat.provider}`,
    `${fieldPad}model: ${defaultChat.model}`,
    `${fieldPad}reasoningEffort: ${defaultChat.reasoningEffort || 'medium'}`,
  ];
  const oldBlock = lines.slice(cfgIdx, cfgEnd);
  const changed = oldBlock.length !== nextBlock.length || oldBlock.some((line, idx) => line !== nextBlock[idx]);
  if (!changed) return { lines, changed: false };
  const nextLines = [...lines];
  nextLines.splice(cfgIdx, cfgEnd - cfgIdx, ...nextBlock);
  return { lines: nextLines, changed: true };
}

export function syncFamilyTiersToDshPatch({ dshPatchFile, tiersData, backupPrefix = '' } = {}) {
  const targetFile = path.resolve(dshPatchFile);
  if (!existsSync(targetFile)) {
    return { status: 'missing', changed: false, file: targetFile };
  }
  const rawText = readFileSync(targetFile, 'utf8');
  const eol = rawText.includes('\r\n') ? '\r\n' : '\n';
  let lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const declaredProviders = findDeclaredProvidersInPatch(lines);
  const allowedModels = collectAllowedSubagentModels(tiersData, { allowedProviders: declaredProviders });
  const amRes = replaceAllowedModelsInLines(lines, allowedModels);
  lines = amRes.lines;
  const dcRes = replaceDefaultChatInLines(lines, tiersData.defaultChat, declaredProviders);
  lines = dcRes.lines;
  const nextText = lines.join(eol);
  const changed = nextText !== rawText;
  if (changed) {
    if (backupPrefix) {
      copyFileSync(targetFile, `${targetFile}${backupPrefix}${timestampTag()}`);
    }
    writeFileSync(targetFile, nextText, 'utf8');
  }
  return { status: changed ? 'updated' : 'unchanged', changed, file: targetFile, allowedModels };
}

function resolveRepoProfilePatchFiles(repoRoot) {
  if (!repoRoot) return [];
  const syncDir = resolveSyncDir({ repoRoot });
  const manifestFile = path.join(syncDir, 'cloud', 'dsh-profiles.json');
  if (!existsSync(manifestFile)) return [];
  try {
    const parsed = readJsonSafe(manifestFile);
    const profiles = Array.isArray(parsed?.profiles) ? parsed.profiles : [];
    const files = profiles
      .map((item) => (typeof item?.file === 'string' ? item.file.trim() : ''))
      .filter(Boolean)
      .map((rel) => path.join(repoRoot, ...rel.split('/')))
      .filter((file) => existsSync(file));
    return [...new Set(files)];
  } catch {
    return [];
  }
}

export function readFamilyTiers(options = {}) {
  const filePath = resolveFamilyTiersPath(options);
  if (!existsSync(filePath)) {
    return { filePath, exists: false, familyTiers: createDefaultFamilyTiers() };
  }
  const raw = readJsonSafe(filePath);
  return { filePath, exists: true, familyTiers: normalizeFamilyTiers(raw) };
}

export function saveFamilyTiers(patch, options = {}) {
  const current = readFamilyTiers(options);
  const mergedInput = {
    ...current.familyTiers,
    ...(patch && typeof patch === 'object' ? patch : {}),
    families: patch?.families ? patch.families : current.familyTiers.families,
  };
  const next = normalizeFamilyTiers(mergedInput, { strict: true });
  const fileRes = writeFileAtomic(current.filePath, `${JSON.stringify(next, null, 2)}\n`);

  const dshHome = dshHomeDir(options.dshHome);
  const localPatchFile = path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml');
  const dsh = syncFamilyTiersToDshPatch({
    dshPatchFile: localPatchFile,
    tiersData: next,
    backupPrefix: '.bak-family-tiers-',
  });

  const repoRoot = options.repoRoot !== undefined
    ? options.repoRoot
    : (options.filePath ? '' : getRepoRoot());
  const repoDsh = [];
  if (repoRoot) {
    for (const repoFile of resolveRepoProfilePatchFiles(repoRoot)) {
      repoDsh.push(syncFamilyTiersToDshPatch({
        dshPatchFile: repoFile,
        tiersData: next,
        backupPrefix: '',
      }));
    }
  }

  return {
    filePath: current.filePath,
    exists: true,
    familyTiers: next,
    fileResult: fileRes,
    syncResult: { dsh, repoDsh },
  };
}
