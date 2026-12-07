import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  resolveOverlaySyncRepoInfo,
  resolveSyncDir,
  resolveSyncLayers,
  resolveSyncRepoRoot,
} from './sync-repo.js';
import { createExtSecretStore } from './ext-secrets.js';

const VALID_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const VALID_SURFACES = new Set(['workbench', 'sidebar']);
const moduleCache = new Map();

export function normalizeSidebarMode(raw) {
  return String(raw?.sidebarMode || '').trim() === 'workspaces' ? 'workspaces' : '';
}

/**
 * 归一化扩展挂载表面列表（默认仅挂载到工作台弹窗 ['workbench']，保持旧扩展零改动兼容；
 * 若声明 surfaces: ['sidebar'] 或 sidebar: true，则挂载到左侧栏工作区树与主舞台）。
 */
export function normalizeExtensionSurfaces(raw) {
  if (Array.isArray(raw?.surfaces)) {
    const clean = [...new Set(
      raw.surfaces
        .map((item) => String(item || '').trim().toLowerCase())
        .filter((item) => VALID_SURFACES.has(item)),
    )];
    if (clean.length > 0) return clean;
  }
  if (raw?.sidebar === true || (raw?.sidebar && typeof raw.sidebar === 'object')) {
    return raw?.workbench === true ? ['sidebar', 'workbench'] : ['sidebar'];
  }
  return ['workbench'];
}

function inspectExtFileRef(extDir, relPath, defaultName) {
  const raw = typeof relPath === 'string' && relPath.trim() ? relPath.trim() : defaultName;
  const full = path.resolve(extDir, raw);
  const rel = path.relative(extDir, full);
  const escaped = !rel || rel.startsWith('..') || path.isAbsolute(rel);
  return {
    raw,
    explicit: typeof relPath === 'string' && Boolean(relPath.trim()),
    escaped,
    full: escaped ? null : full,
    exists: !escaped && existsSync(full),
  };
}

function resolveSafeExtFile(extDir, relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return null;
  const full = path.resolve(extDir, relPath.trim());
  const rel = path.relative(extDir, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return existsSync(full) ? full : null;
}

function readExtManifest(extDir) {
  const manifestPath = path.join(extDir, 'extension.json');
  if (!existsSync(manifestPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^﻿/, ''));
    const id = String(raw?.id || '').trim();
    const title = String(raw?.title || '').trim();
    if (!VALID_ID_RE.test(id) || !title) return null;
    const sidebarMode = normalizeSidebarMode(raw);
    const clientPath = resolveSafeExtFile(extDir, raw.clientFile || 'client.js');
    const stylePath = resolveSafeExtFile(extDir, raw.styleFile || 'styles.css');
    const serverPath = resolveSafeExtFile(extDir, raw.serverFile || 'server.js');
    if (sidebarMode === 'workspaces' && !serverPath) return null;
    return {
      id,
      title,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 100,
      iconSvg: typeof raw.iconSvg === 'string' ? raw.iconSvg : '',
      surfaces: normalizeExtensionSurfaces(raw),
      sidebarMode,
      allowPreviewBridge: raw.allowPreviewBridge === true,
      extDir,
      clientPath: sidebarMode === 'workspaces' ? (clientPath || '') : clientPath,
      stylePath,
      serverPath,
    };
  } catch {
    return null;
  }
}

export function loadPrivateExtensionDescriptors(pathOpts = {}) {
  const baseRepoRoot = resolveSyncRepoRoot(pathOpts);
  if (!baseRepoRoot) return [];
  const layers = resolveSyncLayers(pathOpts).filter((layer) => layer.layer !== 'plugin');
  if (layers.length === 0) return [];

  const byId = new Map();
  for (const layer of layers) {
    const extRoot = path.join(layer.syncDir, 'extensions');
    if (!existsSync(extRoot)) continue;
    for (const dirent of readdirSync(extRoot, { withFileTypes: true })) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
      const desc = readExtManifest(path.join(extRoot, dirent.name));
      if (desc) {
        byId.set(desc.id, {
          ...desc,
          sourceLayer: layer.layer,
          sourceRepoRoot: layer.repoRoot,
        });
      }
    }
  }

  const entries = [...byId.values()];
  entries.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return entries;
}

/**
 * 供前端工作台消费的扩展清单（含静态样式与客户端模块文本）。
 * 未配置 syncRepoRoot 时直接返回空数组，保证出厂版本零私人逻辑。
 */
