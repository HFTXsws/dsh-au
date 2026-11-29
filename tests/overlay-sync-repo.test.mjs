import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  resolveMachineSyncDir,
  resolveOverlaySyncRepoInfo,
  resolvePathAcrossLayers,
  resolveSyncLayers,
} from '../lib/sync-repo.js';
import { loadConfig, saveConfig } from '../lib/config-store.js';
import {
  readCloudDevices,
  readCloudManifest,
  readCloudManifestLayerMap,
  removeCloudService,
  upsertCloudDevice,
  upsertCloudPlugin,
  upsertCloudService,
  writeCloudDevices,
} from '../lib/cloud-manifest.js';
import {
  expandLocalPath,
  loadLocalBindings,
  machineFilePath,
  setLocalBindingService,
  toRepoRelativePath,
} from '../lib/local-bindings.js';
import {
  invokePrivateExtensionAction,
  loadPrivateExtensionDescriptors,
  runPrivateExtensionsDoctor,
} from '../lib/private-extensions.js';
import { loadMenuSpec, resolveMenuScriptPath } from '../lib/menu-runner.js';

function withIsolatedEnv(overrides, fn) {
  const keys = [
    'DSH_AU_SYNC_REPO',
    'DSH_AU_OVERLAY_SYNC_REPO',
    'DSH_AU_CONFIG_PATH',
    'DSH_AU_CLOUD_MANIFEST_PATH',
    'DSH_AU_LOCAL_DIR',
    'DSH_AU_LOCAL_BINDINGS_PATH',
    'DSH_AU_LOCAL_POINTER_PATH',
    'DSH_AU_LOCAL_STATE_PATH',
    'DSH_AU_MACHINES_DIR',
  ];
  const saved = new Map(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  for (const [k, v] of Object.entries(overrides || {})) {
    if (v === undefined || v === null) delete process.env[k];
    else process.env[k] = String(v);
  }
  const restore = () => {
    for (const [k, v] of saved.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.finally(restore);
    }
    restore();
    return result;
  } catch (err) {
    restore();
    throw err;
  }
}

test('自动探测 <syncRepoRoot>/private/dsh-sync 并支持显式 overlayRepoRoot 优先级与配置往返', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-au-overlay-detect-'));
  try {
    const baseRepo = path.join(root, 'base-repo');
    const nestedPrivate = path.join(baseRepo, 'private');
    const externalOverlay = path.join(root, 'external-overlay');
    const cfgPath = path.join(root, 'dsh-au.config.json');

    mkdirSync(path.join(baseRepo, 'dsh-sync', 'cloud'), { recursive: true });
    mkdirSync(path.join(externalOverlay, 'dsh-sync'), { recursive: true });
    writeFileSync(
      path.join(baseRepo, 'dsh-sync', 'cloud', 'dsh-profiles.json'),
      JSON.stringify({ schemaVersion: 1, profiles: [{ id: 'general', label: '通用', default: true }] }, null, 2),
      'utf8',
    );

    withIsolatedEnv({ DSH_AU_SYNC_REPO: baseRepo, DSH_AU_CONFIG_PATH: cfgPath }, () => {
      // 未建 private/dsh-sync 时不启用叠加层
      assert.deepEqual(resolveOverlaySyncRepoInfo(), {
        baseRepoRoot: path.resolve(baseRepo),
        overlayRepoRoot: null,
        source: 'none',
      });
      assert.equal(resolveSyncLayers().length, 1);

      // 创建嵌套 private/dsh-sync 后自动探测启用
      mkdirSync(path.join(nestedPrivate, 'dsh-sync'), { recursive: true });
      const autoInfo = resolveOverlaySyncRepoInfo();
      assert.equal(autoInfo.source, 'auto-private');
      assert.equal(autoInfo.overlayRepoRoot, path.resolve(nestedPrivate));
      assert.equal(resolveMachineSyncDir(), path.join(path.resolve(nestedPrivate), 'dsh-sync'));

      // 本机配置显式保存 overlayRepoRoot 覆盖自动探测且往返不丢
      saveConfig({ syncRepoRoot: baseRepo, overlayRepoRoot: externalOverlay });
      const loaded = loadConfig();
      assert.equal(loaded.overlayRepoRoot, externalOverlay);
      const cfgInfo = resolveOverlaySyncRepoInfo();
      assert.equal(cfgInfo.source, 'config');
      assert.equal(cfgInfo.overlayRepoRoot, path.resolve(externalOverlay));

      // 显式传空串关闭叠加与自动探测
      const disabledInfo = resolveOverlaySyncRepoInfo({ overlayRepoRoot: '' });
      assert.equal(disabledInfo.source, 'none');
      assert.equal(disabledInfo.overlayRepoRoot, null);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('云清单双层合并读取与归属隔离写回（overlay 服务不写进 base，云插件写回 base）', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-au-overlay-cloud-'));
  try {
    const baseRepo = path.join(root, 'base-repo');
    const privateRepo = path.join(baseRepo, 'private');
    mkdirSync(path.join(baseRepo, 'dsh-sync', 'cloud'), { recursive: true });
    mkdirSync(path.join(baseRepo, 'scripts'), { recursive: true });
    mkdirSync(path.join(privateRepo, 'dsh-sync', 'cloud'), { recursive: true });
    mkdirSync(path.join(privateRepo, 'gateways'), { recursive: true });

    const baseScript = path.join(baseRepo, 'scripts', 'shared-svc.mjs');
    const privateScript = path.join(privateRepo, 'gateways', 'private-svc.mjs');
    writeFileSync(baseScript, '// shared\n', 'utf8');
    writeFileSync(privateScript, '// private\n', 'utf8');

    writeFileSync(
      path.join(baseRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'),
      JSON.stringify({
        schemaVersion: 1,
        services: {
          shared_svc: { name: '共享服务', scriptPath: 'scripts/shared-svc.mjs' },
          override_svc: { name: '基础版本', scriptPath: 'scripts/shared-svc.mjs' },
        },
        devices: [{ id: 'dev-base', name: 'BaseHost', baseUrl: 'http://192.0.2.10:3000' }],
        plugins: [{ id: 'demo-plugin', package: 'demo-plugin', version: '1.0.0' }],
      }, null, 2),
      'utf8',
    );
    writeFileSync(
      path.join(privateRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'),
      JSON.stringify({
        schemaVersion: 1,
        services: {
          override_svc: { name: '叠加覆盖版本', scriptPath: 'gateways/private-svc.mjs' },
          private_only: { name: '私人服务', scriptPath: 'gateways/private-svc.mjs' },
        },
        devices: [{ id: 'dev-private', name: 'PrivateHost', baseUrl: 'http://192.0.2.20:3000' }],
      }, null, 2),
      'utf8',
    );

    withIsolatedEnv({ DSH_AU_SYNC_REPO: baseRepo }, () => {
      const { manifest: merged } = readCloudManifest();
      assert.equal(merged.services.shared_svc.name, '共享服务');
      assert.equal(merged.services.override_svc.name, '叠加覆盖版本');
      assert.equal(merged.services.private_only.name, '私人服务');
      assert.deepEqual(merged.devices.map((d) => d.id), ['dev-base', 'dev-private']);

      // 位于 overlay 内的服务上云应仅写入 overlay 的 manifest.cloud.json
      upsertCloudService({ name: '新私人服务', scriptPath: privateScript }, 'new_private_svc');
      const rawBase = JSON.parse(readFileSync(path.join(baseRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      const rawOverlay = JSON.parse(readFileSync(path.join(privateRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      assert.equal(rawBase.services.new_private_svc, undefined);
      assert.equal(rawOverlay.services.new_private_svc.scriptPath, 'gateways/private-svc.mjs');

      // 位于 base 内的服务与云插件写回 base，绝不混入 overlay 私人服务
      upsertCloudService({ name: '新共享服务', scriptPath: baseScript }, 'new_shared_svc');
      upsertCloudPlugin({ id: 'extra-plugin', package: 'extra-plugin', version: '2.0.0' });
      const rawBase2 = JSON.parse(readFileSync(path.join(baseRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      assert.equal(rawBase2.services.new_shared_svc.scriptPath, 'scripts/shared-svc.mjs');
      assert.equal(rawBase2.services.private_only, undefined);
      assert.ok(rawBase2.plugins.extra_plugin || rawBase2.plugins['extra-plugin']);

      // 删除 overlay 服务只删 overlay
      removeCloudService('new_private_svc');
      const rawOverlay2 = JSON.parse(readFileSync(path.join(privateRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      assert.equal(rawOverlay2.services.new_private_svc, undefined);

      // 仓库外新服务（脚本不在任一仓内）启用叠加仓后默认写进 overlay，避免泄漏到公共主仓
      upsertCloudService(
        { name: '仓库外服务', scriptPath: path.join(root, 'outside-tool.exe'), health: 'http://192.0.2.99:7000/' },
        'external_svc',
      );
      const rawBase3 = JSON.parse(readFileSync(path.join(baseRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      const rawOverlay3 = JSON.parse(readFileSync(path.join(privateRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      assert.equal(rawBase3.services.external_svc, undefined);
      assert.equal(rawOverlay3.services.external_svc.health, 'http://192.0.2.99:7000/');

      // 新增设备（writeCloudDevices / upsertCloudDevice）默认落入 overlay，原 base 设备留在 base
      const currentDevices = readCloudDevices();
      writeCloudDevices([
        ...currentDevices,
        { id: 'dev-new-home', name: 'NewHomeHost', baseUrl: 'http://192.0.2.30:3000' },
      ]);
      upsertCloudDevice({ id: 'dev-upserted', name: 'UpsertedHost', baseUrl: 'http://192.0.2.31:3000' });
      const rawBase4 = JSON.parse(readFileSync(path.join(baseRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      const rawOverlay4 = JSON.parse(readFileSync(path.join(privateRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json'), 'utf8'));
      assert.deepEqual(rawBase4.devices.map((d) => d.id), ['dev-base']);
      assert.deepEqual(rawOverlay4.devices.map((d) => d.id), ['dev-private', 'dev-new-home', 'dev-upserted']);

      // 来源层映射：准确区分 base（公开）与 overlay（私人，含覆盖项），单仓模式不打标
      const layerMap = readCloudManifestLayerMap();
      assert.equal(layerMap.hasOverlay, true);
      assert.equal(layerMap.services.shared_svc, 'base');
      assert.equal(layerMap.services.new_shared_svc, 'base');
      assert.equal(layerMap.services.override_svc, 'overlay');
      assert.equal(layerMap.services.private_only, 'overlay');
      assert.equal(layerMap.services.external_svc, 'overlay');
      assert.equal(layerMap.devices['dev-base'], 'base');
      assert.equal(layerMap.devices['dev-private'], 'overlay');
      assert.equal(layerMap.devices['dev-new-home'], 'overlay');

      // 显式关闭叠加仓时 hasOverlay=false，避免单仓环境出现冗余标签
      withIsolatedEnv({ DSH_AU_SYNC_REPO: baseRepo, DSH_AU_CLOUD_MANIFEST_PATH: path.join(baseRepo, 'dsh-sync', 'cloud', 'manifest.cloud.json') }, () => {
        assert.deepEqual(readCloudManifestLayerMap(), { hasOverlay: false, services: {}, devices: {} });
      });
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('本机绑定落入叠加仓，并支持跨层相对路径归一与展开', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-au-overlay-bindings-'));
  try {
    const baseRepo = path.join(root, 'base-repo');
    const privateRepo = path.join(baseRepo, 'private');
    mkdirSync(path.join(baseRepo, 'dsh-sync'), { recursive: true });
    mkdirSync(path.join(baseRepo, 'scripts'), { recursive: true });
    mkdirSync(path.join(privateRepo, 'dsh-sync', 'machines'), { recursive: true });
    mkdirSync(path.join(privateRepo, 'gateways'), { recursive: true });

    const baseScript = path.join(baseRepo, 'scripts', 'base-runner.mjs');
    const privateScript = path.join(privateRepo, 'gateways', 'priv-runner.mjs');
    writeFileSync(baseScript, '// base\n', 'utf8');
    writeFileSync(privateScript, '// priv\n', 'utf8');

    withIsolatedEnv({ DSH_AU_SYNC_REPO: baseRepo }, () => {
      const mPath = machineFilePath('example-laptop');
      assert.equal(mPath, path.join(path.resolve(privateRepo), 'dsh-sync', 'machines', 'example-laptop.json'));

      assert.equal(toRepoRelativePath(privateScript), 'gateways/priv-runner.mjs');
      assert.equal(toRepoRelativePath(baseScript), 'scripts/base-runner.mjs');
      assert.equal(expandLocalPath('gateways/priv-runner.mjs'), path.resolve(privateScript));
      assert.equal(expandLocalPath('scripts/base-runner.mjs'), path.resolve(baseScript));
      assert.equal(resolvePathAcrossLayers('scripts/base-runner.mjs'), path.resolve(baseScript));

      writeFileSync(mPath, JSON.stringify({ schemaVersion: 2, machineId: 'example-laptop', displayName: '示例主机', services: {} }, null, 2), 'utf8');
      const r1 = setLocalBindingService('priv_svc', { name: '私人服务', scriptPath: privateScript }, 'example-laptop');
      const r2 = setLocalBindingService('base_svc', { name: '共享服务', scriptPath: baseScript }, 'example-laptop');
      assert.equal(r1.ok, true);
      assert.equal(r2.ok, true);
      assert.equal(existsSync(mPath), true);
      assert.equal(existsSync(path.join(baseRepo, 'dsh-sync', 'machines', 'example-laptop.json')), false);
      const loadedBindings = loadLocalBindings('example-laptop');
      assert.equal(loadedBindings.services.priv_svc.scriptPath, 'gateways/priv-runner.mjs');
      assert.equal(loadedBindings.services.base_svc.scriptPath, 'scripts/base-runner.mjs');
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('私人扩展与快捷菜单支持双层叠加合并、来源仓注入与跨层脚本解析', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-au-overlay-ext-menu-'));
  try {
    const baseRepo = path.join(root, 'base-repo');
    const privateRepo = path.join(baseRepo, 'private');

    // 1. 构造双层扩展：shared-ext 仅在 base，override-ext 在两层都有，private-ext 仅在 overlay
    const makeExt = (repo, id, title, order) => {
      const dir = path.join(repo, 'dsh-sync', 'extensions', id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'extension.json'), JSON.stringify({
        id,
        title,
        order,
        surfaces: ['workbench'],
        clientFile: 'client.js',
        serverFile: 'server.js',
      }, null, 2), 'utf8');
      writeFileSync(path.join(dir, 'client.js'), 'return () => ({ renderCenter: () => null, renderInspector: () => null });\n', 'utf8');
      writeFileSync(
        path.join(dir, 'server.js'),
        'export async function handleAction({ action, ctx }) { return { action, syncRepoRoot: ctx.syncRepoRoot, baseRepoRoot: ctx.baseRepoRoot, overlayRepoRoot: ctx.overlayRepoRoot, sourceLayer: ctx.sourceLayer }; }\n',
        'utf8',
      );
    };
    makeExt(baseRepo, 'shared-ext', '共享扩展', 10);
    makeExt(baseRepo, 'override-ext', '基础扩展', 20);
    makeExt(privateRepo, 'override-ext', '覆盖扩展', 20);
    makeExt(privateRepo, 'private-ext', '私人扩展', 30);

    // 2. 构造双层菜单与对应脚本
    mkdirSync(path.join(baseRepo, 'scripts'), { recursive: true });
    mkdirSync(path.join(privateRepo, 'scripts'), { recursive: true });
    const baseMenuScript = path.join(baseRepo, 'scripts', 'common.ps1');
    const privMenuScript = path.join(privateRepo, 'scripts', 'private-tool.ps1');
    writeFileSync(baseMenuScript, 'Write-Host common\n', 'utf8');
    writeFileSync(privMenuScript, 'Write-Host private\n', 'utf8');

    writeFileSync(path.join(baseRepo, 'dsh-sync', 'menu.json'), JSON.stringify({
      scriptBaseDir: 'scripts',
      groups: [{ id: 'base-grp', label: '通用', items: [
        { code: '11', label: '通用同步', runner: 'platform', script: 'common' },
        { code: '20', label: '将被覆盖', runner: 'platform', script: 'common' },
      ] }],
    }, null, 2), 'utf8');
    writeFileSync(path.join(privateRepo, 'dsh-sync', 'menu.json'), JSON.stringify({
      scriptBaseDir: 'scripts',
      groups: [{ id: 'priv-grp', label: '私人', items: [
        { code: '20', label: '私人覆盖项', runner: 'platform', script: 'private-tool' },
        { code: '99', label: '仅私人项', runner: 'platform', script: 'private-tool' },
      ] }],
    }, null, 2), 'utf8');

    await withIsolatedEnv({ DSH_AU_SYNC_REPO: baseRepo }, async () => {
      const descriptors = loadPrivateExtensionDescriptors();
      assert.deepEqual(descriptors.map((d) => [d.id, d.title, d.sourceLayer]), [
        ['shared-ext', '共享扩展', 'base'],
        ['override-ext', '覆盖扩展', 'overlay'],
        ['private-ext', '私人扩展', 'overlay'],
      ]);

      const privRes = await invokePrivateExtensionAction('private-ext', 'ping', {});
      assert.equal(privRes.syncRepoRoot, path.resolve(privateRepo));
      assert.equal(privRes.baseRepoRoot, path.resolve(baseRepo));
      assert.equal(privRes.overlayRepoRoot, path.resolve(privateRepo));
      assert.equal(privRes.sourceLayer, 'overlay');

      const sharedRes = await invokePrivateExtensionAction('shared-ext', 'ping', {});
      assert.equal(sharedRes.syncRepoRoot, path.resolve(baseRepo));
      assert.equal(sharedRes.sourceLayer, 'base');

      const doctor = await runPrivateExtensionsDoctor();
      assert.equal(doctor.ok, true);
      assert.equal(doctor.overlayRepoRoot, path.resolve(privateRepo));
      assert.equal(doctor.extensions.length, 3);

      const menu = loadMenuSpec();
      const allMenuItems = menu.groups.flatMap((g) => g.items || []);
      const byCode = new Map(allMenuItems.map((it) => [it.code, it]));
      assert.equal(byCode.get('11')?.label, '通用同步');
      assert.equal(byCode.get('20')?.label, '私人覆盖项');
      assert.equal(byCode.get('99')?.label, '仅私人项');
      assert.equal(resolveMenuScriptPath(byCode.get('11'), 'win32'), path.resolve(baseMenuScript));
      assert.equal(resolveMenuScriptPath(byCode.get('20'), 'win32'), path.resolve(privMenuScript));
      assert.equal(resolveMenuScriptPath(byCode.get('99'), 'win32'), path.resolve(privMenuScript));
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


