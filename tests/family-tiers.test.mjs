import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  collectAllowedSubagentModels,
  createDefaultFamilyTiers,
  normalizeFamilyTiers,
  readFamilyTiers,
  saveFamilyTiers,
} from '../lib/family-tiers.js';

function createTempEnv() {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-au-family-tiers-'));
  const dshHome = path.join(root, 'dsh');
  const repoRoot = path.join(root, 'sync-repo');
  mkdirSync(path.join(dshHome, 'profiles', 'desktop'), { recursive: true });
  mkdirSync(path.join(repoRoot, 'app-config', 'models'), { recursive: true });
  mkdirSync(path.join(repoRoot, 'app-config', 'dsh'), { recursive: true });
  mkdirSync(path.join(repoRoot, 'dsh-sync', 'cloud'), { recursive: true });

  const makePatch = (includeExtra = false) => [
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      demo-gemini:',
    '        models: []',
    '      demo-gpt:',
    '        models: []',
    ...(includeExtra ? ['      local-only:', '        models: []'] : []),
    '- id: agent-default-model',
    '  config:',
    '    provider: demo-gemini',
    '    model: demo-gemini-old',
    '    reasoningEffort: medium',
    '- id: subagent-model-selection-settings',
    '  config:',
    '    enabled: true',
    '    allowedModels:',
    '      - provider: demo-gemini',
    '        model: demo-gemini-old',
    '- id: dsh-au',
    '  disabled: false',
    '',
  ].join('\n');

  writeFileSync(path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml'), makePatch(true), 'utf8');
  writeFileSync(path.join(repoRoot, 'app-config', 'dsh', 'cordis.patch.general.yml'), makePatch(false), 'utf8');
  writeFileSync(
    path.join(repoRoot, 'dsh-sync', 'cloud', 'dsh-profiles.json'),
    JSON.stringify({ defaultProfile: 'general', profiles: [{ id: 'general', file: 'app-config/dsh/cordis.patch.general.yml' }] }),
    'utf8',
  );

  return { root, dshHome, repoRoot, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('normalizeFamilyTiers 默认结构合法并拦截敏感字段', () => {
  const def = createDefaultFamilyTiers();
  assert.equal(def.subagentPolicy, 'all_tiers');
  assert.deepEqual(Object.keys(def.families), ['gemini', 'gpt', 'claude', 'deepseek']);
  assert.throws(() => normalizeFamilyTiers({ apiKey: 'secret' }, { strict: true }), /不允许的字段/);
});

test('saveFamilyTiers 写入真源并同步本机 DSH（带备份）与仓库模板（按已声明 provider 过滤且零备份）', () => {
  const env = createTempEnv();
  try {
    const res = saveFamilyTiers({
      subagentPolicy: 'all_tiers',
      defaultChat: { provider: 'demo-gemini', model: 'demo-gemini-pro', reasoningEffort: 'medium' },
      families: {
        gemini: {
          label: 'Gemini',
          tiers: {
            light: { provider: 'demo-gemini', model: 'demo-gemini-fast', reasoningEffort: 'medium' },
            medium: { provider: 'demo-gemini', model: 'demo-gemini-pro', reasoningEffort: 'medium' },
            heavy: { provider: 'demo-gemini', model: 'demo-gemini-pro', reasoningEffort: 'xhigh' },
          },
        },
        gpt: {
          label: 'GPT',
          tiers: {
            light: { provider: 'demo-gpt', model: 'demo-gpt-mini', reasoningEffort: 'low' },
            medium: null,
            heavy: null,
          },
        },
        claude: { label: 'Claude', tiers: { light: null, medium: null, heavy: null } },
        deepseek: {
          label: 'DeepSeek',
          tiers: {
            light: { provider: 'local-only', model: 'demo-deepseek', reasoningEffort: 'medium' },
            medium: null,
            heavy: null,
          },
        },
      },
    }, { repoRoot: env.repoRoot, dshHome: env.dshHome });

    assert.equal(res.syncResult.dsh.status, 'updated');
    assert.equal(res.syncResult.repoDsh[0].status, 'updated');

    const loaded = readFamilyTiers({ repoRoot: env.repoRoot, dshHome: env.dshHome });
    assert.equal(loaded.exists, true);
    assert.equal(loaded.familyTiers.families.gemini.tiers.light.model, 'demo-gemini-fast');

    const localPatch = readFileSync(path.join(env.dshHome, 'profiles', 'desktop', 'cordis.patch.yml'), 'utf8');
    const repoPatch = readFileSync(path.join(env.repoRoot, 'app-config', 'dsh', 'cordis.patch.general.yml'), 'utf8');
    assert.ok(localPatch.includes('model: demo-gemini-fast'));
    assert.ok(localPatch.includes('model: demo-gemini-pro'));
    assert.ok(localPatch.includes('model: demo-deepseek'));
    assert.equal(repoPatch.includes('demo-deepseek'), false);
    assert.ok(repoPatch.includes('model: demo-gemini-fast'));

    const localBaks = readdirSync(path.join(env.dshHome, 'profiles', 'desktop')).filter((n) => n.includes('.bak-family-tiers-'));
    const repoBaks = readdirSync(path.join(env.repoRoot, 'app-config', 'dsh')).filter((n) => n.includes('.bak-'));
    assert.equal(localBaks.length, 1);
    assert.equal(repoBaks.length, 0);

    const lightOnly = collectAllowedSubagentModels({ ...loaded.familyTiers, subagentPolicy: 'light_only' });
    assert.equal(lightOnly.some((x) => x.model === 'demo-gemini-pro'), false);
    assert.equal(lightOnly.some((x) => x.model === 'demo-gemini-fast'), true);
  } finally {
    env.cleanup();
  }
});

test('支持自定义家族的新增、改名与删除，并即时同步 DSH 子代理白名单', () => {
  const env = createTempEnv();
  try {
    // 1. 新增自定义家族 grok 并绑定档位
    const added = saveFamilyTiers({
      subagentPolicy: 'all_tiers',
      defaultChat: null,
      families: {
        gemini: {
          label: 'Gemini',
          tiers: { light: { provider: 'demo-gemini', model: 'demo-gemini-fast', reasoningEffort: 'medium' }, medium: null, heavy: null },
        },
        grok: {
          label: 'Grok',
          keywords: ['grok', 'xai'],
          tiers: { light: { provider: 'demo-gpt', model: 'demo-grok-fast', reasoningEffort: 'medium' }, medium: null, heavy: null },
        },
      },
    }, { repoRoot: env.repoRoot, dshHome: env.dshHome });

    assert.deepEqual(Object.keys(added.familyTiers.families), ['gemini', 'grok']);
    assert.deepEqual(added.familyTiers.families.grok.keywords, ['grok', 'xai']);
    const patch1 = readFileSync(path.join(env.dshHome, 'profiles', 'desktop', 'cordis.patch.yml'), 'utf8');
    assert.ok(patch1.includes('model: demo-grok-fast'));

    // 2. 删除 grok 家族后，白名单自动移除其模型
    const removed = saveFamilyTiers({
      subagentPolicy: 'all_tiers',
      defaultChat: null,
      families: {
        gemini: added.familyTiers.families.gemini,
      },
    }, { repoRoot: env.repoRoot, dshHome: env.dshHome });
    assert.deepEqual(Object.keys(removed.familyTiers.families), ['gemini']);
    const patch2 = readFileSync(path.join(env.dshHome, 'profiles', 'desktop', 'cordis.patch.yml'), 'utf8');
    assert.equal(patch2.includes('demo-grok-fast'), false);
    assert.ok(patch2.includes('model: demo-gemini-fast'));
  } finally {
    env.cleanup();
  }
});
