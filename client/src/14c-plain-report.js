    // 结构化可展开细节汇报卡片：au-report 与 au-steps 围栏轻量解析与交互卡片渲染。
    const plainReportClient = (() => {
        'use strict';

        const STYLE_ID = 'dsh-au-plain-report-style';

        function ensureStyles() {
            if (typeof document === 'undefined') return () => {};
            let style = document.getElementById(STYLE_ID);
            if (!style && typeof document.createElement === 'function') {
                style = document.createElement('style');
                style.id = STYLE_ID;
                (document.head || document.documentElement)?.appendChild?.(style);
            }
            if (style) {
                style.textContent = `
                  .dsh-au-pr-card {
                    margin: 0;
                    border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.24));
                    border-radius: 12px;
                    background: var(--dsw-alias-bg-layer-1, #ffffff);
                    color: var(--dsw-alias-label-primary, #111827);
                    box-shadow: 0 2px 10px -2px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.04);
                    overflow: hidden;
                    font-size: var(--dsh-content-font-size, 15px);
                    line-height: 1.65;
                    user-select: text;
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-card {
                    background: var(--dsw-alias-bg-layer-1, #161b26);
                    color: var(--dsw-alias-label-primary, #f1f5f9);
                    border-color: var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.18));
                    box-shadow: 0 4px 16px -4px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.04);
                  }
                  .dsh-au-pr-head {
                    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
                    padding: 10px 14px;
                    border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.16));
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.06));
                  }
                  .dsh-au-pr-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }
                  .dsh-au-pr-badge {
                    display: inline-flex; align-items: center; padding: 0.12em 0.6em; border-radius: 999px;
                    font-size: 0.78em; font-weight: 600; flex-shrink: 0; line-height: 1.4;
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 14%, transparent);
                    color: var(--dsw-alias-state-success-primary, #059669);
                  }
                  .dsh-au-pr-badge.is-readonly {
                    background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 14%, transparent);
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                  }
                  .dsh-au-pr-title {
                    font-size: 1em; font-weight: 600; color: var(--dsw-alias-label-primary, inherit);
                    overflow-wrap: anywhere;
                  }
                  .dsh-au-pr-head-right { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }
                  .dsh-au-pr-toast { font-size: 0.84em; color: var(--dsw-alias-state-success-primary, #059669); }
                  .dsh-au-pr-toggle-all {
                    padding: 0.24em 0.72em; border-radius: 6px; font: inherit; font-size: 0.84em; font-weight: 500; cursor: pointer;
                    border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.28));
                    background: var(--dsw-alias-bg-layer-1, #ffffff);
                    color: var(--dsw-alias-label-secondary, #475569);
                    transition: background-color .14s ease, border-color .14s ease, color .14s ease;
                  }
                  .dsh-au-pr-toggle-all:hover {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.12));
                    color: var(--dsw-alias-label-primary, #111827);
                    border-color: var(--dsw-alias-state-business-primary, #3b82f6);
                  }
                  .dsh-au-pr-list { display: flex; flex-direction: column; }
                  .dsh-au-pr-item + .dsh-au-pr-item {
                    border-top: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.14));
                  }
                  .dsh-au-pr-row {
                    display: flex; flex-direction: column; gap: 4px; width: 100%;
                    padding: 10px 14px; box-sizing: border-box; text-align: left;
                    user-select: text;
                  }
                  .dsh-au-pr-row-head {
                    display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
                    width: 100%; min-width: 0;
                  }
                  .dsh-au-pr-label {
                    flex: 1 1 auto; min-width: 0; font-weight: 600;
                    color: var(--dsw-alias-label-primary, inherit); overflow-wrap: anywhere;
                  }
                  .dsh-au-pr-summary {
                    flex: 1 1 auto; min-width: 0;
                    color: var(--dsw-alias-label-primary, inherit); overflow-wrap: anywhere;
                  }
                  .dsh-au-pr-toggle-btn {
                    flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px;
                    padding: 0.16em 0.56em; border-radius: 6px; font: inherit; font-size: 0.82em;
                    line-height: 1.5; cursor: pointer; user-select: none;
                    border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.24));
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.08));
                    color: var(--dsw-alias-label-secondary, #475569);
                    transition: background-color .14s ease, border-color .14s ease, color .14s ease;
                  }
                  .dsh-au-pr-toggle-btn:hover {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.16));
                    border-color: var(--dsw-alias-state-business-primary, #3b82f6);
                    color: var(--dsw-alias-label-primary, #111827);
                  }
                  .dsh-au-pr-toggle-btn[aria-expanded="true"] {
                    border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 45%, transparent);
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                  }
                  .dsh-au-pr-toggle-btn:focus-visible, .dsh-au-pr-toggle-all:focus-visible, .dsh-au-pr-file-link:focus-visible {
                    outline: 2px solid var(--dsw-alias-state-business-primary, #3b82f6);
                    outline-offset: -2px;
                  }
                  .dsh-au-pr-chevron {
                    display: inline-flex; align-items: center; justify-content: center;
                    width: 1em; height: 1em; flex: 0 0 1em;
                    color: currentColor; transition: transform .16s ease;
                  }
                  .dsh-au-pr-toggle-btn[aria-expanded="true"] .dsh-au-pr-chevron { transform: rotate(90deg); }
                  .dsh-au-pr-details {
                    padding: 9px 14px 11px 16px;
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.06));
                    border-top: 1px dashed var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.16));
                    color: var(--dsw-alias-label-secondary, #475569);
                    font-size: var(--dsh-content-font-size-secondary, 0.93em); line-height: 1.65;
                    user-select: text;
                  }
                  .dsh-au-pr-detail-list {
                    margin: 0; padding-left: 14px; display: flex; flex-direction: column; gap: 5px;
                    border-left: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 32%, transparent);
                    list-style: none;
                  }
                  .dsh-au-pr-detail-item { overflow-wrap: anywhere; }
                  .dsh-au-pr-code {
                    padding: 1px 5px; border-radius: 4px;
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.16));
                    border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.2));
                    font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 0.9em;
                  }
                  .dsh-au-pr-pre {
                    margin: 4px 0 0; padding: 8px 10px; border-radius: 7px; overflow-x: auto;
                    background: var(--dsw-alias-bg-layer-1, rgba(15, 23, 42, 0.05));
                    border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.2));
                    font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 0.88em; line-height: 1.5;
                  }
                  .dsh-au-pr-link, .dsh-au-pr-file-link {
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                    text-decoration: underline; text-underline-offset: 2px;
                  }
                  .dsh-au-pr-file-link {
                    padding: 0; border: 0; background: transparent; font: inherit; cursor: pointer;
                  }
                  .dsh-au-ps-block {
                    margin: 0;
                    padding: 2px 0 2px 14px;
                    border: none;
                    border-left: 2px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.34));
                    background: transparent;
                    box-shadow: none;
                    color: var(--dsw-alias-label-primary, inherit);
                    font-size: var(--dsh-content-font-size, 15px);
                    line-height: 1.65;
                    user-select: text;
                  }
                  .dsh-au-ps-head {
                    display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;
                    margin-bottom: 4px;
                  }
                  .dsh-au-ps-title {
                    font-weight: 600;
                    color: var(--dsw-alias-label-primary, inherit);
                    overflow-wrap: anywhere;
                  }
                  .dsh-au-ps-toast {
                    font-size: 0.84em;
                    color: var(--dsw-alias-state-success-primary, #059669);
                  }
                  .dsh-au-ps-list {
                    margin: 0;
                    padding-left: 1.35em;
                    list-style: decimal;
                  }
                  .dsh-au-ps-item {
                    margin: 2px 0;
                    overflow-wrap: anywhere;
                  }
                  .dsh-au-ps-status {
                    margin-left: 5px;
                    font-weight: 600;
                    user-select: none;
                  }
                  .dsh-au-ps-status.is-done {
                    color: var(--dsw-alias-state-success-primary, #10b981);
                  }
                  .dsh-au-ps-status.is-running {
                    color: var(--dsw-alias-state-business-primary, #3b82f6);
                  }
                  .dsh-au-ps-status.is-error {
                    color: var(--dsw-alias-state-error-primary, #ef4444);
                  }
                  .dsh-au-ps-status.is-pending {
                    color: var(--dsw-alias-label-tertiary, #94a3b8);
                  }
                  @media (prefers-reduced-motion: reduce) {
                    .dsh-au-pr-chevron, .dsh-au-pr-toggle-btn, .dsh-au-pr-toggle-all { transition: none !important; }
                  }
                `;
            }
            return () => {};
        }

        function normalizeMode(raw) {
            const val = String(raw || '').trim().toLowerCase();
            if (val === 'readonly' || val === '只读') return 'readonly';
            return 'done';
        }

        function parseHeaderField(trimmed) {
            const cnIdx = trimmed.indexOf('：');
            const enIdx = trimmed.indexOf(':');
            let sepIdx = -1;
            if (cnIdx > 0 && enIdx > 0) sepIdx = Math.min(cnIdx, enIdx);
            else sepIdx = cnIdx > 0 ? cnIdx : enIdx;
            if (sepIdx <= 0) return null;
            const key = trimmed.slice(0, sepIdx).trim().toLowerCase();
            const value = trimmed.slice(sepIdx + 1).trim();
            if (key === '标题' || key === 'title') return { field: 'title', value };
            if (key === '模式' || key === 'mode') return { field: 'mode', value };
            return null;
        }

        function splitItemContent(rawContent) {
            const content = String(rawContent || '').trim();
            if (!content) return { label: '', summary: '' };
            if (content.startsWith('**')) {
                const closeIdx = content.indexOf('**', 2);
                if (closeIdx > 2) {
                    const label = content.slice(2, closeIdx).trim();
                    const rest = content.slice(closeIdx + 2).trimStart();
                    if (rest.startsWith('：') || rest.startsWith(':')) {
                        return { label, summary: rest.slice(1).trim() };
                    }
                    if (!rest) return { label, summary: '' };
                    return { label, summary: rest };
                }
            }
            const cnIdx = content.indexOf('：');
            if (cnIdx > 0 && cnIdx <= 24) {
                const left = content.slice(0, cnIdx);
                if (!left.includes('`') && !left.includes('[')) {
                    return { label: left.trim(), summary: content.slice(cnIdx + 1).trim() };
                }
            }
            const enIdx = content.indexOf(':');
            if (enIdx > 0 && enIdx <= 24) {
                const left = content.slice(0, enIdx);
                const nextChar = content[enIdx + 1];
                const afterValid = nextChar === undefined || nextChar === ' ' || nextChar === '\t';
                if (afterValid && !left.includes('/') && !left.includes(' ') && !left.includes('`') && !left.includes('[')) {
                    return { label: left.trim(), summary: content.slice(enIdx + 1).trim() };
                }
            }
            return { label: '', summary: content };
        }

        function countIndent(line) {
            let i = 0;
            while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i += 1;
            return i;
        }

        function stripDetailPrefix(trimmed) {
            if (trimmed.startsWith('>')) return trimmed.slice(1).trim();
            if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) return trimmed.slice(2).trim();
            return trimmed;
        }

        function parsePlainReport(code) {
            const normalized = String(code ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const lines = normalized.split('\n');
            let title = '';
            let mode = 'done';
            const items = [];
            let currentItem = null;

            for (const rawLine of lines) {
                if (!rawLine || !rawLine.trim()) continue;
                const indent = countIndent(rawLine);
                const trimmed = rawLine.slice(indent).trimEnd();
                if (!trimmed) continue;

                if (currentItem && (indent >= 2 || (rawLine[0] === '\t' && indent >= 1))) {
                    const detailText = stripDetailPrefix(trimmed);
                    if (detailText) currentItem.details.push(detailText);
                    continue;
                }

                if (currentItem && trimmed.startsWith('>')) {
                    const detailText = trimmed.slice(1).trim();
                    if (detailText) currentItem.details.push(detailText);
                    continue;
                }

                if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    const { label, summary } = splitItemContent(trimmed.slice(2));
                    if (!label && !summary) continue;
                    currentItem = {
                        id: `item-${items.length}`,
                        label,
                        summary,
                        details: [],
                    };
                    items.push(currentItem);
                    continue;
                }

                if (items.length === 0) {
                    const header = parseHeaderField(trimmed);
                    if (header?.field === 'title') title = header.value;
                    else if (header?.field === 'mode') mode = normalizeMode(header.value);
                }
            }

            return {
                valid: items.length > 0,
                title,
                mode,
                items,
                hasAnyDetails: items.some((item) => item.details.length > 0),
            };
        }

        const FILE_ADDRESS_PREFIX = 'dsh-resource://file/';

        function encodeSegment(seg) {
            return encodeURIComponent(String(seg ?? '')).replace(/%3A/gi, ':');
        }

        function encodePath(p) {
            return String(p ?? '').split('/').map(encodeSegment).join('/');
        }

        function stripAngleBrackets(rawTarget) {
            const trimmed = String(rawTarget ?? '').trim();
            if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length > 2) {
                return trimmed.slice(1, -1).trim();
            }
            return trimmed;
        }

        function parseFileLinkTarget(rawTarget) {
            const target = stripAngleBrackets(rawTarget);
            if (!target) return { filePath: '', line: undefined };
            if (isHttpUrl(target) || isUnsafeHref(target)) return { filePath: '', line: undefined };

            const hashMatch = target.match(/#L(\d+)(?:-L?\d+)?$/i);
            if (hashMatch && hashMatch.index > 0) {
                const filePath = target.slice(0, hashMatch.index).trim();
                const lineNum = Number.parseInt(hashMatch[1], 10);
                return {
                    filePath,
                    line: Number.isFinite(lineNum) && lineNum > 0 ? lineNum : undefined,
                };
            }

            // 仅在索引 > 1 时匹配 :line / :start-end，绝不误切 Windows 盘符（如 D:\foo.js）的冒号。
            const colonMatch = target.match(/:(\d+)(?:-\d+)?$/);
            if (colonMatch && colonMatch.index > 1) {
                const filePath = target.slice(0, colonMatch.index).trim();
                const lineNum = Number.parseInt(colonMatch[1], 10);
                return {
                    filePath,
                    line: Number.isFinite(lineNum) && lineNum > 0 ? lineNum : undefined,
                };
            }

            return { filePath: target, line: undefined };
        }

        function normalizePathSegments(slashPath) {
            const raw = String(slashPath ?? '');
            const winPrefixMatch = raw.match(/^([A-Za-z]:)(\/.*)$/);
            const isUnc = raw.startsWith('//');
            const isPosixRoot = !winPrefixMatch && !isUnc && raw.startsWith('/');
            let prefix = '';
            let rest = raw;
            if (winPrefixMatch) {
                prefix = winPrefixMatch[1] + '/';
                rest = winPrefixMatch[2].slice(1);
            } else if (isUnc) {
                prefix = '//';
                rest = raw.slice(2);
            } else if (isPosixRoot) {
                prefix = '/';
                rest = raw.slice(1);
            }
            const out = [];
            for (const part of rest.split('/')) {
                if (!part || part === '.') continue;
                if (part === '..') {
                    if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
                    else if (!prefix) out.push('..');
                } else {
                    out.push(part);
                }
            }
            return prefix + out.join('/');
        }

        function buildSessionFileResourceUrl(sessionId, cwd, resolvedPath) {
            const sid = String(sessionId ?? '').trim();
            let normFile = String(resolvedPath ?? '').trim().replace(/\\/g, '/');
            if (!sid || !normFile) return '';
            const normCwd = String(cwd ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
            const isWinAbs = /^[A-Za-z]:\//.test(normFile);
            const isPosixAbs = normFile.startsWith('/');
            const isUnc = normFile.startsWith('//');

            if (!isWinAbs && !isPosixAbs && !isUnc) {
                normFile = normFile.replace(/^(?:\.\/)+/, '');
                if (normFile.includes('..') && normCwd) {
                    normFile = normalizePathSegments(`${normCwd}/${normFile}`);
                } else if (!normFile.includes('..')) {
                    normFile = normalizePathSegments(normFile);
                }
            } else {
                normFile = normalizePathSegments(normFile);
            }

            let finalPath = normFile;
            if (normCwd) {
                const isWinCwd = /^[A-Za-z]:\//.test(normCwd);
                if (isWinCwd) {
                    const lowerFile = finalPath.toLowerCase();
                    const lowerCwdPrefix = `${normCwd.toLowerCase()}/`;
                    if (lowerFile.startsWith(lowerCwdPrefix)) {
                        finalPath = finalPath.slice(normCwd.length + 1);
                    }
                } else {
                    const cwdPrefix = `${normCwd}/`;
                    if (finalPath.startsWith(cwdPrefix)) {
                        finalPath = finalPath.slice(normCwd.length + 1);
                    }
                }
            }

            if (!finalPath) return '';
            return `${FILE_ADDRESS_PREFIX}session/${encodeSegment(sid)}/${encodePath(finalPath)}`;
        }

        function copyPathSafely(pathText) {
            const text = String(pathText || '').trim();
            if (!text) return Promise.resolve(false);
            if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                return navigator.clipboard.writeText(text).then(() => true).catch(() => {
                    return typeof fallbackCopyText === 'function' ? fallbackCopyText(text) : false;
                });
            }
            return Promise.resolve(typeof fallbackCopyText === 'function' ? fallbackCopyText(text) : false);
        }

        function isHttpUrl(target) {
            const lower = String(target || '').trim().toLowerCase();
            return lower.startsWith('http://') || lower.startsWith('https://');
        }

        function isUnsafeHref(target) {
            const lower = String(target || '').trim().toLowerCase();
            return lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:');
        }

        function renderInlineRichText(text, options = {}) {
            const source = String(text ?? '');
            if (!source) return [];
            const onOpenFile = typeof options.onOpenFile === 'function' ? options.onOpenFile : null;
            const onCopyPath = typeof options.onCopyPath === 'function' ? options.onCopyPath : null;
            const depth = Number(options.depth || 0);
            const nodes = [];
            let pos = 0;
            let keySeq = 0;

            const pushText = (chunk) => {
                if (!chunk) return;
                nodes.push(chunk);
            };

            while (pos < source.length) {
                const tickIdx = source.indexOf('`', pos);
                const boldIdx = depth < 2 ? source.indexOf('**', pos) : -1;
                const linkIdx = source.indexOf('[', pos);
                const candidates = [tickIdx, boldIdx, linkIdx].filter((i) => i >= 0);
                if (candidates.length === 0) {
                    pushText(source.slice(pos));
                    break;
                }
                const nextIdx = Math.min(...candidates);
                if (nextIdx > pos) pushText(source.slice(pos, nextIdx));

                if (nextIdx === tickIdx) {
                    const closeTick = source.indexOf('`', nextIdx + 1);
                    if (closeTick > nextIdx + 1) {
                        nodes.push(h('code', { className: 'dsh-au-pr-code', key: `c-${keySeq++}` }, source.slice(nextIdx + 1, closeTick)));
                        pos = closeTick + 1;
                        continue;
                    }
                } else if (nextIdx === boldIdx) {
                    const closeBold = source.indexOf('**', nextIdx + 2);
                    if (closeBold > nextIdx + 2) {
                        const inner = source.slice(nextIdx + 2, closeBold);
                        nodes.push(h('strong', { key: `b-${keySeq++}` }, ...renderInlineRichText(inner, { onOpenFile, onCopyPath, depth: depth + 1 })));
                        pos = closeBold + 2;
                        continue;
                    }
                } else if (nextIdx === linkIdx) {
                    const closeBracket = source.indexOf(']', nextIdx + 1);
                    if (closeBracket > nextIdx + 1 && source[closeBracket + 1] === '(') {
                        const closeParen = source.indexOf(')', closeBracket + 2);
                        if (closeParen > closeBracket + 2) {
                            const label = source.slice(nextIdx + 1, closeBracket);
                            const rawTarget = source.slice(closeBracket + 2, closeParen).trim();
                            // 兼容 CommonMark 尖括号路径（如 [文档](<docs/my file.md>)），剥离外层尖括号。
                            const target = stripAngleBrackets(rawTarget);
                            if (isHttpUrl(target)) {
                                nodes.push(h('a', {
                                    key: `a-${keySeq++}`,
                                    className: 'dsh-au-pr-link',
                                    href: target,
                                    target: '_blank',
                                    rel: 'noopener noreferrer',
                                }, label));
                            } else if (isUnsafeHref(target) || !target) {
                                pushText(label);
                            } else {
                                nodes.push(h('button', {
                                    key: `f-${keySeq++}`,
                                    type: 'button',
                                    className: 'dsh-au-pr-file-link',
                                    title: onOpenFile ? `在侧边栏打开：${target}` : `点击复制路径：${target}`,
                                    onClick: (ev) => {
                                        ev?.stopPropagation?.();
                                        if (onOpenFile) {
                                            try {
                                                if (onOpenFile(target) === true) return;
                                            } catch {}
                                        }
                                        if (onCopyPath) onCopyPath(target);
                                    },
                                }, label));
                            }
                            pos = closeParen + 1;
                            continue;
                        }
                    }
                }

                pushText(source[nextIdx]);
                pos = nextIdx + 1;
            }
            return nodes;
        }

        function renderDetailLines(details, handlers) {
            const linkOpts = typeof handlers === 'function'
                ? { onCopyPath: handlers }
                : { onOpenFile: handlers?.onOpenFile, onCopyPath: handlers?.onCopyPath };
            const segments = [];
            let listBuffer = [];
            let codeBuffer = null;

            const flushList = () => {
                if (listBuffer.length === 0) return;
                const items = listBuffer;
                listBuffer = [];
                segments.push(
                    h(
                        'ul',
                        { key: `ul-${segments.length}`, className: 'dsh-au-pr-detail-list' },
                        items.map((line, idx) => h(
                            'li',
                            { key: `li-${idx}`, className: 'dsh-au-pr-detail-item' },
                            ...renderInlineRichText(line, linkOpts)
                        ))
                    )
                );
            };

            const flushCode = () => {
                if (!codeBuffer) return;
                const lines = codeBuffer;
                codeBuffer = null;
                segments.push(
                    h(
                        'pre',
                        { key: `pre-${segments.length}`, className: 'dsh-au-pr-pre' },
                        h('code', null, lines.join('\n'))
                    )
                );
            };

            for (const line of details) {
                if (line.startsWith('```')) {
                    if (codeBuffer === null) {
                        flushList();
                        codeBuffer = [];
                    } else {
                        flushCode();
                    }
                    continue;
                }
                if (codeBuffer !== null) {
                    codeBuffer.push(line);
                } else {
                    listBuffer.push(line);
                }
            }
            flushCode();
            flushList();
            return segments;
        }

        function ChevronIcon() {
            return h(
                'svg',
                { viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, 'aria-hidden': 'true' },
                h('path', { d: 'M6 4l4 4-4 4', strokeLinecap: 'round', strokeLinejoin: 'round' })
            );
        }

        function useCopyFeedback() {
            const [copyFeedback, setCopyFeedback] = useState('');
            const copyTimerRef = useRef(null);

            useEffect(() => {
                ensureStyles();
                return () => {
                    if (copyTimerRef.current && typeof clearTimeout === 'function') {
                        clearTimeout(copyTimerRef.current);
                        copyTimerRef.current = null;
                    }
                };
            }, []);

            const handleCopyPath = (target) => {
                void copyPathSafely(target).then((ok) => {
                    setCopyFeedback(ok ? `已复制路径：${target}` : `路径：${target}`);
                    if (copyTimerRef.current && typeof clearTimeout === 'function') {
                        clearTimeout(copyTimerRef.current);
                    }
                    if (typeof setTimeout === 'function') {
                        copyTimerRef.current = setTimeout(() => {
                            copyTimerRef.current = null;
                            setCopyFeedback('');
                        }, 2200);
                        if (typeof copyTimerRef.current?.unref === 'function') {
                            copyTimerRef.current.unref();
                        }
                    }
                });
            };

            return { copyFeedback, handleCopyPath };
        }

        function FenceLayer(props = {}) {
            const { code, streaming, children, openFile } = props || {};
            const features = typeof useFeatures === 'function' ? useFeatures() : { plainReportCard: false };
            const enabled = features?.plainReportCard === true;

            const [expandedIds, setExpandedIds] = useState(() => new Set());
            const { copyFeedback, handleCopyPath } = useCopyFeedback();

            const parsed = useMemo(() => parsePlainReport(code), [code]);

            if (!enabled || !parsed.valid) {
                return children !== undefined ? children : null;
            }

            const onOpenFile = typeof openFile === 'function' ? openFile : null;

            const detailItemIds = parsed.items.filter((it) => it.details.length > 0).map((it) => it.id);
            const allExpanded = detailItemIds.length > 0 && detailItemIds.every((id) => expandedIds.has(id));

            const toggleItem = (id) => {
                setExpandedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                });
            };

            const toggleAll = () => {
                setExpandedIds(() => (allExpanded ? new Set() : new Set(detailItemIds)));
            };

            const profile = features?.plainReportProfile && typeof features.plainReportProfile === 'object'
                ? features.plainReportProfile
                : null;
            const defaultDoneTitle = String(profile?.doneTitle || '').trim() || '任务完成汇报';
            const defaultReadonlyTitle = String(profile?.readonlyTitle || '').trim() || '只读结论';
            const badgeText = parsed.mode === 'readonly' ? '只读结论' : '完成汇报';
            const cardTitle = parsed.title || (parsed.mode === 'readonly' ? defaultReadonlyTitle : defaultDoneTitle);

            return h(
                'section',
                {
                    className: 'dsh-au-pr-card',
                    'data-au-report': '1',
                    'data-mode': parsed.mode,
                    'data-streaming': streaming ? 'true' : 'false',
                },
                h(
                    'header',
                    { className: 'dsh-au-pr-head' },
                    h(
                        'div',
                        { className: 'dsh-au-pr-head-left' },
                        h('span', { className: `dsh-au-pr-badge${parsed.mode === 'readonly' ? ' is-readonly' : ''}` }, badgeText),
                        h('span', { className: 'dsh-au-pr-title' }, cardTitle)
                    ),
                    (copyFeedback || parsed.hasAnyDetails)
                        ? h(
                            'div',
                            { className: 'dsh-au-pr-head-right' },
                            copyFeedback
                                ? h('span', { className: 'dsh-au-pr-toast', role: 'status' }, copyFeedback)
                                : null,
                            parsed.hasAnyDetails
                                ? h(
                                    'button',
                                    {
                                        type: 'button',
                                        className: 'dsh-au-pr-toggle-all',
                                        onClick: toggleAll,
                                    },
                                    allExpanded ? '全部收起' : '全部展开细节'
                                )
                                : null
                        )
                        : null
                ),
                h(
                    'div',
                    { className: 'dsh-au-pr-list' },
                    parsed.items.map((item) => {
                        const hasDetails = item.details.length > 0;
                        const isExpanded = hasDetails && expandedIds.has(item.id);
                        // 仅把折叠按钮做成 button，整行标题与大白话正文保留为普通 div，确保未展开时也能自由划词。
                        const toggleBtn = hasDetails
                            ? h(
                                'button',
                                {
                                    type: 'button',
                                    className: 'dsh-au-pr-toggle-btn',
                                    'aria-expanded': isExpanded,
                                    onClick: () => toggleItem(item.id),
                                },
                                h('span', null, isExpanded ? '收起细节' : '展开细节'),
                                h('span', { className: 'dsh-au-pr-chevron' }, h(ChevronIcon))
                            )
                            : null;
                        const summaryNode = item.summary
                            ? h('div', { className: 'dsh-au-pr-summary' }, ...renderInlineRichText(item.summary, { onOpenFile, onCopyPath: handleCopyPath }))
                            : null;
                        return h(
                            'div',
                            { key: item.id, className: 'dsh-au-pr-item' },
                            h(
                                'div',
                                { className: `dsh-au-pr-row${hasDetails ? '' : ' is-static'}` },
                                item.label
                                    ? h(
                                        'div',
                                        { className: 'dsh-au-pr-row-head' },
                                        h('div', { className: 'dsh-au-pr-label' }, item.label),
                                        toggleBtn
                                    )
                                    : (hasDetails
                                        ? h('div', { className: 'dsh-au-pr-row-head' }, summaryNode, toggleBtn)
                                        : null),
                                item.label ? summaryNode : (hasDetails ? null : summaryNode)
                            ),
                            isExpanded
                                ? h(
                                    'div',
                                    { className: 'dsh-au-pr-details' },
                                    ...renderDetailLines(item.details, { onOpenFile, onCopyPath: handleCopyPath })
                                )
                                : null
                        );
                    })
                )
            );
        }

        function normalizeStepStatus(raw) {
            const val = String(raw || '').trim().toLowerCase();
            if (val === 'done' || val === '完成' || val === '已完成') return 'done';
            if (val === 'running' || val === '进行中' || val === '执行中') return 'running';
            if (val === 'error' || val === 'failed' || val === 'fail' || val === '失败') return 'error';
            if (val === 'pending' || val === 'todo' || val === '未开始' || val === '待办' || val === '等待') return 'pending';
            return '';
        }

        function parseStepsHeaderField(trimmed) {
            const cnIdx = trimmed.indexOf('：');
            const enIdx = trimmed.indexOf(':');
            let sepIdx = -1;
            if (cnIdx > 0 && enIdx > 0) sepIdx = Math.min(cnIdx, enIdx);
            else sepIdx = cnIdx > 0 ? cnIdx : enIdx;
            if (sepIdx <= 0) return null;
            const key = trimmed.slice(0, sepIdx).trim().toLowerCase();
            const value = trimmed.slice(sepIdx + 1).trim();
            if (key === '标题' || key === 'title') return { field: 'title', value };
            if (key === '状态' || key === 'status') return { field: 'status', value };
            return null;
        }

        function mapBracketStepStatus(token) {
            const ch = String(token || '').trim();
            if (ch === 'x' || ch === 'X' || ch === '✓' || ch === '✔' || ch === '✅') return 'done';
            if (ch === '~' || ch === '>' || ch === '…' || ch === '...') return 'running';
            if (ch === '!' || ch === '✗' || ch === '✘' || ch === '×' || ch === '❌') return 'error';
            return 'pending';
        }

        function stripTrailingStepMarkers(rawText, hasBracketStatus, initialStatus) {
            let text = String(rawText || '').trim();
            let status = initialStatus;
            if (!text) return { text: '', status };

            const doneMatch = text.match(/^(.*?)(?:\s*(?:✓|✔|✅))$/);
            if (doneMatch && doneMatch[1].trim()) {
                text = doneMatch[1].trim();
                if (!hasBracketStatus) status = 'done';
                return { text, status };
            }

            const errMatch = text.match(/^(.*?)(?:\s*(?:✗|✘|×|❌)|(?:\s+|[（(\[])失败[）)\]]?)$/);
            if (errMatch && errMatch[1].trim()) {
                text = errMatch[1].trim();
                if (!hasBracketStatus) status = 'error';
                return { text, status };
            }

            const runMatch = text.match(/^(.*?)(?:(?:\s+|[（(\[])(?:进行中|执行中)[）)\]]?|\s*(?:…|\.{3}))$/);
            if (runMatch && runMatch[1].trim()) {
                text = runMatch[1].trim();
                if (!hasBracketStatus) status = 'running';
                return { text, status };
            }

            const pendingMatch = text.match(/^(.*?)(?:\s*○|(?:\s+|[（(\[])(?:未开始|待办|pending)[）)\]]?)$/i);
            if (pendingMatch && pendingMatch[1].trim()) {
                text = pendingMatch[1].trim();
                if (!hasBracketStatus) status = 'pending';
                return { text, status };
            }

            return { text, status };
        }

        function parsePlainSteps(code) {
            const normalized = String(code ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const lines = normalized.split('\n');
            let title = '';
            let explicitStatus = '';
            const steps = [];

            for (const rawLine of lines) {
                if (!rawLine || !rawLine.trim()) continue;
                const trimmed = rawLine.trim();
                const listMatch = trimmed.match(/^(?:\d+\.|[-*])\s*(.*)$/);
                if (listMatch) {
                    const rest = String(listMatch[1] ?? '').trim();
                    if (!rest) continue;
                    // 流式半截未闭合方括号（如 "1. [" 或 "1. [x"）暂不入列，避免闪烁。
                    if (/^\[[^\]]*$/.test(rest)) continue;

                    let status = 'done';
                    let hasBracketStatus = false;
                    let body = rest;
                    const bracketMatch = rest.match(/^\[(x|X|✓|✔|✅|\s|○|o|O|~|>|…|\.\.\.|!|✗|✘|×|❌)\](?:\s+(.*)|)$/);
                    if (bracketMatch) {
                        hasBracketStatus = true;
                        status = mapBracketStepStatus(bracketMatch[1]);
                        body = String(bracketMatch[2] ?? '').trim();
                    }
                    if (!body) continue;

                    const cleaned = stripTrailingStepMarkers(body, hasBracketStatus, status);
                    if (!cleaned.text) continue;
                    steps.push({
                        id: `step-${steps.length}`,
                        index: steps.length + 1,
                        text: cleaned.text,
                        status: cleaned.status,
                    });
                    continue;
                }

                if (steps.length === 0) {
                    const header = parseStepsHeaderField(trimmed);
                    if (header?.field === 'title') title = header.value;
                    else if (header?.field === 'status') explicitStatus = normalizeStepStatus(header.value);
                }
            }

            const derivedStatus = explicitStatus || (
                steps.some((s) => s.status === 'error')
                    ? 'error'
                    : steps.some((s) => s.status === 'running')
                        ? 'running'
                        : (steps.length > 0 && steps.every((s) => s.status === 'pending'))
                            ? 'pending'
                            : (steps.length > 0 ? 'done' : '')
            );

            return {
                valid: steps.length > 0,
                title,
                status: derivedStatus,
                steps,
            };
        }

        const STEP_STATUS_MARKERS = {
            done: { symbol: '✓', label: '已完成' },
            running: { symbol: '…', label: '进行中' },
            error: { symbol: '✗', label: '失败' },
            pending: { symbol: '○', label: '未开始' },
        };

        function StepsFenceLayer(props = {}) {
            const { code, streaming, children, openFile } = props || {};
            const features = typeof useFeatures === 'function' ? useFeatures() : { plainReportCard: false };
            const enabled = features?.plainReportCard === true;
            const { copyFeedback, handleCopyPath } = useCopyFeedback();

            const parsed = useMemo(() => parsePlainSteps(code), [code]);

            if (!enabled || !parsed.valid) {
                return children !== undefined ? children : null;
            }

            const onOpenFile = typeof openFile === 'function' ? openFile : null;
            const formattedTitle = parsed.title
                ? (parsed.title.startsWith('「') && parsed.title.endsWith('」') ? parsed.title : `「${parsed.title}」`)
                : '';

            return h(
                'div',
                {
                    className: 'dsh-au-ps-block',
                    'data-au-steps': '1',
                    'data-status': parsed.status || 'done',
                    'data-streaming': streaming ? 'true' : 'false',
                },
                (formattedTitle || copyFeedback)
                    ? h(
                        'div',
                        { className: 'dsh-au-ps-head' },
                        formattedTitle ? h('span', { className: 'dsh-au-ps-title' }, formattedTitle) : null,
                        copyFeedback ? h('span', { className: 'dsh-au-ps-toast', role: 'status' }, copyFeedback) : null
                    )
                    : null,
                h(
                    'ol',
                    { className: 'dsh-au-ps-list' },
                    parsed.steps.map((step) => {
                        const marker = STEP_STATUS_MARKERS[step.status] || STEP_STATUS_MARKERS.done;
                        return h(
                            'li',
                            { key: step.id, className: 'dsh-au-ps-item' },
                            h('span', { className: 'dsh-au-ps-text' }, ...renderInlineRichText(step.text, { onOpenFile, onCopyPath: handleCopyPath })),
                            h(
                                'span',
                                {
                                    className: `dsh-au-ps-status is-${step.status}`,
                                    'aria-label': marker.label,
                                    title: marker.label,
                                },
                                marker.symbol
                            )
                        );
                    })
                )
            );
        }

        return {
            ensureStyles,
            parsePlainReport,
            parsePlainSteps,
            parseFileLinkTarget,
            buildSessionFileResourceUrl,
            renderInlineRichText,
            FenceLayer,
            StepsFenceLayer,
            helpers: {
                ensureStyles,
                parsePlainReport,
                parsePlainSteps,
                parseFileLinkTarget,
                buildSessionFileResourceUrl,
                renderInlineRichText,
                FenceLayer,
                StepsFenceLayer,
            },
        };
    })();
