    // 共享设备/工作区/模型选择器组件族 (.dsh-au-sp-*)：供 Git 弹窗与跨设备新对话复用
    const sessionPickerUi = (() => {
        'use strict';

        function svgIcon(props, defaultSize, children) {
            const size = props?.size ?? defaultSize;
            const cls = props?.className ? String(props.className).trim() : undefined;
            return h(
                'svg',
                {
                    className: cls,
                    width: size,
                    height: size,
                    viewBox: '0 0 24 24',
                    fill: 'none',
                    stroke: 'currentColor',
                    strokeWidth: 1.8,
                    strokeLinecap: 'round',
                    strokeLinejoin: 'round',
                    'aria-hidden': true,
                },
                children
            );
        }

        const SessionPickerIcons = {
            SearchIcon: (props) => svgIcon(props, 14, [
                h('circle', { key: 'c', cx: 11, cy: 11, r: 7 }),
                h('line', { key: 'l', x1: 21, y1: 21, x2: 16.65, y2: 16.65 }),
            ]),
            SendIcon: (props) => svgIcon(props, 14, [
                h('line', { key: 'l', x1: 22, y1: 2, x2: 11, y2: 13 }),
                h('polygon', { key: 'p', points: '22 2 15 22 11 13 2 9 22 2' }),
            ]),
            RefreshIcon: (props) => svgIcon(props, 14, [
                h('path', { key: 'a', d: 'M19 8a7 7 0 1 0 1 5' }),
                h('polyline', { key: 'p', points: '19 4 19 8 15 8' }),
            ]),
            PlusIcon: (props) => svgIcon(props, 14, [
                h('line', { key: 'v', x1: 12, y1: 5, x2: 12, y2: 19 }),
                h('line', { key: 'h', x1: 5, y1: 12, x2: 19, y2: 12 }),
            ]),
            CloseIcon: (props) => svgIcon(props, 14, [
                h('line', { key: 'a', x1: 18, y1: 6, x2: 6, y2: 18 }),
                h('line', { key: 'b', x1: 6, y1: 6, x2: 18, y2: 18 }),
            ]),
            ChevronDownIcon: (props) => svgIcon(props, 14, [
                h('polyline', { key: 'p', points: '6 9 12 15 18 9' }),
            ]),
            BranchIcon: (props) => svgIcon(props, 12, [
                h('line', { key: 'l', x1: 6, y1: 3, x2: 6, y2: 15 }),
                h('circle', { key: 'c1', cx: 18, cy: 6, r: 3 }),
                h('circle', { key: 'c2', cx: 6, cy: 18, r: 3 }),
                h('path', { key: 'p', d: 'M18 9a9 9 0 0 1-9 9' }),
            ]),
            FolderIcon: (props) => svgIcon(props, 14, [
                h('path', { key: 'p', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }),
            ]),
            TrashIcon: (props) => svgIcon(props, 14, [
                h('polyline', { key: 't', points: '3 6 5 6 21 6' }),
                h('path', { key: 'h', d: 'M8 6V4h8v2' }),
                h('path', { key: 'b', d: 'M19 6l-1 14H6L5 6' }),
            ]),
            TerminalIcon: (props) => svgIcon(props, 14, [
                h('polyline', { key: 'p', points: '4 17 10 11 4 5' }),
                h('line', { key: 'l', x1: 12, y1: 19, x2: 20, y2: 19 }),
            ]),
            PlayIcon: (props) => svgIcon(props, 14, [
                h('polygon', { key: 'p', points: '6 3 20 12 6 21 6 3' }),
            ]),
        };

        /**
         * 通用竖屏/窄屏折叠状态 Hook（供设备/工作区/模型选择器全端复用）。
         * collapsible: 'auto'（默认 ≤720px 自动启用）| true（始终启用）| false（关闭）。
         */
        function useCollapsiblePicker(collapsible = 'auto', defaultCollapsed = false) {
            const detectNarrow = () => {
                try {
                    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
                        return Boolean(window.matchMedia('(max-width: 720px)').matches);
                    }
                } catch {}
                return false;
            };
            const [isNarrow, setIsNarrow] = useState(detectNarrow);
            useEffect(() => {
                if (collapsible !== 'auto') return undefined;
                if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
                const mql = window.matchMedia('(max-width: 720px)');
                const onChange = (e) => setIsNarrow(Boolean(e?.matches));
                setIsNarrow(Boolean(mql.matches));
                if (typeof mql.addEventListener === 'function') {
                    mql.addEventListener('change', onChange);
                    return () => mql.removeEventListener('change', onChange);
                }
                if (typeof mql.addListener === 'function') {
                    mql.addListener(onChange);
                    return () => mql.removeListener(onChange);
                }
                return undefined;
            }, [collapsible]);

            const enabled = collapsible === true || (collapsible === 'auto' && isNarrow);
            const [collapsed, setCollapsed] = useState(() => Boolean(enabled && defaultCollapsed));
            useEffect(() => {
                if (!enabled) setCollapsed(false);
            }, [enabled]);

            const toggle = useCallback(() => {
                if (!enabled) return;
                setCollapsed((prev) => !prev);
            }, [enabled]);
            const collapseAfterSelect = useCallback(() => {
                if (enabled) setCollapsed(true);
            }, [enabled]);

            return { enabled, collapsed: enabled && collapsed, toggle, collapseAfterSelect };
        }

        function inferModelVendor(provider = '', model = '') {
            if (typeof modelShortcutVendorTone === 'function') {
                return modelShortcutVendorTone(provider, model);
            }
            const p = String(provider || '').toLowerCase();
            const m = String(model || '').toLowerCase();
            if (p.includes('claude') || p.includes('anthropic')
                || m.includes('claude') || m.includes('opus') || m.includes('sonnet') || m.includes('haiku')) {
                return 'anthropic';
            }
            if (p.includes('gemini') || p.includes('google')
                || m.includes('gemini') || m.includes('gemma')) {
                return 'google';
            }
            if (p.includes('azure') || p.includes('openai')
                || m.includes('gpt') || m.includes('o1') || m.includes('o3')) {
                return 'openai';
            }
            if (p.includes('deepseek') || m.includes('deepseek')) {
                return 'deepseek';
            }
            if (p.includes('qwen') || p.includes('alibaba') || m.includes('qwen')) {
                return 'qwen';
            }
            return 'custom';
        }

        function normalizeEffortItems(rawEfforts) {
            const list = Array.isArray(rawEfforts) ? rawEfforts : [];
            return list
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
        }

        function normalizeCatalogModelEntry(providerId, providerLabel, rawModel) {
            if (!rawModel || typeof rawModel !== 'object') return null;
            const modelId = String(rawModel.id || rawModel.model || '').trim();
            if (!modelId) return null;
            const modelLabel = String(rawModel.name || rawModel.label || modelId).trim();
            const reasoning = rawModel.reasoning && typeof rawModel.reasoning === 'object' ? rawModel.reasoning : {};
            const rawEfforts = Array.isArray(reasoning.efforts)
                ? reasoning.efforts
                : (Array.isArray(rawModel.reasoningEfforts)
                    ? rawModel.reasoningEfforts
                    : (Array.isArray(rawModel.efforts) ? rawModel.efforts : []));
            const efforts = normalizeEffortItems(rawEfforts);
            const defaultEffort = String(
                reasoning.defaultEffort || reasoning.default || rawModel.reasoningDefault || rawModel.defaultEffort || ''
            ).trim();
            return {
                provider: providerId,
                providerLabel,
                model: modelId,
                label: modelLabel,
                efforts,
                defaultEffort,
            };
        }

        function normalizeCatalogSimple(rawRes) {
            const catalogRoot = rawRes?.catalog && typeof rawRes.catalog === 'object'
                ? rawRes.catalog
                : (rawRes && typeof rawRes === 'object' ? rawRes : {});
            const groups = [];
            const models = [];
            const modelByKey = new Map();
            const makeKey = (provider, model) => `${provider}\u0000${model}`;

            if (Array.isArray(catalogRoot.groups)) {
                for (const group of catalogRoot.groups) {
                    if (!group || typeof group !== 'object') continue;
                    const providerId = String(group.id || group.provider || '').trim();
                    if (!providerId) continue;
                    const providerLabel = String(group.name || group.providerLabel || providerId).trim();
                    const groupModels = [];
                    for (const rawModel of Array.isArray(group.models) ? group.models : []) {
                        const entry = normalizeCatalogModelEntry(providerId, providerLabel, rawModel);
                        if (!entry) continue;
                        const k = makeKey(entry.provider, entry.model);
                        if (!modelByKey.has(k)) {
                            modelByKey.set(k, entry);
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
                    const entry = normalizeCatalogModelEntry(providerId, providerLabel, rawModel);
                    if (!entry) continue;
                    const k = makeKey(entry.provider, entry.model);
                    if (modelByKey.has(k)) continue;
                    modelByKey.set(k, entry);
                    models.push(entry);
                    if (!groupMap.has(providerId)) {
                        const grp = { provider: providerId, providerLabel, models: [] };
                        groupMap.set(providerId, grp);
                        groups.push(grp);
                    }
                    groupMap.get(providerId).models.push(entry);
                }
            }

            const rawDefault = catalogRoot.default || catalogRoot.current || rawRes?.defaultModel || null;
            let defaultModel = null;
            if (rawDefault && rawDefault.provider && rawDefault.model) {
                const defProvider = String(rawDefault.provider).trim();
                const defModelId = String(rawDefault.model).trim();
                const matched = modelByKey.get(makeKey(defProvider, defModelId)) || null;
                defaultModel = {
                    provider: defProvider,
                    providerLabel: String(rawDefault.providerLabel || matched?.providerLabel || defProvider).trim(),
                    model: defModelId,
                    label: String(rawDefault.name || rawDefault.label || matched?.label || defModelId).trim(),
                };
            }

            const rawShortcuts = Array.isArray(rawRes?.shortcuts)
                ? rawRes.shortcuts
                : (Array.isArray(rawRes?.slots) ? rawRes.slots : []);
            const shortcuts = [];
            rawShortcuts.forEach((sc, index) => {
                if (!sc || typeof sc !== 'object' || sc.available === false) return;
                const provider = String(sc.provider || '').trim();
                const model = String(sc.model || '').trim();
                if (!provider || !model) return;
                const matched = modelByKey.get(makeKey(provider, model)) || null;
                const reasoningEffort = typeof sc.reasoningEffort === 'string' ? sc.reasoningEffort.trim() : '';
                const effortMeta = matched?.efforts?.find((e) => e.id === reasoningEffort) || null;
                const number = Number.isSafeInteger(sc.number) && sc.number > 0
                    ? sc.number
                    : (Number.isSafeInteger(sc.slot) && sc.slot > 0 ? sc.slot : index + 1);
                shortcuts.push({
                    number,
                    provider,
                    providerLabel: String(sc.providerLabel || matched?.providerLabel || provider).trim(),
                    model,
                    label: String(sc.label || matched?.label || model).trim(),
                    reasoningEffort,
                    effortLabel: String(sc.effortLabel || effortMeta?.name || reasoningEffort).trim(),
                    vendor: inferModelVendor(provider, model),
                });
            });

            return { groups, models, defaultModel, shortcuts };
        }

        function resolveModelEfforts(catalog, provider, model, preferredEffort = '') {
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
                        entry = normalizeCatalogModelEntry(gProvider, group.providerLabel || group.name || gProvider, rawModel);
                        break;
                    }
                }
            }
            const rawEfforts = Array.isArray(entry?.efforts) ? entry.efforts : [];
            const efforts = normalizeEffortItems(rawEfforts);
            if (efforts.length === 0) return empty;

            const findEffort = (target) => {
                if (!target) return null;
                const lower = String(target).trim().toLowerCase();
                return efforts.find((e) => e.id === target)
                    || efforts.find((e) => String(e.id || '').toLowerCase() === lower)
                    || null;
            };

            const modelDefaultMeta = findEffort(entry?.defaultEffort) || findEffort('medium') || efforts[0];
            const preferredMeta = findEffort(preferredEffort);
            const defaultEffort = modelDefaultMeta?.id || '';
            const selectedEffort = preferredMeta?.id || defaultEffort;
            return {
                hasEfforts: true,
                efforts,
                defaultEffort,
                selectedEffort,
            };
        }

        function SessionDevicePicker({
            targets = [],
            selectedDeviceId = '',
            loading = false,
            disabled = false,
            onSelect,
            collapsible = 'auto',
            defaultCollapsed = false,
        }) {
            const list = Array.isArray(targets) ? targets : [];
            const onlineCount = list.filter((t) => t && t.online !== false).length;
            const metaText = loading && list.length === 0 ? '' : `${onlineCount}/${list.length} 在线`;
            const collapse = useCollapsiblePicker(collapsible, defaultCollapsed);
            const selectedTarget = list.find((t) => t && t.deviceId === selectedDeviceId) || null;
            const summaryText = selectedTarget ? (selectedTarget.name || selectedTarget.deviceId) : (loading ? '加载中…' : '未选设备');

            return h(
                'div',
                { className: `dsh-au-sp-section${collapse.collapsed ? ' is-collapsed' : ''}` },
                h(
                    'div',
                    { className: 'dsh-au-sp-label-row' },
                    collapse.enabled
                        ? h(
                            'button',
                            {
                                type: 'button',
                                className: `dsh-au-sp-collapse-trigger${collapse.collapsed ? ' is-collapsed' : ''}`,
                                'aria-expanded': !collapse.collapsed,
                                onClick: collapse.toggle,
                            },
                            h('span', { className: 'dsh-au-sp-label' }, '目标设备'),
                            h(
                                'span',
                                { className: 'dsh-au-sp-collapse-right' },
                                collapse.collapsed
                                    ? h('span', { className: 'dsh-au-sp-collapse-val', title: summaryText }, summaryText)
                                    : (metaText ? h('span', { className: 'dsh-au-sp-meta' }, metaText) : null),
                                h(SessionPickerIcons.ChevronDownIcon, { size: 13, className: `dsh-au-sp-collapse-chev${collapse.collapsed ? ' is-collapsed' : ''}` })
                            )
                        )
                        : [
                            h('span', { key: 'lbl', className: 'dsh-au-sp-label' }, '目标设备'),
                            metaText ? h('span', { key: 'meta', className: 'dsh-au-sp-meta' }, metaText) : null,
                        ]
                ),
                !collapse.collapsed ? h(
                    'div',
                    { className: 'dsh-au-sp-device-row' },
                    loading && list.length === 0
                        ? h(SessionLoadingBox, { inline: true, text: '正在加载在线设备…' })
                        : list.map((target) => {
                        if (!target || !target.deviceId) return null;
                        const isOnline = target.online !== false;
                        const isSelected = target.deviceId === selectedDeviceId;
                        const pillCls = [
                            'dsh-au-sp-device-pill',
                            isSelected ? 'is-selected' : '',
                            !isOnline ? 'is-offline' : '',
                        ].filter(Boolean).join(' ');
                        return h(
                            'button',
                            {
                                key: target.deviceId,
                                type: 'button',
                                disabled: disabled || !isOnline,
                                className: pillCls,
                                    onClick: () => {
                                        if (!disabled && isOnline) {
                                            onSelect?.(target);
                                            collapse.collapseAfterSelect();
                                        }
                                    },
                                },
                                h('span', null, target.name || target.deviceId),
                                target.isLocal ? h('span', { className: 'dsh-au-sp-tag' }, '本机') : null,
                                !isOnline ? h('span', { className: 'dsh-au-sp-tag' }, '离线') : null
                            );
                        })
                ) : null
            );
        }

        /** 共享 Au 设计系统 Loading 占位组件：供工作区/模型/列表/私人扩展统一复用。 */
        function SessionLoadingBox({
            text = '加载中…',
            inline = false,
            compact = false,
            className = '',
        } = {}) {
            if (inline) {
                return h(
                    'span',
                    { className: `au-loading-inline ${className}`.trim(), role: 'status' },
                    h('span', { className: 'au-spinner au-spinner-sm', 'aria-hidden': true }),
                    text ? h('span', null, text) : null
                );
            }
            return h(
                'div',
                { className: `au-loading dsh-au-sp-loading-box${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`, role: 'status' },
                h('span', { className: 'au-spinner', 'aria-hidden': true }),
                text ? h('span', null, text) : null
            );
        }

        function SessionWorkspacePicker({
            workspaces = [],
            defaultWorkspace = null,
            orderedOptions = null,
            selectedWorkspaceId = '__default__',
            query = '',
            onQueryChange,
            onSelect,
            compact = false,
            loading = false,
            disabled = false,
            listRef = null,
            rememberChecked = false,
            onRememberChange = null,
            rememberLabel = '后续默认使用该工作区',
            wsItemClassName = '',
            collapsible = 'auto',
            defaultCollapsed = false,
        }) {
            const wsList = Array.isArray(workspaces) ? workspaces : [];
            const defWs = defaultWorkspace || {
                workspaceId: '__default__',
                title: '默认工作区',
                path: '设备默认目录',
            };
            const q = String(query || '').trim().toLowerCase();

            const options = useMemo(() => {
                let baseList;
                if (Array.isArray(orderedOptions)) {
                    baseList = [...orderedOptions];
                } else {
                    const filtered = wsList.filter((ws) => {
                        if (!q) return true;
                        const title = String(ws?.title || '').toLowerCase();
                        const path = String(ws?.path || '').toLowerCase();
                        return title.includes(q) || path.includes(q);
                    });
                    baseList = [
                        { isDefaultOption: true, key: '__default__', ws: defWs },
                        ...filtered.map((ws) => ({
                            isDefaultOption: false,
                            key: String(ws?.workspaceId || (ws?.path ? `path:${ws.path}` : '__default__')),
                            ws,
                        })),
                    ];
                }
                // 将当前选中的工作区自动置顶，确保不用翻滚动条也能一眼确认目标工作区
                const selIdx = baseList.findIndex((item) => {
                    if (!item || !item.ws) return false;
                    const isDef = Boolean(item.isDefaultOption);
                    const itemKey = isDef ? '__default__' : String(item.key || item.ws.workspaceId || '__default__');
                    return isDef
                        ? (!selectedWorkspaceId || selectedWorkspaceId === '__default__')
                        : (selectedWorkspaceId === itemKey);
                });
                if (selIdx > 0) {
                    const [pinned] = baseList.splice(selIdx, 1);
                    baseList.unshift(pinned);
                }
                return baseList;
            }, [orderedOptions, wsList, defWs, q, selectedWorkspaceId]);

            const hasNonDefault = options.some((opt) => !opt?.isDefaultOption);
            const wsCount = wsList.length > 0 ? wsList.length : options.filter((opt) => !opt?.isDefaultOption).length;
            const cardCls = compact ? 'dsh-au-sp-ws-card is-compact' : 'dsh-au-sp-ws-card';
            const collapse = useCollapsiblePicker(collapsible, defaultCollapsed);
            const selectedOpt = options.find((item) => {
                if (!item || !item.ws) return false;
                const isDef = Boolean(item.isDefaultOption);
                const itemKey = isDef ? '__default__' : String(item.key || item.ws.workspaceId || '__default__');
                return isDef ? (!selectedWorkspaceId || selectedWorkspaceId === '__default__') : (selectedWorkspaceId === itemKey);
            }) || null;
            const selectedWsLabel = selectedOpt?.ws?.title || defWs.title || '默认工作区';

            return h(
                'div',
                { className: `dsh-au-sp-section${collapse.collapsed ? ' is-collapsed' : ''}` },
                h(
                    'div',
                    { className: 'dsh-au-sp-label-row' },
                    collapse.enabled
                        ? h(
                            'button',
                            {
                                type: 'button',
                                className: `dsh-au-sp-collapse-trigger${collapse.collapsed ? ' is-collapsed' : ''}`,
                                'aria-expanded': !collapse.collapsed,
                                onClick: collapse.toggle,
                            },
                            h('span', { className: 'dsh-au-sp-label' }, '目标工作区'),
                            h(
                                'span',
                                { className: 'dsh-au-sp-collapse-right' },
                                collapse.collapsed
                                    ? h('span', { className: 'dsh-au-sp-collapse-val', title: selectedWsLabel }, selectedWsLabel)
                                    : (loading && wsCount === 0 ? null : h('span', { className: 'dsh-au-sp-meta' }, `${wsCount} 个工作区`)),
                                h(SessionPickerIcons.ChevronDownIcon, { size: 13, className: `dsh-au-sp-collapse-chev${collapse.collapsed ? ' is-collapsed' : ''}` })
                            )
                        )
                        : [
                            h('span', { key: 'lbl', className: 'dsh-au-sp-label' }, '目标工作区'),
                            loading && wsCount === 0
                                ? null
                                : h('span', { key: 'meta', className: 'dsh-au-sp-meta' }, `${wsCount} 个工作区`),
                        ]
                ),
                !collapse.collapsed ? h(
                    'div',
                    { className: cardCls },
                        h(
                            'div',
                            { className: 'dsh-au-sp-ws-search-wrap' },
                            h(SessionPickerIcons.SearchIcon, { size: 13 }),
                            h('input', {
                                type: 'search',
                                className: 'dsh-au-sp-input',
                                value: query,
                                disabled: disabled || loading,
                                placeholder: '搜索工作区名称或路径...',
                                'aria-label': '搜索工作区',
                                onChange: (e) => onQueryChange?.(e.target.value),
                            })
                        ),
                        h(
                            'div',
                            {
                                ref: listRef,
                                className: 'dsh-au-sp-ws-list',
                                role: 'listbox',
                                'aria-label': '目标工作区',
                            },
                            loading && wsList.length === 0
                                ? h(
                                    'div',
                                    { className: 'dsh-au-sp-inner-loading', role: 'status' },
                                    h('span', { className: 'au-spinner', 'aria-hidden': true }),
                                    h('span', null, '正在加载工作区…')
                                )
                                : options.map((item) => {
                            if (!item || !item.ws) return null;
                            const isDef = Boolean(item.isDefaultOption);
                            const itemKey = isDef ? '__default__' : String(item.key || item.ws.workspaceId || '__default__');
                            const isSelected = isDef
                                ? (!selectedWorkspaceId || selectedWorkspaceId === '__default__')
                                : (selectedWorkspaceId === itemKey);
                            const itemCls = [
                                'dsh-au-sp-ws-item',
                                String(wsItemClassName || '').trim(),
                                isSelected ? 'is-selected' : '',
                            ].filter(Boolean).join(' ');
                            const titleText = item.ws.title || (isDef ? '默认工作区' : (item.ws.workspaceId || '未命名工作区'));
                            const pathText = item.ws.path || (isDef ? '设备默认目录' : '');

                            return h(
                                'button',
                                {
                                    key: isDef ? '__default_ws__' : `${itemKey}::${pathText}`,
                                    type: 'button',
                                    role: 'option',
                                    'aria-selected': isSelected,
                                    disabled,
                                    className: itemCls,
                                    onClick: () => {
                                        if (!disabled) {
                                            onSelect?.(itemKey, item.ws);
                                            collapse.collapseAfterSelect();
                                        }
                                    },
                                },
                                isDef
                                    ? h(
                                        'span',
                                        { className: 'dsh-au-sp-ws-name', title: titleText },
                                        h('span', { className: 'dsh-au-sp-ws-title-text' }, titleText),
                                        h('span', { className: 'dsh-au-sp-tag' }, '默认'),
                                        isSelected ? h('span', { className: 'dsh-au-sp-tag is-current' }, '当前') : null
                                    )
                                    : h(
                                        'span',
                                        { className: 'dsh-au-sp-ws-name', title: titleText },
                                        h('span', { className: 'dsh-au-sp-ws-title-text' }, titleText),
                                        isSelected ? h('span', { className: 'dsh-au-sp-tag is-current' }, '当前') : null
                                    ),
                                pathText
                                    ? h('span', { className: 'dsh-au-sp-ws-path', title: pathText }, pathText)
                                    : null
                            );
                                }),
                            !loading && q && !hasNonDefault
                                ? h('div', { className: 'dsh-au-sp-ws-empty' }, '未找到匹配工作区，可选用顶部默认工作区')
                                : null
                        )
                ) : null,
                !collapse.collapsed && typeof onRememberChange === 'function'
                    ? h(
                        'div',
                        { className: 'dsh-au-sp-remember-row' },
                        h(
                            'label',
                            { className: 'dsh-au-sp-check' },
                            h('input', {
                                type: 'checkbox',
                                checked: Boolean(rememberChecked),
                                disabled,
                                onChange: (e) => onRememberChange(Boolean(e.target.checked)),
                            }),
                            h('span', null, rememberLabel)
                        )
                    )
                    : null
            );
        }

        function encodeCatalogOptionValue(provider, model) {
            if (!provider || !model) return '';
            return JSON.stringify([String(provider), String(model)]);
        }

        function decodeCatalogOptionValue(val) {
            if (typeof val !== 'string' || !val) return null;
            try {
                const parsed = JSON.parse(val);
                if (Array.isArray(parsed) && parsed.length === 2 && parsed[0] && parsed[1]) {
                    return { provider: String(parsed[0]), model: String(parsed[1]) };
                }
            } catch {}
            return null;
        }

        function SessionModelPicker({
            catalog = null,
            loading = false,
            error = '',
            disabled = false,
            useDefaultModel = true,
            selectedProvider = '',
            selectedModel = '',
            selectedEffort = '',
            currentMatchModel = null,
            currentSessionModel = null,
            catalogOpen = false,
            onToggleCatalog,
            onSelectDefault,
            onSelectCurrent,
            onSelectShortcut,
            onSelectCatalogModel,
            onSelectEffort,
            rememberChecked = false,
            onRememberChange = null,
            rememberLabel = '后续默认使用该模型',
            collapsible = 'auto',
            defaultCollapsed = false,
        }) {
            const safeCatalog = useMemo(() => (
                catalog && typeof catalog === 'object'
                    ? catalog
                    : { groups: [], models: [], defaultModel: null, shortcuts: [] }
            ), [catalog]);
            const groups = Array.isArray(safeCatalog.groups) ? safeCatalog.groups : [];
            const models = Array.isArray(safeCatalog.models) ? safeCatalog.models : [];
            const shortcuts = Array.isArray(safeCatalog.shortcuts) ? safeCatalog.shortcuts : [];
            const defaultModel = safeCatalog.defaultModel || null;
            const [catalogQuery, setCatalogQuery] = useState('');
            const normalizedCatalogQuery = String(catalogQuery || '').trim().toLowerCase();
            const filteredGroups = useMemo(() => {
                if (!normalizedCatalogQuery) return groups;
                return groups
                    .map((grp) => {
                        const providerLabel = String(grp.providerLabel || grp.provider || '').toLowerCase();
                        const matchedModels = (grp.models || []).filter((m) => {
                            const label = String(m.label || '').toLowerCase();
                            const id = String(m.model || '').toLowerCase();
                            return label.includes(normalizedCatalogQuery)
                                || id.includes(normalizedCatalogQuery)
                                || providerLabel.includes(normalizedCatalogQuery);
                        });
                        return matchedModels.length > 0 ? { ...grp, models: matchedModels } : null;
                    })
                    .filter(Boolean);
            }, [groups, normalizedCatalogQuery]);

            const effortState = useMemo(() => (
                useDefaultModel
                    ? { hasEfforts: false, efforts: [], defaultEffort: '', selectedEffort: '' }
                    : resolveModelEfforts(safeCatalog, selectedProvider, selectedModel, selectedEffort)
            ), [safeCatalog, useDefaultModel, selectedProvider, selectedModel, selectedEffort]);

            const effectiveEffort = effortState.selectedEffort || selectedEffort || '';
            const defaultSub = defaultModel?.label || defaultModel?.model || '目标设备默认模型';

            const curEffort = currentSessionModel?.reasoningEffort || currentMatchModel?.defaultEffort || '';
            const isCurrentSelected = Boolean(
                currentMatchModel
                && !useDefaultModel
                && selectedProvider === currentMatchModel.provider
                && selectedModel === currentMatchModel.model
                && (!curEffort || effectiveEffort === curEffort)
            );
            const collapse = useCollapsiblePicker(collapsible, defaultCollapsed);
            const selectedModelEntry = !useDefaultModel
                ? (models.find((m) => m.provider === selectedProvider && m.model === selectedModel)
                    || shortcuts.find((sc) => sc.provider === selectedProvider && sc.model === selectedModel)
                    || null)
                : null;
            const modelSummaryText = useDefaultModel
                ? `默认 · ${defaultModel?.label || defaultModel?.model || '设备默认'}`
                : `${selectedModelEntry?.label || selectedModel || '未选模型'}${effectiveEffort ? ` · ${effectiveEffort}` : ''}`;

            return h(
                'div',
                { className: `dsh-au-sp-section${collapse.collapsed ? ' is-collapsed' : ''}` },
                h(
                    'div',
                    { className: 'dsh-au-sp-label-row' },
                    collapse.enabled
                        ? [
                            h(
                                'button',
                                {
                                    key: 'col',
                                    type: 'button',
                                    className: `dsh-au-sp-collapse-trigger${collapse.collapsed ? ' is-collapsed' : ''}`,
                                    'aria-expanded': !collapse.collapsed,
                                    onClick: collapse.toggle,
                                },
                                h(
                                    'span',
                                    { className: 'dsh-au-sp-label' },
                                    '模型与思考强度',
                                    h('kbd', { className: 'dsh-au-sp-kbd' }, '1-9')
                                ),
                                h(
                                    'span',
                                    { className: 'dsh-au-sp-collapse-right' },
                                    collapse.collapsed
                                        ? h('span', { className: 'dsh-au-sp-collapse-val', title: modelSummaryText }, modelSummaryText)
                                        : null,
                                    h(SessionPickerIcons.ChevronDownIcon, { size: 13, className: `dsh-au-sp-collapse-chev${collapse.collapsed ? ' is-collapsed' : ''}` })
                                )
                            ),
                            !collapse.collapsed && !loading && groups.length > 0 && typeof onToggleCatalog === 'function'
                                ? h(
                                    'button',
                                    {
                                        key: 'all',
                                        type: 'button',
                                        className: `dsh-au-sp-link-btn${catalogOpen ? ' is-active' : ''}`,
                                        disabled,
                                        onClick: () => {
                                            if (catalogOpen) setCatalogQuery('');
                                            onToggleCatalog();
                                        },
                                    },
                                    catalogOpen ? '返回快捷' : `全部 (${models.length || groups.reduce((acc, g) => acc + (g.models?.length || 0), 0)})`
                                )
                                : null,
                        ]
                        : [
                            h(
                                'span',
                                { key: 'lbl', className: 'dsh-au-sp-label' },
                                '模型与思考强度',
                                h('kbd', { className: 'dsh-au-sp-kbd' }, '1-9')
                            ),
                            loading
                                ? (shortcuts.length === 0 && groups.length === 0
                                    ? null
                                    : h(SessionLoadingBox, { key: 'ld', inline: true, text: '刷新模型目录…' }))
                                : (groups.length > 0 && typeof onToggleCatalog === 'function'
                                    ? h(
                                        'button',
                                        {
                                            key: 'all',
                                            type: 'button',
                                            className: `dsh-au-sp-link-btn${catalogOpen ? ' is-active' : ''}`,
                                            disabled,
                                            onClick: () => {
                                                if (catalogOpen) setCatalogQuery('');
                                                onToggleCatalog();
                                            },
                                        },
                                        catalogOpen ? '返回快捷 1-9' : `全部模型 (${models.length || groups.reduce((acc, g) => acc + (g.models?.length || 0), 0)})`
                                    )
                                    : null),
                        ]
                ),
                !collapse.collapsed ? h(
                    'div',
                    { className: 'dsh-au-sp-model-card' },
                    loading && shortcuts.length === 0 && groups.length === 0
                        ? h(
                            'div',
                            { className: 'dsh-au-sp-inner-loading is-model', role: 'status' },
                            h('span', { className: 'au-spinner', 'aria-hidden': true }),
                            h('span', null, '正在加载模型目录…')
                        )
                        : catalogOpen
                        ? h(
                            React.Fragment,
                            null,
                            h(
                                'div',
                                { className: 'dsh-au-sp-ws-search-wrap' },
                                h(SessionPickerIcons.SearchIcon, { size: 13 }),
                                h('input', {
                                    type: 'search',
                                    className: 'dsh-au-sp-input',
                                    value: catalogQuery,
                                    disabled,
                                    placeholder: '搜索模型名称、ID 或厂商...',
                                    'aria-label': '搜索全部模型',
                                    onChange: (e) => setCatalogQuery(e.target.value),
                                })
                            ),
                            h(
                                'div',
                                { className: 'dsh-au-sp-catalog-list', role: 'listbox', 'aria-label': '全部模型列表' },
                                !normalizedCatalogQuery
                                    ? h(
                                        'button',
                                        {
                                            key: '__catalog_default__',
                                            type: 'button',
                                            role: 'option',
                                            'aria-selected': useDefaultModel,
                                            disabled,
                                            className: `dsh-au-sp-catalog-item${useDefaultModel ? ' is-selected' : ''}`,
                                            'data-vendor': 'custom',
                                            onClick: () => {
                                                if (!disabled) {
                                                    onSelectDefault?.();
                                                    collapse.collapseAfterSelect();
                                                }
                                            },
                                        },
                                        h(
                                            'span',
                                            { className: 'dsh-au-sp-catalog-item-main' },
                                            h('span', { className: 'dsh-au-sp-catalog-item-name' }, '沿用设备默认'),
                                            useDefaultModel ? h('span', { className: 'dsh-au-sp-tag is-current' }, '当前') : null
                                        ),
                                        h('span', { className: 'dsh-au-sp-catalog-item-sub', title: defaultSub }, defaultSub)
                                    )
                                    : null,
                                filteredGroups.map((grp) => h(
                                    'div',
                                    { key: grp.provider, className: 'dsh-au-sp-catalog-group' },
                                    h(
                                        'div',
                                        { className: 'dsh-au-sp-catalog-group-title' },
                                        h('span', null, grp.providerLabel || grp.provider),
                                        h('span', { className: 'dsh-au-sp-meta' }, String((grp.models || []).length))
                                    ),
                                    (grp.models || []).map((m) => {
                                        const isItemSelected = !useDefaultModel
                                            && selectedProvider === grp.provider
                                            && selectedModel === m.model;
                                        const vendor = inferModelVendor(grp.provider, m.model);
                                        return h(
                                            'button',
                                            {
                                                key: `${grp.provider}:${m.model}`,
                                                type: 'button',
                                                role: 'option',
                                                'aria-selected': isItemSelected,
                                                disabled,
                                                className: `dsh-au-sp-catalog-item${isItemSelected ? ' is-selected' : ''}`,
                                                'data-vendor': vendor,
                                                title: `${grp.providerLabel || grp.provider} / ${m.model}`,
                                                onClick: () => {
                                                    if (!disabled) {
                                                        const matched = models.find(
                                                            (x) => x.provider === grp.provider && x.model === m.model
                                                        ) || m;
                                                        onSelectCatalogModel?.(grp.provider, m.model, matched);
                                                        collapse.collapseAfterSelect();
                                                    }
                                                },
                                            },
                                            h(
                                                'span',
                                                { className: 'dsh-au-sp-catalog-item-main' },
                                                h('span', { className: 'dsh-au-sp-catalog-item-name' }, m.label || m.model),
                                                isItemSelected ? h('span', { className: 'dsh-au-sp-tag is-current' }, '当前') : null
                                            ),
                                            h('span', { className: 'dsh-au-sp-catalog-item-sub', title: m.model }, m.model)
                                        );
                                    })
                                )),
                                normalizedCatalogQuery && filteredGroups.length === 0
                                    ? h('div', { className: 'dsh-au-sp-ws-empty' }, '未找到匹配模型，可清空搜索词或返回快捷 1-9')
                                    : null
                            )
                        )
                        : h(
                            'div',
                    { className: 'dsh-au-sp-model-grid' },
                    h(
                        'button',
                        {
                            key: '__default_model__',
                            type: 'button',
                            disabled,
                            className: `dsh-au-sp-model-chip${useDefaultModel ? ' is-selected' : ''}`,
                            'data-vendor': 'custom',
                            title: defaultModel?.model
                                ? `目标设备默认：${defaultModel.providerLabel || defaultModel.provider} / ${defaultModel.model}`
                                : '沿用目标设备默认模型',
                            onClick: () => {
                                if (!disabled) {
                                    onSelectDefault?.();
                                    collapse.collapseAfterSelect();
                                }
                            },
                        },
                        h('kbd', { className: 'dsh-au-sp-kbd' }, '默'),
                        h(
                            'span',
                            { className: 'dsh-au-sp-model-main' },
                            h('span', { className: 'dsh-au-sp-model-name' }, '沿用设备默认'),
                            h('span', { className: 'dsh-au-sp-model-sub', title: defaultSub }, defaultSub)
                        )
                    ),
                    currentMatchModel
                        ? h(
                            'button',
                            {
                                key: '__current_model__',
                                type: 'button',
                                disabled,
                                className: `dsh-au-sp-model-chip${isCurrentSelected ? ' is-selected' : ''}`,
                                'data-vendor': inferModelVendor(currentMatchModel.provider, currentMatchModel.model),
                                title: `当前对话：${currentMatchModel.providerLabel || currentMatchModel.provider} / ${currentMatchModel.model}`,
                                onClick: () => {
                                    if (!disabled) {
                                        onSelectCurrent?.(currentMatchModel);
                                        collapse.collapseAfterSelect();
                                    }
                                },
                            },
                            h('kbd', { className: 'dsh-au-sp-kbd' }, '当'),
                            h(
                                'span',
                                { className: 'dsh-au-sp-model-main' },
                                h(
                                    'span',
                                    { className: 'dsh-au-sp-model-name', title: currentMatchModel.label || currentMatchModel.model },
                                    currentMatchModel.label || currentMatchModel.model
                                ),
                                h(
                                    'span',
                                    { className: 'dsh-au-sp-model-sub-row' },
                                    h(
                                        'span',
                                        { className: 'dsh-au-sp-model-sub' },
                                        `当前对话 · ${currentMatchModel.providerLabel || currentMatchModel.provider}`
                                    ),
                                    curEffort ? h('span', { className: 'dsh-au-sp-effort-pill' }, curEffort) : null
                                )
                            )
                        )
                        : null,
                    shortcuts.map((sc) => {
                        if (!sc || !sc.provider || !sc.model) return null;
                        const vendor = sc.vendor || inferModelVendor(sc.provider, sc.model);
                        const scEffort = sc.reasoningEffort || '';
                        const isScSelected = !useDefaultModel
                            && selectedProvider === sc.provider
                            && selectedModel === sc.model
                            && (!scEffort || effectiveEffort === scEffort);
                        const effortBadge = sc.effortLabel || sc.reasoningEffort || '';
                        const subProvider = sc.providerLabel || sc.provider;

                        return h(
                            'button',
                            {
                                key: `${sc.number || ''}:${sc.provider}:${sc.model}:${scEffort}`,
                                type: 'button',
                                disabled,
                                className: `dsh-au-sp-model-chip${isScSelected ? ' is-selected' : ''}`,
                                'data-vendor': vendor,
                                title: `${subProvider} / ${sc.model}${effortBadge ? ` · ${effortBadge}` : ''}`,
                                onClick: () => {
                                    if (!disabled) {
                                        onSelectShortcut?.(sc);
                                        collapse.collapseAfterSelect();
                                    }
                                },
                            },
                            sc.number ? h('kbd', { className: 'dsh-au-sp-kbd' }, String(sc.number)) : null,
                            h(
                                'span',
                                { className: 'dsh-au-sp-model-main' },
                                h('span', { className: 'dsh-au-sp-model-name', title: sc.label || sc.model }, sc.label || sc.model),
                                h(
                                    'span',
                                    { className: 'dsh-au-sp-model-sub-row' },
                                    h('span', { className: 'dsh-au-sp-model-sub' }, subProvider),
                                    effortBadge ? h('span', { className: 'dsh-au-sp-effort-pill' }, effortBadge) : null
                                )
                            )
                        );
                    })
                        ),
                    error ? h('div', { className: 'dsh-au-sp-meta', role: 'status' }, error) : null,
                    effortState.hasEfforts
                        ? h(
                            'div',
                            { className: 'dsh-au-sp-catalog-drawer' },
                            h(
                                'div',
                                { className: 'dsh-au-sp-catalog-row' },
                                h('span', { className: 'dsh-au-sp-meta' }, '思考强度'),
                                h(
                                    'div',
                                    { className: 'dsh-au-sp-effort-bar', role: 'radiogroup', 'aria-label': '思考强度' },
                                    effortState.efforts.map((ef) => {
                                        const active = effortState.selectedEffort === ef.id;
                                        return h(
                                            'button',
                                            {
                                                key: ef.id,
                                                type: 'button',
                                                role: 'radio',
                                                'aria-checked': active,
                                                disabled,
                                                className: `dsh-au-sp-effort-btn${active ? ' is-active' : ''}`,
                                                onClick: () => {
                                                    if (!disabled) onSelectEffort?.(ef.id);
                                                },
                                            },
                                            ef.name || ef.id
                                        );
                                    })
                                )
                            )
                        )
                        : null
                ) : null,
                !collapse.collapsed && typeof onRememberChange === 'function'
                    ? h(
                        'div',
                        { className: 'dsh-au-sp-remember-row' },
                        h(
                            'label',
                            { className: 'dsh-au-sp-check' },
                            h('input', {
                                type: 'checkbox',
                                checked: Boolean(rememberChecked),
                                disabled: disabled || useDefaultModel,
                                onChange: (e) => onRememberChange(Boolean(e.target.checked)),
                            }),
                            h('span', null, rememberLabel)
                        )
                    )
                    : null
            );
        }

        function SessionRouteSummary({
            deviceName = '',
            workspaceName = '默认工作区',
            workspacePath = '',
            modelText = '默认模型',
            showDevice = false,
        }) {
            const wsLabel = workspaceName || '默认工作区';
            const modelLabel = modelText || '默认模型';
            return h(
                'div',
                { className: 'dsh-au-sp-route-summary' },
                h('span', null, '发往'),
                showDevice
                    ? h('span', { className: 'dsh-au-sp-route-pill', title: deviceName || '未选设备' }, deviceName || '未选设备')
                    : null,
                h('span', { className: 'dsh-au-sp-route-pill', title: workspacePath || wsLabel }, wsLabel),
                h('span', { className: 'dsh-au-sp-route-pill', title: modelLabel }, modelLabel)
            );
        }

        return {
            SessionPickerIcons,
            inferModelVendor,
            normalizeCatalogSimple,
            resolveModelEfforts,
            SessionLoadingBox,
            SessionDevicePicker,
            SessionWorkspacePicker,
            SessionModelPicker,
            SessionRouteSummary,
        };
    })();
