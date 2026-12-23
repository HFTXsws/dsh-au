/**
 * Au 设计系统通用下拉选择器（替代丑陋的浏览器原生 <select>）：
 * 1. 触发按钮复用 --au-surface-input / --au-border-input / --au-ui-radius-field 与线性箭头；
 * 2. 浮层菜单通过 Portal 挂载到 document.body，按视口空间自动向上/向下展开，不被弹窗 overflow 裁切；
 * 3. 支持平铺 options 与按供应商分组 groups，选项数 >= 12 时自动附带快速检索框。
 */
    function AuSelect({
      value = '',
      onChange,
      options = [],
      groups = null,
      emptyOption = null,
      placeholder = '请选择…',
      disabled = false,
      className = '',
      id,
      title,
      compact = false,
      searchable = 'auto',
      'aria-label': ariaLabel,
      'aria-describedby': ariaDescribedby,
    }) {
      const [open, setOpen] = useState(false);
      const [query, setQuery] = useState('');
      const [menuStyle, setMenuStyle] = useState(null);
      const triggerRef = useRef(null);
      const menuRef = useRef(null);
      const searchRef = useRef(null);

      const allFlatOptions = useMemo(() => {
        const list = [];
        if (emptyOption) list.push(emptyOption);
        if (Array.isArray(groups)) {
          for (const g of groups) {
            for (const opt of (g?.options || [])) list.push(opt);
          }
        } else if (Array.isArray(options)) {
          for (const opt of options) list.push(opt);
        }
        return list;
      }, [emptyOption, groups, options]);

      const selectedOpt = useMemo(
        () => allFlatOptions.find((opt) => String(opt?.value ?? '') === String(value ?? '')) || null,
        [allFlatOptions, value]
      );

      const showSearch = searchable === true || (searchable === 'auto' && allFlatOptions.length >= 12);
      const kw = query.trim().toLowerCase();

      const computeMenuStyle = useCallback(() => {
        const el = triggerRef.current;
        if (!el || typeof el.getBoundingClientRect !== 'function' || typeof window === 'undefined') return null;
        const rect = el.getBoundingClientRect();
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 800;
        const width = Math.min(Math.max(rect.width, compact ? 132 : 200), vw - 16);
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        const spaceBelow = vh - rect.bottom - 10;
        const spaceAbove = rect.top - 10;
        const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
        const maxHeight = Math.max(140, Math.min(300, (openUp ? spaceAbove : spaceBelow) - 8));
        return {
          left: `${Math.round(left)}px`,
          width: `${Math.round(width)}px`,
          ...(openUp
            ? { bottom: `${Math.round(vh - rect.top + 4)}px` }
            : { top: `${Math.round(rect.bottom + 4)}px` }),
          maxHeight: `${Math.round(maxHeight)}px`,
        };
      }, [compact]);

      const updatePosition = useCallback(() => {
        const next = computeMenuStyle();
        if (next) setMenuStyle(next);
      }, [computeMenuStyle]);

      const closeMenu = useCallback(() => {
        setOpen(false);
        setMenuStyle(null);
      }, []);

      useEffect(() => {
        if (!open) {
          setQuery('');
          return undefined;
        }
        updatePosition();
        if (showSearch && searchRef.current?.focus) {
          try { searchRef.current.focus({ preventScroll: true }); } catch { searchRef.current.focus(); }
        }
        const onDocDown = (e) => {
          const target = e?.target;
          if (triggerRef.current && triggerRef.current.contains && triggerRef.current.contains(target)) return;
          if (menuRef.current && menuRef.current.contains && menuRef.current.contains(target)) return;
          closeMenu();
        };
        const onKeyDown = (e) => {
          if (e?.key === 'Escape') {
            e.preventDefault?.();
            e.stopPropagation?.();
            e.stopImmediatePropagation?.();
            closeMenu();
            triggerRef.current?.focus?.();
          }
        };
        const onReposition = () => updatePosition();
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('mousedown', onDocDown, true);
          document.addEventListener('keydown', onKeyDown, true);
        }
        if (typeof window !== 'undefined' && window.addEventListener) {
          window.addEventListener('resize', onReposition);
          window.addEventListener('scroll', onReposition, true);
        }
        return () => {
          if (typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('mousedown', onDocDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
          }
          if (typeof window !== 'undefined' && window.removeEventListener) {
            window.removeEventListener('resize', onReposition);
            window.removeEventListener('scroll', onReposition, true);
          }
        };
      }, [open, showSearch, updatePosition, closeMenu]);

      const pickValue = (nextVal) => {
        closeMenu();
        if (typeof onChange === 'function') {
          onChange({ target: { value: nextVal } }, nextVal);
        }
      };

      const matchOpt = (opt) => {
        if (!kw) return true;
        return `${opt?.label || ''} ${opt?.value || ''} ${opt?.sublabel || ''}`.toLowerCase().includes(kw);
      };

      const renderOptionBtn = (opt, keyPrefix) => {
        const optVal = String(opt?.value ?? '');
        const isSel = optVal === String(value ?? '');
        const isDisabled = Boolean(opt?.disabled);
        return h(
          'button',
          {
            key: `${keyPrefix}-${optVal}`,
            type: 'button',
            role: 'option',
            'aria-selected': isSel,
            disabled: isDisabled,
            className: `dsh-au-select-opt${isSel ? ' is-selected' : ''}${isDisabled ? ' is-disabled' : ''}`,
            onClick: () => { if (!isDisabled) pickValue(optVal); },
          },
          h('span', { className: 'dsh-au-select-opt-text', title: opt?.label || optVal }, opt?.label || optVal),
          isSel
            ? h('svg', { className: 'dsh-au-select-check', width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
                h('polyline', { points: '20 6 9 17 4 12' })
              )
            : null
        );
      };

      const displayLabel = selectedOpt ? (selectedOpt.label || selectedOpt.value) : placeholder;
      const isPlaceholder = !selectedOpt || (emptyOption && String(value ?? '') === String(emptyOption.value ?? ''));

      const menuNode = open && menuStyle
        ? h(
            'div',
            {
              ref: menuRef,
              role: 'listbox',
              'aria-label': ariaLabel || '选项列表',
              className: `dsh-au-select-menu${compact ? ' is-compact' : ''}`,
              style: menuStyle,
              onMouseDown: (e) => e.stopPropagation?.(),
            },
            showSearch
              ? h('div', { className: 'dsh-au-select-search-wrap' },
                  h('input', {
                    ref: searchRef,
                    type: 'text',
                    className: 'dsh-au-select-search',
                    placeholder: '筛选选项…',
                    value: query,
                    onChange: (e) => setQuery(e.target.value),
                  })
                )
              : null,
            h(
              'div',
              { className: 'dsh-au-select-list' },
              emptyOption && matchOpt(emptyOption) ? renderOptionBtn(emptyOption, 'empty') : null,
              Array.isArray(groups)
                ? groups.map((grp) => {
                    const matched = (grp?.options || []).filter(matchOpt);
                    if (matched.length === 0) return null;
                    return h(
                      'div',
                      { key: grp.id || grp.label, className: 'dsh-au-select-group' },
                      h('div', { className: 'dsh-au-select-group-label' }, grp.label || grp.id),
                      matched.map((opt) => renderOptionBtn(opt, grp.id || grp.label || 'g'))
                    );
                  })
                : (options || []).filter(matchOpt).map((opt) => renderOptionBtn(opt, 'flat'))
            )
          )
        : null;

      const canPortal = typeof document !== 'undefined' && document.body && typeof ReactDOM?.createPortal === 'function';

      return h(
        React.Fragment,
        null,
        h(
          'button',
          {
            ref: triggerRef,
            id,
            type: 'button',
            role: 'combobox',
            'aria-expanded': open,
            'aria-haspopup': 'listbox',
            'aria-label': ariaLabel,
            'aria-describedby': ariaDescribedby,
            'data-au-select': 'true',
            disabled: Boolean(disabled),
            title: title || displayLabel,
            className: `dsh-au-select-trigger${compact ? ' is-compact' : ''}${open ? ' is-open' : ''}${isPlaceholder ? ' is-placeholder' : ''}${className ? ` ${className}` : ''}`,
            onClick: () => {
              if (disabled) return;
              if (open) {
                closeMenu();
                return;
              }
              const nextStyle = computeMenuStyle();
              setMenuStyle(nextStyle);
              setOpen(true);
            },
          },
          h('span', { className: 'dsh-au-select-val' }, displayLabel),
          h('svg', { className: 'dsh-au-select-caret', width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('polyline', { points: '6 9 12 15 18 9' })
          )
        ),
        menuNode ? (canPortal ? ReactDOM.createPortal(menuNode, document.body) : menuNode) : null
      );
    }