export function listPrivateExtensionsForClient(pathOpts = {}) {
  return loadPrivateExtensionDescriptors(pathOpts).map((item) => ({
    id: item.id,
    title: item.title,
    order: item.order,
    iconSvg: item.iconSvg,
    surfaces: item.surfaces,
    sidebarMode: item.sidebarMode || '',
    sourceLayer: item.sourceLayer,
    styleText: item.stylePath ? readFileSync(item.stylePath, 'utf8') : '',
    clientScript: item.clientPath ? readFileSync(item.clientPath, 'utf8') : '',
  }));
}

/**
 * 只读校验扩展 listModels 的返回结构（供 doctor --extensions 使用）。
 * 返回 unknown action / 不是 ok 视为「未声明模型清单」，不报警告。
 */
export async function inspectExtensionModelList(mod, label = 'server.js') {
  const warnings = [];
  let res;
  try {
    res = await mod.handleAction({ action: 'listModels', body: {}, ctx: {} });
  } catch (err) {
    return [`${label} 的 listModels 调用抛错: ${err?.message || err}`];
  }
  if (!res?.ok || res.models === undefined) return warnings;
  if (!Array.isArray(res.models)) return [`${label} 的 listModels 返回的 models 不是数组`];
  const ids = new Set();
  res.models.forEach((m, i) => {
    const id = String(m?.id || '').trim();
    if (!id) warnings.push(`${label} 的 listModels 第 ${i + 1} 个模型缺少 id`);
    else if (ids.has(id)) warnings.push(`${label} 的 listModels 模型 id 重复: ${id}`);
    ids.add(id);
    const efforts = m?.reasoning?.efforts;
    if (efforts !== undefined && (!Array.isArray(efforts) || efforts.some((e) => !String(e?.id || '').trim()))) {
      warnings.push(`${label} 的 listModels 模型 ${id || i + 1} 的 reasoning.efforts 结构不合法`);
    }
    const def = m?.reasoning?.defaultEffort;
    if (def && Array.isArray(efforts) && !efforts.some((e) => e?.id === def)) {
      warnings.push(`${label} 的 listModels 模型 ${id} 的默认强度 ${def} 不在强度清单里`);
    }
  });
  if (res.defaultModelId && !ids.has(res.defaultModelId)) {
    warnings.push(`${label} 的 listModels 默认模型 ${res.defaultModelId} 不在清单里`);
  }
  return warnings;
}

/**
 * 只读校验工作区形态（sidebarMode: 'workspaces'）扩展的 listWorkspaces 返回结构。
 */
