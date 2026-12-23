    // 跨对话交接（S3）：代码块「发到新对话」按钮、单屏交接弹窗与 pendingNavigation 消费。
    const sessionHandoffClient = (() => {
        'use strict';

        const STYLE_ID = 'dsh-au-handoff-style';
        const OPEN_HANDOFF_MODAL_MESSAGE = 'dsh-au:open-handoff-modal';
        const CONTROLLED_PREFIX = 'dsh-au-controlled:';
        const HANDOFF_BTN_ATTR = 'data-dsh-au-handoff-btn';
        const HANDOFF_BOUND_ATTR = 'data-dsh-au-handoff-bound';

        const modalStore = {
            snapshot: {
                open: false,
                text: '',
                defaultDeviceId: '',
                defaultWorkspaceId: '',
                defaultWorkspaceCwd: '',
                seq: 0,
            },
            listeners: new Set(),
        };

        function publishModalState(patch) {
            modalStore.snapshot = { ...modalStore.snapshot, ...patch };
            for (const listener of [...modalStore.listeners]) {
                try { listener(modalStore.snapshot); } catch {}
            }
        }

        function showHandoffToast(text, tone = 'ok', durationMs = 3200) {
            if (!text) {
                dismissGlobalToast();
                return;
            }
            showGlobalToast({ message: String(text), status: tone, durationMs });
        }

        /** 从代码块 DOM 中提取纯文本，自动排除注入的「发到新对话」按钮及其他辅助按钮文字。 */
        function extractCodeBlockText(preEl) {
            if (!preEl) return '';
            const isHandoffOrAuxButton = (node) => {
                if (!node || typeof node !== 'object') return false;
                if (typeof node.getAttribute === 'function' && node.getAttribute(HANDOFF_BTN_ATTR) === '1') return true;
                if (node.dataset?.dshAuHandoffBtn === '1') return true;
                if (typeof node.className === 'string' && node.className.split(/\s+/).includes('dsh-au-handoff-btn')) return true;
                if (node.tagName && String(node.tagName).toUpperCase() === 'BUTTON') return true;
                return false;
            };
            const readTextExcludingButtons = (node) => {
                if (!node) return '';
                if (node.nodeType === 3) return String(node.nodeValue ?? node.textContent ?? '');
                if (isHandoffOrAuxButton(node)) return '';
                const childNodes = node.childNodes;
                if (childNodes && typeof childNodes.length === 'number' && childNodes.length > 0) {
                    let out = '';
                    for (let i = 0; i < childNodes.length; i += 1) {
                        out += readTextExcludingButtons(childNodes[i]);
                    }
                    return out;
                }
                if (typeof node.cloneNode === 'function' && typeof node.querySelectorAll === 'function') {
                    try {
                        const clone = node.cloneNode(true);
                        const buttons = clone.querySelectorAll(`[${HANDOFF_BTN_ATTR}="1"], .dsh-au-handoff-btn, button`);
                        for (const btn of buttons) {
                            btn.remove?.();
                        }
                        return String(clone.textContent ?? '');
                    } catch {}
                }
                return String(node.textContent ?? node.innerText ?? '');
            };
            const codeEl = typeof preEl.querySelector === 'function' ? preEl.querySelector('code') : null;
            const raw = readTextExcludingButtons(codeEl || preEl);
            return String(raw || '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
        }

        function normalizeWorkspaceItem(ws) {
            if (!ws || typeof ws !== 'object') return null;
            const workspaceId = String(ws.workspaceId || ws.id || '').trim();
            const path = String(ws.path || ws.cwd || '').trim();
            const rawTitle = String(ws.title || ws.name || '').trim();
            const isDefault = ws.isDefault === true
                || workspaceId === 'default-workspace'
                || workspaceId === 'default'
                || rawTitle === 'default-workspace'
                || rawTitle === 'default';
            const leaf = path ? path.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || '' : '';
            const title = isDefault
                ? '默认工作区'
                : (rawTitle || leaf || workspaceId || '未命名工作区');
            return {
                workspaceId,
                title,
                path,
                isDefault,
                updatedAt: Number(ws.updatedAt || 0) || 0,
            };
        }

        function normalizeHandoffTargets(rawResponse) {
            const rawList = Array.isArray(rawResponse?.targets)
                ? rawResponse.targets
                : (Array.isArray(rawResponse?.devices) ? rawResponse.devices : []);
            const localDeviceId = String(rawResponse?.localDeviceId || '').trim();
            const targets = [];
            for (const item of rawList) {
                if (!item || typeof item !== 'object') continue;
                const deviceId = String(item.deviceId || item.id || '').trim();
                if (!deviceId) continue;
                const isLocal = item.isLocal === true
                    || deviceId === 'local'
                    || (localDeviceId !== '' && deviceId === localDeviceId);
                const online = isLocal ? true : (item.online !== false && item.status !== 'offline');
                const rawWorkspaces = Array.isArray(item.workspaces) ? item.workspaces : [];
                const workspaces = [];
                const seenWs = new Set();
                let defaultWs = null;
                for (const rawWs of rawWorkspaces) {
                    const normalized = normalizeWorkspaceItem(rawWs);
                    if (!normalized) continue;
                    const dedupeKey = `${normalized.workspaceId}::${normalized.path.toLowerCase()}`;
                    if (seenWs.has(dedupeKey)) continue;
                    seenWs.add(dedupeKey);
                    if (normalized.isDefault && !defaultWs) {
                        defaultWs = normalized;
                    } else {
                        workspaces.push(normalized);
                    }
                }
                const defaultWorkspaceItem = defaultWs || {
                    workspaceId: '',
                    title: '默认工作区',
                    path: '',
                    isDefault: true,
                    updatedAt: 0,
                };
                targets.push({
                    deviceId,
                    name: String(item.deviceName || item.name || item.hostname || (isLocal ? '本机' : deviceId)).trim(),
                    isLocal,
                    online,
                    status: String(item.status || (online ? 'idle' : 'offline')),
                    defaultWorkspaceItem,
                    workspaces,
                    recommendedWorkspaceId: String(item.recommendedWorkspaceId || '').trim(),
                    activeWorkspaceId: String(
                        item.currentWorkspaceId || item.activeWorkspaceId || item.defaultWorkspaceId || ''
                    ).trim(),
                });
            }
            targets.sort((a, b) => {
                if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
                if (a.online !== b.online) return a.online ? -1 : 1;
                return a.name.localeCompare(b.name);
            });
            return targets;
        }

        function filterWorkspaces(workspaces, query = '') {
            const list = Array.isArray(workspaces) ? workspaces : [];
            const q = String(query || '').trim().toLowerCase();
            if (!q) return list;
            return list.filter((ws) => {
                const title = String(ws?.title || '').toLowerCase();
                const path = String(ws?.path || '').toLowerCase();
                return title.includes(q) || path.includes(q);
            });
        }

        function getWorkspaceSelectionKey(ws) {
            if (!ws || ws.isDefault) return '__default__';
            if (ws.workspaceId) return ws.workspaceId;
            if (ws.path) return `path:${ws.path}`;
            return '__default__';
        }

        function buildOrderedWorkspaceOptions(workspaces, defaultWorkspaceItem, preferredWorkspaceKey = '') {
            const list = Array.isArray(workspaces) ? workspaces : [];
            const defItem = defaultWorkspaceItem && typeof defaultWorkspaceItem === 'object'
                ? defaultWorkspaceItem
                : { workspaceId: '', title: '默认工作区', path: '', isDefault: true, updatedAt: 0 };
            const preferred = String(preferredWorkspaceKey || '').trim();
            const defaultOption = { key: '__default__', ws: defItem, isDefaultOption: true };
            if (!preferred || preferred === '__default__') {
                return [
                    defaultOption,
                    ...list.map((ws) => ({ key: getWorkspaceSelectionKey(ws), ws, isDefaultOption: false })),
                ];
            }
            const pinnedIdx = list.findIndex((ws) => getWorkspaceSelectionKey(ws) === preferred);
            if (pinnedIdx < 0) {
                return [
                    defaultOption,
                    ...list.map((ws) => ({ key: getWorkspaceSelectionKey(ws), ws, isDefaultOption: false })),
                ];
            }
            const pinnedWs = list[pinnedIdx];
            const rest = list.filter((_, idx) => idx !== pinnedIdx);
            return [
                { key: getWorkspaceSelectionKey(pinnedWs), ws: pinnedWs, isDefaultOption: false },
                defaultOption,
                ...rest.map((ws) => ({ key: getWorkspaceSelectionKey(ws), ws, isDefaultOption: false })),
            ];
        }

        function resolveDefaultWorkspaceId(target, hostLocalWorkspaceId = '', fallbackHint = null) {
            if (!target) return '__default__';
            const nonDefault = Array.isArray(target.workspaces) ? target.workspaces : [];
            const normPath = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
            const candidates = target.isLocal
                ? [hostLocalWorkspaceId, target.recommendedWorkspaceId, target.activeWorkspaceId]
                : [target.recommendedWorkspaceId, target.activeWorkspaceId];
            for (const candidate of candidates) {
                const clean = String(candidate || '').trim();
                if (!clean) continue;
                const cleanPath = normPath(clean);
                const matched = nonDefault.find((ws) => (
                    ws.workspaceId === clean
                    || getWorkspaceSelectionKey(ws) === clean
                    || (cleanPath && ws.path && normPath(ws.path) === cleanPath)
                ));
                if (matched) return getWorkspaceSelectionKey(matched);
            }
            if (fallbackHint && typeof fallbackHint === 'object') {
                const hintPath = normPath(fallbackHint.path);
                if (hintPath) {
                    const matchedByPath = nonDefault.find((ws) => ws.path && normPath(ws.path) === hintPath);
                    if (matchedByPath) return getWorkspaceSelectionKey(matchedByPath);
                }
                const hintLeaf = hintPath ? hintPath.split('/').filter(Boolean).pop() || '' : '';
                const hintTitle = String(fallbackHint.title || '').trim().toLowerCase() || hintLeaf;
                if (hintTitle) {
                    const matchedByTitle = nonDefault.find((ws) => (
                        (ws.title && ws.title.trim().toLowerCase() === hintTitle)
                        || (ws.path && normPath(ws.path).split('/').filter(Boolean).pop() === hintTitle)
                    ));
                    if (matchedByTitle) return getWorkspaceSelectionKey(matchedByTitle);
                }
            }
            for (const candidate of candidates) {
                const clean = String(candidate || '').trim();
                if (!clean) continue;
                if (target.defaultWorkspaceItem?.workspaceId === clean) return '__default__';
            }
            if (nonDefault.length > 0) return getWorkspaceSelectionKey(nonDefault[0]);
            return '__default__';
        }

        function encodeModelOptionKey(provider, model) {
            if (!provider || !model) return '';
            return JSON.stringify([String(provider), String(model)]);
        }

        function decodeModelOptionKey(value) {
            if (typeof value !== 'string' || !value) return null;
            try {
                const parsed = JSON.parse(value);
                if (Array.isArray(parsed) && parsed.length === 2 && parsed[0] && parsed[1]) {
                    return { provider: String(parsed[0]), model: String(parsed[1]) };
                }
            } catch {}
            return null;
        }

        function normalizeCatalogForModal(rawResponse) {
            const catalogRoot = rawResponse?.catalog && typeof rawResponse.catalog === 'object'
                ? rawResponse.catalog
                : (rawResponse && typeof rawResponse === 'object' ? rawResponse : {});
            const groups = [];
            const models = [];
            const modelByKey = new Map();

            const normalizeModelEntry = (providerId, providerLabel, rawModel) => {
                if (!rawModel || typeof rawModel !== 'object') return null;
                const modelId = String(rawModel.id || rawModel.model || '').trim();
                if (!modelId) return null;
                const modelLabel = String(rawModel.name || rawModel.label || modelId).trim();
                const reasoning = rawModel.reasoning && typeof rawModel.reasoning === 'object' ? rawModel.reasoning : {};
                const rawEfforts = Array.isArray(reasoning.efforts)
                    ? reasoning.efforts
                    : (Array.isArray(rawModel.reasoningEfforts) ? rawModel.reasoningEfforts : []);
                const efforts = rawEfforts
                    .map((effort) => {
                        if (typeof effort === 'string') {
                            const id = effort.trim();
                            return id ? { id, name: id } : null;
                        }
                        if (!effort || typeof effort !== 'object') return null;
                        const id = String(effort.id || '').trim();
                        if (!id) return null;
                        return { id, name: String(effort.name || effort.label || id).trim() };
                    })
                    .filter(Boolean);
                const defaultEffort = String(
                    reasoning.defaultEffort || reasoning.default || rawModel.reasoningDefault || ''
                ).trim();
                return {
                    provider: providerId,
                    providerLabel,
                    model: modelId,
                    label: modelLabel,
                    efforts,
                    defaultEffort,
                };
            };

            if (Array.isArray(catalogRoot.groups)) {
                for (const group of catalogRoot.groups) {
                    if (!group || typeof group !== 'object') continue;
                    const providerId = String(group.id || group.provider || '').trim();
                    if (!providerId) continue;
                    const providerLabel = String(group.name || group.providerLabel || providerId).trim();
                    const groupModels = [];
                    for (const rawModel of Array.isArray(group.models) ? group.models : []) {
                        const entry = normalizeModelEntry(providerId, providerLabel, rawModel);
                        if (!entry) continue;
                        const key = encodeModelOptionKey(entry.provider, entry.model);
                        if (!modelByKey.has(key)) {
                            modelByKey.set(key, entry);
                            models.push(entry);
                            groupModels.push(entry);
                        }
                    }
                    if (groupModels.length > 0) {
                        groups.push({ provider: providerId, providerLabel, models: groupModels });
                    }
                }
            } else if (Array.isArray(catalogRoot.models)) {
                const groupMap = new Map();
                for (const rawModel of catalogRoot.models) {
                    const providerId = String(rawModel?.provider || '').trim();
                    if (!providerId) continue;
                    const providerLabel = String(rawModel?.providerLabel || providerId).trim();
                    const entry = normalizeModelEntry(providerId, providerLabel, rawModel);
                    if (!entry) continue;
                    const key = encodeModelOptionKey(entry.provider, entry.model);
                    if (modelByKey.has(key)) continue;
                    modelByKey.set(key, entry);
                    models.push(entry);
                    if (!groupMap.has(providerId)) {
                        const grp = { provider: providerId, providerLabel, models: [] };
                        groupMap.set(providerId, grp);
                        groups.push(grp);
                    }
                    groupMap.get(providerId).models.push(entry);
                }
            }

            const rawDefault = catalogRoot.default || catalogRoot.current || rawResponse?.defaultModel || null;
            let defaultModel = null;
            if (rawDefault && rawDefault.provider && rawDefault.model) {
                const defProvider = String(rawDefault.provider).trim();
                const defModelId = String(rawDefault.model).trim();
                const defMatched = modelByKey.get(encodeModelOptionKey(defProvider, defModelId)) || null;
                const defEffort = typeof rawDefault.reasoningEffort === 'string'
                    ? rawDefault.reasoningEffort.trim()
                    : '';
                defaultModel = {
                    provider: defProvider,
                    model: defModelId,
                    label: String(rawDefault.name || rawDefault.label || defMatched?.label || defModelId).trim(),
                    providerLabel: defMatched?.providerLabel || defProvider,
                    reasoningEffort: defEffort,
                };
            }

            const rawCurrentMatch = rawResponse?.currentMatch && typeof rawResponse.currentMatch === 'object'
                ? rawResponse.currentMatch
                : null;
            let currentMatch = null;
            if (rawCurrentMatch && rawCurrentMatch.provider && rawCurrentMatch.model) {
                const curProvider = String(rawCurrentMatch.provider).trim();
                const curModelId = String(rawCurrentMatch.model).trim();
                const curMatched = modelByKey.get(encodeModelOptionKey(curProvider, curModelId)) || null;
                currentMatch = {
                    provider: curProvider,
                    model: curModelId,
                    label: String(rawCurrentMatch.name || rawCurrentMatch.label || curMatched?.label || curModelId).trim(),
                    providerLabel: curMatched?.providerLabel || curProvider,
                    defaultEffort: String(rawCurrentMatch.defaultEffort || curMatched?.defaultEffort || '').trim(),
                };
            }

            const rawShortcuts = Array.isArray(rawResponse?.shortcuts)
                ? rawResponse.shortcuts
                : (Array.isArray(rawResponse?.slots) ? rawResponse.slots : []);
            const shortcuts = [];
            rawShortcuts.forEach((item, index) => {
                if (!item || typeof item !== 'object' || item.available === false) return;
                const provider = String(item.provider || '').trim();
                const model = String(item.model || '').trim();
                if (!provider || !model) return;
                const matched = modelByKey.get(encodeModelOptionKey(provider, model)) || null;
                if (models.length > 0 && !matched) return;
                const reasoningEffort = typeof item.reasoningEffort === 'string' ? item.reasoningEffort.trim() : '';
                if (matched && reasoningEffort && matched.efforts.length > 0) {
                    const hasEffort = matched.efforts.some((e) => e.id === reasoningEffort);
                    if (!hasEffort) return;
                }
                const effortMeta = matched?.efforts?.find((e) => e.id === reasoningEffort) || null;
                const number = Number.isSafeInteger(item.number) && item.number > 0
                    ? item.number
                    : (Number.isSafeInteger(item.slot) && item.slot > 0 ? item.slot : index + 1);
                shortcuts.push({
                    number,
                    provider,
                    model,
                    label: String(item.label || matched?.label || model).trim(),
                    providerLabel: matched?.providerLabel || provider,
                    reasoningEffort,
                    effortLabel: effortMeta?.name || reasoningEffort,
                    available: Boolean(matched || models.length === 0),
                });
            });

            return { groups, models, defaultModel, currentMatch, shortcuts };
        }

        function resolveEffortsForModel(catalog, provider, model, preferredEffort = '') {
            const empty = { hasEfforts: false, efforts: [], defaultEffort: '', selectedEffort: '' };
            if (!catalog || !provider || !model) return empty;
            let entry = null;
            if (Array.isArray(catalog.models)) {
                entry = catalog.models.find((m) => m.provider === provider && m.model === model) || null;
            }
            if (!entry && Array.isArray(catalog.groups)) {
                for (const group of catalog.groups) {
                    const gProvider = group?.provider || group?.id;
                    if (gProvider !== provider) continue;
                    const rawModel = (group.models || []).find((m) => (m.model || m.id) === model);
                    if (rawModel) {
                        const normalized = normalizeCatalogForModal({ groups: [{ id: gProvider, name: group.name || gProvider, models: [rawModel] }] });
                        entry = normalized.models[0] || null;
                        break;
                    }
                }
            }
            const efforts = Array.isArray(entry?.efforts) ? entry.efforts : [];
            if (efforts.length === 0) return empty;

            const findEffort = (target) => {
                if (!target) return null;
                const lower = String(target).trim().toLowerCase();
                return efforts.find((e) => e.id === target)
                    || efforts.find((e) => String(e.id || '').toLowerCase() === lower)
                    || null;
            };

            const defaultMeta = findEffort(entry.defaultEffort) || findEffort('medium') || efforts[0];
            const preferredMeta = findEffort(preferredEffort);
            const defaultEffort = defaultMeta?.id || '';
            const selectedEffort = preferredMeta?.id || defaultEffort;
            return {
                hasEfforts: true,
                efforts,
                defaultEffort,
                selectedEffort,
            };
        }

        function buildSubmitPayload(input = {}) {
            const rawText = typeof input.text === 'string' ? input.text : '';
            if (!rawText.trim()) {
                return { ok: false, error: '请输入要交接发送的内容', payload: null };
            }
            const deviceId = String(input.deviceId || 'local').trim() || 'local';
            const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId.trim() : '';
            const cwd = typeof input.cwd === 'string' ? input.cwd.trim() : '';
            const autoOpen = input.autoOpen !== false;
            const useDefaultModel = input.useDefaultModel !== undefined
                ? Boolean(input.useDefaultModel)
                : !(input.provider && input.model);

            const payload = {
                deviceId,
                workspaceId,
                ...(cwd ? { cwd } : {}),
                text: rawText,
                autoOpen,
            };

            if (!useDefaultModel) {
                const provider = String(input.provider || '').trim();
                const model = String(input.model || '').trim();
                if (!provider || !model) {
                    return { ok: false, error: '请选择有效的模型', payload: null };
                }
                const selection = { provider, model };
                const effort = typeof input.reasoningEffort === 'string' ? input.reasoningEffort.trim() : '';
                if (effort) {
                    selection.reasoningEffort = effort;
                }
                payload.selection = selection;
            }

            return { ok: true, error: '', payload };
        }

        function navigateToNewSession(target, hostActions = {}) {
            if (!target || typeof target !== 'object') return { ok: false, reason: 'invalid-target' };
            const nav = target.pendingNavigation && typeof target.pendingNavigation === 'object'
                ? { ...target, ...target.pendingNavigation }
                : target;
            const sessionId = String(nav.sessionId || '').trim();
            if (!sessionId) return { ok: false, reason: 'missing-session-id' };

            const deviceId = String(nav.deviceId || 'local').trim() || 'local';
            const workspaceId = String(nav.workspaceId || '').trim();
            const localDeviceId = String(
                hostActions.localDeviceId
                || (typeof window !== 'undefined' ? window.__dshAuLastStateSnap?.self?.deviceId : '')
                || ''
            ).trim();
            const isLocal = nav.isLocal === true
                || deviceId === 'local'
                || (localDeviceId !== '' && deviceId === localDeviceId);

            const rwHelpers = typeof remoteWorkspacesClient !== 'undefined'
                ? remoteWorkspacesClient?.helpers
                : null;
            const todoHelpers = typeof todoClient !== 'undefined'
                ? todoClient?.helpers
                : null;
            const selectDeviceEvent = typeof DEVICE_SELECT_EVENT === 'string'
                ? DEVICE_SELECT_EVENT
                : 'dsh-au:select-device';

            if (isLocal) {
                try {
                    if (rwHelpers?.store?.activeDeviceId) {
                        rwHelpers.store.activeDeviceId = null;
                        rwHelpers.notifyStoreListeners?.();
                    }
                } catch {}
                if (typeof hostActions.selectLocal === 'function') {
                    hostActions.selectLocal({ reason: 'handoff-open-local', sessionId, workspaceId });
                } else if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
                    window.dispatchEvent(new CustomEvent(selectDeviceEvent, {
                        detail: { deviceId: 'local', reason: 'handoff-open-local', sessionId },
                    }));
                }

                const openLocal = () => {
                    const hostCtx = rwHelpers?.store?.hostCtx || null;
                    const fallbackUiWs = hostCtx?.get?.('uiWorkspace') || hostCtx?.uiWorkspace || null;
                    try {
                        if (typeof hostActions.openLocalSession === 'function') {
                            hostActions.openLocalSession(sessionId);
                        } else if (typeof hostActions.openBridgedLocalSession === 'function') {
                            return hostActions.openBridgedLocalSession(sessionId);
                        } else if (typeof hostActions.uiWorkspace?.openSession === 'function') {
                            hostActions.uiWorkspace.openSession(sessionId);
                        } else if (typeof fallbackUiWs?.openSession === 'function') {
                            fallbackUiWs.openSession(sessionId);
                        }
                    } catch {}
                    try {
                        rwHelpers?.scrollSidebarToSession?.(sessionId, { isLocal: true, workspaceId });
                    } catch {}
                    return true;
                };

                const hostCtxForRefresh = rwHelpers?.store?.hostCtx || null;
                const fallbackSessions = hostCtxForRefresh?.get?.('sessions') || hostCtxForRefresh?.sessions || null;
                const refreshFn = typeof hostActions.refreshSessions === 'function'
                    ? hostActions.refreshSessions
                    : (typeof hostActions.sessions?.refresh === 'function'
                        ? () => hostActions.sessions.refresh()
                        : (typeof fallbackSessions?.refresh === 'function' ? () => fallbackSessions.refresh() : null));
                if (refreshFn) {
                    try {
                        const refreshRes = refreshFn();
                        if (refreshRes && typeof refreshRes.then === 'function') {
                            return refreshRes.catch(() => {}).then(() => openLocal());
                        }
                    } catch {}
                }
                openLocal();
                return { ok: true, isLocal: true, deviceId: 'local', sessionId };
            }

            if (typeof hostActions.selectDevice === 'function') {
                const selectResult = hostActions.selectDevice(deviceId, {
                    sessionId,
                    workspaceId,
                    reason: 'select-device',
                });
                if (selectResult?.handledExternally) {
                    return { ok: true, isLocal: false, deviceId, sessionId, handledExternally: true };
                }
            } else if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
                const selectDetail = { deviceId, reason: 'handoff-open-remote', sessionId, workspaceId };
                window.dispatchEvent(new CustomEvent(selectDeviceEvent, { detail: selectDetail }));
                if (selectDetail.handledExternally) {
                    return { ok: true, isLocal: false, deviceId, sessionId, handledExternally: true };
                }
            }

            const card = {
                deviceId,
                sessionId,
                workspaceId,
                isLocal: false,
            };
            const syncRemote = typeof hostActions.syncExternalRemoteSelection === 'function'
                ? hostActions.syncExternalRemoteSelection
                : rwHelpers?.syncExternalRemoteSelection;
            const dispatchTodo = typeof hostActions.dispatchDeviceAndSessionGlobal === 'function'
                ? hostActions.dispatchDeviceAndSessionGlobal
                : todoHelpers?.dispatchDeviceAndSessionGlobal;

            if (typeof syncRemote === 'function') {
                syncRemote(card);
            } else if (typeof dispatchTodo === 'function') {
                dispatchTodo(card, { localDeviceId, openSession: hostActions.openLocalSession });
            } else if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
                const frames = document.querySelectorAll(`iframe[name="${CONTROLLED_PREFIX}${deviceId}"]`);
                for (const frame of frames) {
                    frame?.contentWindow?.postMessage?.({
                        source: 'dsh-au',
                        type: 'dsh-au:open-remote-session',
                        deviceId,
                        sessionId,
                        workspaceId,
                    }, '*');
                }
            }

            return { ok: true, isLocal: false, deviceId, sessionId };
        }

        function createPendingNavigationConsumer({
            ack = (navId) => (typeof callApi === 'function' ? callApi('ackPendingNavigation', { navId }) : Promise.resolve()),
            navigate = (nav, hostActions) => navigateToNewSession(nav, hostActions),
            now = () => Date.now(),
        } = {}) {
            const consumedIds = new Set();

            const parseTimeMs = (val) => {
                if (typeof val === 'number' && Number.isFinite(val)) return val;
                if (typeof val === 'string' && val.trim()) {
                    const num = Number(val);
                    if (Number.isFinite(num)) return num;
                    const parsed = Date.parse(val);
                    if (Number.isFinite(parsed)) return parsed;
                }
                return NaN;
            };

            const isExpired = (nav) => {
                if (nav.expired === true) return true;
                const currentMs = now();
                if (nav.expiresAt != null && nav.expiresAt !== '') {
                    const expMs = parseTimeMs(nav.expiresAt);
                    if (Number.isFinite(expMs) && currentMs >= expMs) return true;
                }
                if (nav.createdAt != null && nav.ttlMs != null) {
                    const createdMs = parseTimeMs(nav.createdAt);
                    const ttlMs = Number(nav.ttlMs);
                    if (Number.isFinite(createdMs) && Number.isFinite(ttlMs) && currentMs >= createdMs + ttlMs) {
                        return true;
                    }
                }
                return false;
            };

            const markConsumed = (navId) => {
                const cleanId = typeof navId === 'string' ? navId.trim() : '';
                if (!cleanId) return;
                consumedIds.add(cleanId);
                if (consumedIds.size > 500) {
                    const oldest = consumedIds.values().next().value;
                    if (oldest !== undefined) consumedIds.delete(oldest);
                }
            };

            const consume = (nav, hostActions = {}) => {
                if (!nav || typeof nav !== 'object') return { consumed: false, reason: 'invalid' };
                const navId = typeof nav.id === 'string' ? nav.id.trim() : '';
                const sessionId = typeof nav.sessionId === 'string' ? nav.sessionId.trim() : '';
                if (!navId || !sessionId) return { consumed: false, reason: 'missing-fields' };
                if (consumedIds.has(navId)) return { consumed: false, reason: 'duplicate' };
                if (isExpired(nav)) return { consumed: false, reason: 'expired' };

                markConsumed(navId);
                try {
                    const ackPromise = ack(navId, nav);
                    if (ackPromise && typeof ackPromise.catch === 'function') {
                        ackPromise.catch(() => {});
                    }
                } catch {}
                navigate(nav, hostActions);
                return { consumed: true, navId };
            };

            return {
                consume,
                markConsumed,
                hasConsumed: (navId) => consumedIds.has(String(navId || '').trim()),
                clear: () => consumedIds.clear(),
            };
        }

        const defaultNavigationConsumer = createPendingNavigationConsumer();

        function consumePendingNavigation(nav, hostActions = {}) {
            return defaultNavigationConsumer.consume(nav, hostActions);
        }

        function ensureSessionHandoffStyles(doc = typeof document !== 'undefined' ? document : null) {
            if (!doc || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
            let style = doc.getElementById(STYLE_ID);
            if (!style) {
                style = doc.createElement('style');
                style.id = STYLE_ID;
                (doc.head || doc.documentElement)?.appendChild?.(style);
            }
            // 代码块注入按钮独立样式：在受控端 iframe 中也可单独加载；弹窗与共享选择器双模样式统一由 02-styles.js 维护
            style.textContent = `
                .dsh-au-handoff-pre-host { position:relative !important; }
                .dsh-au-handoff-btn { display:inline-flex; align-items:center; gap:3px; height:22px; padding:0 7px; margin:0 6px 0 0; border-radius:5px; border:1px solid var(--dsw-alias-border-l2,rgba(148,163,184,0.3)); background:var(--dsw-alias-bg-layer-1,rgba(24,28,39,0.78)); color:var(--dsw-alias-label-secondary,#94a3b8); font-family:ui-sans-serif,system-ui,-apple-system,sans-serif; font-size:11px; font-weight:500; line-height:1; cursor:pointer; white-space:nowrap; opacity:0.84; transition:opacity .15s ease, border-color .15s ease, color .15s ease, background-color .15s ease; -webkit-app-region:no-drag; }
                .dsh-au-handoff-btn:hover, .dsh-au-handoff-btn:focus-visible { opacity:1; border-color:var(--dsw-alias-state-business-primary,#3b82f6); color:var(--dsw-alias-label-primary,#f8fafc); background:var(--dsw-alias-interactive-bg-hover-solid,rgba(59,130,246,0.16)); outline:none; }
                [data-code-block-banner] .dsh-au-handoff-btn { height:24px; padding:0 7px; margin:0 2px 0 0; border-color:transparent; background:transparent; flex-shrink:0; opacity:0.88; }
                [data-code-block-banner] .dsh-au-handoff-btn:hover, [data-code-block-banner] .dsh-au-handoff-btn:focus-visible { opacity:1; border-color:var(--dsw-alias-border-l2,rgba(148,163,184,0.28)); background:var(--dsw-alias-interactive-bg-hover-solid,rgba(148,163,184,0.14)); color:var(--dsw-alias-label-primary,#f8fafc); }
                .dsh-au-handoff-btn.is-floating { position:absolute; top:8px; right:44px; z-index:4; margin:0; backdrop-filter:blur(4px); }
                .dsh-au-handoff-pre-host:hover .dsh-au-handoff-btn.is-floating { opacity:1; }
                @media (hover:none) { .dsh-au-handoff-btn { opacity:0.94; } }
                html[data-au-theme] body .dsh-au-handoff-btn,
                html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-btn,
                html[data-au-theme] .dsh-au-handoff-btn {
                    border:var(--au-ui-card-border);
                    background:var(--au-panel);
                    color:var(--au-sub);
                    font-family:var(--au-font-sans);
                    border-radius:var(--au-ui-radius-btn);
                    box-shadow:var(--au-ui-card-inset);
                    transition:var(--au-ui-transition-press), var(--au-ui-transition-state);
                }
                html[data-au-theme] body .dsh-au-handoff-btn:hover,
                html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-btn:hover,
                html[data-au-theme] .dsh-au-handoff-btn:hover {
                    border-color:var(--au-accent);
                    color:var(--au-accent);
                    background:var(--au-accent-soft);
                }
                html[data-au-theme] body .dsh-au-handoff-btn:active,
                html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-btn:active,
                html[data-au-theme] .dsh-au-handoff-btn:active {
                    transform:scale(var(--au-ui-press-scale));
                }
                html[data-au-theme] body .dsh-au-handoff-btn:focus-visible,
                html[data-au-theme] body[data-ds-dark-theme] .dsh-au-handoff-btn:focus-visible,
                html[data-au-theme] .dsh-au-handoff-btn:focus-visible {
                    outline:none;
                    border-color:var(--au-border-focus);
                    color:var(--au-accent);
                    box-shadow:var(--au-ui-focus-ring);
                }
                html[data-au-theme] [data-code-block-banner] .dsh-au-handoff-btn {
                    border-color:transparent;
                    background:transparent;
                    color:var(--au-sub);
                    box-shadow:none;
                }
                html[data-au-theme] [data-code-block-banner] .dsh-au-handoff-btn:hover,
                html[data-au-theme] [data-code-block-banner] .dsh-au-handoff-btn:focus-visible {
                    border-color:var(--au-line-strong);
                    background:var(--au-surface2);
                    color:var(--au-ink);
                }
                @media (prefers-reduced-motion: reduce) {
                    html[data-au-theme] .dsh-au-handoff-btn { transition:none !important; transform:none !important; }
                }
            `;
        }

        function openModal({ text = '', defaultDeviceId = '', defaultWorkspaceId = '', defaultWorkspaceCwd = '' } = {}) {
            ensureSessionHandoffStyles();
            publishModalState({
                open: true,
                text: typeof text === 'string' ? text : String(text ?? ''),
                defaultDeviceId: typeof defaultDeviceId === 'string' ? defaultDeviceId.trim() : '',
                defaultWorkspaceId: typeof defaultWorkspaceId === 'string' ? defaultWorkspaceId.trim() : '',
                defaultWorkspaceCwd: typeof defaultWorkspaceCwd === 'string' ? defaultWorkspaceCwd.trim() : '',
                seq: modalStore.snapshot.seq + 1,
            });
        }

        function closeModal() {
            publishModalState({ open: false });
        }

        function locateCodeBlockButtonMount(pre) {
            if (!pre || typeof pre.querySelector !== 'function') return { mode: 'floating', host: pre, copyBtn: null };

            const isAuxButton = (el) => Boolean(
                el
                && el.tagName === 'BUTTON'
                && el.getAttribute?.(HANDOFF_BTN_ATTR) !== '1'
            );

            // 0. 优先识别 DSH 原生代码块卡片结构：
            //    card > (bannerWrap > [data-code-block-banner] > actions > buttons) + ([data-code-block-content] > pre)
            const contentWrap = pre.closest?.('[data-code-block-content]') || pre.parentElement;
            const cardHost = contentWrap?.parentElement;
            if (cardHost && cardHost.querySelectorAll?.('pre').length === 1) {
                const banner = cardHost.querySelector?.('[data-code-block-banner]');
                if (banner && !pre.contains(banner)) {
                    const bannerBtns = Array.from(banner.querySelectorAll?.('button') || []).filter(isAuxButton);
                    if (bannerBtns.length > 0) {
                        const firstBtn = bannerBtns[0];
                        return {
                            mode: 'inline',
                            container: firstBtn.parentElement || banner,
                            beforeNode: firstBtn,
                            copyBtn: firstBtn,
                        };
                    }
                    return { mode: 'inline', container: banner, beforeNode: null, copyBtn: null };
                }
            }

            // 1. 检查 <pre> 内部是否已有独立头部栏（包含 button 但不包含 code）
            const children = Array.from(pre.children || []);
            for (const child of children) {
                if (child.tagName === 'CODE' || child.querySelector?.('code')) continue;
                const copyBtn = child.tagName === 'BUTTON' ? (isAuxButton(child) ? child : null) : child.querySelector?.('button');
                if (copyBtn && isAuxButton(copyBtn)) {
                    return { mode: 'inline', container: copyBtn.parentElement || child, beforeNode: copyBtn, copyBtn };
                }
            }

            // 2. 检查 <pre> 的前置兄弟头部栏（要求父容器只包裹这一个 <pre>）
            const parent = pre.parentElement;
            const singlePreParent = Boolean(parent && parent.querySelectorAll?.('pre').length === 1);
            const prev = pre.previousElementSibling;
            if (singlePreParent && prev && !prev.querySelector?.('pre')) {
                const copyBtn = prev.tagName === 'BUTTON' ? (isAuxButton(prev) ? prev : null) : prev.querySelector?.('button');
                if (copyBtn && isAuxButton(copyBtn)) {
                    const pos = typeof getComputedStyle === 'function' ? getComputedStyle(copyBtn.parentElement || prev).position : '';
                    if (pos !== 'absolute') {
                        return { mode: 'inline', container: copyBtn.parentElement || prev, beforeNode: copyBtn, copyBtn };
                    }
                    return { mode: 'floating', host: pre, copyBtn };
                }
            }

            // 3. 检查同一单个 <pre> 包装容器内是否存在悬浮复制按钮
            if (singlePreParent) {
                const siblingBtns = Array.from(parent.querySelectorAll?.('button') || []).filter(
                    (btn) => !pre.contains(btn) && isAuxButton(btn)
                );
                if (siblingBtns.length > 0) {
                    const copyBtn = siblingBtns[0];
                    const container = copyBtn.parentElement;
                    const isToolbarRow = container && container !== parent
                        && (typeof getComputedStyle !== 'function' || getComputedStyle(container).position !== 'absolute');
                    if (isToolbarRow) {
                        return { mode: 'inline', container, beforeNode: copyBtn, copyBtn };
                    }
                    return { mode: 'floating', host: pre, copyBtn };
                }
            }

            // 4. <pre> 自身内部直接带 button
            const innerBtn = Array.from(pre.querySelectorAll?.('button') || []).find(isAuxButton) || null;
            return { mode: 'floating', host: pre, copyBtn: innerBtn };
        }

        function createHandoffButtonElement(doc, onClick) {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'dsh-au-handoff-btn';
            btn.setAttribute(HANDOFF_BTN_ATTR, '1');
            btn.title = '发送此代码块到新对话';
            btn.setAttribute('aria-label', '发送此代码块到新对话');
            btn.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="7" y1="17" x2="17" y2="7"></line><polyline points="8 7 17 7 17 16"></polyline></svg><span>新对话</span>';
            btn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                onClick();
            });
            return btn;
        }

        function attachButtonToPre(pre, doc = typeof document !== 'undefined' ? document : null, ctx = null) {
            if (!pre || !doc || pre.nodeType !== 1 || pre.tagName !== 'PRE') return false;
            if (pre.closest?.('[class*="dsh-au-"], [data-dsh-au-host]')) return false;
            if (pre.getAttribute?.(HANDOFF_BOUND_ATTR) === '1') return false;
            if (pre.querySelector?.(`[${HANDOFF_BTN_ATTR}="1"]`)) return false;

            const mount = locateCodeBlockButtonMount(pre);
            if (mount.mode === 'inline' && mount.container?.querySelector?.(`[${HANDOFF_BTN_ATTR}="1"]`)) {
                pre.setAttribute?.(HANDOFF_BOUND_ATTR, '1');
                return false;
            }

            const btn = createHandoffButtonElement(doc, () => {
                const text = extractCodeBlockText(pre);
                if (typeof isControlledFrame === 'function' && isControlledFrame()) {
                    try {
                        const cwd = readCurrentLocalWorkspaceCwd({ ctx });
                        const workspaceId = readCurrentLocalWorkspaceId({ ctx });
                        const payload = {
                            source: 'dsh-au',
                            type: OPEN_HANDOFF_MODAL_MESSAGE,
                            text,
                        };
                        if (cwd) payload.cwd = cwd;
                        if (workspaceId) payload.workspaceId = workspaceId;
                        window.top?.postMessage(payload, '*');
                    } catch {}
                    return;
                }
                openModal({ text });
            });

            if (mount.mode === 'inline' && mount.container) {
                mount.container.insertBefore(btn, mount.beforeNode || null);
            } else {
                btn.classList.add('is-floating');
                pre.classList?.add('dsh-au-handoff-pre-host');
                if (mount.copyBtn) {
                    let rightOffset = 44;
                    try {
                        const rect = mount.copyBtn.getBoundingClientRect?.();
                        if (rect && rect.width > 0) {
                            rightOffset = Math.max(44, Math.ceil(rect.width) + 16);
                        }
                    } catch {}
                    btn.style.right = `${rightOffset}px`;
                } else {
                    btn.style.right = '8px';
                }
                pre.appendChild(btn);
            }
            pre.setAttribute?.(HANDOFF_BOUND_ATTR, '1');
            return true;
        }

        function installCodeBlockButtons(ctx, doc = typeof document !== 'undefined' ? document : null) {
            if (!doc) return () => {};
            const isCodeBlockHandoffEnabled = () => {
                if (typeof featuresStore === 'undefined' || !featuresStore?.listeners) return true;
                return featuresStore.snapshot?.sessionHandoff === true;
            };
            const cleanupButtons = () => {
                try {
                    const btns = doc.querySelectorAll?.(`[${HANDOFF_BTN_ATTR}="1"]`) || [];
                    for (const btn of btns) btn.remove?.();
                    const hosts = doc.querySelectorAll?.(`[${HANDOFF_BOUND_ATTR}="1"]`) || [];
                    for (const pre of hosts) {
                        pre.removeAttribute?.(HANDOFF_BOUND_ATTR);
                        pre.classList?.remove('dsh-au-handoff-pre-host');
                    }
                } catch {}
            };
            const scanNode = (root) => {
                if (!root || !isCodeBlockHandoffEnabled()) return;
                if (root.nodeType === 1 && root.tagName === 'PRE') {
                    attachButtonToPre(root, doc, ctx);
                }
                if (typeof root.querySelectorAll === 'function') {
                    const list = root.querySelectorAll('pre');
                    for (const pre of list) {
                        attachButtonToPre(pre, doc, ctx);
                    }
                }
            };
            if (isCodeBlockHandoffEnabled()) {
                ensureSessionHandoffStyles(doc);
                scanNode(doc);
            } else {
                cleanupButtons();
            }
            const onFeatureChange = () => {
                if (isCodeBlockHandoffEnabled()) {
                    ensureSessionHandoffStyles(doc);
                    scanNode(doc);
                } else {
                    cleanupButtons();
                }
            };
            if (typeof featuresStore !== 'undefined' && typeof featuresStore?.listeners?.add === 'function') {
                featuresStore.listeners.add(onFeatureChange);
            }
            let observer = null;
            const target = doc.body || doc.documentElement;
            if (typeof MutationObserver === 'function' && target) {
                observer = new MutationObserver((mutations) => {
                    if (!isCodeBlockHandoffEnabled()) return;
                    for (const mutation of mutations) {
                        if (!mutation.addedNodes) continue;
                        for (const node of mutation.addedNodes) {
                            if (node && node.nodeType === 1) scanNode(node);
                        }
                    }
                });
                observer.observe(target, { childList: true, subtree: true });
            }
            return () => {
                try {
                    if (typeof featuresStore !== 'undefined') featuresStore?.listeners?.delete?.(onFeatureChange);
                } catch {}
                try { observer?.disconnect(); } catch {}
                cleanupButtons();
            };
        }

        function resolveSenderDeviceId(sourceWin, fallback = '') {
            const rwHelpers = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient?.helpers : null;
            if (typeof rwHelpers?.resolveDeviceIdFromMessageSource === 'function') {
                const resolved = rwHelpers.resolveDeviceIdFromMessageSource(sourceWin, '');
                if (resolved) return resolved;
            }
            if (sourceWin && typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
                const frames = document.querySelectorAll(`iframe[name^="${CONTROLLED_PREFIX}"]`);
                let win = sourceWin;
                const seen = new Set();
                while (win && !seen.has(win)) {
                    seen.add(win);
                    for (const frame of frames) {
                        try {
                            if (frame.contentWindow === win && typeof frame.name === 'string' && frame.name.startsWith(CONTROLLED_PREFIX)) {
                                return frame.name.slice(CONTROLLED_PREFIX.length);
                            }
                        } catch {}
                    }
                    let parent = null;
                    try { parent = win.parent; } catch { break; }
                    if (!parent || parent === win) break;
                    win = parent;
                }
            }
            return typeof fallback === 'string' ? fallback.trim() : '';
        }

        function installTopModalMessageBridge() {
            if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
                return () => {};
            }
            if (typeof isControlledFrame === 'function' && isControlledFrame()) {
                return () => {};
            }
            const onMessage = (event) => {
                const data = event?.data;
                if (!data || data.source !== 'dsh-au' || data.type !== OPEN_HANDOFF_MODAL_MESSAGE) return;
                const text = typeof data.text === 'string' ? data.text : '';
                const defaultDeviceId = resolveSenderDeviceId(event.source, data.deviceId || '');
                const defaultWorkspaceId = typeof data.workspaceId === 'string' ? data.workspaceId.trim() : '';
                const defaultWorkspaceCwd = typeof data.cwd === 'string' ? data.cwd.trim() : '';
                openModal({ text, defaultDeviceId, defaultWorkspaceId, defaultWorkspaceCwd });
            };
            window.addEventListener('message', onMessage);
            return () => {
                window.removeEventListener('message', onMessage);
            };
        }

        function safeReadHostService(targetCtx, name) {
            if (!targetCtx) return null;
            try {
                if (typeof targetCtx.get === 'function') {
                    const svc = targetCtx.get(name);
                    if (svc) return svc;
                }
            } catch {}
            try {
                return targetCtx[name] || null;
            } catch {
                return null;
            }
        }

        function safeReadProp(obj, key) {
            if (!obj) return null;
            try { return obj[key] || null; } catch { return null; }
        }

        function resolveLocalHostSnapshots(hostProps = {}) {
            const rwHelpers = typeof remoteWorkspacesClient !== 'undefined' ? remoteWorkspacesClient?.helpers : null;
            const hostCtx = hostProps.ctx || rwHelpers?.store?.hostCtx || null;
            const uiWorkspace = hostProps.uiWorkspace || safeReadHostService(hostCtx, 'uiWorkspace');
            const workspacesSvc = hostProps.workspaces
                || safeReadProp(uiWorkspace, 'workspaces')
                || safeReadHostService(hostCtx, 'workspaces');
            const sessionsSvc = hostProps.sessions
                || safeReadHostService(hostCtx, 'sessions')
                || safeReadProp(uiWorkspace, 'sessions');

            const wsList = workspacesSvc?.list || (typeof workspacesSvc?.getSnapshot === 'function' ? workspacesSvc : null);
            const wsSnap = (typeof wsList?.__dshAuOrigGetSnapshot === 'function'
                ? wsList.__dshAuOrigGetSnapshot()
                : wsList?.getSnapshot?.()) || {};
            const rawWsItems = Array.isArray(wsSnap.items) ? wsSnap.items : Object.values(wsSnap.byId || {});
            const wsItems = rawWsItems.filter((w) => w && !w.__dshAuRemote);
            const rawCurrentWsId = typeof wsSnap.current === 'string' ? wsSnap.current.trim() : '';
            const currentWsIsRemote = rawCurrentWsId && (
                rawCurrentWsId.startsWith('dsh-au-remote:')
                || rawWsItems.some((w) => w?.__dshAuRemote && (w?.workspaceId || w?.id) === rawCurrentWsId)
            );
            const currentWsId = currentWsIsRemote ? '' : rawCurrentWsId;

            const sessList = sessionsSvc?.list || (typeof sessionsSvc?.getSnapshot === 'function' ? sessionsSvc : null);
            const sessSnap = (typeof sessList?.__dshAuOrigGetSnapshot === 'function'
                ? sessList.__dshAuOrigGetSnapshot()
                : sessList?.getSnapshot?.()) || {};

            let currentSid = typeof hostProps.readLocalSessionId === 'function' ? hostProps.readLocalSessionId() : '';
            if (!currentSid && typeof sessSnap.current === 'string') {
                const curRow = sessSnap.byId?.[sessSnap.current];
                if (!curRow?.__dshAuRemote) currentSid = sessSnap.current;
            }
            if (!currentSid) {
                const rows = Object.values(sessSnap.byId || {});
                const retained = rows.find((row) => row && !row.__dshAuRemote && (row?.retainedBy?.mainView || 0) > 0);
                currentSid = retained?.id || retained?.sessionId || '';
            }

            return {
                hostCtx,
                uiWorkspace,
                wsItems,
                currentWsId,
                sessSnap,
                currentSid: typeof currentSid === 'string' ? currentSid.trim() : '',
            };
        }

        function readCurrentLocalWorkspaceId(hostProps = {}) {
            try {
                if (typeof hostProps.readLocalWorkspaceId === 'function') {
                    const id = hostProps.readLocalWorkspaceId();
                    if (id) return String(id).trim();
                }
            } catch {}
            try {
                const { wsItems, currentWsId, sessSnap, currentSid } = resolveLocalHostSnapshots(hostProps);
                if (currentWsId) return currentWsId;
                if (currentSid) {
                    const matched = wsItems.find((w) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(currentSid));
                    if (matched?.workspaceId || matched?.id) return String(matched.workspaceId || matched.id).trim();
                    const sessRow = sessSnap.byId?.[currentSid];
                    if (sessRow && !sessRow.__dshAuRemote) {
                        const projVals = sessRow?.projections?.values || sessRow?.projectionValues || sessSnap.projectionsBySession?.[currentSid]?.values || {};
                        const rowWsId = sessRow?.workspaceId || projVals.workspaceId || '';
                        if (rowWsId) return String(rowWsId).trim();
                    }
                }
            } catch {}
            return '';
        }

        function readCurrentLocalWorkspaceCwd(hostProps = {}) {
            try {
                if (typeof hostProps.readLocalWorkspaceCwd === 'function') {
                    const cwd = hostProps.readLocalWorkspaceCwd();
                    if (cwd) return String(cwd).trim();
                }
            } catch {}
            try {
                const { wsItems, currentWsId, sessSnap, currentSid } = resolveLocalHostSnapshots(hostProps);
                if (currentWsId) {
                    const matched = wsItems.find((w) => (w?.workspaceId || w?.id) === currentWsId);
                    if (matched?.path || matched?.cwd) return String(matched.path || matched.cwd).trim();
                }
                if (currentSid) {
                    const sessRow = sessSnap.byId?.[currentSid];
                    if (sessRow && !sessRow.__dshAuRemote) {
                        const projVals = sessRow?.projections?.values || sessRow?.projectionValues || sessSnap.projectionsBySession?.[currentSid]?.values || {};
                        const rowCwd = sessRow?.cwd
                            || sessRow?.path
                            || sessRow?.workingDirectory
                            || projVals.workingDirectory
                            || projVals.cwd
                            || '';
                        if (rowCwd) return String(rowCwd).trim();
                    }
                    const matched = wsItems.find((w) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(currentSid));
                    if (matched?.path || matched?.cwd) return String(matched.path || matched.cwd).trim();
                }
            } catch {}
            return '';
        }

        async function readCurrentLocalSessionModel(hostProps = {}) {
            try {
                if (typeof hostProps.readLocalSessionModel === 'function') {
                    const res = await hostProps.readLocalSessionModel();
                    if (res && res.provider && res.model) return res;
                }
            } catch {}
            try {
                const { hostCtx, uiWorkspace, currentSid } = resolveLocalHostSnapshots(hostProps);
                if (!currentSid) return null;
                const dirs = hostProps.modelDirectories
                    || safeReadHostService(hostCtx, 'modelDirectories')
                    || safeReadProp(uiWorkspace, 'modelDirectories');
                const dir = typeof dirs?.directoryFor === 'function' ? dirs.directoryFor(currentSid) : null;
                const snap = typeof dir?.load === 'function' ? await dir.load() : null;
                const cur = snap?.current || null;
                if (cur && (cur.provider || cur.providerId) && (cur.model || cur.modelId)) {
                    const effort = cur.reasoningEffort || cur.reasoning?.effort || cur.reasoning?.default || '';
                    return {
                        provider: String(cur.provider || cur.providerId).trim(),
                        model: String(cur.model || cur.modelId).trim(),
                        ...(effort ? { reasoningEffort: String(effort).trim() } : {}),
                    };
                }
            } catch {}
            return null;
        }

        function pickInitialDeviceId(targets, requestedDeviceId = '') {
            if (!Array.isArray(targets) || targets.length === 0) return '';
            const requested = String(requestedDeviceId || '').trim();
            if (requested) {
                const matched = targets.find((t) => t.deviceId === requested && t.online);
                if (matched) return matched.deviceId;
            }
            const rwActive = typeof remoteWorkspacesClient !== 'undefined'
                ? String(remoteWorkspacesClient?.helpers?.store?.activeDeviceId || '').trim()
                : '';
            if (rwActive) {
                const matched = targets.find((t) => t.deviceId === rwActive && t.online);
                if (matched) return matched.deviceId;
            }
            const localTarget = targets.find((t) => t.isLocal && t.online);
            if (localTarget) return localTarget.deviceId;
            const firstOnline = targets.find((t) => t.online);
            return firstOnline ? firstOnline.deviceId : targets[0].deviceId;
        }

        /** 判断文本是否包含常见 Markdown 结构语法（标题/列表/引用/加粗/代码块）。 */
        function hasMarkdownSyntax(raw) {
            const str = String(raw || '').trim();
            if (!str) return false;
            return /(^|\n)\s*(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+|```)|\*\*[^*\n]+\*\*|`[^`\n]+`/.test(str);
        }

        /** 轻量安全行内 Markdown 渲染（仅用 React h()，零 innerHTML，支持 **加粗** 与 `行内代码`）。 */
        function renderMarkdownInline(line, keyPrefix) {
            const tokens = [];
            const re = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
            let last = 0;
            let match;
            let idx = 0;
            while ((match = re.exec(line)) !== null) {
                if (match.index > last) tokens.push(line.slice(last, match.index));
                const part = match[0];
                if (part.startsWith('**') && part.endsWith('**')) {
                    tokens.push(h('strong', { key: `${keyPrefix}-b-${idx++}` }, part.slice(2, -2)));
                } else if (part.startsWith('`') && part.endsWith('`')) {
                    tokens.push(h('code', { key: `${keyPrefix}-c-${idx++}`, className: 'dsh-au-handoff-md-code' }, part.slice(1, -1)));
                }
                last = re.lastIndex;
            }
            if (last < line.length) tokens.push(line.slice(last));
            return tokens.length > 0 ? tokens : [line];
        }

        /** 轻量安全块级 Markdown 预览渲染（支持标题、列表、引用、代码块与段落）。 */
        function renderMarkdownPreview(rawText) {
            const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
            const nodes = [];
            let i = 0;
            while (i < lines.length) {
                const line = lines[i];
                const trimmed = line.trim();
                if (!trimmed) {
                    i += 1;
                    continue;
                }
                if (trimmed.startsWith('```')) {
                    const codeLines = [];
                    i += 1;
                    while (i < lines.length && !lines[i].trim().startsWith('```')) {
                        codeLines.push(lines[i]);
                        i += 1;
                    }
                    if (i < lines.length) i += 1;
                    nodes.push(h('pre', { key: `pre-${nodes.length}`, className: 'dsh-au-handoff-md-pre' }, h('code', null, codeLines.join('\n'))));
                    continue;
                }
                const hMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
                if (hMatch) {
                    const level = Math.min(4, Math.max(1, hMatch[1].length));
                    nodes.push(h(`h${level + 1}`, { key: `h-${nodes.length}`, className: `dsh-au-handoff-md-h dsh-au-handoff-md-h${level}` }, ...renderMarkdownInline(hMatch[2], `h-${nodes.length}`)));
                    i += 1;
                    continue;
                }
                if (/^>\s?/.test(trimmed)) {
                    const quoteLines = [];
                    while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
                        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
                        i += 1;
                    }
                    nodes.push(h('blockquote', { key: `q-${nodes.length}`, className: 'dsh-au-handoff-md-quote' }, ...renderMarkdownInline(quoteLines.join(' '), `q-${nodes.length}`)));
                    continue;
                }
                if (/^[-*+]\s+/.test(trimmed)) {
                    const items = [];
                    while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
                        const content = lines[i].trim().replace(/^[-*+]\s+/, '');
                        items.push(h('li', { key: `ul-${nodes.length}-${items.length}` }, ...renderMarkdownInline(content, `ul-${nodes.length}-${items.length}`)));
                        i += 1;
                    }
                    nodes.push(h('ul', { key: `ul-${nodes.length}`, className: 'dsh-au-handoff-md-list' }, ...items));
                    continue;
                }
                if (/^\d+\.\s+/.test(trimmed)) {
                    const items = [];
                    while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
                        const content = lines[i].trim().replace(/^\d+\.\s+/, '');
                        items.push(h('li', { key: `ol-${nodes.length}-${items.length}` }, ...renderMarkdownInline(content, `ol-${nodes.length}-${items.length}`)));
                        i += 1;
                    }
                    nodes.push(h('ol', { key: `ol-${nodes.length}`, className: 'dsh-au-handoff-md-list' }, ...items));
                    continue;
                }
                nodes.push(h('p', { key: `p-${nodes.length}`, className: 'dsh-au-handoff-md-p' }, ...renderMarkdownInline(line, `p-${nodes.length}`)));
                i += 1;
            }
            return nodes.length > 0 ? nodes : [h('span', { key: 'empty', className: 'dsh-au-sp-meta' }, '暂无内容，切换到编辑模式即可输入')];
        }

        function SessionHandoffModal({ modalState, hostActions }) {
            const [targets, setTargets] = useState([]);
            const [targetsLoading, setTargetsLoading] = useState(true);
            const [targetsError, setTargetsError] = useState('');
            const [selectedDeviceId, setSelectedDeviceId] = useState(modalState.defaultDeviceId || '');
            const [workspaceQuery, setWorkspaceQuery] = useState('');
            const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
            const [preferredWorkspaceId, setPreferredWorkspaceId] = useState('');
            const [catalog, setCatalog] = useState({ groups: [], models: [], defaultModel: null, currentMatch: null, shortcuts: [] });
            const [catalogLoading, setCatalogLoading] = useState(false);
            const [catalogError, setCatalogError] = useState('');
            const [currentSessionModel, setCurrentSessionModel] = useState(null);
            const [useDefaultModel, setUseDefaultModel] = useState(true);
            const [selectedProvider, setSelectedProvider] = useState('');
            const [selectedModel, setSelectedModel] = useState('');
            const [selectedEffort, setSelectedEffort] = useState('');
            const [text, setText] = useState(modalState.text || '');
            const [promptMode, setPromptMode] = useState(() => (hasMarkdownSyntax(modalState.text || '') ? 'preview' : 'edit'));
            const [autoOpen, setAutoOpen] = useState(true);
            const [submitting, setSubmitting] = useState(false);
            const [submitError, setSubmitError] = useState('');
            const [catalogOpen, setCatalogOpen] = useState(false);

            const mountedRef = useRef(true);
            const catalogReqSeqRef = useRef(0);
            const wsListRef = useRef(null);
            const remoteHintWsId = String(modalState.defaultWorkspaceId || '').trim();
            const remoteHintCwd = String(modalState.defaultWorkspaceCwd || '').trim();
            const hasRemoteHint = Boolean(remoteHintWsId || remoteHintCwd);
            const localWorkspaceIdRef = useRef(hasRemoteHint ? '' : readCurrentLocalWorkspaceId(hostActions));
            const localWorkspaceCwdRef = useRef(remoteHintCwd || readCurrentLocalWorkspaceCwd(hostActions));
            const currentSessionModelRef = useRef(null);

            useEffect(() => {
                mountedRef.current = true;
                return () => { mountedRef.current = false; };
            }, []);

            useEffect(() => {
                if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
                const onKeyDown = (event) => {
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        closeModal();
                        return;
                    }
                    // 非输入控件聚焦且无修饰键时，按 1-9 直接选中对应快捷模型并带入思考强度
                    if (submitting || catalogLoading || event.ctrlKey || event.altKey || event.metaKey) return;
                    const tag = String(event.target?.tagName || '').toLowerCase();
                    if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) return;
                    const digit = /^Digit([1-9])$/.exec(String(event.code || ''))?.[1]
                        || (/^[1-9]$/.test(String(event.key || '')) ? String(event.key) : '');
                    if (!digit) return;
                    const matched = (catalog.shortcuts || []).find((sc) => String(sc.number) === digit);
                    if (!matched) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const resolved = resolveEffortsForModel(catalog, matched.provider, matched.model, matched.reasoningEffort);
                    setUseDefaultModel(false);
                    setSelectedProvider(matched.provider);
                    setSelectedModel(matched.model);
                    setSelectedEffort(resolved.selectedEffort);
                    setSubmitError('');
                };
                window.addEventListener('keydown', onKeyDown, true);
                return () => window.removeEventListener('keydown', onKeyDown, true);
            }, [catalog, catalogLoading, submitting]);

            useEffect(() => {
                let cancelled = false;
                setTargetsLoading(true);
                setTargetsError('');
                const nextRemoteWsId = String(modalState.defaultWorkspaceId || '').trim();
                const nextRemoteCwd = String(modalState.defaultWorkspaceCwd || '').trim();
                const hasRemoteCtx = Boolean(nextRemoteWsId || nextRemoteCwd);
                localWorkspaceIdRef.current = hasRemoteCtx ? '' : readCurrentLocalWorkspaceId(hostActions);
                localWorkspaceCwdRef.current = nextRemoteCwd || readCurrentLocalWorkspaceCwd(hostActions);
                const cwd = localWorkspaceCwdRef.current;
                Promise.all([
                    Promise.resolve().then(() => callApi('listHandoffTargets', cwd ? { cwd } : {})),
                    readCurrentLocalSessionModel(hostActions).catch(() => null),
                ])
                    .then(([res, detectedModel]) => {
                        if (cancelled || !mountedRef.current) return;
                        if (detectedModel) {
                            currentSessionModelRef.current = detectedModel;
                            setCurrentSessionModel(detectedModel);
                        }
                        const list = normalizeHandoffTargets(res);
                        setTargets(list);
                        const initialDevId = pickInitialDeviceId(list, modalState.defaultDeviceId);
                        setSelectedDeviceId(initialDevId);
                        const initialTarget = list.find((t) => t.deviceId === initialDevId) || null;
                        const targetForResolve = (
                            initialTarget
                            && nextRemoteWsId
                            && modalState.defaultDeviceId
                            && initialTarget.deviceId === modalState.defaultDeviceId
                        )
                            ? { ...initialTarget, recommendedWorkspaceId: nextRemoteWsId }
                            : initialTarget;
                        const resolvedWsId = resolveDefaultWorkspaceId(
                            targetForResolve,
                            localWorkspaceIdRef.current,
                            cwd ? { path: cwd } : null
                        );
                        setSelectedWorkspaceId(resolvedWsId);
                        setPreferredWorkspaceId(resolvedWsId);
                        if (wsListRef.current) wsListRef.current.scrollTop = 0;
                    })
                    .catch((err) => {
                        if (cancelled || !mountedRef.current) return;
                        setTargetsError(err?.message || '读取目标设备与工作区失败');
                    })
                    .finally(() => {
                        if (!cancelled && mountedRef.current) setTargetsLoading(false);
                    });
                return () => { cancelled = true; };
            }, [modalState.defaultDeviceId, modalState.seq]);

            useEffect(() => {
                if (!selectedDeviceId) return undefined;
                const reqSeq = ++catalogReqSeqRef.current;
                setCatalogLoading(true);
                setCatalogError('');
                setUseDefaultModel(true);
                setSelectedProvider('');
                setSelectedModel('');
                setSelectedEffort('');
                Promise.resolve()
                    .then(async () => {
                        let curModel = currentSessionModelRef.current;
                        if (!curModel) {
                            curModel = await readCurrentLocalSessionModel(hostActions).catch(() => null);
                            if (curModel && mountedRef.current) {
                                currentSessionModelRef.current = curModel;
                                setCurrentSessionModel(curModel);
                            }
                        }
                        return callApi('getHandoffModelCatalog', {
                            deviceId: selectedDeviceId,
                            ...(curModel?.provider ? { currentProvider: curModel.provider } : {}),
                            ...(curModel?.model ? { currentModel: curModel.model } : {}),
                        });
                    })
                    .then((res) => {
                        if (!mountedRef.current || reqSeq !== catalogReqSeqRef.current) return;
                        const normalized = normalizeCatalogForModal(res);
                        setCatalog(normalized);
                        const curModel = currentSessionModelRef.current;
                        const matchedCurrent = normalized.currentMatch || (
                            curModel?.provider && curModel?.model
                                ? normalized.models.find((m) => m.provider === curModel.provider && m.model === curModel.model)
                                : null
                        );
                        if (matchedCurrent) {
                            const resolved = resolveEffortsForModel(
                                normalized,
                                matchedCurrent.provider,
                                matchedCurrent.model,
                                curModel?.reasoningEffort || matchedCurrent.defaultEffort || ''
                            );
                            setUseDefaultModel(false);
                            setSelectedProvider(matchedCurrent.provider);
                            setSelectedModel(matchedCurrent.model);
                            setSelectedEffort(resolved.selectedEffort);
                        }
                    })
                    .catch((err) => {
                        if (!mountedRef.current || reqSeq !== catalogReqSeqRef.current) return;
                        setCatalog({ groups: [], models: [], defaultModel: null, currentMatch: null, shortcuts: [] });
                        setCatalogError(err?.message || '读取模型目录失败，将使用设备默认模型');
                    })
                    .finally(() => {
                        if (mountedRef.current && reqSeq === catalogReqSeqRef.current) {
                            setCatalogLoading(false);
                        }
                    });
                return undefined;
            }, [selectedDeviceId]);

            const activeTarget = useMemo(
                () => targets.find((t) => t.deviceId === selectedDeviceId) || null,
                [targets, selectedDeviceId]
            );

            const filteredWorkspaces = useMemo(
                () => filterWorkspaces(activeTarget?.workspaces || [], workspaceQuery),
                [activeTarget, workspaceQuery]
            );

            const effortState = useMemo(
                () => (useDefaultModel
                    ? { hasEfforts: false, efforts: [], defaultEffort: '', selectedEffort: '' }
                    : resolveEffortsForModel(catalog, selectedProvider, selectedModel, selectedEffort)),
                [catalog, selectedEffort, selectedModel, selectedProvider, useDefaultModel]
            );

            const handleSelectDevice = (target) => {
                if (!target || !target.online || submitting) return;
                setSelectedDeviceId(target.deviceId);
                setWorkspaceQuery('');
                const nextRemoteWsId = String(modalState.defaultWorkspaceId || '').trim();
                const targetForResolve = (
                    nextRemoteWsId
                    && modalState.defaultDeviceId
                    && target.deviceId === modalState.defaultDeviceId
                )
                    ? { ...target, recommendedWorkspaceId: nextRemoteWsId }
                    : target;
                const resolvedWsId = resolveDefaultWorkspaceId(
                    targetForResolve,
                    localWorkspaceIdRef.current,
                    localWorkspaceCwdRef.current ? { path: localWorkspaceCwdRef.current } : null
                );
                setSelectedWorkspaceId(resolvedWsId);
                setPreferredWorkspaceId(resolvedWsId);
                if (wsListRef.current) wsListRef.current.scrollTop = 0;
                setSubmitError('');
            };

            const handleSelectShortcut = (shortcut) => {
                if (!shortcut || submitting) return;
                const resolved = resolveEffortsForModel(catalog, shortcut.provider, shortcut.model, shortcut.reasoningEffort);
                setUseDefaultModel(false);
                setSelectedProvider(shortcut.provider);
                setSelectedModel(shortcut.model);
                setSelectedEffort(resolved.selectedEffort);
                setSubmitError('');
            };

            const handleModelSelectChange = (event) => {
                const val = event.target.value;
                setSubmitError('');
                if (!val) {
                    setUseDefaultModel(true);
                    setSelectedProvider('');
                    setSelectedModel('');
                    setSelectedEffort('');
                    return;
                }
                const decoded = decodeModelOptionKey(val);
                if (!decoded) return;
                const resolved = resolveEffortsForModel(catalog, decoded.provider, decoded.model);
                setUseDefaultModel(false);
                setSelectedProvider(decoded.provider);
                setSelectedModel(decoded.model);
                setSelectedEffort(resolved.selectedEffort);
            };

            const selectedWorkspaceObj = useMemo(() => {
                if (!activeTarget) return null;
                if (!selectedWorkspaceId || selectedWorkspaceId === '__default__') {
                    return activeTarget.defaultWorkspaceItem;
                }
                return (activeTarget.workspaces || []).find((w) => getWorkspaceSelectionKey(w) === selectedWorkspaceId)
                    || activeTarget.defaultWorkspaceItem;
            }, [activeTarget, selectedWorkspaceId]);

            const selectedModelObj = useMemo(
                () => (useDefaultModel
                    ? null
                    : catalog.models.find((m) => m.provider === selectedProvider && m.model === selectedModel) || null),
                [catalog.models, selectedModel, selectedProvider, useDefaultModel]
            );

            const defaultModelDisplay = useMemo(() => {
                const def = catalog.defaultModel;
                if (!def || !def.model) return '目标设备默认模型';
                const base = def.label || def.model;
                return def.reasoningEffort ? `${base} (${def.reasoningEffort})` : base;
            }, [catalog.defaultModel]);

            const currentMatchModel = useMemo(() => {
                if (catalog.currentMatch && catalog.currentMatch.model) return catalog.currentMatch;
                if (currentSessionModel?.provider && currentSessionModel?.model) {
                    return catalog.models.find(
                        (m) => m.provider === currentSessionModel.provider && m.model === currentSessionModel.model
                    ) || null;
                }
                return null;
            }, [catalog.currentMatch, catalog.models, currentSessionModel]);

            const summaryText = useMemo(() => {
                const devLabel = activeTarget?.name || '未选设备';
                const wsLabel = selectedWorkspaceObj?.title || '默认工作区';
                let modelLabel = catalog.defaultModel?.model
                    ? `默认 (${defaultModelDisplay})`
                    : '默认模型';
                if (!useDefaultModel && selectedModel) {
                    const base = selectedModelObj?.label || selectedModel;
                    modelLabel = effortState.hasEfforts && effortState.selectedEffort
                        ? `${base} (${effortState.selectedEffort})`
                        : base;
                }
                return `${devLabel} · ${wsLabel} · ${modelLabel}`;
            }, [activeTarget, catalog.defaultModel, defaultModelDisplay, effortState.hasEfforts, effortState.selectedEffort, selectedModel, selectedModelObj, selectedWorkspaceObj, useDefaultModel]);

            const handleSubmit = async (event) => {
                event?.preventDefault?.();
                if (submitting) return;
                if (!activeTarget || !activeTarget.online) {
                    setSubmitError('请选择一个在线的目标设备');
                    return;
                }
                const targetWorkspaceId = selectedWorkspaceObj?.isDefault
                    ? (selectedWorkspaceObj?.workspaceId || '')
                    : (selectedWorkspaceObj?.workspaceId || '');
                const targetCwd = selectedWorkspaceObj?.isDefault ? '' : (selectedWorkspaceObj?.path || '');
                const built = buildSubmitPayload({
                    deviceId: activeTarget.deviceId,
                    workspaceId: targetWorkspaceId,
                    cwd: targetCwd,
                    text,
                    useDefaultModel,
                    provider: selectedProvider,
                    model: selectedModel,
                    reasoningEffort: effortState.hasEfforts ? effortState.selectedEffort : '',
                    autoOpen,
                });
                if (!built.ok) {
                    setSubmitError(built.error);
                    return;
                }
                setSubmitting(true);
                setSubmitError('');
                try {
                    const res = await callApi('createAndSendNewSession', built.payload);
                    if (res?.ok === false) {
                        throw new Error(res.error || '新建并发送失败');
                    }
                    if (!mountedRef.current) return;
                    if (built.payload.autoOpen) {
                        const navId = res?.pendingNavigation?.id || res?.navId || '';
                        if (navId) {
                            defaultNavigationConsumer.markConsumed(navId);
                            void callApi('ackPendingNavigation', { navId }).catch(() => {});
                        }
                        navigateToNewSession(res, hostActions);
                        closeModal();
                        showHandoffToast('已发送到新对话并正在打开');
                    } else {
                        closeModal();
                        showHandoffToast('已在新对话中发送');
                    }
                } catch (err) {
                    if (!mountedRef.current) return;
                    setSubmitError(err?.message || '新建并发送失败，请稍后重试');
                } finally {
                    if (mountedRef.current) setSubmitting(false);
                }
            };

            const defaultWsItem = activeTarget?.defaultWorkspaceItem || {
                workspaceId: '',
                title: '默认工作区',
                path: '',
                isDefault: true,
            };
            const orderedWorkspaceOptions = buildOrderedWorkspaceOptions(
                filteredWorkspaces,
                defaultWsItem,
                preferredWorkspaceId
            );

            // 完整 bundle 环境复用前置共享选择器 06b-session-picker.js；单文件隔离测试安全回退
            const sharedPicker = typeof sessionPickerUi !== 'undefined' && sessionPickerUi ? sessionPickerUi : null;
            const PickerIcons = sharedPicker?.SessionPickerIcons || null;
            const pickerCatalog = useMemo(() => {
                if (!sharedPicker) return catalog;
                return {
                    ...catalog,
                    shortcuts: (catalog.shortcuts || []).map((sc) => ({
                        ...sc,
                        vendor: sc.vendor || sharedPicker.inferModelVendor(sc.provider, sc.model),
                    })),
                };
            }, [catalog, sharedPicker]);
            const currentMatchWithVendor = useMemo(() => {
                if (!currentMatchModel) return null;
                return {
                    ...currentMatchModel,
                    vendor: currentMatchModel.vendor || sharedPicker?.inferModelVendor?.(currentMatchModel.provider, currentMatchModel.model) || 'custom',
                };
            }, [currentMatchModel, sharedPicker]);
            const handleSelectDefaultModel = () => {
                setUseDefaultModel(true);
                setSelectedProvider('');
                setSelectedModel('');
                setSelectedEffort('');
                setSubmitError('');
            };
            const handleSelectCurrentModel = () => {
                if (!currentMatchModel || submitting) return;
                const resolved = resolveEffortsForModel(
                    catalog,
                    currentMatchModel.provider,
                    currentMatchModel.model,
                    currentSessionModel?.reasoningEffort || currentMatchModel.defaultEffort || ''
                );
                setUseDefaultModel(false);
                setSelectedProvider(currentMatchModel.provider);
                setSelectedModel(currentMatchModel.model);
                setSelectedEffort(resolved.selectedEffort);
                setSubmitError('');
            };
            const handleSelectCatalogModelDirect = (provider, model) => {
                if (!provider || !model || submitting) return;
                const resolved = resolveEffortsForModel(catalog, provider, model);
                setUseDefaultModel(false);
                setSelectedProvider(provider);
                setSelectedModel(model);
                setSelectedEffort(resolved.selectedEffort);
                setSubmitError('');
            };
            const modelRouteText = useMemo(() => {
                if (!useDefaultModel && selectedModel) {
                    const base = selectedModelObj?.label || selectedModel;
                    return effortState.hasEfforts && effortState.selectedEffort
                        ? `${base} (${effortState.selectedEffort})`
                        : base;
                }
                return catalog.defaultModel?.model ? `默认 (${defaultModelDisplay})` : '默认模型';
            }, [catalog.defaultModel, defaultModelDisplay, effortState.hasEfforts, effortState.selectedEffort, selectedModel, selectedModelObj, useDefaultModel]);

            return h(
                'div',
                {
                    className: 'dsh-au-handoff-mask',
                    onClick: (event) => {
                        if (event.target === event.currentTarget && !submitting) closeModal();
                    },
                },
                h(
                    'form',
                    {
                        className: 'dsh-au-handoff-modal',
                        role: 'dialog',
                        'aria-modal': 'true',
                        'aria-label': '发到新对话',
                        onSubmit: handleSubmit,
                    },
                    h(
                        'div',
                        { className: 'dsh-au-handoff-head' },
                        h(
                            'div',
                            null,
                            h('h3', { className: 'dsh-au-handoff-title' }, '发到新对话'),
                            h('p', { className: 'dsh-au-handoff-subtitle' }, '选择目标设备、工作区与模型，新建空白对话并直接发送内容')
                        ),
                        h(
                            'button',
                            {
                                type: 'button',
                                className: sharedPicker ? 'dsh-au-sp-btn is-ghost is-icon' : 'dsh-au-handoff-close',
                                disabled: submitting,
                                'aria-label': '关闭弹窗',
                                onClick: () => closeModal(),
                            },
                            PickerIcons?.CloseIcon ? h(PickerIcons.CloseIcon) : '×'
                        )
                    ),
                    h(
                        'div',
                        { className: 'dsh-au-handoff-body' },
                        h(
                            'div',
                            { className: 'dsh-au-handoff-left' },
                            targetsError ? h('div', { className: 'dsh-au-sp-alert', role: 'alert' }, targetsError) : null,
                            sharedPicker?.SessionDevicePicker
                                ? h(sharedPicker.SessionDevicePicker, {
                                    targets,
                                    selectedDeviceId,
                                    loading: targetsLoading,
                                    disabled: submitting,
                                    onSelect: handleSelectDevice,
                                })
                            : h(
                                'div',
                                { className: 'dsh-au-handoff-section' },
                                h(
                                    'div',
                                    { className: 'dsh-au-handoff-label' },
                                    h('span', null, '目标设备'),
                                    targetsLoading ? h('span', { className: 'dsh-au-handoff-hint' }, '加载设备中...') : null
                                ),
                                h(
                                    'div',
                                    { className: 'dsh-au-handoff-pills' },
                                    targets.map((target) => h(
                                        'button',
                                        {
                                            key: target.deviceId,
                                            type: 'button',
                                            disabled: !target.online || submitting,
                                            className: `dsh-au-handoff-pill${selectedDeviceId === target.deviceId ? ' is-selected' : ''}${!target.online ? ' is-offline' : ''}`,
                                            onClick: () => handleSelectDevice(target),
                                        },
                                        h('span', null, target.name),
                                        !target.online ? h('span', { className: 'dsh-au-handoff-pill-tag' }, '离线') : null
                                    ))
                                )
                            ),
                        sharedPicker?.SessionWorkspacePicker
                            ? h(sharedPicker.SessionWorkspacePicker, {
                                    workspaces: activeTarget?.workspaces || [],
                                    defaultWorkspace: defaultWsItem,
                                    orderedOptions: orderedWorkspaceOptions,
                                    selectedWorkspaceId,
                                    query: workspaceQuery,
                                    onQueryChange: setWorkspaceQuery,
                                    onSelect: setSelectedWorkspaceId,
                                    compact: false,
                                    loading: targetsLoading,
                                    disabled: submitting,
                                    listRef: wsListRef,
                                    wsItemClassName: 'dsh-au-handoff-ws-item',
                                })
                            : h(
                                'div',
                                { className: 'dsh-au-handoff-section' },
                                h(
                                    'div',
                                    { className: 'dsh-au-handoff-label' },
                                    h('span', null, '目标工作区'),
                                    activeTarget ? h('span', { className: 'dsh-au-handoff-hint' }, `${activeTarget.workspaces.length} 个工作区`) : null
                                ),
                                h(
                                    'div',
                                    { className: 'dsh-au-handoff-ws-box' },
                                    h('input', {
                                        type: 'search',
                                        className: 'dsh-au-handoff-input',
                                        value: workspaceQuery,
                                        disabled: submitting,
                                        placeholder: '搜索工作区名称或路径...',
                                        onChange: (event) => setWorkspaceQuery(event.target.value),
                                    }),
                                    h(
                                        'div',
                                        { ref: wsListRef, className: 'dsh-au-handoff-ws-list', role: 'listbox', 'aria-label': '目标工作区列表' },
                                        orderedWorkspaceOptions.map((item) => {
                                            if (item.isDefaultOption) {
                                                const isSelected = !selectedWorkspaceId || selectedWorkspaceId === '__default__';
                                                return h(
                                                    'button',
                                                    {
                                                        key: '__default_workspace__',
                                                        type: 'button',
                                                        role: 'option',
                                                        'aria-selected': isSelected,
                                                        disabled: submitting,
                                                        className: `dsh-au-handoff-ws-item${isSelected ? ' is-selected' : ''}`,
                                                        onClick: () => setSelectedWorkspaceId('__default__'),
                                                    },
                                                    h('span', { className: 'dsh-au-handoff-ws-name' }, item.ws.title || '默认工作区'),
                                                    h('span', { className: 'dsh-au-handoff-ws-path' }, item.ws.path || '设备默认目录')
                                                );
                                            }
                                            const ws = item.ws;
                                            const wsKey = item.key;
                                            return h(
                                                'button',
                                                {
                                                    key: `${ws.workspaceId}::${ws.path}`,
                                                    type: 'button',
                                                    role: 'option',
                                                    'aria-selected': selectedWorkspaceId === wsKey,
                                                    disabled: submitting,
                                                    className: `dsh-au-handoff-ws-item${selectedWorkspaceId === wsKey ? ' is-selected' : ''}`,
                                                    onClick: () => setSelectedWorkspaceId(wsKey),
                                                },
                                                h('span', { className: 'dsh-au-handoff-ws-name', title: ws.title }, ws.title),
                                                ws.path ? h('span', { className: 'dsh-au-handoff-ws-path', title: ws.path }, ws.path) : null
                                            );
                                        }),
                                        workspaceQuery.trim() && filteredWorkspaces.length === 0
                                            ? h('div', { className: 'dsh-au-handoff-ws-empty' }, '未找到匹配的工作区，可选用顶部默认工作区')
                                            : null
                                    )
                                )
                            ),
                        sharedPicker?.SessionModelPicker
                            ? h(sharedPicker.SessionModelPicker, {
                                    catalog: pickerCatalog,
                                    loading: catalogLoading,
                                    error: catalogError,
                                    disabled: submitting,
                                    useDefaultModel,
                                    selectedProvider,
                                    selectedModel,
                                    selectedEffort: effortState.selectedEffort,
                                    currentMatchModel: currentMatchWithVendor,
                                    currentSessionModel,
                                    catalogOpen,
                                    onToggleCatalog: () => setCatalogOpen((prev) => !prev),
                                    onSelectDefault: handleSelectDefaultModel,
                                    onSelectCurrent: handleSelectCurrentModel,
                                    onSelectShortcut: handleSelectShortcut,
                                    onSelectCatalogModel: handleSelectCatalogModelDirect,
                                    onSelectEffort: (effortId) => setSelectedEffort(effortId),
                                })
                            : h(
                                'div',
                                { className: 'dsh-au-handoff-section' },
                                h(
                                    'div',
                                    { className: 'dsh-au-handoff-label' },
                                    h('span', null, '模型与思考强度'),
                                    catalogLoading ? h('span', { className: 'dsh-au-handoff-hint' }, '加载模型目录...') : null
                                ),
                                h(
                                    'div',
                                    { className: 'dsh-au-handoff-pills' },
                                    currentMatchModel ? h(
                                        'button',
                                        {
                                            key: '__current_session_model__',
                                            type: 'button',
                                            disabled: submitting,
                                            className: `dsh-au-handoff-pill${!useDefaultModel && selectedProvider === currentMatchModel.provider && selectedModel === currentMatchModel.model ? ' is-selected' : ''}`,
                                            onClick: handleSelectCurrentModel,
                                        },
                                        h('span', { className: 'dsh-au-handoff-pill-tag' }, '当前对话'),
                                        h('span', null, currentMatchModel.label || currentMatchModel.model)
                                    ) : null,
                                    h(
                                        'button',
                                        {
                                            key: '__default_model__',
                                            type: 'button',
                                            disabled: submitting,
                                            className: `dsh-au-handoff-pill${useDefaultModel ? ' is-selected' : ''}`,
                                            onClick: handleSelectDefaultModel,
                                        },
                                        catalog.defaultModel?.model
                                            ? `沿用设备默认 (${defaultModelDisplay})`
                                            : '沿用目标设备默认模型'
                                    ),
                                    catalog.shortcuts.map((sc) => {
                                        const isMatched = !useDefaultModel
                                            && selectedProvider === sc.provider
                                            && selectedModel === sc.model
                                            && (!sc.reasoningEffort || selectedEffort === sc.reasoningEffort);
                                        return h(
                                            'button',
                                            {
                                                key: `${sc.number}:${sc.provider}:${sc.model}:${sc.reasoningEffort}`,
                                                type: 'button',
                                                disabled: submitting,
                                                className: `dsh-au-handoff-pill${isMatched ? ' is-selected' : ''}`,
                                                onClick: () => handleSelectShortcut(sc),
                                            },
                                            sc.number ? h('span', { className: 'dsh-au-handoff-pill-num' }, String(sc.number)) : null,
                                            h('span', null, sc.label)
                                        );
                                    })
                                ),
                                h(
                                    AuSelect,
                                    {
                                        className: 'dsh-au-handoff-select',
                                        'aria-label': '选择模型',
                                        disabled: submitting || catalogLoading,
                                        value: useDefaultModel ? '' : encodeModelOptionKey(selectedProvider, selectedModel),
                                        onChange: handleModelSelectChange,
                                        emptyOption: {
                                            value: '',
                                            label: catalog.defaultModel?.model ? `沿用设备默认 (${defaultModelDisplay})` : '沿用目标设备默认模型',
                                        },
                                        groups: catalog.groups.map((group) => ({
                                            id: group.provider,
                                            label: group.providerLabel,
                                            options: group.models.map((m) => ({
                                                value: encodeModelOptionKey(group.provider, m.model),
                                                label: m.label,
                                            })),
                                        })),
                                    },
                                ),
                                catalogError ? h('div', { className: 'dsh-au-handoff-hint' }, catalogError) : null,
                                effortState.hasEfforts ? h(
                                    'div',
                                    { className: 'dsh-au-handoff-effort-bar', role: 'radiogroup', 'aria-label': '思考强度' },
                                    effortState.efforts.map((effort) => h(
                                        'button',
                                        {
                                            key: effort.id,
                                            type: 'button',
                                            role: 'radio',
                                            'aria-checked': effortState.selectedEffort === effort.id,
                                            disabled: submitting,
                                            className: `dsh-au-handoff-effort-btn${effortState.selectedEffort === effort.id ? ' is-active' : ''}`,
                                            onClick: () => setSelectedEffort(effort.id),
                                        },
                                        effort.name || effort.id
                                    ))
                                ) : null
                            )
                        ),
                        h(
                            'div',
                            { className: 'dsh-au-handoff-right' },
                            h(
                                'div',
                                { className: 'dsh-au-sp-section dsh-au-handoff-prompt-section' },
                                h(
                                    'div',
                                    { className: 'dsh-au-sp-label-row' },
                                    h('span', { className: 'dsh-au-sp-label' }, 'Prompt / 交接内容'),
                                    h(
                                        'div',
                                        { className: 'dsh-au-handoff-prompt-head-right' },
                                        h('span', { className: 'dsh-au-sp-meta' }, `${text.length} 字符 · Ctrl+Enter 发送`),
                                        h(
                                            'div',
                                            { className: 'dsh-au-sp-effort-bar', role: 'tablist', 'aria-label': '交接内容视图切换' },
                                            h('button', {
                                                type: 'button',
                                                role: 'tab',
                                                'aria-selected': promptMode === 'preview',
                                                className: `dsh-au-sp-effort-btn${promptMode === 'preview' ? ' is-active' : ''}`,
                                                onClick: () => setPromptMode('preview'),
                                            }, '预览'),
                                            h('button', {
                                                type: 'button',
                                                role: 'tab',
                                                'aria-selected': promptMode === 'edit',
                                                className: `dsh-au-sp-effort-btn${promptMode === 'edit' ? ' is-active' : ''}`,
                                                onClick: () => setPromptMode('edit'),
                                            }, '编辑')
                                        )
                                    )
                                ),
                                promptMode === 'preview'
                                    ? h(
                                        'div',
                                        {
                                            className: 'dsh-au-handoff-md-preview',
                                            title: '双击切换到编辑模式修改文本',
                                            onDoubleClick: () => { if (!submitting) setPromptMode('edit'); },
                                        },
                                        ...renderMarkdownPreview(text)
                                    )
                                    : h('textarea', {
                                        className: 'dsh-au-handoff-textarea',
                                        'aria-label': '交接内容预览',
                                        value: text,
                                        disabled: submitting,
                                        placeholder: '输入或编辑将发送到新对话的文本（支持 Markdown，可随时切到预览查看排版）...',
                                        onChange: (event) => {
                                            setText(event.target.value);
                                            if (submitError) setSubmitError('');
                                        },
                                        onKeyDown: (event) => {
                                            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                                                event.preventDefault();
                                                void handleSubmit();
                                            }
                                        },
                                    })
                            ),
                            submitError ? h('div', { className: 'dsh-au-sp-alert', role: 'alert' }, submitError) : null
                        )
                    ),
                    h(
                        'div',
                        { className: 'dsh-au-handoff-foot' },
                        h(
                            'div',
                            { className: 'dsh-au-handoff-foot-left' },
                            h(
                                'label',
                                { className: 'dsh-au-sp-check' },
                                h('input', {
                                    type: 'checkbox',
                                    checked: autoOpen,
                                    disabled: submitting,
                                    onChange: (event) => setAutoOpen(Boolean(event.target.checked)),
                                }),
                                h('span', null, '发送后自动跳转到该对话')
                            ),
                            sharedPicker?.SessionRouteSummary
                                ? h(sharedPicker.SessionRouteSummary, {
                                    deviceName: activeTarget?.name || '未选设备',
                                    workspaceName: selectedWorkspaceObj?.title || '默认工作区',
                                    workspacePath: selectedWorkspaceObj?.path || '',
                                    modelText: modelRouteText,
                                    showDevice: true,
                                })
                                : h('span', { className: 'dsh-au-handoff-summary', title: summaryText }, summaryText)
                        ),
                        h(
                            'div',
                            { className: 'dsh-au-sp-foot-actions' },
                            h(
                                'button',
                                {
                                    type: 'button',
                                    className: 'dsh-au-sp-btn',
                                    disabled: submitting,
                                    onClick: () => closeModal(),
                                },
                                '取消'
                            ),
                            h(
                                'button',
                                {
                                    type: 'submit',
                                    className: 'dsh-au-sp-btn is-primary',
                                    disabled: submitting || !text.trim() || !activeTarget || !activeTarget.online,
                                },
                                PickerIcons?.SendIcon ? h(PickerIcons.SendIcon) : null,
                                h('span', null, submitting ? '发送中...' : '新建并发送')
                            )
                        )
                    )
                )
            );
        }

        function Overlay(props = {}) {
            const [modalState, setModalState] = useState(modalStore.snapshot);

            useEffect(() => {
                ensureSessionHandoffStyles();
                modalStore.listeners.add(setModalState);
                setModalState(modalStore.snapshot);
                return () => {
                    modalStore.listeners.delete(setModalState);
                };
            }, []);

            if (!modalState.open) return null;

            return h(
                React.Fragment,
                null,
                modalState.open
                    ? h(SessionHandoffModal, { key: modalState.seq, modalState, hostActions: props })
                    : null,
            );
        }

        return {
            OPEN_HANDOFF_MODAL_MESSAGE,
            openModal,
            closeModal,
            installCodeBlockButtons,
            installTopModalMessageBridge,
            Overlay,
            consumePendingNavigation,
            helpers: {
                extractCodeBlockText,
                locateCodeBlockButtonMount,
                normalizeWorkspaceItem,
                normalizeHandoffTargets,
                filterWorkspaces,
                buildOrderedWorkspaceOptions,
                resolveDefaultWorkspaceId,
                encodeModelOptionKey,
                decodeModelOptionKey,
                normalizeCatalogForModal,
                resolveEffortsForModel,
                buildSubmitPayload,
                navigateToNewSession,
                createPendingNavigationConsumer,
                pickInitialDeviceId,
                readCurrentLocalWorkspaceId,
                readCurrentLocalWorkspaceCwd,
                readCurrentLocalSessionModel,
            },
        };
    })();
