/**
 * 通用模型管理视图与多厂商聚合渲染基座（开源零私有硬编码）：
 * 任意工作台扩展在 extension.json 声明 workbenchGroup: "models" 并从 useExtension 返回
 * 声明式 modelManager 对象，即可自动纳入单一「模型管理」总入口并复用全套 Au 设计系统视觉与交互。
 */
    const MODEL_MANAGER_STATUS_META = {
      synced: { label: '已接入', tone: 'ok' },
      remote_only: { label: '待导入', tone: 'info' },
      local_only: { label: '仅本地', tone: 'warn' },
    };

    const resolveModelManagerStatus = (status) => MODEL_MANAGER_STATUS_META[status] || { label: String(status || '未知'), tone: 'muted' };

    /** 顶部多厂商切换栏：展示每个已声明 workbenchGroup="models" 扩展的图标、在线点与计数。 */
    function ModelManagerProviderBar({ providers, activeId, runtimes, onSelect }) {
      const list = Array.isArray(providers) ? providers : [];
      if (list.length === 0) return null;
      return h(
        'div',
        {
          className: 'dsh-au-mm-provider-bar',
          role: 'tablist',
          'aria-label': '选择模型厂商',
          onWheel: (e) => {
            const el = e?.currentTarget;
            if (!el || el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
              e.preventDefault();
            }
          },
        },
        list.map((ext) => {
          const rt = runtimes?.[ext.id] || null;
          const selected = ext.id === activeId;
          const label = ext.providerMeta?.shortTitle || ext.title || ext.id;
          const status = rt?.modelManager?.providerStatus || 'unknown';
          const badge = rt?.badge !== undefined && rt?.badge !== null && rt?.badge !== '' && rt?.badge !== '—'
            ? String(rt.badge)
            : '';
          return h(
            'button',
            {
              key: ext.id,
              type: 'button',
              role: 'tab',
              'aria-selected': selected,
              'data-model-provider': ext.id,
              className: `dsh-au-mm-provider-pill${selected ? ' is-active' : ''}`,
              title: ext.providerMeta?.subtitle || ext.title,
              onClick: () => onSelect && onSelect(ext.id),
            },
            h('span', { className: `dsh-au-mm-dot is-${status}`, 'aria-hidden': true }),
            ext.iconSvg
              ? h('span', { className: 'dsh-au-mm-provider-icon', dangerouslySetInnerHTML: { __html: ext.iconSvg } })
              : null,
            h('span', { className: 'dsh-au-mm-provider-name' }, label),
            badge ? h('span', { className: 'dsh-au-mm-provider-count' }, badge) : null
          );
        })
      );
    }

    /** 通用模型管理中心区：顶部槽位与主操作、提示条、可选额度进度卡、单搜索与状态筛选、模型列表。 */
    function ModelManagerCenter({ spec }) {
      if (!spec || typeof spec !== 'object') return null;
      const slots = Array.isArray(spec.slots) ? spec.slots : [];
      const metaBadges = Array.isArray(spec.metaBadges) ? spec.metaBadges : [];
      const actions = Array.isArray(spec.actions) ? spec.actions : [];
      const notices = Array.isArray(spec.notices) ? spec.notices.filter((n) => n && n.text) : [];
      const quotas = Array.isArray(spec.quotas) ? spec.quotas : [];
      const models = Array.isArray(spec.models) ? spec.models : [];
      const counts = spec.statusCounts || {};
      const statusOptions = [
        ['all', counts.all !== undefined ? `全部 ${counts.all}` : '全部'],
        ['synced', counts.synced !== undefined ? `已接入 ${counts.synced}` : '已接入'],
        ['remote_only', counts.remote_only !== undefined ? `待导入 ${counts.remote_only}` : '待导入'],
        ['local_only', counts.local_only !== undefined ? `仅本地 ${counts.local_only}` : '仅本地'],
      ];
      const extraFilter = spec.extraFilter && Array.isArray(spec.extraFilter.options) && spec.extraFilter.options.length > 0
        ? spec.extraFilter
        : null;

      return h('div', { className: 'dsh-au-mm-stack' }, [
        (slots.length > 0 || metaBadges.length > 0 || spec.summaryText || actions.length > 0)
          ? h('div', { key: 'bar', className: 'dsh-au-mm-toolbar' }, [
            h('div', { key: 'left', className: 'dsh-au-mm-toolbar-left' }, [
              ...slots.map((slot) => h('button', {
                key: `slot-${slot.id}`,
                type: 'button',
                className: `dsh-au-mm-slot-btn${slot.active ? ' is-active' : ''}`,
                disabled: Boolean(slot.disabled),
                title: slot.title || '',
                onClick: () => slot.onClick && slot.onClick(),
              }, [
                h('span', { key: 'dot', className: `dsh-au-mm-dot ${slot.configured ? 'is-online' : 'is-offline'}` }),
                h('span', { key: 'lbl' }, slot.label),
              ])),
              ...metaBadges.map((badge) => h('span', {
                key: `meta-${badge.id}`,
                className: 'dsh-au-mm-meta-badge',
                title: badge.title || '',
              }, [
                badge.tone ? h('span', { key: 'dot', className: `dsh-au-mm-dot is-${badge.tone === 'ok' ? 'online' : (badge.tone === 'info' ? 'loading' : 'offline')}` }) : null,
                h('span', { key: 'tx' }, badge.label),
              ])),
              spec.summaryText ? h('span', { key: 'summary', className: 'dsh-au-mm-summary' }, spec.summaryText) : null,
            ]),
            actions.length > 0 ? h('div', { key: 'acts', className: 'dsh-au-mm-toolbar-acts' }, actions.map((act) => h('button', {
              key: act.id,
              type: 'button',
              className: `dsh-au-btn${act.primary ? ' dsh-au-btn-primary' : ''}`,
              disabled: Boolean(act.disabled),
              title: act.title || '',
              onClick: () => act.onClick && act.onClick(),
            }, act.label))) : null,
          ])
          : null,

        ...notices.map((n, idx) => h('div', {
          key: `notice-${n.id || idx}`,
          className: `dsh-au-mm-notice is-${n.tone || 'ok'}`,
          role: n.tone === 'err' ? 'alert' : 'status',
        }, n.text)),

        quotas.length > 0 ? h('div', { key: 'quotas', className: 'dsh-au-mm-quota-grid' }, quotas.map((q) => {
          const pct = Math.max(0, Math.min(100, Number(q.percent) || 0));
          const tone = q.tone || 'info';
          return h('div', { key: q.id || q.title, className: 'dsh-au-mm-quota-card' }, [
            h('div', { key: 'h', className: 'dsh-au-mm-quota-head' }, [
              h('span', { key: 't', className: 'dsh-au-mm-quota-title' }, q.title),
              h('span', { key: 'v', className: 'dsh-au-mm-quota-val' }, q.valueText || '—'),
            ]),
            h('div', { key: 'tr', className: 'dsh-au-mm-track' }, h('div', { className: `dsh-au-mm-fill is-${tone}`, style: { width: `${pct}%` } })),
            (q.subLeft || q.subRight) ? h('div', { key: 'sub', className: 'dsh-au-mm-quota-sub' }, [
              h('span', { key: 'l' }, q.subLeft || ''),
              h('span', { key: 'r' }, q.subRight || ''),
            ]) : null,
          ]);
        })) : null,

        h('div', { key: 'filter', className: 'dsh-au-mm-filter' }, [
          typeof spec.onSearchChange === 'function' ? h('input', {
            key: 'search',
            className: 'dsh-au-mm-search',
            placeholder: spec.searchPlaceholder || '筛选模型 ID / 名称...',
            value: spec.search || '',
            onChange: (e) => spec.onSearchChange(e.target.value),
          }) : null,
          typeof spec.onStatusFilterChange === 'function' ? h('div', { key: 'status', className: 'dsh-au-mm-filter-group' }, statusOptions.map(([val, text]) => h('button', {
            key: val,
            type: 'button',
            className: `dsh-au-wb-pill ${spec.statusFilter === val ? 'sel' : ''}`,
            'data-mm-status-filter': val,
            onClick: () => spec.onStatusFilterChange(val),
          }, text))) : null,
          extraFilter ? h('div', { key: 'extra', className: 'dsh-au-mm-filter-group' }, extraFilter.options.map((opt) => h('button', {
            key: opt.value,
            type: 'button',
            className: `dsh-au-wb-pill ${extraFilter.value === opt.value ? 'sel' : ''}`,
            onClick: () => extraFilter.onChange && extraFilter.onChange(opt.value),
          }, opt.label))) : null,
        ]),

        h('div', { key: 'list', className: 'dsh-au-mm-list' }, models.length > 0 ? models.map((m) => {
          const st = resolveModelManagerStatus(m.status);
          const badges = Array.isArray(m.badges) ? m.badges.filter((b) => b && b.label) : [];
          return h('div', {
            key: m.id,
            className: `dsh-au-mm-row${m.selected ? ' is-selected' : ''}`,
            'data-mm-row': m.id,
            onClick: () => m.onSelect && m.onSelect(),
          }, [
            h('div', { key: 'main', className: 'dsh-au-mm-row-main' }, [
              h('div', { key: 'head', className: 'dsh-au-mm-row-head' }, [
                h('div', { key: 'name', className: 'dsh-au-mm-row-name', title: m.name }, m.name),
                badges.length > 0 ? h('div', { key: 'badges', className: 'dsh-au-mm-badges' }, badges.map((b, bIdx) => h('span', {
                  key: b.id || `${b.label}-${bIdx}`,
                  className: `dsh-au-mm-badge is-${b.tone || 'muted'}`,
                  title: b.title || b.label,
                }, b.label))) : null,
              ]),
              m.subtitle ? h('div', { key: 'sub', className: 'dsh-au-mm-row-id', title: m.subtitle }, m.subtitle) : null,
            ]),
            (m.specPrimary || m.specSecondary) ? h('div', { key: 'spec', className: 'dsh-au-mm-row-spec' }, [
              m.specPrimary ? h('div', { key: 'p' }, m.specPrimary) : null,
              m.specSecondary ? h('div', { key: 's', className: 'dsh-au-mm-row-spec-sub' }, m.specSecondary) : null,
            ]) : null,
            h('div', { key: 'st', className: 'dsh-au-mm-row-status' }, h('span', { className: `dsh-au-mm-tag is-${st.tone}` }, st.label)),
            h('div', { key: 'acts', className: 'dsh-au-mm-row-acts', onClick: (e) => e.stopPropagation() }, [
              m.primaryAction ? h('button', {
                key: 'ed',
                type: 'button',
                className: 'dsh-au-mm-mini',
                disabled: Boolean(m.primaryAction.disabled),
                onClick: () => m.primaryAction.onClick && m.primaryAction.onClick(),
              }, m.primaryAction.label) : null,
              m.deleteAction ? h('button', {
                key: 'del',
                type: 'button',
                className: `dsh-au-mm-mini ${m.deleteAction.confirming ? 'is-confirm' : 'is-danger'}`,
                disabled: Boolean(m.deleteAction.disabled),
                onClick: () => m.deleteAction.onClick && m.deleteAction.onClick(),
              }, m.deleteAction.label) : null,
            ]),
          ]);
        }) : h('div', { className: 'dsh-au-mm-empty' }, spec.loading ? '正在加载模型列表…' : (spec.emptyText || '没有匹配的模型'))),
      ]);
    }

    function renderModelManagerField(field, idx) {
      if (!field || typeof field !== 'object') return null;
      if (field.type === 'row2' && Array.isArray(field.items)) {
        return h('div', { key: field.key || `row2-${idx}`, className: 'dsh-au-mm-row2' }, field.items.map((sub, subIdx) => renderModelManagerField(sub, `${idx}-${subIdx}`)));
      }
      if (field.type === 'tiers' && Array.isArray(field.rows)) {
        return h('div', { key: field.key || `tiers-${idx}`, className: 'dsh-au-mm-field' }, [
          field.label ? h('label', { key: 'lbl', className: 'dsh-au-mm-label' }, field.label) : null,
          h('div', { key: 'rows', className: 'dsh-au-mm-tiers' }, field.rows.map((row) => {
            const checked = Boolean(row.checked);
            const efforts = Array.isArray(row.effortOptions) ? row.effortOptions : [];
            return h('div', {
              key: row.id || row.label,
              className: `dsh-au-mm-tier-row${checked ? ' is-checked' : ''}`,
            }, [
              h('button', {
                key: 'tog',
                type: 'button',
                role: 'checkbox',
                'aria-checked': checked,
                className: `dsh-au-mm-tier-toggle${checked ? ' is-checked' : ''}`,
                disabled: Boolean(row.disabled),
                title: row.title || '',
                onClick: () => row.onToggle && row.onToggle(),
              }, [
                h('span', { key: 'dot', className: 'dsh-au-mm-tier-dot', 'aria-hidden': true }, checked ? '✓' : ''),
                h('span', { key: 't', className: 'dsh-au-mm-tier-label' }, row.label),
                row.subLabel ? h('span', { key: 's', className: 'dsh-au-mm-tier-sub' }, row.subLabel) : null,
              ]),
              checked && efforts.length > 0
                ? h('div', { key: 'efs', className: 'dsh-au-mm-tier-efforts' }, efforts.map((ef) => h('button', {
                  key: ef,
                  type: 'button',
                  className: `dsh-au-mm-tier-ef${row.effort === ef ? ' is-active' : ''}`,
                  disabled: Boolean(row.disabled),
                  onClick: () => row.onEffortChange && row.onEffortChange(ef),
                }, ef)))
                : (row.currentText ? h('span', { key: 'cur', className: 'dsh-au-mm-tier-cur', title: row.currentText }, row.currentText) : null),
            ]);
          })),
          field.hint ? h('div', { key: 'hint', className: 'dsh-au-mm-insp-hint' }, field.hint) : null,
        ]);
      }
      if (field.type === 'toggle') {
        const checked = Boolean(field.checked);
        return h('div', { key: field.key || `toggle-${idx}`, className: 'dsh-au-mm-field' }, [
          field.label ? h('label', { key: 'lbl', className: 'dsh-au-mm-label' }, field.label) : null,
          h('button', {
            key: 'btn',
            type: 'button',
            role: 'switch',
            'aria-checked': checked,
            className: `dsh-au-mm-toggle-btn${checked ? ' is-checked' : ''}`,
            disabled: Boolean(field.disabled),
            onClick: () => field.onToggle && field.onToggle(),
          }, [
            h('span', { key: 'dot', className: 'dsh-au-mm-tier-dot', 'aria-hidden': true }, checked ? '✓' : ''),
            h('span', { key: 'tx' }, field.text || (checked ? '已开启' : '未开启')),
          ]),
          field.hint ? h('div', { key: 'hint', className: 'dsh-au-mm-insp-hint' }, field.hint) : null,
        ]);
      }
      if (field.type === 'checks' && Array.isArray(field.options)) {
        return h('div', { key: field.key || `checks-${idx}`, className: 'dsh-au-mm-field' }, [
          field.label ? h('label', { key: 'lbl', className: 'dsh-au-mm-label' }, field.label) : null,
          h('div', { key: 'opts', className: 'dsh-au-mm-checks' }, field.options.map((opt) => h('label', {
            key: opt.value,
            className: `dsh-au-mm-check${opt.checked ? ' is-checked' : ''}`,
          }, [
            h('input', {
              key: 'cb',
              type: 'checkbox',
              checked: Boolean(opt.checked),
              disabled: Boolean(opt.disabled),
              onChange: () => opt.onToggle && opt.onToggle(),
            }),
            h('span', { key: 'tx' }, opt.label),
          ]))),
        ]);
      }
      return h('div', { key: field.key || `field-${idx}`, className: 'dsh-au-mm-field' }, [
        field.label ? h('label', { key: 'lbl', className: 'dsh-au-mm-label' }, field.label) : null,
        h('input', {
          key: 'inp',
          type: field.type === 'number' ? 'number' : 'text',
          min: field.min,
          step: field.step,
          className: 'dsh-au-mm-input',
          value: field.value ?? '',
          disabled: Boolean(field.disabled),
          placeholder: field.placeholder || '',
          onChange: (e) => field.onChange && field.onChange(e.target.value),
        }),
      ]);
    }

    /** 通用模型管理右侧检查器：规格摘要卡 + 可折叠长备注 + 分区编辑表单 + 底部固定保存栏。 */
    function ModelManagerInspector({ spec }) {
      const insp = spec?.inspector || null;
      const [noteExpanded, setNoteExpanded] = useState(false);
      const noteKey = `${insp?.title || ''}::${insp?.note || ''}`;
      useEffect(() => {
        setNoteExpanded(false);
      }, [noteKey]);

      if (!insp || !insp.hasSelection) {
        return h('div', { className: 'dsh-au-mm-insp-empty' }, [
          h('div', { key: 't', className: 'dsh-au-mm-insp-empty-title' }, insp?.emptyTitle || '模型详情与配置'),
          h('div', { key: 'd', className: 'dsh-au-mm-insp-empty-desc' }, insp?.emptyDesc || '点击左侧模型即可编辑参数，或新增模型接入本地配置。'),
        ]);
      }

      const st = insp.status ? resolveModelManagerStatus(insp.status) : null;
      const metrics = Array.isArray(insp.metrics) ? insp.metrics : [];
      const fields = Array.isArray(insp.fields) ? insp.fields : [];
      const footerActions = Array.isArray(insp.footerActions) ? insp.footerActions.filter(Boolean) : [];
      const noteText = typeof insp.note === 'string' ? insp.note.trim() : '';
      const isLongNote = noteText.length > 72;

      return h('div', { className: 'dsh-au-mm-insp' }, [
        h('div', { key: 'head', className: 'dsh-au-insp-head' }, [
          h('span', { key: 'name', className: 'dsh-au-insp-name', title: insp.title || '' }, insp.title || ''),
          st ? h('span', { key: 'tag', className: `dsh-au-mm-tag is-${st.tone}` }, st.label) : null,
        ]),

        metrics.length > 0 ? h('div', { key: 'metrics', className: 'dsh-au-mm-kv' }, metrics.map((item, idx) => h('div', { key: idx, className: 'dsh-au-mm-kv-box' }, [
          h('div', { key: 'k', className: 'dsh-au-mm-kv-k' }, item.label),
          h('div', { key: 'v', className: 'dsh-au-mm-kv-v' }, item.value),
        ]))) : null,

        noteText ? h('div', { key: 'note', className: 'dsh-au-mm-note-box' }, [
          h('div', { key: 'text', className: `dsh-au-mm-note-text${isLongNote && !noteExpanded ? ' is-clamped' : ''}` }, noteText),
          isLongNote ? h('button', {
            key: 'toggle',
            type: 'button',
            className: 'dsh-au-mm-note-toggle',
            'aria-expanded': noteExpanded,
            onClick: () => setNoteExpanded((prev) => !prev),
          }, noteExpanded ? '收起说明' : '展开说明') : null,
        ]) : null,

        h('div', { key: 'form', className: 'dsh-au-mm-form' }, fields.map((f, i) => renderModelManagerField(f, i))),

        insp.error ? h('div', { key: 'err', className: 'dsh-au-mm-notice is-err', role: 'alert' }, insp.error) : null,

        (footerActions.length > 0 || insp.footerHint) ? h('div', { key: 'foot', className: 'dsh-au-mm-insp-foot' }, [
          footerActions.length > 0 ? h('div', { key: 'acts', className: 'dsh-au-mm-insp-acts' }, footerActions.map((act) => h('button', {
            key: act.id,
            type: 'button',
            className: `dsh-au-btn${act.primary ? ' dsh-au-btn-primary' : ''}${act.danger ? (act.confirming ? ' dsh-au-mm-danger-confirm' : ' dsh-au-mm-danger') : ''}`,
            disabled: Boolean(act.disabled),
            onClick: () => act.onClick && act.onClick(),
          }, act.label))) : null,
          insp.footerHint ? h('div', { key: 'hint', className: 'dsh-au-mm-insp-hint' }, insp.footerHint) : null,
        ]) : null,
      ]);
    }
