    /**
     * 规范化用户输入的监控目录列表：支持单行或多行粘贴，剥离首尾成对引号并去重。
     */
    function normalizeGitWatchInputDirs(rawText) {
        const lines = String(rawText || '').split(/\r?\n/);
        const seen = new Set();
        const result = [];
        for (const rawLine of lines) {
            let line = String(rawLine || '').trim();
            if (
                (line.startsWith('"') && line.endsWith('"') && line.length >= 2)
                || (line.startsWith("'") && line.endsWith("'") && line.length >= 2)
            ) {
                line = line.slice(1, -1).trim();
            }
            if (!line || seen.has(line)) continue;
            seen.add(line);
            result.push(line);
        }
        return result;
    }

    /**
     * 判断单个仓库是否存在本地未推送内容（含领先提交与已配置远端但未关联上游分支）。
     */
    function isGitRepoUnpushed(repo) {
        if (!repo || !repo.ok) return false;
        if (repo.unpushed === true) return true;
        if (Number(repo.ahead) > 0) return true;
        return Boolean(repo.noUpstream && repo.hasRemote && !repo.unborn && !repo.detached);
    }

    /**
     * 规范化后端下发的 Git 弹窗注册动作列表。
     */
    function normalizeGitWatchActions(rawActions) {
        const list = Array.isArray(rawActions) ? rawActions : [];
        const seen = new Set();
        const result = [];
        for (const item of list) {
            if (!item || typeof item !== 'object') continue;
            const id = String(item.id || '').trim();
            const label = String(item.label || '').trim();
            if (!id || !label || seen.has(id)) continue;
            seen.add(id);
            const type = item.type === 'terminal' ? 'terminal' : 'session';
            result.push({
                id,
                label,
                type,
                icon: String(item.icon || (type === 'terminal' ? 'terminal' : 'send')),
                variant: item.variant === 'default' ? 'default' : 'accent',
                description: String(item.description || ''),
                command: type === 'session' ? String(item.command || label).trim() : '',
                available: item.available !== false,
                unavailableReason: String(item.unavailableReason || ''),
            });
        }
        return result;
    }

    /**
     * 按「仅看有改动 / 未推送 / 全部仓库」与关键字过滤监控目录分组，保留原始仓库总数。
     */
    function filterGitWatchGroups(groups, { mode = '', onlyDirty = false, query = '' } = {}) {
        const list = Array.isArray(groups) ? groups : [];
        const effectiveMode = mode === 'dirty' || mode === 'unpushed' || mode === 'all'
            ? mode
            : (onlyDirty ? 'dirty' : 'all');
        const q = String(query || '').trim().toLowerCase();
        const filtering = Boolean(effectiveMode !== 'all' || q);
        const result = [];
        for (const group of list) {
            const rawRepos = Array.isArray(group?.repos) ? group.repos : [];
            const filteredRepos = rawRepos.filter((repo) => {
                if (effectiveMode === 'dirty' && repo?.clean && repo?.ok) return false;
                if (effectiveMode === 'unpushed' && !isGitRepoUnpushed(repo)) return false;
                if (!q) return true;
                return [repo?.name, repo?.relPath, repo?.path, repo?.branch, repo?.upstream, group?.dir]
                    .some((val) => String(val || '').toLowerCase().includes(q));
            });
            // 筛选状态下隐藏已存在但无匹配仓库的分组，保持列表清爽
            if (filtering && filteredRepos.length === 0 && group?.exists !== false && !group?.error) {
                continue;
            }
            result.push({
                ...group,
                totalRepos: rawRepos.length,
                repos: filteredRepos,
            });
        }
        return result;
    }

    /**
     * 生成单个仓库的改动摘要文案。
     */
    function formatGitWatchChangeSummary(repo) {
        if (!repo || !repo.ok) return repo?.error || '检测失败';
        if (repo.clean) return '工作区干净';
        const parts = [];
        if (repo.staged > 0) parts.push(`暂存 ${repo.staged}`);
        if (repo.modified > 0) parts.push(`修改 ${repo.modified}`);
        if (repo.untracked > 0) parts.push(`未跟踪 ${repo.untracked}`);
        if (parts.length > 0) return parts.join(' · ');
        if (repo.totalChanges > 0) return `有 ${repo.totalChanges} 处改动`;
        return '工作区有改动';
    }

    /**
     * 将 ISO 时间戳格式化为本机 HH:MM:SS。
     */
    function formatGitWatchScanTime(iso) {
        if (!iso) return '';
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }

    const GIT_WATCH_DEFAULT_WS_KEY = 'dsh-au.git-watch.default-workspace';
    const GIT_WATCH_DEFAULT_MODEL_KEY = 'dsh-au.git-watch.default-model';

    /** 按目标设备隔离偏好存储键，防止本机与远程机器的工作区路径混用。 */
    function resolveGitWatchPrefKey(baseKey, deviceId = '') {
        const cleanId = typeof deviceId === 'string' ? deviceId.trim() : '';
        return cleanId && cleanId !== 'local' ? `${baseKey}:${cleanId}` : baseKey;
    }

    function readGitWatchStorageJson(key) {
        try {
            if (typeof localStorage === 'undefined') return null;
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function writeGitWatchStorageJson(key, value) {
        try {
            if (typeof localStorage === 'undefined') return;
            if (value === null || value === undefined) localStorage.removeItem(key);
            else localStorage.setItem(key, JSON.stringify(value));
        } catch {}
    }

    /**
     * 读取指定设备记住的「默认工作区」与「默认模型」偏好。
     */
    function readGitWatchLaunchPrefs(deviceId = '') {
        const ws = readGitWatchStorageJson(resolveGitWatchPrefKey(GIT_WATCH_DEFAULT_WS_KEY, deviceId));
        const model = readGitWatchStorageJson(resolveGitWatchPrefKey(GIT_WATCH_DEFAULT_MODEL_KEY, deviceId));
        return {
            defaultWorkspace: ws && typeof ws.workspaceId === 'string'
                ? { workspaceId: ws.workspaceId, title: String(ws.title || ''), path: String(ws.path || '') }
                : null,
            defaultModel: model && model.provider && model.model
                ? {
                    provider: String(model.provider),
                    model: String(model.model),
                    ...(model.reasoningEffort ? { reasoningEffort: String(model.reasoningEffort) } : {}),
                }
                : null,
        };
    }

    /**
     * 构造复用 createAndSendNewSession 的新开对话请求体。
     */
    function buildGitWatchLaunchPayload({ command, deviceId = '', workspaceId = '', modelSelection = null }) {
        const cleanCommand = String(command || '').trim();
        const payload = {
            text: cleanCommand,
            autoOpen: true,
        };
        if (deviceId) payload.deviceId = String(deviceId);
        if (workspaceId && workspaceId !== '__default__') payload.workspaceId = String(workspaceId);
        if (modelSelection && modelSelection.provider && modelSelection.model) {
            payload.selection = {
                provider: String(modelSelection.provider),
                model: String(modelSelection.model),
                ...(modelSelection.reasoningEffort ? { reasoningEffort: String(modelSelection.reasoningEffort) } : {}),
            };
        }
        return payload;
    }

    function getGitWatchPickerUi() {
        return typeof sessionPickerUi !== 'undefined' && sessionPickerUi ? sessionPickerUi : {};
    }

    function renderGitWatchIcon(iconName, fallback = null) {
        const icons = getGitWatchPickerUi().SessionPickerIcons;
        const IconComp = icons && typeof icons[iconName] === 'function' ? icons[iconName] : null;
        return IconComp ? h(IconComp, null) : fallback;
    }

    function safeNormalizeGitWatchCatalog(rawRes) {
        const picker = getGitWatchPickerUi();
        if (typeof picker.normalizeCatalogSimple === 'function') {
            return picker.normalizeCatalogSimple(rawRes);
        }
        return {
            groups: [],
            models: [],
            defaultModel: rawRes?.defaultModel || null,
            shortcuts: Array.isArray(rawRes?.shortcuts) ? rawRes.shortcuts : [],
        };
    }

    function safeResolveGitWatchEfforts(catalog, provider, model, preferredEffort = '') {
        const picker = getGitWatchPickerUi();
        if (typeof picker.resolveModelEfforts === 'function') {
            return picker.resolveModelEfforts(catalog, provider, model, preferredEffort);
        }
        return {
            hasEfforts: false,
            efforts: [],
            defaultEffort: '',
            selectedEffort: typeof preferredEffort === 'string' ? preferredEffort : '',
        };
    }

    function splitGitWatchWorkspaces(rawList) {
        const list = Array.isArray(rawList) ? rawList : [];
        let defaultWs = null;
        const normal = [];
        const seen = new Set();
        for (const item of list) {
            if (!item || typeof item !== 'object') continue;
            const workspaceId = String(item.workspaceId || item.id || '').trim();
            const path = String(item.path || item.cwd || '').trim();
            const rawTitle = String(item.title || item.name || '').trim();
            const isDefault = item.isDefault === true
                || workspaceId === 'default-workspace'
                || workspaceId === 'default'
                || rawTitle === 'default-workspace'
                || rawTitle === 'default';
            const leaf = path ? path.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || '' : '';
            const title = isDefault
                ? '默认工作区'
                : (rawTitle || leaf || workspaceId || '未命名工作区');
            const dedupeKey = `${workspaceId}::${path.toLowerCase()}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            const normalized = { workspaceId, title, path, isDefault };
            if (isDefault && !defaultWs) defaultWs = normalized;
            else normal.push(normalized);
        }
        return {
            defaultWorkspace: defaultWs || { workspaceId: '', title: '默认工作区', path: '', isDefault: true },
            workspaces: normal,
        };
    }

    /**
     * Git 工作区只读状态监控弹窗：支持本机与当前聚焦的远程设备，打开时扫描一次，默认仅看有改动，支持未推送筛选、目录增删与外部注册动作按钮。
     */
    function GitWatchModal({ onClose, onOpenSession, actions: actionsProp, initialData = null, targetDevice = null }) {
        // 前 7 个 useState 声明顺序为集成测试硬约束，第 7 个（索引 6）必须为 onlyDirty 默认 true
        const [data, setData] = useState(initialData);
        const [loading, setLoading] = useState(!initialData);
        const [saving, setSaving] = useState(false);
        const [errorText, setErrorText] = useState('');
        const [noticeText, setNoticeText] = useState('');
        const [dirInput, setDirInput] = useState('');
        const [onlyDirty, setOnlyDirty] = useState(true);
        const [query, setQuery] = useState('');
        const [collapsedDirs, setCollapsedDirs] = useState({});
        const [launchAction, setLaunchAction] = useState('');
        const [launchLoading, setLaunchLoading] = useState(false);
        const [launchBusy, setLaunchBusy] = useState(false);
        const [launchError, setLaunchError] = useState('');
        const [launchDeviceId, setLaunchDeviceId] = useState('');
        const [workspaces, setWorkspaces] = useState([]);
        const [selectedWsId, setSelectedWsId] = useState('__default__');
        const [rememberWs, setRememberWs] = useState(false);
        const [shortcuts, setShortcuts] = useState([]);
        const [defaultModelInfo, setDefaultModelInfo] = useState(null);
        const [selectedModelKey, setSelectedModelKey] = useState('__default__');
        const [rememberModel, setRememberModel] = useState(false);
        // 新增共享选择器与抽屉状态仅追加在已有状态之后
        const [showAddDrawer, setShowAddDrawer] = useState(false);
        const [wsQuery, setWsQuery] = useState('');
        const [defaultWorkspaceItem, setDefaultWorkspaceItem] = useState(null);
        const [modelCatalog, setModelCatalog] = useState({ groups: [], models: [], defaultModel: null, shortcuts: [] });
        const [selectedProvider, setSelectedProvider] = useState('');
        const [selectedModel, setSelectedModel] = useState('');
        const [selectedEffort, setSelectedEffort] = useState('');
        const [useDefaultModel, setUseDefaultModel] = useState(true);
        const [catalogOpen, setCatalogOpen] = useState(false);
        const [filterTab, setFilterTab] = useState('dirty');
        const [terminalBusyId, setTerminalBusyId] = useState('');
        const mountedRef = useRef(true);
        const launchLoadedRef = useRef(false);
        const remoteDeviceId = typeof targetDevice?.deviceId === 'string'
            && targetDevice.deviceId.trim()
            && targetDevice.deviceId.trim() !== 'local'
            ? targetDevice.deviceId.trim()
            : '';
        const isRemoteTarget = Boolean(remoteDeviceId);
        const remoteRouteId = isRemoteTarget && typeof targetDevice?.routeId === 'string'
            ? targetDevice.routeId.trim()
            : '';
        const remoteDeviceLabel = isRemoteTarget
            ? (String(targetDevice?.deviceName || '').trim() || remoteDeviceId)
            : '';

        useEffect(() => {
            mountedRef.current = true;
            return () => { mountedRef.current = false; };
        }, []);

        const refreshStatus = useCallback(async () => {
            setLoading(true);
            setErrorText('');
            try {
                const payload = isRemoteTarget
                    ? { deviceId: remoteDeviceId, ...(remoteRouteId ? { routeId: remoteRouteId } : {}) }
                    : {};
                const res = await callApi('getGitWatchStatus', payload);
                if (!mountedRef.current) return;
                setData(res || null);
            } catch (err) {
                if (!mountedRef.current) return;
                setErrorText(err?.message || '扫描 Git 工作区失败');
            } finally {
                if (mountedRef.current) setLoading(false);
            }
        }, [isRemoteTarget, remoteDeviceId, remoteRouteId]);

        useEffect(() => {
            if (!initialData) {
                void refreshStatus();
            }
        }, [refreshStatus, initialData]);

        const applyModelSelection = useCallback((provider, model, preferredEffort = '') => {
            if (!provider || !model) {
                setUseDefaultModel(true);
                setSelectedProvider('');
                setSelectedModel('');
                setSelectedEffort('');
                setSelectedModelKey('__default__');
                return;
            }
            const effortRes = safeResolveGitWatchEfforts(modelCatalog, provider, model, preferredEffort);
            setUseDefaultModel(false);
            setSelectedProvider(provider);
            setSelectedModel(model);
            setSelectedEffort(effortRes.selectedEffort);
            setSelectedModelKey(JSON.stringify([provider, model, effortRes.selectedEffort || '']));
        }, [modelCatalog]);

        useEffect(() => {
            const onKeyDown = (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (launchAction && !launchBusy) {
                        setLaunchAction('');
                        setLaunchError('');
                        return;
                    }
                    onClose?.();
                    return;
                }
                if (launchAction && !launchLoading && !launchBusy && !e.ctrlKey && !e.altKey && !e.metaKey) {
                    const targetTag = String(e.target?.tagName || '').toLowerCase();
                    if (targetTag === 'input' || targetTag === 'select' || targetTag === 'textarea') return;
                    const digit = /^Digit([1-9])$/.exec(String(e.code || ''))?.[1] || (/^[1-9]$/.test(String(e.key || '')) ? e.key : '');
                    if (digit) {
                        const list = Array.isArray(modelCatalog?.shortcuts) && modelCatalog.shortcuts.length > 0
                            ? modelCatalog.shortcuts
                            : shortcuts;
                        const matched = list.find((item) => String(item.number) === digit);
                        if (matched) {
                            e.preventDefault();
                            e.stopPropagation();
                            applyModelSelection(matched.provider, matched.model, matched.reasoningEffort || '');
                        }
                    }
                }
            };
            window.addEventListener('keydown', onKeyDown);
            return () => window.removeEventListener('keydown', onKeyDown);
        }, [onClose, launchAction, launchLoading, launchBusy, modelCatalog, shortcuts, applyModelSelection]);

        const openLaunchPanel = useCallback(async (actionName) => {
            if (launchAction === actionName) {
                if (!launchBusy) {
                    setLaunchAction('');
                    setLaunchError('');
                }
                return;
            }
            if (launchAction && launchLoadedRef.current && !launchLoading && !launchError) {
                setLaunchAction(actionName);
                setLaunchError('');
                return;
            }
            setLaunchAction(actionName);
            setLaunchError('');
            setLaunchLoading(true);
            setWsQuery('');
            const prefs = readGitWatchLaunchPrefs(remoteDeviceId);
            setRememberWs(Boolean(prefs.defaultWorkspace));
            setRememberModel(Boolean(prefs.defaultModel));
            try {
                const targetsRes = await callApi('listHandoffTargets', {});
                if (!mountedRef.current) return;
                const targets = Array.isArray(targetsRes?.targets)
                    ? targetsRes.targets
                    : (Array.isArray(targetsRes?.devices) ? targetsRes.devices : []);
                let chosenTarget = null;
                if (isRemoteTarget) {
                    chosenTarget = targets.find((t) => t?.deviceId === remoteDeviceId) || null;
                    if (!chosenTarget || chosenTarget.online === false) {
                        launchLoadedRef.current = false;
                        setLaunchError(`远程设备「${remoteDeviceLabel}」当前离线或不可访问，无法新开对话`);
                        return;
                    }
                } else {
                    chosenTarget = targets.find((t) => t?.isLocal) || targets.find((t) => t?.online) || targets[0] || null;
                }
                const devId = isRemoteTarget ? remoteDeviceId : String(chosenTarget?.deviceId || 'local');
                setLaunchDeviceId(devId);
                const splitWs = splitGitWatchWorkspaces(chosenTarget?.workspaces);
                setDefaultWorkspaceItem(splitWs.defaultWorkspace);
                setWorkspaces(splitWs.workspaces);

                const resolveFallbackWsId = () => {
                    const recId = String(chosenTarget?.recommendedWorkspaceId || '').trim();
                    if (recId) {
                        if (splitWs.defaultWorkspace.workspaceId && recId === splitWs.defaultWorkspace.workspaceId) {
                            return '__default__';
                        }
                        const recMatched = splitWs.workspaces.find((w) => w.workspaceId === recId);
                        if (recMatched) return recMatched.workspaceId;
                    }
                    return splitWs.workspaces[0]?.workspaceId || '__default__';
                };

                if (prefs.defaultWorkspace) {
                    if (prefs.defaultWorkspace.workspaceId === '__default__') {
                        setSelectedWsId('__default__');
                    } else {
                        const normPrefPath = String(prefs.defaultWorkspace.path || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
                        const matchedWs = splitWs.workspaces.find((w) => w.workspaceId === prefs.defaultWorkspace.workspaceId)
                            || (normPrefPath
                                ? splitWs.workspaces.find((w) => w.path && w.path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === normPrefPath)
                                : null);
                        setSelectedWsId(matchedWs ? matchedWs.workspaceId : resolveFallbackWsId());
                    }
                } else {
                    setSelectedWsId(resolveFallbackWsId());
                }

                const catalogRes = await callApi('getHandoffModelCatalog', { deviceId: devId });
                if (!mountedRef.current) return;
                const normalized = safeNormalizeGitWatchCatalog(catalogRes);
                setModelCatalog(normalized);
                setShortcuts(normalized.shortcuts || []);
                setDefaultModelInfo(normalized.defaultModel || null);

                if (prefs.defaultModel) {
                    const prefProvider = prefs.defaultModel.provider;
                    const prefModel = prefs.defaultModel.model;
                    const prefEffort = prefs.defaultModel.reasoningEffort || '';
                    const matchedInCatalog = (normalized.models || []).find(
                        (m) => m.provider === prefProvider && m.model === prefModel
                    ) || (normalized.shortcuts || []).find(
                        (sc) => sc.provider === prefProvider && sc.model === prefModel
                    ) || null;
                    if (matchedInCatalog) {
                        const effortRes = safeResolveGitWatchEfforts(normalized, matchedInCatalog.provider, matchedInCatalog.model, prefEffort);
                        const inShortcuts = (normalized.shortcuts || []).some(
                            (sc) => sc.provider === matchedInCatalog.provider && sc.model === matchedInCatalog.model
                        );
                        setUseDefaultModel(false);
                        setSelectedProvider(matchedInCatalog.provider);
                        setSelectedModel(matchedInCatalog.model);
                        setSelectedEffort(effortRes.selectedEffort);
                        setSelectedModelKey(JSON.stringify([matchedInCatalog.provider, matchedInCatalog.model, effortRes.selectedEffort || '']));
                        setCatalogOpen(!inShortcuts);
                    } else {
                        setUseDefaultModel(true);
                        setSelectedProvider('');
                        setSelectedModel('');
                        setSelectedEffort('');
                        setSelectedModelKey('__default__');
                        setCatalogOpen(false);
                    }
                } else {
                    setUseDefaultModel(true);
                    setSelectedProvider('');
                    setSelectedModel('');
                    setSelectedEffort('');
                    setSelectedModelKey('__default__');
                    setCatalogOpen(false);
                }
                launchLoadedRef.current = true;
            } catch (err) {
                if (!mountedRef.current) return;
                launchLoadedRef.current = false;
                setLaunchError(err?.message || '读取工作区或模型列表失败');
            } finally {
                if (mountedRef.current) setLaunchLoading(false);
            }
        }, [launchAction, launchBusy, launchLoading, launchError, isRemoteTarget, remoteDeviceId, remoteDeviceLabel]);

        const effectiveData = data || initialData;
        const registeredActions = useMemo(() => {
            const list = normalizeGitWatchActions(Array.isArray(actionsProp) ? actionsProp : effectiveData?.actions);
            if (!isRemoteTarget) return list;
            return list.map((item) => (
                item.type === 'terminal'
                    ? { ...item, available: false, unavailableReason: '独立终端动作仅本机可用' }
                    : item
            ));
        }, [actionsProp, effectiveData?.actions, isRemoteTarget]);
        const activeLaunchAction = useMemo(
            () => registeredActions.find((item) => item.type === 'session' && (item.id === launchAction || item.label === launchAction)) || null,
            [registeredActions, launchAction]
        );

        const handleRunTerminalAction = useCallback(async (actionItem) => {
            if (!actionItem || actionItem.type !== 'terminal' || terminalBusyId) return;
            if (isRemoteTarget) {
                setNoticeText('独立终端动作仅本机可用');
                return;
            }
            setTerminalBusyId(actionItem.id);
            setErrorText('');
            setNoticeText('');
            try {
                const res = await callApi('runGitWatchAction', { actionId: actionItem.id });
                if (!mountedRef.current) return;
                if (!res?.ok) {
                    setErrorText(res?.error || `执行「${actionItem.label}」失败`);
                    return;
                }
                setNoticeText(`已在独立终端启动「${actionItem.label}」`);
            } catch (err) {
                if (!mountedRef.current) return;
                setErrorText(err?.message || `执行「${actionItem.label}」失败`);
            } finally {
                if (mountedRef.current) setTerminalBusyId('');
            }
        }, [terminalBusyId, isRemoteTarget]);

        const handleConfirmLaunch = useCallback(async () => {
            if (!launchAction || launchBusy) return;
            setLaunchBusy(true);
            setLaunchError('');
            try {
                const chosenWs = workspaces.find((w) => w.workspaceId === selectedWsId) || null;
                let modelSelection = null;
                if (!useDefaultModel && selectedProvider && selectedModel) {
                    modelSelection = {
                        provider: selectedProvider,
                        model: selectedModel,
                        ...(selectedEffort ? { reasoningEffort: selectedEffort } : {}),
                    };
                } else if (selectedModelKey && selectedModelKey !== '__default__') {
                    try {
                        const [provider, model, reasoningEffort] = JSON.parse(selectedModelKey);
                        if (provider && model) {
                            modelSelection = { provider, model, ...(reasoningEffort ? { reasoningEffort } : {}) };
                        }
                    } catch {}
                }

                const defWs = defaultWorkspaceItem || { workspaceId: '', title: '默认工作区', path: '' };
                writeGitWatchStorageJson(
                    resolveGitWatchPrefKey(GIT_WATCH_DEFAULT_WS_KEY, remoteDeviceId),
                    rememberWs
                        ? {
                            workspaceId: selectedWsId || '__default__',
                            title: selectedWsId === '__default__' ? (defWs.title || '默认工作区') : (chosenWs?.title || '默认工作区'),
                            path: selectedWsId === '__default__' ? (defWs.path || '') : (chosenWs?.path || ''),
                        }
                        : null
                );
                writeGitWatchStorageJson(
                    resolveGitWatchPrefKey(GIT_WATCH_DEFAULT_MODEL_KEY, remoteDeviceId),
                    rememberModel && modelSelection ? modelSelection : null
                );

                const payload = buildGitWatchLaunchPayload({
                    command: activeLaunchAction?.command || launchAction,
                    deviceId: launchDeviceId,
                    workspaceId: selectedWsId,
                    modelSelection,
                });
                const res = await callApi('createAndSendNewSession', payload);
                if (!mountedRef.current) return;
                if (!res?.ok || !res.sessionId) {
                    setLaunchError(res?.error || '新开对话失败');
                    return;
                }
                const ackNavId = res.navId || res.pendingNavigation?.navId;
                if (ackNavId) {
                    void callApi('ackPendingNavigation', { navId: ackNavId }).catch(() => {});
                }
                onOpenSession?.(res.sessionId, {
                    deviceId: res.deviceId || launchDeviceId,
                    isLocal: isRemoteTarget ? false : (res.isLocal !== false),
                    workspaceId: res.workspaceId || (selectedWsId && selectedWsId !== '__default__' ? selectedWsId : ''),
                });
                onClose?.();
            } catch (err) {
                if (!mountedRef.current) return;
                setLaunchError(err?.message || '新开对话异常');
            } finally {
                if (mountedRef.current) setLaunchBusy(false);
            }
        }, [
            launchAction,
            activeLaunchAction,
            launchBusy,
            workspaces,
            selectedWsId,
            useDefaultModel,
            selectedProvider,
            selectedModel,
            selectedEffort,
            selectedModelKey,
            defaultWorkspaceItem,
            rememberWs,
            rememberModel,
            launchDeviceId,
            isRemoteTarget,
            remoteDeviceId,
            onOpenSession,
            onClose,
        ]);

        const persistDirs = useCallback(async (nextDirs, { clearInput = false } = {}) => {
            setSaving(true);
            setErrorText('');
            setNoticeText('');
            try {
                const payload = isRemoteTarget
                    ? { dirs: nextDirs, deviceId: remoteDeviceId, ...(remoteRouteId ? { routeId: remoteRouteId } : {}) }
                    : { dirs: nextDirs };
                const res = await callApi('saveGitWatchDirs', payload);
                if (!mountedRef.current) return;
                setData(res || null);
                if (clearInput) {
                    setDirInput('');
                    setShowAddDrawer(false);
                }
            } catch (err) {
                if (!mountedRef.current) return;
                setErrorText(err?.message || '保存监控目录失败');
            } finally {
                if (mountedRef.current) setSaving(false);
            }
        }, [isRemoteTarget, remoteDeviceId, remoteRouteId]);

        const dirs = Array.isArray(effectiveData?.dirs) ? effectiveData.dirs : [];
        const gitStats = useMemo(() => {
            const groups = Array.isArray(effectiveData?.groups) ? effectiveData.groups : [];
            let total = 0;
            let clean = 0;
            let dirty = 0;
            let unpushed = 0;
            let aheadCommits = 0;
            let err = 0;
            for (const group of groups) {
                const repos = Array.isArray(group?.repos) ? group.repos : [];
                for (const repo of repos) {
                    total += 1;
                    if (!repo.ok) {
                        err += 1;
                    } else {
                        if (repo.clean) clean += 1;
                        else dirty += 1;
                        if (isGitRepoUnpushed(repo)) unpushed += 1;
                        if (Number(repo.ahead) > 0) aheadCommits += Number(repo.ahead);
                    }
                }
            }
            return { total, clean, dirty, unpushed, aheadCommits, err };
        }, [effectiveData?.groups]);

        const activeFilterMode = filterTab === 'unpushed' || filterTab === 'all'
            ? filterTab
            : (onlyDirty ? 'dirty' : 'all');

        const filteredGroups = useMemo(
            () => filterGitWatchGroups(effectiveData?.groups, { mode: activeFilterMode, query }),
            [effectiveData?.groups, activeFilterMode, query]
        );

        const selectFilterTab = useCallback((nextTab) => {
            setFilterTab(nextTab);
            setOnlyDirty(nextTab === 'dirty');
        }, []);

        const handleAddDirs = (e) => {
            e.preventDefault();
            const incoming = normalizeGitWatchInputDirs(dirInput);
            if (incoming.length === 0) {
                setNoticeText(isRemoteTarget ? '请先输入至少一个远程目录路径' : '请先输入至少一个本机目录路径');
                return;
            }
            const existingSet = new Set(dirs);
            const added = incoming.filter((d) => !existingSet.has(d));
            if (added.length === 0) {
                setNoticeText('输入的目录已在监控列表中');
                return;
            }
            void persistDirs([...dirs, ...added], { clearInput: true });
        };

        const handleRemoveDir = (targetDir) => {
            void persistDirs(dirs.filter((d) => d !== targetDir));
        };

        const toggleGroupCollapsed = (dir) => {
            setCollapsedDirs((prev) => ({ ...prev, [dir]: !prev[dir] }));
        };

        const shortcutLabel = useMemo(() => {
            if (typeof effectiveShortcutBinding !== 'function' || typeof describeShortcutBinding !== 'function') return '';
            const text = describeShortcutBinding(effectiveShortcutBinding('gitStatus.open'));
            return text && text !== '未设置' ? text : '';
        }, []);

        const scanTime = formatGitWatchScanTime(effectiveData?.scannedAt);

        const activeWorkspaceInfo = useMemo(() => {
            const defWs = defaultWorkspaceItem || { workspaceId: '', title: '默认工作区', path: '' };
            if (!selectedWsId || selectedWsId === '__default__') {
                return { title: defWs.title || '默认工作区', path: defWs.path || '' };
            }
            const matched = workspaces.find((w) => w.workspaceId === selectedWsId);
            if (matched) {
                return { title: matched.title || matched.workspaceId, path: matched.path || '' };
            }
            return { title: defWs.title || '默认工作区', path: defWs.path || '' };
        }, [defaultWorkspaceItem, selectedWsId, workspaces]);

        const activeModelText = useMemo(() => {
            if (useDefaultModel || !selectedProvider || !selectedModel) {
                const defLabel = defaultModelInfo?.label || defaultModelInfo?.model || '';
                return defLabel ? `默认 (${defLabel})` : '默认模型';
            }
            const matchedModel = (modelCatalog?.models || []).find(
                (m) => m.provider === selectedProvider && m.model === selectedModel
            );
            const matchedShortcut = (modelCatalog?.shortcuts || shortcuts || []).find(
                (sc) => sc.provider === selectedProvider && sc.model === selectedModel
            );
            const label = matchedModel?.label || matchedShortcut?.label || selectedModel;
            return selectedEffort ? `${label} (${selectedEffort})` : label;
        }, [useDefaultModel, selectedProvider, selectedModel, selectedEffort, defaultModelInfo, modelCatalog, shortcuts]);

        const handleSelectWorkspace = (wsKeyOrObj) => {
            const nextKey = typeof wsKeyOrObj === 'string'
                ? wsKeyOrObj
                : (wsKeyOrObj?.key || wsKeyOrObj?.workspaceId || '__default__');
            setSelectedWsId(nextKey || '__default__');
        };

        const handleSelectDefaultModel = () => {
            applyModelSelection('', '', '');
        };

        const handleSelectShortcutModel = (scOrNum) => {
            const list = Array.isArray(modelCatalog?.shortcuts) && modelCatalog.shortcuts.length > 0
                ? modelCatalog.shortcuts
                : shortcuts;
            const sc = scOrNum && typeof scOrNum === 'object'
                ? scOrNum
                : list.find((item) => String(item.number) === String(scOrNum));
            if (!sc || !sc.provider || !sc.model) return;
            applyModelSelection(sc.provider, sc.model, sc.reasoningEffort || '');
        };

        const handleSelectCatalogModel = (providerOrObj, maybeModel) => {
            let nextProvider = '';
            let nextModel = '';
            if (typeof providerOrObj === 'string' && typeof maybeModel === 'string') {
                nextProvider = providerOrObj;
                nextModel = maybeModel;
            } else if (providerOrObj && typeof providerOrObj === 'object') {
                nextProvider = String(providerOrObj.provider || '');
                nextModel = String(providerOrObj.model || '');
            } else if (typeof providerOrObj === 'string' && providerOrObj.includes('::')) {
                const parts = providerOrObj.split('::');
                nextProvider = parts[0] || '';
                nextModel = parts[1] || '';
            }
            if (!nextProvider || !nextModel) {
                applyModelSelection('', '', '');
                return;
            }
            applyModelSelection(nextProvider, nextModel, selectedEffort);
        };

        const handleSelectEffort = (effortOrObj) => {
            const nextEffort = typeof effortOrObj === 'string'
                ? effortOrObj
                : String(effortOrObj?.id || '');
            setSelectedEffort(nextEffort);
            if (!useDefaultModel && selectedProvider && selectedModel) {
                setSelectedModelKey(JSON.stringify([selectedProvider, selectedModel, nextEffort || '']));
            }
        };

        const pickerUi = getGitWatchPickerUi();
        const WorkspacePicker = typeof pickerUi.SessionWorkspacePicker === 'function' ? pickerUi.SessionWorkspacePicker : null;
        const ModelPicker = typeof pickerUi.SessionModelPicker === 'function' ? pickerUi.SessionModelPicker : null;
        const RouteSummary = typeof pickerUi.SessionRouteSummary === 'function' ? pickerUi.SessionRouteSummary : null;

        return h(
            'div',
            {
                className: 'dsh-au-modal-mask',
                onClick: (e) => { if (e.target === e.currentTarget) onClose?.(); },
            },
            h(
                'div',
                {
                    className: 'dsh-au-git-modal',
                    role: 'dialog',
                    'aria-modal': 'true',
                    'aria-label': 'Git 工作区状态',
                },
                h(
                    'div',
                    { className: 'dsh-au-git-head' },
                    h(
                        'div',
                        { className: 'dsh-au-git-head-left' },
                        h('h3', { className: 'dsh-au-git-title' }, 'Git 工作区状态'),
                        isRemoteTarget
                            ? h('span', { className: 'dsh-au-git-device-badge', title: `当前查看远程设备：${remoteDeviceLabel}` }, `远程 · ${remoteDeviceLabel}`)
                            : null,
                        shortcutLabel ? h('kbd', { className: 'dsh-au-sp-kbd' }, shortcutLabel) : null
                    ),
                    h(
                        'div',
                        { className: 'dsh-au-git-head-actions' },
                        registeredActions.map((actionItem) => {
                            const isSession = actionItem.type === 'session';
                            const isActive = isSession && (launchAction === actionItem.id || launchAction === actionItem.label);
                            const isRunning = !isSession && terminalBusyId === actionItem.id;
                            const iconMap = {
                                send: 'SendIcon',
                                terminal: 'TerminalIcon',
                                play: 'PlayIcon',
                                refresh: 'RefreshIcon',
                            };
                            const iconKey = iconMap[actionItem.icon] || (isSession ? 'SendIcon' : 'TerminalIcon');
                            const toneClass = isActive
                                ? 'is-primary'
                                : (actionItem.variant === 'default' ? '' : 'is-accent-soft');
                            return h(
                                'button',
                                {
                                    key: actionItem.id,
                                    type: 'button',
                                    className: `dsh-au-btn ${toneClass}`.trim(),
                                    title: !actionItem.available
                                        ? (actionItem.unavailableReason || '当前环境不可用')
                                        : (actionItem.description || actionItem.label),
                                    disabled: (isSession ? launchBusy : (!actionItem.available || Boolean(terminalBusyId))),
                                    onClick: () => {
                                        if (isSession) void openLaunchPanel(actionItem.id);
                                        else void handleRunTerminalAction(actionItem);
                                    },
                                },
                                renderGitWatchIcon(iconKey),
                                h('span', null, isRunning ? '启动中…' : actionItem.label)
                            );
                        }),
                        registeredActions.length > 0 ? h('span', { className: 'dsh-au-vsep', 'aria-hidden': 'true' }) : null,
                        h(
                            'button',
                            {
                                type: 'button',
                                className: 'dsh-au-btn is-ghost',
                                title: '复制 AI 提示词以配置顶部快捷按钮',
                                onClick: async () => {
                                    const promptText = typeof buildAiOnboardingPrompt === 'function' ? buildAiOnboardingPrompt('git-actions') : '';
                                    const ok = promptText && typeof copyAiOnboardingPromptText === 'function'
                                        ? await copyAiOnboardingPromptText(promptText)
                                        : false;
                                    setNoticeText(ok ? '已复制 AI 接入提示词，粘贴到对话即可让 AI 配置顶部快捷按钮' : '复制失败，请检查剪贴板权限');
                                },
                            },
                            h('span', null, 'AI 接入动作')
                        ),
                        h(
                            'button',
                            {
                                type: 'button',
                                className: 'dsh-au-btn is-ghost',
                                title: isRemoteTarget ? `重新扫描 ${remoteDeviceLabel} 目录` : '重新扫描本机目录',
                                disabled: loading || saving,
                                onClick: () => void refreshStatus(),
                            },
                            renderGitWatchIcon('RefreshIcon'),
                            h('span', null, loading ? '扫描中…' : '刷新')
                        ),
                        h(
                            'button',
                            {
                                type: 'button',
                                className: 'dsh-au-btn is-ghost is-icon',
                                'aria-label': '关闭弹窗',
                                title: '关闭',
                                onClick: () => onClose?.(),
                            },
                            renderGitWatchIcon('CloseIcon', '×')
                        )
                    )
                ),
                h(
                    'div',
                    { className: 'dsh-au-git-content' },
                    launchAction ? h(
                        'div',
                        { className: 'dsh-au-sp-launch-panel', role: 'region', 'aria-label': `发起 ${activeLaunchAction?.label || launchAction}` },
                        h(
                            'div',
                            { className: 'dsh-au-sp-launch-head' },
                            h(
                                'div',
                                { className: 'dsh-au-sp-launch-title' },
                                h('span', null, '新开对话执行'),
                                h('span', { className: 'dsh-au-sp-launch-cmd' }, activeLaunchAction?.command || activeLaunchAction?.label || launchAction)
                            ),
                            h(
                                'span',
                                { className: 'dsh-au-sp-meta' },
                                '按 ',
                                h('kbd', { className: 'dsh-au-sp-kbd' }, '1-9'),
                                ' 快选模型 · ',
                                h('kbd', { className: 'dsh-au-sp-kbd' }, 'Esc'),
                                ' 收起面板'
                            )
                        ),
                        launchLoading
                            ? h(
                                'div',
                                { className: 'dsh-au-sp-launch-grid' },
                                h('div', { className: 'dsh-au-sp-skel', style: { height: '126px' } }),
                                h('div', { className: 'dsh-au-sp-skel', style: { height: '126px' } })
                            )
                            : h(
                                'div',
                                { className: 'dsh-au-sp-launch-grid' },
                                WorkspacePicker ? h(WorkspacePicker, {
                                    workspaces,
                                    defaultWorkspace: defaultWorkspaceItem || { workspaceId: '', title: '默认工作区', path: '', isDefault: true },
                                    selectedWorkspaceId: selectedWsId,
                                    query: wsQuery,
                                    onQueryChange: setWsQuery,
                                    onSelect: handleSelectWorkspace,
                                    compact: true,
                                    disabled: launchBusy,
                                    rememberChecked: rememberWs,
                                    onRememberChange: setRememberWs,
                                    rememberLabel: '后续默认使用该工作区',
                                }) : null,
                                ModelPicker ? h(ModelPicker, {
                                    catalog: modelCatalog,
                                    loading: launchLoading,
                                    error: '',
                                    disabled: launchBusy,
                                    useDefaultModel,
                                    selectedProvider,
                                    selectedModel,
                                    selectedEffort,
                                    catalogOpen,
                                    onToggleCatalog: () => setCatalogOpen((prev) => !prev),
                                    onSelectDefault: handleSelectDefaultModel,
                                    onSelectShortcut: handleSelectShortcutModel,
                                    onSelectCatalogModel: handleSelectCatalogModel,
                                    onSelectEffort: handleSelectEffort,
                                    rememberChecked: rememberModel,
                                    onRememberChange: setRememberModel,
                                    rememberLabel: '后续默认使用该模型',
                                }) : null
                            ),
                        launchError ? h('div', { className: 'dsh-au-alert', role: 'alert' }, launchError) : null,
                        h(
                            'div',
                            { className: 'dsh-au-sp-summary-foot' },
                            RouteSummary ? h(RouteSummary, {
                                workspaceName: activeWorkspaceInfo.title,
                                workspacePath: activeWorkspaceInfo.path,
                                modelText: activeModelText,
                                showDevice: isRemoteTarget,
                                deviceName: remoteDeviceLabel,
                            }) : h('div', { className: 'dsh-au-sp-route-summary' }, `发往 ${isRemoteTarget ? `${remoteDeviceLabel} · ` : ''}${activeWorkspaceInfo.title} · ${activeModelText}`),
                            h(
                                'div',
                                { className: 'dsh-au-sp-foot-actions' },
                                h(
                                    'button',
                                    {
                                        type: 'button',
                                        className: 'dsh-au-btn',
                                        disabled: launchBusy,
                                        onClick: () => { setLaunchAction(''); setLaunchError(''); },
                                    },
                                    '取消'
                                ),
                                h(
                                    'button',
                                    {
                                        type: 'button',
                                        className: 'dsh-au-btn is-primary',
                                        disabled: launchLoading || launchBusy,
                                        onClick: () => void handleConfirmLaunch(),
                                    },
                                    renderGitWatchIcon('SendIcon'),
                                    h('span', null, launchBusy ? '正在新开对话…' : `确认发起 ${activeLaunchAction?.label || launchAction}`)
                                )
                            )
                        )
                    ) : null,
                    h(
                        'div',
                        { className: 'dsh-au-git-toolbar' },
                        h(
                            'div',
                            { className: 'dsh-au-git-bar-row' },
                            h(
                                'div',
                                { className: 'dsh-au-git-filter-pills', role: 'tablist', 'aria-label': '仓库状态筛选' },
                                h(
                                    'button',
                                    {
                                        type: 'button',
                                        role: 'tab',
                                        'aria-selected': activeFilterMode === 'dirty',
                                        className: `dsh-au-git-filter-pill ${activeFilterMode === 'dirty' ? 'is-active' : ''}`,
                                        onClick: () => selectFilterTab('dirty'),
                                    },
                                    h('span', null, '仅看有改动'),
                                    h('span', { className: 'dsh-au-git-count is-dirty' }, String(gitStats.dirty + gitStats.err))
                                ),
                                h(
                                    'button',
                                    {
                                        type: 'button',
                                        role: 'tab',
                                        'aria-selected': activeFilterMode === 'unpushed',
                                        className: `dsh-au-git-filter-pill ${activeFilterMode === 'unpushed' ? 'is-active' : ''}`,
                                        onClick: () => selectFilterTab('unpushed'),
                                    },
                                    h('span', null, '未推送'),
                                    h('span', { className: `dsh-au-git-count ${gitStats.unpushed > 0 ? 'is-unpushed' : ''}`.trim() }, String(gitStats.unpushed))
                                ),
                                h(
                                    'button',
                                    {
                                        type: 'button',
                                        role: 'tab',
                                        'aria-selected': activeFilterMode === 'all',
                                        className: `dsh-au-git-filter-pill ${activeFilterMode === 'all' ? 'is-active' : ''}`,
                                        onClick: () => selectFilterTab('all'),
                                    },
                                    h('span', null, '全部仓库'),
                                    h('span', { className: 'dsh-au-git-count' }, String(gitStats.total))
                                ),
                                h('span', { className: 'dsh-au-git-count is-clean', title: '工作区干净' }, `干净 ${gitStats.clean}`),
                                gitStats.err > 0
                                    ? h('span', { className: 'dsh-au-git-count is-error', title: '检测异常' }, `异常 ${gitStats.err}`)
                                    : null
                            ),
                            h(
                                'div',
                                { className: 'dsh-au-git-bar-right' },
                                h(
                                    'div',
                                    { className: 'dsh-au-git-search-wrap' },
                                    renderGitWatchIcon('SearchIcon'),
                                    h('input', {
                                        type: 'search',
                                        className: 'dsh-au-sp-input',
                                        value: query,
                                        placeholder: '过滤仓库名 / 路径 / 分支',
                                        onChange: (e) => setQuery(e.target.value),
                                    })
                                ),
                                h(
                                    'button',
                                    {
                                        type: 'button',
                                        className: `dsh-au-btn ${showAddDrawer ? 'is-accent-soft' : ''}`,
                                        onClick: () => { setShowAddDrawer((prev) => !prev); setNoticeText(''); },
                                    },
                                    renderGitWatchIcon('PlusIcon', '+'),
                                    h('span', null, '监控目录')
                                )
                            )
                        ),
                        showAddDrawer ? h(
                            'form',
                            { className: 'dsh-au-git-add-drawer', onSubmit: handleAddDirs },
                            h('input', {
                                type: 'text',
                                className: 'dsh-au-sp-input',
                                value: dirInput,
                                disabled: saving,
                                placeholder: isRemoteTarget ? `输入 ${remoteDeviceLabel} 目录路径，例如 ~/workspace/services` : '输入本机目录路径，例如 ~/workspace/services',
                                onChange: (e) => {
                                    setDirInput(e.target.value);
                                    if (noticeText) setNoticeText('');
                                },
                            }),
                            h(
                                'button',
                                { type: 'submit', className: 'dsh-au-btn is-primary', disabled: saving },
                                saving ? '保存中…' : '添加目录'
                            )
                        ) : null,
                        noticeText ? h('div', { className: 'dsh-au-git-notice' }, noticeText) : null
                    ),
                    h(
                        'div',
                        { className: 'dsh-au-git-body' },
                        errorText ? h('div', { className: 'dsh-au-alert', role: 'alert' }, errorText) : null,
                        loading && !effectiveData
                            ? [
                                h('div', { key: 'skel-1', className: 'dsh-au-sp-skel', style: { height: '112px' } }),
                                h('div', { key: 'skel-2', className: 'dsh-au-sp-skel', style: { height: '112px' } }),
                            ]
                            : null,
                        effectiveData && dirs.length === 0 && !loading
                            ? h(
                                'div',
                                { className: 'dsh-au-git-empty' },
                                h('strong', null, '尚未配置监控目录'),
                                h('p', null, isRemoteTarget
                                    ? `点击下方或右上角「监控目录」添加 1 个或多个 ${remoteDeviceLabel} 目录，系统会自动发现子目录中的 Git 仓库，且绝不拉取远端仓库。`
                                    : '点击下方或右上角「监控目录」添加 1 个或多个本机目录，系统会自动发现子目录中的 Git 仓库，且绝不拉取远程代码。'),
                                !showAddDrawer ? h(
                                    'button',
                                    {
                                        type: 'button',
                                        className: 'dsh-au-btn is-accent-soft',
                                        onClick: () => setShowAddDrawer(true),
                                    },
                                    renderGitWatchIcon('PlusIcon', '+'),
                                    h('span', null, '添加监控目录')
                                ) : null
                            )
                            : null,
                        effectiveData && dirs.length > 0 && filteredGroups.length === 0
                            ? h(
                                'div',
                                { className: 'dsh-au-git-empty' },
                                h('strong', null, activeFilterMode === 'unpushed' ? '没有未推送的仓库' : '当前筛选条件下没有匹配的仓库'),
                                h('p', null, activeFilterMode === 'unpushed'
                                    ? '当前监控目录内各分支均与本地缓存的远程状态一致；可以切换到「全部仓库」或清空搜索关键字查看其余仓库。'
                                    : '可以切换到「全部仓库」或清空搜索关键字查看其余仓库。')
                            )
                            : null,
                        filteredGroups.map((group) => {
                            const collapsed = Boolean(collapsedDirs[group.dir]);
                            const repos = Array.isArray(group.repos) ? group.repos : [];
                            const dirtyInGroup = repos.filter((r) => !r.clean || !r.ok).length;
                            const groupMeta = group.exists === false
                                ? '目录不存在'
                                : (group.error || `${group.totalRepos} 个仓库${dirtyInGroup > 0 ? ` · ${dirtyInGroup} 个待处理` : ''}`);
                            return h(
                                'div',
                                { key: group.dir, className: `dsh-au-git-group ${collapsed ? 'is-collapsed' : ''}` },
                                h(
                                    'div',
                                    { className: 'dsh-au-git-group-head' },
                                    h(
                                        'button',
                                        {
                                            type: 'button',
                                            className: 'dsh-au-git-collapse',
                                            onClick: () => toggleGroupCollapsed(group.dir),
                                            'aria-expanded': !collapsed,
                                            title: collapsed ? '展开目录' : '折叠目录',
                                        },
                                        renderGitWatchIcon('ChevronDownIcon', collapsed ? '▸' : '▾')
                                    ),
                                    h('span', { className: 'dsh-au-git-dir', title: group.resolvedDir || group.dir }, group.dir),
                                    h('span', { className: `dsh-au-git-group-meta ${group.exists === false || group.error ? 'is-error' : ''}` }, groupMeta),
                                    h(
                                        'button',
                                        {
                                            type: 'button',
                                            className: 'dsh-au-btn is-ghost is-icon',
                                            title: '移除监控目录',
                                            'aria-label': '移除监控目录',
                                            disabled: saving,
                                            onClick: () => handleRemoveDir(group.dir),
                                        },
                                        renderGitWatchIcon('TrashIcon', '移除')
                                    )
                                ),
                                !collapsed ? h(
                                    'div',
                                    { className: 'dsh-au-git-repo-list' },
                                    repos.length === 0
                                        ? h('div', { className: 'dsh-au-git-repo-empty' }, group.exists === false ? '该目录不存在或无法访问' : '目录下未发现 Git 仓库')
                                        : repos.map((repo) => {
                                            const displayName = repo.relPath === '.' ? repo.name : (repo.relPath || repo.name);
                                            const repoUnpushed = isGitRepoUnpushed(repo);
                                            const aheadCount = Number(repo.ahead) || 0;
                                            const behindCount = Number(repo.behind) || 0;
                                            const noUpstreamRemote = Boolean(repo.noUpstream && repo.hasRemote && !repo.unborn && !repo.detached);
                                            const statusClass = !repo.ok
                                                ? 'is-error'
                                                : (!repo.clean ? 'is-dirty' : (repoUnpushed ? 'is-unpushed' : 'is-clean'));
                                            const statusLabel = !repo.ok
                                                ? '检测失败'
                                                : (!repo.clean
                                                    ? `有改动 ${repo.totalChanges}`
                                                    : (aheadCount > 0 ? `待推送 ${aheadCount}` : (noUpstreamRemote ? '未关联远程' : '干净')));
                                            const metricNodes = [];
                                            if (!repo.ok) {
                                                metricNodes.push(h('span', { key: 'err', className: 'dsh-au-git-metric-chip' }, repo.error || '异常'));
                                            } else {
                                                if (aheadCount > 0) {
                                                    metricNodes.push(h('span', {
                                                        key: 'ahead',
                                                        className: 'dsh-au-git-metric-chip is-unpushed',
                                                        title: repo.upstream ? `领先 ${repo.upstream} ${aheadCount} 个提交` : `本地有 ${aheadCount} 个未推送提交`,
                                                    }, `待推送 ${aheadCount}`));
                                                } else if (noUpstreamRemote) {
                                                    metricNodes.push(h('span', {
                                                        key: 'noup',
                                                        className: 'dsh-au-git-metric-chip is-unpushed',
                                                        title: '当前分支尚未推送到远端建立上游跟踪',
                                                    }, '未关联远程'));
                                                }
                                                if (behindCount > 0) {
                                                    metricNodes.push(h('span', {
                                                        key: 'behind',
                                                        className: 'dsh-au-git-metric-chip is-behind',
                                                        title: `基于本地缓存落后 ${repo.upstream || '上游'} ${behindCount} 个提交`,
                                                    }, `落后 ${behindCount}`));
                                                }
                                                if (repo.upstreamGone) {
                                                    metricNodes.push(h('span', {
                                                        key: 'gone',
                                                        className: 'dsh-au-git-metric-chip is-behind',
                                                        title: '本地记录的上游分支已不存在',
                                                    }, '上游已删'));
                                                }
                                                if (repo.clean && metricNodes.length === 0) {
                                                    metricNodes.push(h('span', { key: 'clean', className: 'dsh-au-sp-meta' }, '无未提交改动'));
                                                } else if (!repo.clean) {
                                                    if (repo.staged > 0) metricNodes.push(h('span', { key: 'staged', className: 'dsh-au-git-metric-chip' }, `暂存 ${repo.staged}`));
                                                    if (repo.modified > 0) metricNodes.push(h('span', { key: 'mod', className: 'dsh-au-git-metric-chip' }, `修改 ${repo.modified}`));
                                                    if (repo.untracked > 0) metricNodes.push(h('span', { key: 'untracked', className: 'dsh-au-git-metric-chip' }, `未跟踪 ${repo.untracked}`));
                                                }
                                            }
                                            if (repo.ok && !repo.clean && metricNodes.length === 0) {
                                                metricNodes.push(h('span', { key: 'sum', className: 'dsh-au-git-metric-chip' }, formatGitWatchChangeSummary(repo)));
                                            }
                                            return h(
                                                'div',
                                                { key: repo.path, className: 'dsh-au-git-repo' },
                                                h(
                                                    'span',
                                                    { className: 'dsh-au-git-repo-name', title: repo.path },
                                                    renderGitWatchIcon('FolderIcon'),
                                                    h('span', null, displayName)
                                                ),
                                                h(
                                                    'span',
                                                    { className: 'dsh-au-git-branch' },
                                                    renderGitWatchIcon('BranchIcon'),
                                                    h('span', null, repo.branch || '未知分支'),
                                                    repo.detached ? h('span', { className: 'dsh-au-git-branch-tag' }, '游离') : null,
                                                    repo.unborn ? h('span', { className: 'dsh-au-git-branch-tag' }, '未提交') : null
                                                ),
                                                h(
                                                    'div',
                                                    { className: 'dsh-au-git-repo-right' },
                                                    h('div', { className: 'dsh-au-git-metrics' }, metricNodes),
                                                    h('span', { className: `dsh-au-git-badge ${statusClass}` }, statusLabel)
                                                )
                                            );
                                        })
                                ) : null
                            );
                        })
                    )
                ),
                h(
                    'div',
                    { className: 'dsh-au-git-foot' },
                    h('span', null, isRemoteTarget
                        ? `在 ${remoteDeviceLabel} 本地只读检测，绝不拉取远端仓库 · 目录配置仅存该设备`
                        : '纯本地只读检测，绝不拉取远程代码 · 目录配置仅存本机'),
                    h('span', null, scanTime ? `最近扫描 ${scanTime}` : '')
                )
            )
        );
    }

    const gitWatchHelpers = {
        normalizeGitWatchInputDirs,
        normalizeGitWatchActions,
        isGitRepoUnpushed,
        filterGitWatchGroups,
        formatGitWatchChangeSummary,
        formatGitWatchScanTime,
        resolveGitWatchPrefKey,
        readGitWatchLaunchPrefs,
        buildGitWatchLaunchPayload,
        GIT_WATCH_DEFAULT_WS_KEY,
        GIT_WATCH_DEFAULT_MODEL_KEY,
        GitWatchModal,
    };



