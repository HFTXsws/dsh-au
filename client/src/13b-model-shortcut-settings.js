    // ===== 设置页：模型快捷切换 =====
    const MODEL_SHORTCUT_SLOT_COUNT = 9;

    function modelShortcutSelectionKey(selection) {
      return selection && selection.provider && selection.model
        ? `${selection.provider}\u0000${selection.model}`
        : '';
    }

    function modelShortcutCatalogModel(catalog, slot) {
      if (!slot) return null;
      return (catalog.models || []).find((model) => model.provider === slot.provider && model.model === slot.model) || null;
    }

    function normalizeModelShortcutSlots(slots) {
      return Array.from({ length: MODEL_SHORTCUT_SLOT_COUNT }, (_, index) => slots?.[index] || null);
    }

    /** 只移动固定九槽数组，空槽也参与位置计算，绝不压缩或替换用户配置。 */
    function moveModelShortcutSlot(slots, from, to) {
      const next = normalizeModelShortcutSlots(slots);
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    }

    function modelShortcutSlotsEqual(left, right) {
      return normalizeModelShortcutSlots(left).every((slot, index) => {
        const other = normalizeModelShortcutSlots(right)[index];
        return JSON.stringify(slot) === JSON.stringify(other);
      });
    }

    function groupModelShortcutOptions(options, catalogModels = []) {
      const groups = [];
      const groupMap = new Map();
      for (const model of options) {
        const providerId = model.provider || '';
        let group = groupMap.get(providerId);
        if (!group) {
          const providerLabel = model.providerLabel
            || catalogModels.find((item) => item.provider === providerId)?.providerLabel
            || model.provider
            || '其他';
          group = { id: providerId, label: providerLabel, models: [] };
          groupMap.set(providerId, group);
          groups.push(group);
        }
        group.models.push(model);
      }
      return groups;
    }

    function modelShortcutReasoningEffortId(effort) {
      return typeof effort === 'string' ? effort : effort?.id || '';
    }

    function modelShortcutReasoningEffortLabel(effort) {
      return typeof effort === 'string' ? effort : effort?.name || effort?.id || '';
    }

    /** 解析模型推理强度的默认档位：优先选择 medium，若无 medium 则回退模型默认或首个可用档位。 */
    function resolveDefaultModelShortcutEffort(efforts = [], fallbackDefault = '') {
      const list = Array.isArray(efforts) ? efforts : [];
      if (!list.length) return '';
      const medium = list.find((item) => modelShortcutReasoningEffortId(item).toLowerCase() === 'medium');
      if (medium) return modelShortcutReasoningEffortId(medium);
      if (fallbackDefault) {
        const matched = list.find((item) => modelShortcutReasoningEffortId(item) === fallbackDefault);
        if (matched) return modelShortcutReasoningEffortId(matched);
      }
      return modelShortcutReasoningEffortId(list[0]);
    }

    function isDefaultModelShortcutBinding(binding) {
      return Boolean(binding)
        && binding.code === DEFAULT_MODEL_SHORTCUT_BINDING.code
        && binding.ctrl === DEFAULT_MODEL_SHORTCUT_BINDING.ctrl
        && binding.alt === DEFAULT_MODEL_SHORTCUT_BINDING.alt
        && binding.shift === DEFAULT_MODEL_SHORTCUT_BINDING.shift
        && binding.meta === DEFAULT_MODEL_SHORTCUT_BINDING.meta;
    }

    const FAMILY_TIER_UI_LABELS = {
      gemini: 'Gemini',
      gpt: 'GPT',
      claude: 'Claude',
      deepseek: 'DeepSeek',
    };
    const FAMILY_TIER_DEFAULT_KEYWORDS = {
      gemini: ['gemini', 'helium', 'neon', 'carbon', 'argon', 'hydrogen'],
      gpt: ['gpt', 'codex', 'luna', 'sol', 'astra', 'terra'],
      claude: ['claude', 'opus', 'sonnet', 'haiku', 'fable'],
      deepseek: ['deepseek'],
    };
    const FAMILY_TIER_ROWS = [
      { id: 'light', short: '轻', sub: '明确简单 / 默认子代理', tone: 'ok' },
      { id: 'medium', short: '中', sub: '日常主力 / 难度不明', tone: 'info' },
      { id: 'heavy', short: '重', sub: '复杂攻坚 / 深度规划', tone: 'warn' },
    ];
    const FAMILY_TIER_EFFORTS = ['off', 'low', 'medium', 'high', 'xhigh', 'max'];

    function resolveFamilyKeywordsUi(fid, fam) {
      if (Array.isArray(fam?.keywords) && fam.keywords.length) return fam.keywords;
      if (FAMILY_TIER_DEFAULT_KEYWORDS[fid]) return FAMILY_TIER_DEFAULT_KEYWORDS[fid];
      return [fid, String(fam?.label || '').trim().toLowerCase()].filter(Boolean);
    }

    function modelMatchesFamilyUi(model, fid, fam) {
      const text = `${String(model?.model || '')} ${String(model?.label || '')}`.toLowerCase();
      if (!text.trim() || !fid) return false;
      const kws = resolveFamilyKeywordsUi(fid, fam);
      return kws.some((kw) => kw && text.includes(String(kw).toLowerCase()));
    }

    function slugifyFamilyId(label, existingFamilies = {}) {
      const base = String(label || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36);
      const seed = base || 'family';
      if (!existingFamilies[seed]) return seed;
      for (let i = 2; i < 1000; i += 1) {
        const candidate = `${seed}-${i}`;
        if (!existingFamilies[candidate]) return candidate;
      }
      return `${seed}-${Date.now().toString(36)}`;
    }

    function countFamilyTierAllowed(tiersData) {
      if (!tiersData?.families) return 0;
      const scope = tiersData.subagentPolicy === 'light_only' ? ['light'] : ['light', 'medium', 'heavy'];
      const seen = new Set();
      for (const fam of Object.values(tiersData.families)) {
        if (!fam?.tiers) continue;
        for (const tid of scope) {
          const slot = fam.tiers[tid];
          if (slot?.provider && slot?.model) seen.add(`${slot.provider}\u0000${slot.model}`);
        }
      }
      return seen.size;
    }

    function FamilyTiersManagerPanel({ catalog, catalogLoading, compact = false }) {
      const [tiersData, setTiersData] = useState(null);
      const [loading, setLoading] = useState(true);
      const [saving, setSaving] = useState(false);
      const [status, setStatus] = useState({ tone: '', text: '' });
      const [addingFamily, setAddingFamily] = useState(false);
      const [newFamilyName, setNewFamilyName] = useState('');
      const [editingFamilyId, setEditingFamilyId] = useState('');
      const [editFamilyName, setEditFamilyName] = useState('');
      const [confirmDeleteFamilyId, setConfirmDeleteFamilyId] = useState('');

      useEffect(() => {
        let alive = true;
        setLoading(true);
        void callApi('getFamilyTiers')
          .then((res) => {
            if (!alive) return;
            if (!res?.ok || !res.familyTiers) throw new Error(res?.error || '读取家族三档配置失败');
            setTiersData(res.familyTiers);
            setStatus({ tone: '', text: '' });
          })
          .catch((err) => {
            if (alive) setStatus({ tone: 'error', text: err?.message || '读取家族三档配置失败' });
          })
          .finally(() => {
            if (alive) setLoading(false);
          });
        return () => { alive = false; };
      }, []);

      const persistTiers = async (nextPayload, okHint = '已保存并同步 DSH 子代理白名单与默认模型') => {
        setSaving(true);
        setStatus({ tone: '', text: '' });
        try {
          const res = await callApi('saveFamilyTiers', {
            subagentPolicy: nextPayload.subagentPolicy,
            defaultChat: nextPayload.defaultChat,
            families: nextPayload.families,
          });
          if (!res?.ok || !res.familyTiers) throw new Error(res?.error || '保存家族三档配置失败');
          setTiersData(res.familyTiers);
          setStatus({ tone: 'ok', text: okHint });
        } catch (err) {
          setStatus({ tone: 'error', text: err?.message || '保存家族三档配置失败' });
        } finally {
          setSaving(false);
        }
      };

      const catalogModels = Array.isArray(catalog?.models) ? catalog.models : [];
      const disabled = loading || saving || !tiersData;

      const buildGroupedModelGroups = (slot, preferFamilyId = '', preferFamilyObj = null) => {
        const available = modelShortcutCatalogModel(catalog || { models: [] }, slot);
        const preferred = preferFamilyId
          ? catalogModels.filter((m) => modelMatchesFamilyUi(m, preferFamilyId, preferFamilyObj))
          : [];
        const others = preferFamilyId
          ? catalogModels.filter((m) => !modelMatchesFamilyUi(m, preferFamilyId, preferFamilyObj))
          : catalogModels;
        const grouped = [];
        if (slot && !available) {
          grouped.push({
            id: '__unavailable__',
            label: '当前保留值（目录不可用）',
            options: [{
              value: modelShortcutSelectionKey(slot),
              label: `${slot.model}（当前不可用）`,
              disabled: true,
            }],
          });
        }
        if (preferred.length) {
          for (const grp of groupModelShortcutOptions(preferred, catalogModels)) {
            grouped.push({
              id: `pref-${grp.id || grp.label}`,
              label: `${grp.label} · 同家族`,
              options: grp.models.map((item) => ({
                value: modelShortcutSelectionKey(item),
                label: item.label || item.model,
              })),
            });
          }
        }
        for (const grp of groupModelShortcutOptions(others, catalogModels)) {
          grouped.push({
            id: `other-${grp.id || grp.label}`,
            label: grp.label,
            options: grp.models.map((item) => ({
              value: modelShortcutSelectionKey(item),
              label: item.label || item.model,
            })),
          });
        }
        return grouped;
      };

      const resolveEffortOptions = (slot) => {
        const available = modelShortcutCatalogModel(catalog || { models: [] }, slot);
        const raw = Array.isArray(available?.reasoningEfforts) && available.reasoningEfforts.length
          ? available.reasoningEfforts.map((ef) => ({
            value: modelShortcutReasoningEffortId(ef),
            label: modelShortcutReasoningEffortLabel(ef),
          })).filter((x) => x.value)
          : FAMILY_TIER_EFFORTS.map((ef) => ({ value: ef, label: ef }));
        if (slot?.reasoningEffort && !raw.some((x) => x.value === slot.reasoningEffort)) {
          return [{ value: slot.reasoningEffort, label: slot.reasoningEffort }, ...raw];
        }
        return raw;
      };

      const pickEffortForModel = (modelItem, tierId) => {
        const ids = Array.isArray(modelItem?.reasoningEfforts)
          ? modelItem.reasoningEfforts.map(modelShortcutReasoningEffortId).filter(Boolean)
          : [];
        if (tierId === 'heavy') {
          if (ids.includes('xhigh')) return 'xhigh';
          if (ids.includes('high')) return 'high';
        }
        if (tierId === 'light' && ids.includes('medium')) return 'medium';
        return resolveDefaultModelShortcutEffort(modelItem?.reasoningEfforts, modelItem?.defaultReasoningEffort) || 'medium';
      };

      const updateFamilySlot = (familyId, tierId, nextSlot) => {
        if (!tiersData) return;
        const next = {
          ...tiersData,
          families: {
            ...tiersData.families,
            [familyId]: {
              ...(tiersData.families?.[familyId] || { label: FAMILY_TIER_UI_LABELS[familyId], tiers: {} }),
              tiers: {
                ...(tiersData.families?.[familyId]?.tiers || {}),
                [tierId]: nextSlot,
              },
            },
          },
        };
        void persistTiers(next);
      };

      const updateDefaultChat = (nextSlot) => {
        if (!tiersData) return;
        void persistTiers({ ...tiersData, defaultChat: nextSlot }, '已更新 DSH 新对话默认模型并同步');
      };

      const togglePolicy = (nextPolicy) => {
        if (!tiersData || tiersData.subagentPolicy === nextPolicy) return;
        void persistTiers({ ...tiersData, subagentPolicy: nextPolicy }, '已更新子代理白名单放行策略并同步 DSH');
      };

      const createCustomFamily = () => {
        if (!tiersData) return;
        const label = newFamilyName.trim();
        if (!label) {
          setStatus({ tone: 'error', text: '请输入家族名称（如 Grok、Qwen、GLM）' });
          return;
        }
        const existing = tiersData.families || {};
        const dup = Object.values(existing).some((item) => String(item?.label || '').trim().toLowerCase() === label.toLowerCase());
        if (dup) {
          setStatus({ tone: 'error', text: `已存在同名家族「${label}」` });
          return;
        }
        const fid = slugifyFamilyId(label, existing);
        const next = {
          ...tiersData,
          families: {
            ...existing,
            [fid]: {
              label,
              tiers: { light: null, medium: null, heavy: null },
            },
          },
        };
        setAddingFamily(false);
        setNewFamilyName('');
        void persistTiers(next, `已新增「${label}」家族`);
      };

      const startEditFamily = (fid, fam) => {
        setConfirmDeleteFamilyId('');
        setAddingFamily(false);
        setEditingFamilyId(fid);
        setEditFamilyName(String(fam?.label || fid));
      };

      const saveEditFamily = (fid) => {
        if (!tiersData || !tiersData.families?.[fid]) return;
        const label = editFamilyName.trim();
        if (!label) {
          setStatus({ tone: 'error', text: '家族名称不能为空' });
          return;
        }
        const dup = Object.entries(tiersData.families).some(([otherId, item]) => otherId !== fid
          && String(item?.label || '').trim().toLowerCase() === label.toLowerCase());
        if (dup) {
          setStatus({ tone: 'error', text: `已存在同名家族「${label}」` });
          return;
        }
        const next = {
          ...tiersData,
          families: {
            ...tiersData.families,
            [fid]: {
              ...tiersData.families[fid],
              label,
            },
          },
        };
        setEditingFamilyId('');
        void persistTiers(next, `已更新「${label}」家族名称`);
      };

      const deleteFamily = (fid) => {
        if (!tiersData || !tiersData.families?.[fid]) return;
        const label = tiersData.families[fid].label || fid;
        const nextFamilies = {};
        for (const [key, val] of Object.entries(tiersData.families)) {
          if (key !== fid) nextFamilies[key] = val;
        }
        setConfirmDeleteFamilyId('');
        if (editingFamilyId === fid) setEditingFamilyId('');
        void persistTiers({ ...tiersData, families: nextFamilies }, `已删除「${label}」家族并同步更新子代理白名单`);
      };

      const familyEntries = Object.entries(tiersData?.families || {});
      const allowedCount = countFamilyTierAllowed(tiersData);
      const defSlot = tiersData?.defaultChat || null;
      const defEffortOptions = resolveEffortOptions(defSlot);

      return h('div', { className: `dsh-au-ft-panel${compact ? ' is-compact' : ''}` }, [
        h('div', { key: 'bar', className: 'dsh-au-ft-policy-bar' }, [
          h('div', { key: 'txt', className: 'dsh-au-ft-policy-info' }, [
            h('span', { key: 't', className: 'dsh-au-ft-policy-title' }, '子代理白名单自动同步'),
            h('span', { key: 's', className: 'dsh-au-ft-policy-sub' },
              loading || catalogLoading
                ? '正在加载家族三档与模型目录…'
                : (allowedCount > 0
                    ? `当前将放行 ${allowedCount} 个模型（修改后自动同步 DSH，新对话生效）`
                    : '尚未指定家族档位，选择模型保存后将自动同步 DSH 子代理白名单（修改前不会覆盖现有配置）')
            ),
          ]),
          h('div', { key: 'seg', className: 'dsh-au-ft-seg', role: 'group', 'aria-label': '子代理放行范围' }, [
            h('button', {
              key: 'all',
              type: 'button',
              className: `dsh-au-ft-seg-btn${tiersData?.subagentPolicy !== 'light_only' ? ' is-active' : ''}`,
              disabled,
              onClick: () => togglePolicy('all_tiers'),
            }, '放行全三档'),
            h('button', {
              key: 'light',
              type: 'button',
              className: `dsh-au-ft-seg-btn${tiersData?.subagentPolicy === 'light_only' ? ' is-active' : ''}`,
              disabled,
              onClick: () => togglePolicy('light_only'),
            }, '仅放行轻档'),
          ]),
        ]),

        h('div', { key: 'def', className: 'dsh-au-ft-card' }, [
          h('div', { key: 'h', className: 'dsh-au-ft-card-head' }, [
            h('span', { key: 't', className: 'dsh-au-ft-card-title' }, '新对话默认模型'),
            h('span', { key: 's', className: 'dsh-au-ft-card-sub' }, '每次新建空白 DSH 对话时的默认落点'),
          ]),
          h('div', { key: 'row', className: 'dsh-au-ft-tier-row' }, [
            h('span', { key: 'tag', className: 'dsh-au-mm-badge is-accent' }, '默认'),
            h('div', { key: 'sel', className: 'dsh-au-ft-sel-model' }, h(AuSelect, {
              'aria-label': 'DSH 新对话默认模型',
              value: modelShortcutSelectionKey(defSlot),
              disabled,
              compact: true,
              emptyOption: { value: '', label: '未指定（跟随宿主默认）' },
              groups: buildGroupedModelGroups(defSlot),
              onChange: (event) => {
                const key = event.target.value;
                if (!key) { updateDefaultChat(null); return; }
                const picked = catalogModels.find((m) => modelShortcutSelectionKey(m) === key);
                if (!picked) return;
                updateDefaultChat({
                  provider: picked.provider,
                  model: picked.model,
                  reasoningEffort: pickEffortForModel(picked, 'medium'),
                });
              },
            })),
            defSlot ? h('div', { key: 'ef', className: 'dsh-au-ft-sel-effort' }, h(AuSelect, {
              'aria-label': '新对话默认推理强度',
              value: defSlot.reasoningEffort || 'medium',
              disabled,
              compact: true,
              searchable: false,
              options: defEffortOptions,
              onChange: (event) => {
                if (!event.target.value) return;
                updateDefaultChat({ ...defSlot, reasoningEffort: event.target.value });
              },
            })) : null,
            h('button', {
              key: 'clr',
              type: 'button',
              className: 'dsh-au-btn dsh-au-ft-clr',
              disabled: disabled || !defSlot,
              onClick: () => updateDefaultChat(null),
            }, '清除'),
          ]),
        ]),

        h('div', { key: 'fam-head', className: 'dsh-au-ft-section-bar' }, [
          h('span', { key: 'lbl', className: 'dsh-au-ft-section-title' }, `模型家族（共 ${familyEntries.length} 个）`),
          h('button', {
            key: 'add',
            type: 'button',
            className: `dsh-au-btn dsh-au-ft-add-btn${addingFamily ? '' : ' dsh-au-btn-primary'}`,
            disabled,
            onClick: () => {
              setEditingFamilyId('');
              setConfirmDeleteFamilyId('');
              setAddingFamily((prev) => !prev);
            },
          }, addingFamily ? '取消新增' : '+ 新增家族'),
        ]),

        addingFamily ? h('div', { key: 'add-form', className: 'dsh-au-ft-card dsh-au-ft-editor-card' }, [
          h('div', { key: 'h', className: 'dsh-au-ft-card-head' }, [
            h('span', { key: 't', className: 'dsh-au-ft-card-title' }, '新增自定义模型家族'),
            h('span', { key: 's', className: 'dsh-au-ft-card-sub' }, '创建后即可为其配置轻 / 中 / 重三档模型'),
          ]),
          h('div', { key: 'inputs', className: 'dsh-au-ft-editor-row' }, [
            h('input', {
              key: 'name',
              type: 'text',
              className: 'dsh-au-mm-input',
              placeholder: '输入家族名称，例如 Grok、Qwen、GLM',
              value: newFamilyName,
              disabled,
              onChange: (e) => setNewFamilyName(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') createCustomFamily(); },
            }),
            h('button', {
              key: 'save',
              type: 'button',
              className: 'dsh-au-btn dsh-au-btn-primary dsh-au-ft-clr',
              disabled,
              onClick: () => createCustomFamily(),
            }, '保存'),
          ]),
        ]) : null,

        h('div', { key: 'fams', className: 'dsh-au-ft-grid' }, familyEntries.length > 0 ? familyEntries.map(([fid, fam]) => {
          const isEditing = editingFamilyId === fid;
          const isConfirmDel = confirmDeleteFamilyId === fid;
          return h('div', { key: fid, className: 'dsh-au-ft-card', 'data-family-card': fid }, [
            isEditing
              ? h('div', { key: 'edit', className: 'dsh-au-ft-editor-row' }, [
                  h('input', {
                    key: 'ename',
                    type: 'text',
                    className: 'dsh-au-mm-input',
                    placeholder: '输入家族名称',
                    value: editFamilyName,
                    disabled,
                    onChange: (e) => setEditFamilyName(e.target.value),
                    onKeyDown: (e) => { if (e.key === 'Enter') saveEditFamily(fid); },
                  }),
                  h('button', {
                    key: 'esave',
                    type: 'button',
                    className: 'dsh-au-btn dsh-au-btn-primary dsh-au-ft-clr',
                    disabled,
                    onClick: () => saveEditFamily(fid),
                  }, '保存'),
                  h('button', {
                    key: 'ecancel',
                    type: 'button',
                    className: 'dsh-au-btn dsh-au-ft-clr',
                    disabled,
                    onClick: () => setEditingFamilyId(''),
                  }, '取消'),
                ])
              : h('div', { key: 'h', className: 'dsh-au-ft-card-head' }, [
                  h('span', { key: 't', className: 'dsh-au-ft-card-title' }, `${fam.label || FAMILY_TIER_UI_LABELS[fid] || fid} 家族`),
                  h('div', { key: 'acts', className: 'dsh-au-ft-card-acts' }, [
                    h('button', {
                      key: 'ed',
                      type: 'button',
                      className: 'dsh-au-mm-mini',
                      disabled,
                      onClick: () => startEditFamily(fid, fam),
                    }, '编辑'),
                    h('button', {
                      key: 'del',
                      type: 'button',
                      className: `dsh-au-mm-mini ${isConfirmDel ? 'is-confirm' : 'is-danger'}`,
                      disabled,
                      onClick: () => {
                        if (isConfirmDel) deleteFamily(fid);
                        else setConfirmDeleteFamilyId(fid);
                      },
                    }, isConfirmDel ? '确认删' : '删除'),
                  ]),
                ]),
            h('div', { key: 'rows', className: 'dsh-au-ft-rows' }, FAMILY_TIER_ROWS.map((meta) => {
              const slot = fam.tiers?.[meta.id] || null;
              const effortOptions = resolveEffortOptions(slot);
              return h('div', { key: meta.id, className: 'dsh-au-ft-tier-row', 'data-family-tier': `${fid}:${meta.id}` }, [
                h('span', { key: 'tag', className: `dsh-au-mm-badge is-${meta.tone}`, title: meta.sub }, meta.short),
                h('div', { key: 'sel', className: 'dsh-au-ft-sel-model' }, h(AuSelect, {
                  'aria-label': `${fam.label} ${meta.short}档模型`,
                  value: modelShortcutSelectionKey(slot),
                  disabled,
                  compact: true,
                  emptyOption: { value: '', label: `未指定（${meta.sub}）` },
                  groups: buildGroupedModelGroups(slot, fid, fam),
                  onChange: (event) => {
                    const key = event.target.value;
                    if (!key) { updateFamilySlot(fid, meta.id, null); return; }
                    const picked = catalogModels.find((m) => modelShortcutSelectionKey(m) === key);
                    if (!picked) return;
                    updateFamilySlot(fid, meta.id, {
                      provider: picked.provider,
                      model: picked.model,
                      reasoningEffort: pickEffortForModel(picked, meta.id),
                    });
                  },
                })),
                slot ? h('div', { key: 'ef', className: 'dsh-au-ft-sel-effort' }, h(AuSelect, {
                  'aria-label': `${fam.label} ${meta.short}档思考强度`,
                  value: slot.reasoningEffort || 'medium',
                  disabled,
                  compact: true,
                  searchable: false,
                  options: effortOptions,
                  onChange: (event) => {
                    if (!event.target.value) return;
                    updateFamilySlot(fid, meta.id, { ...slot, reasoningEffort: event.target.value });
                  },
                })) : null,
                h('button', {
                  key: 'clr',
                  type: 'button',
                  className: 'dsh-au-btn dsh-au-ft-clr',
                  disabled: disabled || !slot,
                  onClick: () => updateFamilySlot(fid, meta.id, null),
                }, '清除'),
              ]);
            })),
          ]);
        }) : [h('div', { key: 'empty', className: 'dsh-au-mm-empty' }, '暂无模型家族，点击上方「+ 新增家族」即可创建。')]),

        status.text ? h('p', {
          key: 'st',
          className: 'dsh-au-model-shortcut-status',
          'data-tone': status.tone || 'ok',
          role: status.tone === 'error' ? 'alert' : 'status',
        }, status.text) : null,
      ]);
    }

    function ModelShortcutSettingsGroup(props = {}) {
      const { initialCatalog = null, keepPopupOpen = false, compact = false, initialTab = 'slots' } = props || {};
      const hasInitialCatalog = Boolean(initialCatalog && Array.isArray(initialCatalog.models));
      const shortcutState = useModelShortcuts();
      const [catalog, setCatalog] = useState(() => (
        hasInitialCatalog
          ? { models: initialCatalog.models, current: initialCatalog.current || null }
          : { models: [], current: null }
      ));
      const [catalogLoading, setCatalogLoading] = useState(() => !hasInitialCatalog);
      const [catalogError, setCatalogError] = useState('');
      const [recording, setRecording] = useState(false);
      const [saving, setSaving] = useState(false);
      const [message, setMessage] = useState('');
      const [orderedSlots, setOrderedSlots] = useState(null);
      const [dragState, setDragState] = useState(null);
      const [activeTab, setActiveTab] = useState(initialTab === 'tiers' ? 'tiers' : 'slots');
      const dragRef = useRef(null);
      const titleId = 'dsh-au-model-shortcuts-title';
      const binding = shortcutState.binding === undefined ? DEFAULT_MODEL_SHORTCUT_BINDING : shortcutState.binding;
      const savedSlots = normalizeModelShortcutSlots(shortcutState.slots);
      const slots = orderedSlots || savedSlots;

      // 配置与当前宿主目录分开加载：目录失败时仍保留已有配置，避免误清空不可用模型。
      useEffect(() => {
        let alive = true;
        void loadModelShortcuts().catch(() => {});
        if (!hasInitialCatalog) setCatalogLoading(true);
        void loadModelShortcutCatalog()
          .then((nextCatalog) => {
            if (!alive) return;
            setCatalog({ models: Array.isArray(nextCatalog?.models) ? nextCatalog.models : [], current: nextCatalog?.current || null });
            setCatalogError('');
          })
          .catch(() => {
            if (alive && !hasInitialCatalog) setCatalogError('读取当前模型目录失败，请稍后重试');
          })
          .finally(() => {
            if (alive) setCatalogLoading(false);
          });
        return () => { alive = false; };
      }, []);

      // 宿主保存成功后以返回的九槽数组为准；拖动预览只在一次保存完成前存在。
      useEffect(() => {
        setOrderedSlots(null);
        setDragState(null);
        dragRef.current = null;
      }, [shortcutState.slots]);

      // 录键时暂时屏蔽旧快捷键；Esc 只取消录入，不会写入配置。
      useEffect(() => {
        if (!recording) return undefined;
        shortcutStore.recording = true;
        const onKeyDown = (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (event.code === 'Escape') {
            setRecording(false);
            setMessage('');
            return;
          }
          const nextBinding = shortcutBindingFromEvent(event);
          if (!nextBinding) return;
          const result = validateModelShortcutBinding(nextBinding);
          if (!result.ok) {
            setMessage(result.reason || '这个组合键不能使用');
            return;
          }
          setRecording(false);
          void persistModelShortcutPatch({ binding: nextBinding }, setSaving, setMessage);
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
          window.removeEventListener('keydown', onKeyDown, true);
          shortcutStore.recording = false;
        };
      }, [recording]);

      const savePatch = (patch) => persistModelShortcutPatch(patch, setSaving, setMessage, { closePopup: !keepPopupOpen });
      const configuredCount = slots.filter(Boolean).length;
      const unavailableCount = slots.filter((slot) => slot && !modelShortcutCatalogModel(catalog, slot)).length;
      const hasConfiguredSlots = slots.some(Boolean);
      const bindingValidation = binding ? validateModelShortcutBinding(binding) : { ok: true, reason: '' };
      const controlsDisabled = !shortcutState.loaded || shortcutState.busy || saving;
      const errorMessage = shortcutState.error || catalogError
        || (!bindingValidation.ok ? `当前触发键不可用：${bindingValidation.reason}` : '');
      const isSuccessMessage = Boolean(message && message.startsWith('已保存'));
      const statusMessage = message || errorMessage;
      const statusTone = isSuccessMessage ? 'ok' : 'error';

      const focusModelShortcutHandle = (drag, index, fallback = drag?.focus) => {
        const rows = drag?.root ? [...drag.root.querySelectorAll('.dsh-au-model-shortcut-row')] : [];
        const handle = rows[index]?.querySelector?.('.dsh-au-model-shortcut-drag-handle');
        (handle || fallback)?.focus?.();
      };
      const releaseModelShortcutPointer = (drag) => {
        if (!drag?.captureTarget || !Number.isInteger(drag.pointerId)) return;
        drag.captureTarget.releasePointerCapture?.(drag.pointerId);
      };
      const cancelModelShortcutDrag = () => {
        const drag = dragRef.current;
        if (!drag) return;
        releaseModelShortcutPointer(drag);
        dragRef.current = null;
        modelShortcutsStore.dragging = false;
        setOrderedSlots(null);
        setDragState(null);
        focusModelShortcutHandle(drag, drag.from);
      };
      // Escape 可能来自 pointerdown 前的 input；窗口级监听保证拖动取消不依赖握柄焦点。
      useEffect(() => {
        const onWindowKeyDown = (event) => {
          if (event.key !== 'Escape' || !dragRef.current) return;
          event.preventDefault();
          event.stopPropagation();
          cancelModelShortcutDrag();
        };
        window.addEventListener('keydown', onWindowKeyDown, true);
        return () => {
          window.removeEventListener('keydown', onWindowKeyDown, true);
          releaseModelShortcutPointer(dragRef.current);
          dragRef.current = null;
          modelShortcutsStore.dragging = false;
        };
      }, []);
      const dropIndexFromPointer = (event, from) => {
        const container = event.currentTarget.closest?.('.dsh-au-model-shortcut-slots');
        const rowNodes = container ? [...container.querySelectorAll('.dsh-au-model-shortcut-row')] : [];
        if (!rowNodes.length) return from;
        const remaining = rowNodes.filter((_, index) => index !== from);
        const insertAt = remaining.findIndex((row) => event.clientY < row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2);
        return insertAt < 0 ? MODEL_SHORTCUT_SLOT_COUNT - 1 : insertAt;
      };
      const beginModelShortcutDrag = (event, index) => {
        if (controlsDisabled || dragRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        modelShortcutsStore.dragging = true;
        const focusTarget = event.currentTarget;
        focusTarget.focus?.();
        focusTarget.setPointerCapture?.(event.pointerId);
        dragRef.current = {
          pointerId: event.pointerId,
          pointerType: event.pointerType || 'mouse',
          from: index,
          to: index,
          startX: event.clientX,
          startY: event.clientY,
          started: false,
          draft: slots,
          original: slots,
          focus: focusTarget,
          captureTarget: focusTarget,
          root: focusTarget.closest?.('.dsh-au-model-shortcut-slots'),
        };
        setDragState({ from: index, to: index, started: false });
      };
      const moveModelShortcutDrag = (event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
        if (!drag.started && distance < 6) return;
        drag.started = true;
        const to = dropIndexFromPointer(event, drag.from);
        if (to === drag.to) {
          setDragState({ from: drag.from, to, started: true });
          return;
        }
        drag.to = to;
        drag.draft = moveModelShortcutSlot(drag.original, drag.from, to);
        setOrderedSlots(drag.draft);
        setDragState({ from: drag.from, to, started: true });
      };
      const finishModelShortcutDrag = async (event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        releaseModelShortcutPointer(drag);
        dragRef.current = null;
        modelShortcutsStore.dragging = false;
        if (!drag.started || drag.to === drag.from) {
          setDragState(null);
          setOrderedSlots(null);
          focusModelShortcutHandle(drag, drag.from);
          return;
        }
        const next = drag.draft;
        setDragState({ from: drag.from, to: drag.to, started: true, saving: true });
        setOrderedSlots(next);
        const ok = await savePatch({ slots: next });
        if (!ok) setOrderedSlots(drag.original);
        setDragState(null);
        // 行号固定，成功后必须跟随同一个模型到目标槽；失败则回原槽。
        focusModelShortcutHandle(drag, ok ? drag.to : drag.from);
      };
      const reorderFromKeyboard = async (event, index) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancelModelShortcutDrag();
          return;
        }
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        event.stopPropagation();
        if (controlsDisabled || dragRef.current) return;
        const to = event.key === 'ArrowUp' ? index - 1 : index + 1;
        if (to < 0 || to >= MODEL_SHORTCUT_SLOT_COUNT) return;
        const original = slots;
        const next = moveModelShortcutSlot(original, index, to);
        const focusTarget = event.currentTarget;
        const focusDrag = {
          from: index,
          to,
          focus: focusTarget,
          root: focusTarget.closest?.('.dsh-au-model-shortcut-slots'),
        };
        setOrderedSlots(next);
        setDragState({ from: index, to, started: true, saving: true });
        const ok = await savePatch({ slots: next });
        if (!ok) setOrderedSlots(original);
        setDragState(null);
        focusModelShortcutHandle(focusDrag, ok ? to : index);
      };

      const rows = slots.map((slot, index) => {
        const availableModel = modelShortcutCatalogModel(catalog, slot);
        const models = catalog.models || [];
        const modelValue = modelShortcutSelectionKey(slot);
        const modelOptions = [
          ...(slot && !availableModel ? [{
            provider: slot.provider,
            model: slot.model,
            // 原生 select 不支持换行，状态说明放在字段下方而不是拼进名称。
            label: slot.label || slot.model,
            providerLabel: catalog.models?.find((m) => m.provider === slot.provider)?.providerLabel || slot.provider || '不可用模型',
            unavailable: true,
          }] : []),
          ...models,
        ];
        const groupedOptions = groupModelShortcutOptions(modelOptions, models);
        const efforts = Array.isArray(availableModel?.reasoningEfforts) ? availableModel.reasoningEfforts : [];
        const rawSavedEffort = slot?.reasoningEffort || '';
        const defaultEffort = resolveDefaultModelShortcutEffort(efforts, availableModel?.reasoningDefault);
        const savedEffort = rawSavedEffort || defaultEffort;
        const savedEffortAvailable = !rawSavedEffort || efforts.some((effort) => modelShortcutReasoningEffortId(effort) === rawSavedEffort);
        const rowBusy = Boolean(dragState?.saving);
        const vendor = slot ? modelShortcutVendorTone(slot.provider, slot.model) : undefined;
        // 预览数组已按目标位置重排，实际被拖动项现在位于 to 槽。
        const rowClass = `dsh-au-model-shortcut-row${dragState?.to === index && dragState.started ? ' is-dragging' : ''}`;
        const rowData = {
          key: index,
          className: rowClass,
          'data-slot-index': index,
          'data-has-model': slot ? 'true' : undefined,
          'data-empty': !slot ? 'true' : undefined,
          'data-vendor': vendor,
          'data-drop-target': dragState?.started && dragState.to === index ? 'true' : undefined,
        };
        if (compact) {
          const cur = catalog?.current || null;
          const curEffort = cur?.reasoningEffort || '';
          const slotEffectiveEffort = rawSavedEffort || defaultEffort || '';
          const isCurrent = Boolean(
            slot && availableModel && cur
            && cur.provider === slot.provider && cur.model === slot.model
            && (!curEffort || !slotEffectiveEffort || curEffort === slotEffectiveEffort)
          );
          const cardData = {
            ...rowData,
            'data-current': isCurrent ? 'true' : undefined,
            'data-unavailable': slot && !availableModel ? 'true' : undefined,
          };
          return h(
            'div',
            cardData,
            h('kbd', { className: 'dsh-au-model-shortcut-number', 'aria-label': `第 ${index + 1} 行` }, `${index + 1}`),
            h('div', { className: 'dsh-au-model-shortcut-card-main' },
              h(
                'label',
                { className: 'dsh-au-model-shortcut-select-label', title: slot ? `${slot.label || slot.model} · ${slot.provider} / ${slot.model}` : `为编号 ${index + 1} 选择模型` },
                h(
                  AuSelect,
                  {
                    className: 'dsh-au-model-shortcut-select dsh-au-model-shortcut-card-select',
                    'aria-label': `第 ${index + 1} 个快捷模型`,
                    value: modelValue,
                    disabled: controlsDisabled || catalogLoading || rowBusy,
                    emptyOption: { value: '', label: '+ 选择模型…' },
                    groups: groupedOptions.map((group) => ({
                      id: group.id || group.label,
                      label: group.label,
                      options: group.models.map((model) => ({
                        value: modelShortcutSelectionKey(model),
                        label: model.label || model.model,
                        disabled: Boolean(model.unavailable),
                      })),
                    })),
                    onChange: (event) => {
                      const selected = models.find((model) => modelShortcutSelectionKey(model) === event.target.value);
                      let nextSlot = null;
                      if (selected) {
                        const nextDefaultEffort = resolveDefaultModelShortcutEffort(selected.reasoningEfforts, selected.reasoningDefault);
                        nextSlot = {
                          provider: selected.provider,
                          model: selected.model,
                          label: selected.label,
                          ...(nextDefaultEffort ? { reasoningEffort: nextDefaultEffort } : {}),
                        };
                      }
                      if (!event.target.value || selected) {
                        void savePatch({ slots: slots.map((item, itemIndex) => itemIndex === index ? nextSlot : item) });
                      }
                    },
                  },
                )
              ),
              slot
                ? h('div', { className: 'dsh-au-model-shortcut-card-meta' },
                    h('span', {
                      className: 'dsh-au-model-shortcut-vendor-tag',
                      'data-vendor': vendor,
                      title: `${availableModel?.providerLabel || slot.provider} / ${slot.model}`,
                    }, `${availableModel?.providerLabel || slot.provider}`),
                    (efforts.length || savedEffort)
                      ? [
                          h('span', { key: 'dot', className: 'dsh-au-model-shortcut-card-dot', 'aria-hidden': 'true' }, '·'),
                          h(
                            AuSelect,
                            {
                              key: 'effort',
                              className: 'dsh-au-model-shortcut-effort-select dsh-au-model-shortcut-card-effort',
                              'aria-label': `第 ${index + 1} 个模型的思考强度`,
                              title: !savedEffortAvailable ? '当前档位不可用，保留原值' : '切换思考强度',
                              value: savedEffort,
                              disabled: controlsDisabled || rowBusy,
                              compact: true,
                              searchable: false,
                              options: [
                                ...(!savedEffortAvailable ? [{ value: rawSavedEffort, label: rawSavedEffort, disabled: true }] : []),
                                ...efforts.map((effort) => ({
                                  value: modelShortcutReasoningEffortId(effort),
                                  label: modelShortcutReasoningEffortLabel(effort),
                                })),
                              ],
                              onChange: (event) => {
                                const nextSlot = { ...slot };
                                if (event.target.value) nextSlot.reasoningEffort = event.target.value;
                                else delete nextSlot.reasoningEffort;
                                void savePatch({ slots: slots.map((item, itemIndex) => itemIndex === index ? nextSlot : item) });
                              },
                            },
                          ),
                        ]
                      : null
                  )
                : null
            ),
            h('div', { className: 'dsh-au-model-shortcut-card-aside' },
              slot && !availableModel
                ? h('span', { className: 'dsh-au-model-shortcut-option-state', title: '当前设备不可用，已保留原配置' }, '不可用')
                : null,
              slot
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-au-btn dsh-au-model-shortcut-row-clear is-icon-only',
                      disabled: controlsDisabled || rowBusy,
                      'aria-label': `清除第 ${index + 1} 个快捷模型`,
                      title: `清除编号 ${index + 1}`,
                      onClick: () => void savePatch({ slots: slots.map((item, itemIndex) => itemIndex === index ? null : item) }),
                    },
                    typeof AuManagedIcon === 'function' ? h(AuManagedIcon, { id: 'navClose', size: 13 }) : '×'
                  )
                : null,
              h('button', {
                type: 'button',
                className: 'dsh-au-model-shortcut-drag-handle',
                disabled: controlsDisabled || rowBusy,
                'aria-label': `调整第 ${index + 1} 项顺序`,
                title: '拖动排序；聚焦后可用 ↑ ↓ 调整',
                onPointerDown: (event) => beginModelShortcutDrag(event, index),
                onPointerMove: moveModelShortcutDrag,
                onPointerUp: finishModelShortcutDrag,
                onPointerCancel: cancelModelShortcutDrag,
                onKeyDown: (event) => { void reorderFromKeyboard(event, index); },
              },
                typeof AuManagedIcon === 'function'
                  ? h(AuManagedIcon, { id: 'actionDrag', size: 14 })
                  : h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' },
                      h('path', { d: 'M5 3h1M10 3h1M5 8h1M10 8h1M5 13h1M10 13h1', fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-width': '1.6' })
                    )
              )
            )
          );
        }
        return h(
          'div',
          rowData,
          h('span', { className: 'dsh-au-model-shortcut-number', 'aria-label': `第 ${index + 1} 行` }, `${index + 1}`),
          h('button', {
            type: 'button',
            className: 'dsh-au-model-shortcut-drag-handle',
            disabled: controlsDisabled || rowBusy,
            'aria-label': `调整第 ${index + 1} 项顺序`,
            title: '拖动排序；聚焦后可用 ↑ ↓ 调整',
            onPointerDown: (event) => beginModelShortcutDrag(event, index),
            onPointerMove: moveModelShortcutDrag,
            onPointerUp: finishModelShortcutDrag,
            onPointerCancel: cancelModelShortcutDrag,
            onKeyDown: (event) => { void reorderFromKeyboard(event, index); },
          },
            typeof AuManagedIcon === 'function'
              ? h(AuManagedIcon, { id: 'actionDrag', size: 15 })
              : h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' },
                  h('path', { d: 'M5 3h1M10 3h1M5 8h1M10 8h1M5 13h1M10 13h1', fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-width': '1.6' })
                )
          ),
          h(
            'div',
            { className: 'dsh-au-model-shortcut-main' },
            h(
              'label',
              { className: 'dsh-au-model-shortcut-select-label', title: slot ? `${slot.label || slot.model} · ${slot.provider} / ${slot.model}` : '选择模型' },
              h(
                AuSelect,
                {
                  className: 'dsh-au-model-shortcut-select',
                  'aria-label': `第 ${index + 1} 个快捷模型`,
                  value: modelValue,
                  disabled: controlsDisabled || catalogLoading || rowBusy,
                  emptyOption: { value: '', label: compact ? `未配置（点击添加到编号 ${index + 1}）` : '未选择模型' },
                  groups: groupedOptions.map((group) => ({
                    id: group.id || group.label,
                    label: group.label,
                    options: group.models.map((model) => ({
                      value: modelShortcutSelectionKey(model),
                      label: model.label || model.model,
                      disabled: Boolean(model.unavailable),
                    })),
                  })),
                  onChange: (event) => {
                    const selected = models.find((model) => modelShortcutSelectionKey(model) === event.target.value);
                    let nextSlot = null;
                    if (selected) {
                      const nextDefaultEffort = resolveDefaultModelShortcutEffort(selected.reasoningEfforts, selected.reasoningDefault);
                      nextSlot = {
                        provider: selected.provider,
                        model: selected.model,
                        label: selected.label,
                        ...(nextDefaultEffort ? { reasoningEffort: nextDefaultEffort } : {}),
                      };
                    }
                    if (!event.target.value || selected) {
                      void savePatch({ slots: slots.map((item, itemIndex) => itemIndex === index ? nextSlot : item) });
                    }
                  },
                },
              )
            )
          ),
          // B 紧凑双行：厂商、强度和清除同行；异常说明仍在控件外换行。
          (!compact || slot) ? h('div', { className: 'dsh-au-model-shortcut-controls' },
            slot ? h('span', {
              className: 'dsh-au-model-shortcut-id',
              'data-vendor': vendor,
              title: `${availableModel?.providerLabel || slot.provider} / ${slot.model}`,
            },
              h('span', { className: 'dsh-au-vendor-dot', 'aria-hidden': 'true' }),
              `${availableModel?.providerLabel || slot.provider}`
            ) : null,
            slot
              ? efforts.length || savedEffort
                ? h(
                  'label',
                  { className: 'dsh-au-model-shortcut-effort', title: '推理强度设置' },
                  h('span', { className: 'dsh-au-model-shortcut-effort-tag' }, '推理强度'),
                  h(
                    AuSelect,
                    {
                      className: 'dsh-au-model-shortcut-effort-select',
                      'aria-label': `第 ${index + 1} 个模型的推理强度`,
                      'aria-describedby': !savedEffortAvailable ? `${titleId}-effort-${index + 1}` : undefined,
                      value: savedEffort,
                      disabled: controlsDisabled || rowBusy,
                      compact: true,
                      searchable: false,
                      options: [
                        ...(!savedEffortAvailable ? [{ value: rawSavedEffort, label: rawSavedEffort, disabled: true }] : []),
                        ...efforts.map((effort) => ({
                          value: modelShortcutReasoningEffortId(effort),
                          label: modelShortcutReasoningEffortLabel(effort),
                        })),
                      ],
                      onChange: (event) => {
                        const nextSlot = { ...slot };
                        if (event.target.value) nextSlot.reasoningEffort = event.target.value;
                        else delete nextSlot.reasoningEffort;
                        void savePatch({ slots: slots.map((item, itemIndex) => itemIndex === index ? nextSlot : item) });
                      },
                    },
                  ),
                  !savedEffortAvailable
                    ? h('span', { id: `${titleId}-effort-${index + 1}`, className: 'dsh-au-model-shortcut-effort-hint', role: 'status' }, '当前档位不可用，保留原值')
                    : null
                )
                : h('div', { className: 'dsh-au-model-shortcut-effort dsh-au-model-shortcut-effort-none' },
                    h('span', { className: 'dsh-au-model-shortcut-effort-tag' }, '推理强度'),
                    h('span', { className: 'dsh-au-model-shortcut-effort-default', title: '宿主未提供可调档位' }, '提供方默认')
                  )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-au-btn dsh-au-model-shortcut-row-clear',
                disabled: controlsDisabled || rowBusy || !slot,
                title: slot ? `清除第 ${index + 1} 个快捷模型` : '未配置模型',
                onClick: () => void savePatch({ slots: slots.map((item, itemIndex) => itemIndex === index ? null : item) }),
              },
              '清除'
            )
          ) : null,
          slot && !availableModel
            ? h('div', { className: 'dsh-au-model-shortcut-meta-line' },
                h('span', { className: 'dsh-au-model-shortcut-status', 'data-tone': 'warn', role: 'status', title: '当前目录不可用，保留已有配置' },
                  h('span', { className: 'dsh-au-model-shortcut-warn-dot', 'aria-hidden': 'true' }),
                  '不可用 · 保留已有配置'
                )
              )
            : null
        );
      });

      const tabBar = h(
        'div',
        { className: 'dsh-au-model-shortcut-tabs', role: 'tablist', 'aria-label': '模型使用管理分类' },
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': activeTab === 'slots',
          'data-ms-tab': 'slots',
          className: `dsh-au-model-shortcut-tab${activeTab === 'slots' ? ' is-active' : ''}`,
          onClick: () => setActiveTab('slots'),
        }, `快捷槽位 (${configuredCount}/${MODEL_SHORTCUT_SLOT_COUNT})`),
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': activeTab === 'tiers',
          'data-ms-tab': 'tiers',
          className: `dsh-au-model-shortcut-tab${activeTab === 'tiers' ? ' is-active' : ''}`,
          onClick: () => setActiveTab('tiers'),
        }, '家族三档与默认')
      );

      return h(
        'section',
        { className: `dsh-au-settings-group dsh-au-model-shortcut-group${compact ? ' is-compact' : ''}`, 'aria-labelledby': titleId },
        !compact ? h('h3', { id: titleId }, '模型快捷切换') : null,
        tabBar,
        ...(activeTab === 'tiers'
          ? [h(FamilyTiersManagerPanel, { key: 'family-tiers', catalog, catalogLoading, compact })]
          : [
        !compact ? h(
          'div',
          { key: 'hero', className: 'dsh-au-settings-row dsh-au-model-shortcut-hero' },
          h(
            'div',
            { className: 'dsh-au-settings-desc' },
            h('span', { className: 'dsh-au-settings-title' }, '启用模型快捷切换'),
            h('p', { className: 'dsh-au-settings-subtitle' }, '按绑定键打开列表，再用数字键选择；配置保存到项目，不实时广播、不自动提交。')
          ),
          h(
            'button',
            {
              type: 'button',
              role: 'switch',
              className: 'dsh-au-switch',
              'aria-checked': shortcutState.enabled,
              'aria-labelledby': titleId,
              disabled: controlsDisabled,
              onClick: () => void savePatch({ enabled: !shortcutState.enabled }),
            },
            h('span', { className: 'dsh-au-switch-knob', 'aria-hidden': 'true' })
          )
        ) : null,
        !compact ? h(
          'div',
          { key: 'trigger', className: 'dsh-au-model-shortcut-trigger-card' },
          h(
            'div',
            { className: 'dsh-au-model-shortcut-trigger-main' },
            h('span', { className: 'dsh-au-model-shortcut-trigger-label' }, '触发按键'),
            h(
              'kbd',
              { className: `dsh-au-kbd dsh-au-model-shortcut-trigger-kbd${recording ? ' recording' : ''}` },
              recording ? '请按下快捷键组合…' : describeShortcutBinding(binding)
            ),
            h('span', { className: 'dsh-au-settings-hint' }, '其他快捷键仍按原方式保存在当前浏览器。')
          ),
          h(
            'div',
            { className: 'dsh-au-shortcut-footer dsh-au-model-shortcut-trigger-actions' },
            h('button', {
              type: 'button',
              className: `dsh-au-btn${recording ? ' primary' : ''}`,
              disabled: controlsDisabled,
              onClick: () => {
                setMessage('');
                setRecording(!recording);
              },
            }, recording ? '取消录入' : '修改触发键'),
            h('button', {
              type: 'button',
              className: 'dsh-au-btn',
              disabled: controlsDisabled || !binding,
              onClick: () => void savePatch({ binding: null }),
            }, '清除'),
            h('button', {
              type: 'button',
              className: 'dsh-au-btn',
              disabled: controlsDisabled || isDefaultModelShortcutBinding(binding),
              onClick: () => void savePatch({ binding: DEFAULT_MODEL_SHORTCUT_BINDING }),
            }, '恢复默认')
          )
        ) : null,
        h('div', { key: 'meta', className: 'dsh-au-model-shortcut-meta-header' },
          h('p', { className: 'dsh-au-settings-hint' },
            catalogLoading
              ? [h('span', { key: 'dot', className: 'dsh-au-model-shortcut-pulse-dot', 'aria-hidden': 'true' }), ' 正在读取当前模型目录…']
              : (compact
                  ? `已配置 ${configuredCount}/${MODEL_SHORTCUT_SLOT_COUNT} 个位置${unavailableCount ? ` · ${unavailableCount} 个不可用` : ''}`
                  : `可配置 ${MODEL_SHORTCUT_SLOT_COUNT} 个位置${unavailableCount ? `；${unavailableCount} 个已有模型当前不可用` : ''}。`)
          ),
          h('button', {
            type: 'button',
            className: 'dsh-au-btn dsh-au-model-shortcut-clear-all',
            disabled: controlsDisabled || Boolean(dragState?.saving) || !hasConfiguredSlots,
            title: hasConfiguredSlots ? '清除全部已配置的快捷模型' : '当前没有已配置的快捷模型',
            onClick: () => void savePatch({ slots: Array.from({ length: MODEL_SHORTCUT_SLOT_COUNT }, () => null) }),
          },
            compact && typeof AuManagedIcon === 'function' ? h(AuManagedIcon, { id: 'actionDelete', size: 13 }) : null,
            h('span', null, '一键清除')
          )
        ),
        h('div', { key: 'slots', className: 'dsh-au-model-shortcut-slots' }, rows),
        statusMessage && (!compact || statusTone === 'error')
          ? h('p', { key: 'status', className: 'dsh-au-model-shortcut-status', 'data-tone': statusTone, role: statusTone === 'error' ? 'alert' : 'status' }, statusMessage)
          : null,
          ])
      );
    }

    async function persistModelShortcutPatch(patch, setSaving, setMessage, { closePopup = true } = {}) {
      setSaving(true);
      setMessage('');
      try {
        await saveModelShortcuts(patch, { closePopup });
        setMessage('已保存到项目配置');
        return true;
      } catch (error) {
        setMessage(error?.message || '保存模型快捷切换配置失败，请稍后重试');
        return false;
      } finally {
        setSaving(false);
      }
    }

    /** 设置页外层清爽入口：单行开关 + 「配置快捷模型」按钮打开独立弹窗（内部复用 ModelShortcutSettingsGroup）。 */
    function ModelShortcutSettingsSection() {
      const shortcutState = useModelShortcuts();
      const [modalOpen, setModalOpen] = useState(false);
      const [saving, setSaving] = useState(false);
      const [message, setMessage] = useState('');
      const titleId = 'dsh-au-model-shortcuts-section-title';

      useEffect(() => {
        void loadModelShortcuts().catch(() => {});
      }, []);

      useEffect(() => {
        if (!modalOpen) return undefined;
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && !shortcutStore.recording) {
            event.preventDefault();
            setModalOpen(false);
          }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [modalOpen]);

      useEffect(() => {
        const onOpen = (event) => {
          if (event.detail?.anchor !== 'modelShortcuts') return;
          setModalOpen(true);
        };
        window.addEventListener('dsh-au-open-settings-modal', onOpen);
        return () => window.removeEventListener('dsh-au-open-settings-modal', onOpen);
      }, []);

      const binding = shortcutState.binding === undefined ? DEFAULT_MODEL_SHORTCUT_BINDING : shortcutState.binding;
      const savedSlots = normalizeModelShortcutSlots(shortcutState.slots);
      const configuredCount = savedSlots.filter(Boolean).length;
      const controlsDisabled = !shortcutState.loaded || shortcutState.busy || saving;
      const triggerText = describeShortcutBinding(binding);
      const hintText = `已配置 ${configuredCount}/${MODEL_SHORTCUT_SLOT_COUNT} 个槽位 · 触发键：${triggerText}${message ? ` · ${message}` : ''}`;

      return h(
        'section',
        { className: 'dsh-au-settings-group', 'aria-labelledby': titleId },
        h('h3', { id: titleId }, '模型快捷切换'),
        h(SettingsItem, {
          title: '启用模型快捷切换',
          description: '按触发键打开模型列表，再用数字键 1~9 快速切换当前对话模型与推理强度。',
          hint: hintText,
          control: h(
            'button',
            {
              type: 'button',
              role: 'switch',
              className: 'dsh-au-switch',
              'aria-checked': shortcutState.enabled,
              'aria-labelledby': titleId,
              disabled: controlsDisabled,
              onClick: () => { void persistModelShortcutPatch({ enabled: !shortcutState.enabled }, setSaving, setMessage); },
            },
            h('span', { className: 'dsh-au-switch-knob', 'aria-hidden': 'true' })
          ),
          actions: h(
            'button',
            {
              type: 'button',
              className: 'dsh-au-btn',
              onClick: () => setModalOpen(true),
            },
            `配置快捷模型 (${configuredCount}/${MODEL_SHORTCUT_SLOT_COUNT})`
          ),
        }),
        modalOpen
          ? portalSettingsModal(h(
              'div',
              {
                className: 'dsh-au-modal-mask dsh-au-modal-mask-above',
                onClick: (e) => { if (e.target === e.currentTarget && !shortcutStore.recording) setModalOpen(false); },
              },
              h(
                'div',
                { className: 'dsh-au-cloud-sync-modal dsh-au-model-shortcut-modal', role: 'dialog', 'aria-modal': 'true' },
                h(
                  'div',
                  { className: 'dsh-au-cloud-sync-modal-header' },
                  h(
                    'div',
                    null,
                    h('h3', null, '模型使用管理（快捷槽位与家族三档）'),
                    h('p', null, '配置 1~9 号快捷切换模型、触发键，以及按家族划分的轻/中/重三档与新对话默认模型。')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-au-cloud-sync-modal-close',
                      onClick: () => setModalOpen(false),
                      title: '关闭弹窗',
                    },
                    '×'
                  )
                ),
                h(
                  'div',
                  { className: 'dsh-au-cloud-sync-list dsh-au-model-shortcut-modal-body' },
                  h(ModelShortcutSettingsGroup)
                ),
                h(
                  'div',
                  { className: 'dsh-au-cloud-sync-modal-footer' },
                  h('div', { className: 'dsh-au-cloud-sync-modal-footer-left' }),
                  h(
                    'div',
                    { className: 'dsh-au-cloud-sync-modal-footer-right' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dsh-au-btn dsh-au-btn-primary',
                        onClick: () => setModalOpen(false),
                      },
                      '完成'
                    )
                  )
                )
              )
            ))
          : null
      );
    }

    const modelShortcutSettingsHelpers = {
      ModelShortcutSettingsGroup,
      ModelShortcutSettingsSection,
      FamilyTiersManagerPanel,
      normalizeModelShortcutSlots,
      modelShortcutSelectionKey,
      moveModelShortcutSlot,
      modelShortcutSlotsEqual,
      groupModelShortcutOptions,
    };