export async function inspectExtensionWorkspaceList(mod, label = 'server.js') {
  const issues = [];
  const warnings = [];
  if (typeof mod?.handleAction !== 'function') {
    issues.push(`${label} 未导出 handleAction 函数`);
    return { issues, warnings };
  }
  let res;
  try {
    res = await mod.handleAction({ action: 'listWorkspaces', body: {}, ctx: {} });
  } catch (err) {
    issues.push(`${label} 的 listWorkspaces 调用抛错: ${err?.message || err}`);
    return { issues, warnings };
  }
  if (!res || res.ok !== true) {
    issues.push(`${label} 的 listWorkspaces 未返回 ok: true${res?.error ? ` (${res.error})` : ''}`);
    return { issues, warnings };
  }
  if (!Array.isArray(res.workspaces)) {
    issues.push(`${label} 的 listWorkspaces 返回的 workspaces 不是数组`);
    return { issues, warnings };
  }
  if (res.canCreateSession !== undefined && typeof res.canCreateSession !== 'boolean') {
    warnings.push(`${label} 的 listWorkspaces 返回的 canCreateSession 应为布尔值`);
  }
  const wsIds = new Set();
  res.workspaces.forEach((ws, wi) => {
    const wsId = String(ws?.id || '').trim();
    const wsTitle = String(ws?.title || '').trim();
    const wsTag = wsId || wsTitle || `第 ${wi + 1} 个工作区`;
    if (!wsId) {
      warnings.push(`${label} 的 listWorkspaces 第 ${wi + 1} 个工作区缺少 id`);
    } else if (wsIds.has(wsId)) {
      warnings.push(`${label} 的 listWorkspaces 工作区 id 重复: ${wsId}`);
    }
    if (wsId) wsIds.add(wsId);
    if (!wsTitle) {
      warnings.push(`${label} 的 listWorkspaces 工作区 ${wsTag} 缺少 title`);
    }
    if (ws?.canCreateSession !== undefined && typeof ws.canCreateSession !== 'boolean') {
      warnings.push(`${label} 的 listWorkspaces 工作区 ${wsTag} 的 canCreateSession 应为布尔值`);
    }
    if (!Array.isArray(ws?.sessions)) {
      warnings.push(`${label} 的 listWorkspaces 工作区 ${wsTag} 的 sessions 不是数组`);
      return;
    }
    ws.sessions.forEach((session, si) => {
      const sId = String(session?.id || '').trim();
      const sTitle = String(session?.title || '').trim();
      if (!sId) {
        warnings.push(`${label} 的 listWorkspaces 工作区 ${wsTag} 第 ${si + 1} 个会话缺少 id`);
      }
      if (!sTitle) {
        warnings.push(`${label} 的 listWorkspaces 工作区 ${wsTag} 会话 ${sId || `#${si + 1}`} 缺少 title`);
      }
    });
  });
  return { issues, warnings };
}

/** 按服务端脚本 mtimeMs 热加载 ESM 模块，避免扩展更新后需重启宿主。 */
async function loadPrivateExtensionModule(serverPath) {
  const mtimeMs = statSync(serverPath).mtimeMs;
  const cached = moduleCache.get(serverPath);
  if (cached && cached.mtimeMs === mtimeMs) {
    return cached.mod;
  }
  const url = `${pathToFileURL(serverPath).href}?v=${Math.floor(mtimeMs)}`;
  const mod = await import(url);
  moduleCache.set(serverPath, { mtimeMs, mod });
  return mod;
}

async function preparePrivateExtensionCall(extId, subAction, ctx = {}, pathOpts = {}) {
  const id = String(extId || '').trim();
  const action = String(subAction || '').trim();
  if (!VALID_ID_RE.test(id) || !action) {
    return { ok: false, error: '无效的扩展调用参数' };
  }
  const desc = loadPrivateExtensionDescriptors(pathOpts).find((item) => item.id === id);
  if (!desc || !desc.serverPath) {
    return { ok: false, error: `扩展未就绪或未提供服务端处理器: ${id}` };
  }
  if (ctx?.fromPreviewBridge && !desc.allowPreviewBridge) {
    return { ok: false, status: 403, error: `扩展 ${id} 未声明 allowPreviewBridge，拒绝预览沙盒调用` };
  }

  const mod = await loadPrivateExtensionModule(desc.serverPath);
  const { baseRepoRoot, overlayRepoRoot } = resolveOverlaySyncRepoInfo(pathOpts);
  const effectiveRepoRoot = desc.sourceRepoRoot || baseRepoRoot || resolveSyncRepoRoot(pathOpts);
  return {
    ok: true,
    id,
    action,
    desc,
    mod,
    actionCtx: {
      ...ctx,
      syncRepoRoot: effectiveRepoRoot,
      baseRepoRoot: baseRepoRoot || null,
      overlayRepoRoot: overlayRepoRoot || null,
      sourceLayer: desc.sourceLayer || 'base',
      extDir: desc.extDir,
      secrets: createExtSecretStore(desc.id, pathOpts),
    },
  };
}

export async function hasPrivateExtensionStream(extId, pathOpts = {}) {
  const id = String(extId || '').trim();
  if (!VALID_ID_RE.test(id)) return false;
  const desc = loadPrivateExtensionDescriptors(pathOpts).find((item) => item.id === id);
  if (!desc || !desc.serverPath) return false;
  try {
    const mod = await loadPrivateExtensionModule(desc.serverPath);
    return typeof mod?.streamAction === 'function';
  } catch {
    return false;
  }
}

export async function invokePrivateExtensionAction(extId, subAction, body = {}, ctx = {}, pathOpts = {}) {
  const prep = await preparePrivateExtensionCall(extId, subAction, ctx, pathOpts);
  if (!prep.ok) {
    return prep.status ? { ok: false, status: prep.status, error: prep.error } : { ok: false, error: prep.error };
  }
  if (typeof prep.mod?.handleAction !== 'function') {
    return { ok: false, error: `扩展 ${prep.id} 未导出 handleAction` };
  }
  return prep.mod.handleAction({
    action: prep.action,
    body,
    ctx: prep.actionCtx,
  });
}

/**
 * 流式调用扩展动作：
 * 优先调用扩展导出的 streamAction({ action, body, ctx, signal })；
 * 若扩展未导出 streamAction，则自动回退到 handleAction 并产出单块 text-delta 或 error。
 */
export async function* invokePrivateExtensionStream(extId, subAction, body = {}, ctx = {}, pathOpts = {}) {
  const prep = await preparePrivateExtensionCall(extId, subAction, ctx, pathOpts);
  if (!prep.ok) {
    yield { type: 'error', error: prep.error, ...(prep.status ? { status: prep.status } : {}) };
    return;
  }

  if (typeof prep.mod?.streamAction === 'function') {
    const stream = await prep.mod.streamAction({
      action: prep.action,
      body,
      ctx: prep.actionCtx,
      signal: ctx?.signal,
    });
    if (stream && (typeof stream[Symbol.asyncIterator] === 'function' || typeof stream[Symbol.iterator] === 'function')) {
      for await (const chunk of stream) {
        if (typeof chunk === 'string') {
          if (chunk) yield { type: 'text-delta', text: chunk };
        } else if (chunk && typeof chunk === 'object') {
          yield !chunk.type && typeof chunk.text === 'string'
            ? { ...chunk, type: 'text-delta' }
            : chunk;
        }
      }
    }
    return;
  }

  if (typeof prep.mod?.handleAction !== 'function') {
    yield { type: 'error', error: `扩展 ${prep.id} 未导出 handleAction` };
    return;
  }

  const res = await prep.mod.handleAction({
    action: prep.action,
    body,
    ctx: prep.actionCtx,
  });
  if (!res?.ok) {
    yield { type: 'error', error: res?.error || '扩展调用失败', ...(res?.status ? { status: res.status } : {}) };
    return;
  }
  const text = typeof res.reply === 'string'
    ? res.reply
    : (typeof res.text === 'string' ? res.text : '');
  if (text) {
    yield { type: 'text-delta', text };
  }
}

const FAKE_REACT_SHIM = {
  useState: (v) => [v, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (v) => ({ current: v }),
};

/**
 * 只读体检当前私人同步仓库（含 base 与 overlay 层）中的工作台扩展（<layer.syncDir>/extensions/*）。
 * 校验清单、路径穿越、client.js 语法与工厂返回值、server.js handleAction 导出及层内 ID 冲突。
 */
export async function runPrivateExtensionsDoctor(opts = {}) {
  const pathOpts = {};
  if (opts.syncRepoRoot) pathOpts.syncRepoRoot = opts.syncRepoRoot;
  if (opts.repoRoot && !pathOpts.syncRepoRoot) pathOpts.repoRoot = opts.repoRoot;
  if (Object.hasOwn(opts, 'overlayRepoRoot')) pathOpts.overlayRepoRoot = opts.overlayRepoRoot;

  const { baseRepoRoot, overlayRepoRoot } = resolveOverlaySyncRepoInfo(pathOpts);
  const syncRepoRoot = baseRepoRoot;
  const syncDir = resolveSyncDir(pathOpts);
  const filterId = String(opts.extId || '').trim();

  if (!syncRepoRoot) {
    return {
      ok: !filterId,
      status: 'unconfigured',
      syncRepoRoot: null,
      overlayRepoRoot: null,
      extensionsDir: null,
      extensions: [],
      issues: filterId ? [`未配置私人同步仓库（syncRepoRoot），无法找到扩展: ${filterId}`] : [],
      summary: { total: 0, okCount: 0, warnCount: 0, failCount: filterId ? 1 : 0 },
    };
  }

  const defaultExtRoot = syncDir ? path.join(syncDir, 'extensions') : null;
  const layers = resolveSyncLayers(pathOpts)
    .filter((layer) => layer.layer !== 'plugin')
    .map((layer) => ({ ...layer, extRoot: path.join(layer.syncDir, 'extensions') }));
  const existingLayers = layers.filter((layer) => existsSync(layer.extRoot));

  if (existingLayers.length === 0) {
    return {
      ok: !filterId,
      status: 'empty',
      syncRepoRoot,
      overlayRepoRoot: overlayRepoRoot || null,
      extensionsDir: defaultExtRoot,
      extensions: [],
      issues: filterId ? [`扩展目录尚未创建（${defaultExtRoot}），未找到扩展: ${filterId}`] : [],
      summary: { total: 0, okCount: 0, warnCount: 0, failCount: filterId ? 1 : 0 },
    };
  }

  const activeById = new Map();
  const errorEntries = [];

  for (const layer of existingLayers) {
    const seenIdsInLayer = new Map();

    for (const dirent of readdirSync(layer.extRoot, { withFileTypes: true })) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
      const extDir = path.join(layer.extRoot, dirent.name);
      const manifestPath = path.join(extDir, 'extension.json');
      const issues = [];
      const warnings = [];

      if (!existsSync(manifestPath)) {
        errorEntries.push({
          folder: dirent.name,
          id: '',
          title: '',
          order: 100,
          sidebarMode: '',
          sourceLayer: layer.layer,
          sourceRepoRoot: layer.repoRoot,
          status: 'fail',
          files: { manifest: false, client: false, style: false, server: false },
          issues: ['缺少 extension.json'],
          warnings: [],
        });
        continue;
      }

      let raw;
      try {
        raw = JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^﻿/, ''));
      } catch (err) {
        errorEntries.push({
          folder: dirent.name,
          id: '',
          title: '',
          order: 100,
          sidebarMode: '',
          sourceLayer: layer.layer,
          sourceRepoRoot: layer.repoRoot,
          status: 'fail',
          files: { manifest: false, client: false, style: false, server: false },
          issues: [`extension.json 解析失败: ${err.message}`],
          warnings: [],
        });
        continue;
      }

      const id = String(raw?.id || '').trim();
      const title = String(raw?.title || '').trim();
      const order = Number.isFinite(Number(raw?.order)) ? Number(raw.order) : 100;
      const surfaces = normalizeExtensionSurfaces(raw);
      const sidebarMode = normalizeSidebarMode(raw);
      const isWorkspaceMode = sidebarMode === 'workspaces';
      let validUniqueIdInLayer = false;

      if (!VALID_ID_RE.test(id)) {
        issues.push(`非法扩展 id "${id}"（需匹配 ^[a-z0-9][a-z0-9-]{0,47}$）`);
      } else if (seenIdsInLayer.has(id)) {
        issues.push(`扩展 id "${id}" 与目录 ${seenIdsInLayer.get(id)} 重复`);
      } else {
        seenIdsInLayer.set(id, dirent.name);
        validUniqueIdInLayer = true;
      }
      if (!title) issues.push('缺少 title 显示名称');

      const clientRef = inspectExtFileRef(extDir, raw?.clientFile, 'client.js');
      const styleRef = inspectExtFileRef(extDir, raw?.styleFile, 'styles.css');
      const serverRef = inspectExtFileRef(extDir, raw?.serverFile, 'server.js');

      if (clientRef.escaped) {
        issues.push(`clientFile 越界访问被拒绝: ${clientRef.raw}`);
      } else if (!clientRef.exists) {
        if (!isWorkspaceMode) {
          issues.push(`缺少前端脚本: ${clientRef.raw}`);
        } else if (clientRef.explicit) {
          warnings.push(`声明的前端脚本不存在: ${clientRef.raw}`);
        }
      } else {
        try {
          const scriptText = readFileSync(clientRef.full, 'utf8');
          const factory = new Function('React', 'h', scriptText);
          const mod = factory(FAKE_REACT_SHIM, () => null);
          const hook = typeof mod === 'function' ? mod : (mod && typeof mod.useExtension === 'function' ? mod.useExtension : null);
          if (!hook) {
            issues.push(`${clientRef.raw} 未返回 useExtension 函数或 { useExtension } 对象`);
          } else {
            const rt = hook({
              id: id || 'doctor',
              title: title || 'Doctor',
              active: false,
              activeNativeSession: null,
              activeStageItem: '',
              selectStageItem: () => {},
              clearStage: () => {},
              openNativeSession: async () => ({}),
              callExt: async () => ({}),
            });
            const needsWorkbench = surfaces.includes('workbench');
            const needsSidebar = surfaces.includes('sidebar');
            if (!rt || typeof rt !== 'object') {
              issues.push(`${clientRef.raw} 的 useExtension 未返回有效对象`);
            } else if (!isWorkspaceMode) {
              if (needsWorkbench && typeof rt.renderCenter !== 'function') {
                issues.push(`${clientRef.raw} 的 useExtension 返回值缺少 renderCenter 函数`);
              }
              const hasRenderSidebar = typeof rt.renderSidebar === 'function';
              const hasSidebarTree = Boolean(rt.sidebarTree && typeof rt.sidebarTree === 'object' && !Array.isArray(rt.sidebarTree));
              if (needsSidebar && !hasRenderSidebar && !hasSidebarTree) {
                issues.push(`${clientRef.raw} 声明了 sidebar 挂载但缺少 sidebarTree 对象或 renderSidebar 函数`);
              }
              if (needsSidebar && !hasSidebarTree && typeof rt.renderStage !== 'function' && typeof rt.renderCenter !== 'function') {
                issues.push(`${clientRef.raw} 声明了 sidebar 挂载但缺少 renderStage（或 renderCenter）函数`);
              }
            }
          }
        } catch (err) {
          issues.push(`${clientRef.raw} 语法或工厂执行失败: ${err.message}`);
        }
      }

      if (styleRef.escaped) {
        issues.push(`styleFile 越界访问被拒绝: ${styleRef.raw}`);
      } else if (styleRef.explicit && !styleRef.exists) {
        warnings.push(`声明的样式文件不存在: ${styleRef.raw}`);
      }

      if (serverRef.escaped) {
        issues.push(`serverFile 越界访问被拒绝: ${serverRef.raw}`);
      } else if (serverRef.explicit && !serverRef.exists) {
        issues.push(`声明的服务端脚本不存在: ${serverRef.raw}`);
      } else if (!serverRef.exists) {
        if (isWorkspaceMode) {
          issues.push(`缺少服务端脚本: ${serverRef.raw}`);
        }
      } else {
        try {
          const mtimeMs = statSync(serverRef.full).mtimeMs;
          const mod = await import(`${pathToFileURL(serverRef.full).href}?doctor=${Math.floor(mtimeMs)}`);
          if (typeof mod?.handleAction !== 'function') {
            issues.push(`${serverRef.raw} 未导出 handleAction 函数`);
          }
          if (mod?.streamAction !== undefined && typeof mod.streamAction !== 'function') {
            warnings.push(`${serverRef.raw} 导出的 streamAction 不是函数`);
          }
          // 只读试调 listModels：未实现时扩展按旧方式工作；实现了就校验返回结构
          if (typeof mod?.handleAction === 'function') {
            warnings.push(...await inspectExtensionModelList(mod, serverRef.raw));
            if (isWorkspaceMode) {
              const wsCheck = await inspectExtensionWorkspaceList(mod, serverRef.raw);
              issues.push(...wsCheck.issues);
              warnings.push(...wsCheck.warnings);
            }
          }
        } catch (err) {
          issues.push(`${serverRef.raw} 加载失败: ${err.message}`);
        }
      }

      const status = issues.length ? 'fail' : (warnings.length ? 'warn' : 'ok');
      const entry = {
        folder: dirent.name,
        id,
        title,
        order,
        surfaces,
        sidebarMode,
        sourceLayer: layer.layer,
        sourceRepoRoot: layer.repoRoot,
        status,
        files: {
          manifest: true,
          client: clientRef.exists,
          style: styleRef.exists,
          server: serverRef.exists,
        },
        issues,
        warnings,
      };
      if (validUniqueIdInLayer) {
        activeById.set(id, entry);
      } else {
        errorEntries.push(entry);
      }
    }
  }

  const extensions = [...activeById.values(), ...errorEntries];
  extensions.sort((a, b) => a.order - b.order || a.folder.localeCompare(b.folder));
  const filtered = filterId ? extensions.filter((item) => item.id === filterId || item.folder === filterId) : extensions;
  const globalIssues = filterId && filtered.length === 0 ? [`未找到扩展: ${filterId}`] : [];
  const okCount = filtered.filter((x) => x.status === 'ok').length;
  const warnCount = filtered.filter((x) => x.status === 'warn').length;
  const failCount = filtered.filter((x) => x.status === 'fail').length + globalIssues.length;

  return {
    ok: failCount === 0,
    status: filtered.length === 0 ? 'empty' : (failCount === 0 ? 'ready' : 'error'),
    syncRepoRoot,
    overlayRepoRoot: overlayRepoRoot || null,
    extensionsDir: defaultExtRoot,
    extensions: filtered,
    issues: globalIssues,
    summary: {
      total: filtered.length,
      okCount,
      warnCount,
      failCount,
    },
  };
}

export const inspectPrivateExtensions = runPrivateExtensionsDoctor;

