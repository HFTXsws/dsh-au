import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('package.json 保持 dsh-au 包名并暴露公共子路径导出', () => {
  const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-au');
  const expected = {
    './sync-repo': './lib/sync-repo.js',
    './config-store': './lib/config-store.js',
    './cloud-manifest': './lib/cloud-manifest.js',
    './local-bindings': './lib/local-bindings.js',
    './plugin-bundles': './lib/plugin-bundles.js',
    './plugin-profile-state': './lib/plugin-profile-state.js',
    './plugin-runtime': './lib/plugin-runtime.js',
    './plugin-links': './lib/plugin-links.js',
    './legacy-cleanup': './lib/legacy-cleanup.js',
    './official-settings-sync': './lib/official-settings-sync.js',
    './plugin-doctor': './lib/plugin-doctor.js',
    './service-doctor': './lib/service-doctor.js',
  };
  for (const [subpath, file] of Object.entries(expected)) {
    assert.equal(pkg.exports[subpath], file, `缺少导出 ${subpath}`);
  }
  assert.equal(pkg.icon, './icon.svg', 'package.json 必须声明顶层 icon');
  assert.equal(pkg.exports['./icon'], './icon.svg', 'package.json exports 必须暴露 ./icon');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('icon.svg'), 'package.json files 必须包含 icon.svg');
});

test('icon.svg 满足 DSH 插件图标自包含规范且客户端注册了匹配的 settings.section.icon', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const svg = readFileSync(join(root, 'icon.svg'), 'utf8');
  assert.match(svg, /width="1024"/);
  assert.match(svg, /height="1024"/);
  assert.match(svg, /viewBox="0 0 1024 1024"/);
  assert.doesNotMatch(svg, /<script|<style|<text|<image|<foreignObject|on[a-z]+=/i, 'icon.svg 必须保持纯矢量路径且无脚本/外链/text');
  const entry = readFileSync(join(root, 'client/src/16-entry.js'), 'utf8');
  assert.match(entry, /ctx\.slots\.inject\('settings\.section\.icon'/);
  assert.match(entry, /name:\s*'settings\.section\.icon'[\s\S]*?id:\s*'dsh-au'/);
});
