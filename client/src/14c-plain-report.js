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
                  .dsh-au-pr-head-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; flex: 1 1 auto; }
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
                  .dsh-au-pr-q-summary {
                    display: inline-flex; align-items: center; padding: 0.12em 0.6em; border-radius: 999px;
                    font-size: 0.78em; font-weight: 600; flex-shrink: 0; line-height: 1.4;
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 15%, transparent);
                    color: var(--dsw-alias-state-warn-primary, #b45309);
                    border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 28%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-summary {
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 18%, transparent);
                    color: #fcd34d;
                    border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 34%, transparent);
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
                  .dsh-au-pr-row.is-clickable {
                    cursor: pointer;
                    transition: background-color .14s ease;
                  }
                  .dsh-au-pr-row.is-clickable:hover {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.08));
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-row.is-clickable:hover {
                    background: rgba(148, 163, 184, 0.09);
                  }
                  .dsh-au-pr-row.is-clickable:hover .dsh-au-pr-toggle-btn {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.16));
                    border-color: var(--dsw-alias-state-business-primary, #3b82f6);
                    color: var(--dsw-alias-label-primary, #111827);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-row.is-clickable:hover .dsh-au-pr-toggle-btn {
                    color: #f8fafc;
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
                    flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center;
                    width: 1.65em; height: 1.65em; padding: 0; border-radius: 6px;
                    cursor: pointer; user-select: none; box-sizing: border-box;
                    border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.24));
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.08));
                    color: var(--dsw-alias-label-secondary, #475569);
                    transition: background-color .14s ease, border-color .14s ease, color .14s ease;
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-toggle-btn {
                    color: var(--dsw-alias-label-secondary, #94a3b8);
                    background: rgba(148, 163, 184, 0.1);
                    border-color: rgba(148, 163, 184, 0.24);
                  }
                  .dsh-au-pr-toggle-btn:hover {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.16));
                    border-color: var(--dsw-alias-state-business-primary, #3b82f6);
                    color: var(--dsw-alias-label-primary, #111827);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-toggle-btn:hover {
                    color: #f8fafc;
                  }
                  .dsh-au-pr-toggle-btn[aria-expanded="true"] {
                    border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 45%, transparent);
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-toggle-btn[aria-expanded="true"] {
                    color: #60a5fa;
                  }
                  .dsh-au-pr-toggle-btn:focus-visible, .dsh-au-pr-toggle-all:focus-visible, .dsh-au-pr-file-link:focus-visible {
                    outline: 2px solid var(--dsw-alias-state-business-primary, #3b82f6);
                    outline-offset: -2px;
                  }
                  .dsh-au-pr-chevron {
                    display: inline-flex; align-items: center; justify-content: center;
                    width: 14px; height: 14px; flex: 0 0 14px;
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
                  body[data-ds-dark-theme] .dsh-au-pr-details {
                    color: var(--dsw-alias-label-secondary, #cbd5e1);
                  }
                  .dsh-au-pr-detail-list {
                    margin: 0; padding-left: 14px; display: flex; flex-direction: column; gap: 5px;
                    border-left: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 32%, transparent);
                    list-style: none;
                  }
                  .dsh-au-pr-detail-item { overflow-wrap: anywhere; }
                  .dsh-au-pr-detail-item.is-warn {
                    padding: 4px 8px;
                    margin: 1px 0;
                    border-radius: 6px;
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 7%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-detail-item.is-warn {
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 10%, transparent);
                  }
                  .dsh-au-pr-detail-item.is-danger {
                    padding: 4px 8px;
                    margin: 1px 0;
                    border-radius: 6px;
                    background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 7%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-detail-item.is-danger {
                    background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 11%, transparent);
                  }
                  .dsh-au-pr-detail-tag {
                    flex: 0 0 auto; display: inline-flex; align-items: center;
                    white-space: nowrap;
                    margin-right: 6px; padding: 0.06em 0.52em; border-radius: 999px;
                    font-size: 0.84em; font-weight: 600; line-height: 1.45;
                    vertical-align: baseline; user-select: text;
                    border: 1px solid transparent;
                  }
                  .dsh-au-pr-detail-tag.is-neutral {
                    background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 11%, transparent);
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                    border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 22%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-neutral {
                    background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #60a5fa) 16%, transparent);
                    color: #93c5fd;
                    border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #60a5fa) 28%, transparent);
                  }
                  .dsh-au-pr-detail-tag.is-warn {
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 15%, transparent);
                    color: var(--dsw-alias-state-warn-primary, #b45309);
                    border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 30%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-warn {
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 20%, transparent);
                    color: #fcd34d;
                    border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 34%, transparent);
                  }
                  .dsh-au-pr-detail-tag.is-danger {
                    background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 13%, transparent);
                    color: var(--dsw-alias-state-error-primary, #dc2626);
                    border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 28%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-danger {
                    background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 20%, transparent);
                    color: #fca5a5;
                    border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 34%, transparent);
                  }
                  .dsh-au-pr-detail-tag.is-ok {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 13%, transparent);
                    color: var(--dsw-alias-state-success-primary, #059669);
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 28%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-ok {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 18%, transparent);
                    color: #34d399;
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 32%, transparent);
                  }
                  .dsh-au-pr-sublist {
                    margin: 4px 0 0;
                    padding-left: 16px;
                    display: flex;
                    flex-direction: column;
                    gap: 3px;
                    list-style: none;
                  }
                  .dsh-au-pr-subitem {
                    position: relative;
                    padding-left: 11px;
                    overflow-wrap: anywhere;
                  }
                  .dsh-au-pr-subitem::before {
                    content: "";
                    position: absolute;
                    left: 0;
                    top: 0.68em;
                    width: 4px;
                    height: 4px;
                    border-radius: 50%;
                    background: var(--dsw-alias-label-tertiary, rgba(100, 116, 139, 0.65));
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-subitem::before {
                    background: var(--dsw-alias-label-tertiary, rgba(148, 163, 184, 0.7));
                  }
                  .dsh-au-pr-q-badge {
                    display: inline-flex; align-items: center; padding: 0.1em 0.52em; border-radius: 999px;
                    font-size: 0.76em; font-weight: 600; line-height: 1.35; vertical-align: 0.1em;
                    margin-left: 6px; flex-shrink: 0;
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 14%, transparent);
                    color: var(--dsw-alias-state-warn-primary, #b45309);
                    border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 26%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-badge {
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 18%, transparent);
                    color: #fcd34d;
                    border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 32%, transparent);
                  }
                  .dsh-au-pr-row-head > .dsh-au-pr-q-badge {
                    margin-left: 0;
                    align-self: flex-start;
                  }
                  .dsh-au-pr-qbox {
                    margin: 2px 14px 12px;
                    padding: 9px 12px;
                    border-radius: 8px;
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 8%, var(--dsw-alias-bg-layer-1, #ffffff));
                    border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 28%, transparent);
                    color: var(--dsw-alias-label-primary, #111827);
                    font-size: var(--dsh-content-font-size-secondary, 0.94em);
                    line-height: 1.6;
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                    user-select: text;
                  }
                  .dsh-au-pr-details + .dsh-au-pr-qbox {
                    margin-top: 10px;
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-qbox {
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 10%, var(--dsw-alias-bg-layer-2, #1e2433));
                    border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 32%, transparent);
                    color: var(--dsw-alias-label-primary, #f1f5f9);
                  }
                  .dsh-au-pr-q-group {
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                  }
                  .dsh-au-pr-q-item + .dsh-au-pr-q-item {
                    padding-top: 7px;
                    border-top: 1px dashed color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 24%, transparent);
                  }
                  .dsh-au-pr-q-prompt {
                    font-weight: 600;
                    color: var(--dsw-alias-label-primary, inherit);
                    overflow-wrap: anywhere;
                    user-select: text;
                  }
                  .dsh-au-pr-q-tag {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    min-width: 1.45em;
                    margin-right: 6px;
                    padding: 0.02em 0.44em;
                    border-radius: 999px;
                    font-size: 0.84em;
                    font-weight: 700;
                    background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 18%, transparent);
                    color: var(--dsw-alias-state-warn-primary, #b45309);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-tag {
                    color: #fcd34d;
                  }
                  .dsh-au-pr-q-options {
                    margin: 6px 0 0;
                    padding-left: 0;
                    display: flex;
                    flex-direction: column;
                    gap: 5px;
                    list-style: none;
                  }
                  .dsh-au-pr-q-option {
                    position: relative;
                    overflow: hidden;
                    display: flex;
                    align-items: flex-start;
                    gap: 8px;
                    padding: 6px 10px;
                    border-radius: 7px;
                    border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.16));
                    background: var(--dsw-alias-bg-layer-1, rgba(255, 255, 255, 0.65));
                    cursor: pointer;
                    overflow-wrap: anywhere;
                    color: var(--dsw-alias-label-secondary, #334155);
                    transition: background-color .14s ease, border-color .14s ease;
                  }
                  .dsh-au-pr-q-option:hover {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.12));
                    border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 38%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-option {
                    background: rgba(15, 23, 42, 0.36);
                    border-color: var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.18));
                    color: var(--dsw-alias-label-secondary, #cbd5e1);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-option:hover {
                    background: var(--dsw-alias-interactive-bg-hover-solid, rgba(148, 163, 184, 0.14));
                    border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #60a5fa) 45%, transparent);
                  }
                  .dsh-au-pr-q-option.is-recommended {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 7%, var(--dsw-alias-bg-layer-1, #ffffff));
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 34%, transparent);
                  }
                  .dsh-au-pr-q-option.has-rec-corner {
                    padding-right: 52px;
                  }
                  .dsh-au-pr-q-option.is-recommended:hover {
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 52%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-option.is-recommended {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 10%, rgba(15, 23, 42, 0.44));
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 38%, transparent);
                  }
                  .dsh-au-pr-q-option.is-inserted {
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 58%, transparent);
                  }
                  .dsh-au-pr-opt-code {
                    flex: 0 0 auto;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    margin-top: 0.1em;
                    min-width: 2.35em;
                    padding: 0.08em 0.52em;
                    border-radius: 999px;
                    font: inherit;
                    font-size: 0.84em;
                    font-weight: 700;
                    line-height: 1.45;
                    cursor: pointer;
                    user-select: none;
                    border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.34));
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.12));
                    color: var(--dsw-alias-label-primary, #0f172a);
                    transition: background-color .14s ease, border-color .14s ease, color .14s ease;
                  }
                  .dsh-au-pr-opt-code:hover {
                    border-color: var(--dsw-alias-state-business-primary, #3b82f6);
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                    background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 12%, transparent);
                  }
                  .dsh-au-pr-opt-code:focus-visible {
                    outline: 2px solid var(--dsw-alias-state-business-primary, #3b82f6);
                    outline-offset: 1px;
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-opt-code {
                    background: rgba(148, 163, 184, 0.16);
                    border-color: rgba(148, 163, 184, 0.28);
                    color: #f1f5f9;
                  }
                  .dsh-au-pr-q-option.is-recommended .dsh-au-pr-opt-code {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 16%, transparent);
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 42%, transparent);
                    color: var(--dsw-alias-state-success-primary, #059669);
                  }
                  .dsh-au-pr-q-option.is-recommended .dsh-au-pr-opt-code:hover {
                    border-color: var(--dsw-alias-state-success-primary, #059669);
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 24%, transparent);
                    color: var(--dsw-alias-state-success-primary, #047857);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-q-option.is-recommended .dsh-au-pr-opt-code {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 22%, transparent);
                    border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 46%, transparent);
                    color: #34d399;
                  }
                  .dsh-au-pr-opt-rec {
                    position: absolute;
                    top: 0;
                    right: 0;
                    display: inline-flex;
                    align-items: center;
                    padding: 1px 8px 2px;
                    border-radius: 0 6px 0 8px;
                    font-size: 0.72em;
                    font-weight: 600;
                    line-height: 1.35;
                    letter-spacing: 0.02em;
                    pointer-events: none;
                    user-select: none;
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 16%, var(--dsw-alias-bg-layer-1, #ffffff));
                    color: var(--dsw-alias-state-success-primary, #059669);
                    border-left: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 28%, transparent);
                    border-bottom: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 28%, transparent);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-opt-rec {
                    background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 22%, rgba(15, 23, 42, 0.85));
                    color: #34d399;
                    border-left-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 34%, transparent);
                    border-bottom-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 34%, transparent);
                  }
                  .dsh-au-pr-opt-body {
                    flex: 1 1 auto;
                    min-width: 0;
                    overflow-wrap: anywhere;
                    user-select: text;
                    color: var(--dsw-alias-label-secondary, #334155);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-opt-body {
                    color: var(--dsw-alias-label-secondary, #cbd5e1);
                  }
                  .dsh-au-pr-opt-body strong {
                    font-weight: 600;
                    color: var(--dsw-alias-label-primary, #111827);
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-opt-body strong {
                    color: var(--dsw-alias-label-primary, #f8fafc);
                  }
                  .dsh-au-pr-opt-feedback {
                    flex: 0 0 auto;
                    margin-left: auto;
                    align-self: center;
                    font-size: 0.8em;
                    font-weight: 600;
                    color: var(--dsw-alias-state-success-primary, #059669);
                    white-space: nowrap;
                    user-select: none;
                  }
                  body[data-ds-dark-theme] .dsh-au-pr-opt-feedback {
                    color: #34d399;
                  }
                  .dsh-au-po-card {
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
                  body[data-ds-dark-theme] .dsh-au-po-card {
                    background: var(--dsw-alias-bg-layer-1, #161b26);
                    color: var(--dsw-alias-label-primary, #f1f5f9);
                    border-color: var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.18));
                    box-shadow: 0 4px 16px -4px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.04);
                  }
                  .dsh-au-po-head {
                    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
                    padding: 9px 14px;
                    border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.16));
                    background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.06));
                  }
                  .dsh-au-po-head-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; flex: 1 1 auto; }
                  .dsh-au-po-badge {
                    display: inline-flex; align-items: center; padding: 0.1em 0.56em; border-radius: 999px;
                    font-size: 0.78em; font-weight: 600; flex-shrink: 0; line-height: 1.4;
                    background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 14%, transparent);
                    color: var(--dsw-alias-state-business-primary, #2563eb);
                  }
                  .dsh-au-po-title {
                    font-size: 0.98em; font-weight: 600; color: var(--dsw-alias-label-primary, inherit);
                    overflow-wrap: anywhere;
                  }
                  .dsh-au-po-body {
                    padding: 10px 14px;
                  }
                  .dsh-au-po-hint {
                    padding: 8px 14px 10px;
                    border-top: 1px dashed var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.18));
                    font-size: var(--dsh-content-font-size-secondary, 0.88em);
                    color: var(--dsw-alias-label-tertiary, #64748b);
                    user-select: text;
                  }
                  body[data-ds-dark-theme] .dsh-au-po-hint {
                    color: var(--dsw-alias-label-tertiary, #94a3b8);
                  }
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
                  body[data-ds-dark-theme] .dsh-au-pr-link, body[data-ds-dark-theme] .dsh-au-pr-file-link {
                    color: var(--dsw-alias-state-business-primary, #60a5fa);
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
                  .dsh-au-sn-list {
                    margin: 0;
                    padding: 2px 0;
                    display: flex;
                    flex-direction: column;
                    gap: 4px;
                    font-size: var(--dsh-content-font-size, 15px);
                    line-height: 1.6;
                    user-select: text;
                  }
                  .dsh-au-sn-row {
                    display: flex;
                    align-items: baseline;
                    gap: 2px;
                    color: var(--dsw-alias-label-secondary, #475569);
                    overflow-wrap: anywhere;
                  }
                  body[data-ds-dark-theme] .dsh-au-sn-row {
                    color: var(--dsw-alias-label-secondary, #cbd5e1);
                  }
                  .dsh-au-sn-body {
                    flex: 1 1 auto;
                    min-width: 0;
                    overflow-wrap: anywhere;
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
                    .dsh-au-pr-chevron, .dsh-au-pr-row.is-clickable, .dsh-au-pr-toggle-btn, .dsh-au-pr-toggle-all, .dsh-au-pr-q-option, .dsh-au-pr-opt-code { transition: none !important; }
                  }

                  /* ===== Au 设计系统双维主题（2 套风格 × 明暗模式）卡片语言（消费 --au-ui-* 公共契约，优先于宿主 body[data-ds-dark-theme]） ===== */
                  html[data-au-theme] body .dsh-au-pr-card,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-card,
                  html[data-au-theme] body .dsh-au-po-card,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-po-card {
                    background: var(--au-panel);
                    color: var(--au-ink);
                    border: var(--au-ui-card-border);
                    border-radius: var(--au-ui-radius-card);
                    box-shadow: var(--au-ui-card-shadow);
                    font-family: var(--au-font-sans);
                  }
                  html[data-au-theme-family="journal"] body .dsh-au-pr-card,
                  html[data-au-theme-family="journal"] body[data-ds-dark-theme] .dsh-au-pr-card,
                  html[data-au-theme-family="journal"] body .dsh-au-po-card,
                  html[data-au-theme-family="journal"] body[data-ds-dark-theme] .dsh-au-po-card {
                    border-radius: var(--au-ui-radius-card);
                    box-shadow: var(--au-ui-card-shadow);
                  }
                  html[data-au-theme-family="journal"] body .dsh-au-pr-head,
                  html[data-au-theme-family="journal"] body[data-ds-dark-theme] .dsh-au-pr-head,
                  html[data-au-theme-family="journal"] body .dsh-au-po-head,
                  html[data-au-theme-family="journal"] body[data-ds-dark-theme] .dsh-au-po-head {
                    background: linear-gradient(180deg, color-mix(in srgb, var(--au-border-highlight) 32%, var(--au-sidebar)), var(--au-sidebar));
                  }
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-card,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-card,
                  html[data-au-theme-family="dsh"] body .dsh-au-po-card,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-po-card {
                    border: var(--au-ui-card-border);
                    border-radius: var(--au-ui-radius-card);
                    box-shadow: var(--au-shadow-chip);
                  }
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-head,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-head,
                  html[data-au-theme-family="dsh"] body .dsh-au-po-head,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-po-head {
                    background: var(--au-sidebar);
                  }
                  html[data-au-theme] body .dsh-au-pr-head,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-head,
                  html[data-au-theme] body .dsh-au-po-head,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-po-head {
                    background: var(--au-sidebar);
                    border-bottom: 1px var(--au-ui-divider-style) var(--au-ui-divider-color);
                    letter-spacing: var(--au-ui-title-tracking);
                  }
                  html[data-au-theme] body .dsh-au-pr-title,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-title,
                  html[data-au-theme] body .dsh-au-po-title,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-po-title,
                  html[data-au-theme] body .dsh-au-pr-label,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-label,
                  html[data-au-theme] body .dsh-au-pr-summary,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-summary,
                  html[data-au-theme] body .dsh-au-pr-q-prompt,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-prompt,
                  html[data-au-theme] body .dsh-au-ps-title,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-title {
                    color: var(--au-ink);
                  }
                  html[data-au-theme] body .dsh-au-pr-badge,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-badge {
                    background: var(--au-ok-soft);
                    color: var(--au-ok);
                    border-radius: var(--au-ui-radius-chip);
                  }
                  html[data-au-theme] body .dsh-au-pr-badge.is-readonly,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-badge.is-readonly {
                    background: var(--au-info-soft);
                    color: var(--au-info);
                  }
                  html[data-au-theme] body .dsh-au-po-badge,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-po-badge {
                    background: var(--au-accent-soft);
                    color: var(--au-accent);
                    border-radius: var(--au-ui-radius-chip);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-summary,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-summary,
                  html[data-au-theme] body .dsh-au-pr-q-badge,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-badge {
                    background: var(--au-warn-soft);
                    color: var(--au-warn);
                    border-color: color-mix(in srgb, var(--au-warn) 38%, transparent);
                    border-radius: var(--au-ui-radius-chip);
                  }
                  html[data-au-theme] body .dsh-au-pr-toast,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toast,
                  html[data-au-theme] body .dsh-au-ps-toast,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-toast {
                    color: var(--au-ok);
                  }
                  html[data-au-theme] body .dsh-au-pr-toggle-all,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-all,
                  html[data-au-theme] body .dsh-au-pr-toggle-btn,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn {
                    background: var(--au-surface-pill);
                    border-color: var(--au-line-strong);
                    color: var(--au-sub);
                    border-radius: var(--au-ui-radius-btn);
                    transition: var(--au-ui-transition-press), var(--au-ui-transition-state);
                  }
                  html[data-au-theme] body .dsh-au-pr-toggle-all:hover,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-all:hover,
                  html[data-au-theme] body .dsh-au-pr-toggle-btn:hover,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn:hover,
                  html[data-au-theme] body .dsh-au-pr-row.is-clickable:hover .dsh-au-pr-toggle-btn,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-row.is-clickable:hover .dsh-au-pr-toggle-btn {
                    background: var(--au-accent-soft);
                    border-color: var(--au-accent);
                    color: var(--au-accent);
                  }
                  html[data-au-theme] body .dsh-au-pr-toggle-all:active,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-all:active,
                  html[data-au-theme] body .dsh-au-pr-toggle-btn:active,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn:active {
                    transform: scale(var(--au-ui-press-scale));
                  }
                  html[data-au-theme] body .dsh-au-pr-toggle-all:focus-visible,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-all:focus-visible,
                  html[data-au-theme] body .dsh-au-pr-toggle-btn:focus-visible,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn:focus-visible {
                    outline: none;
                    box-shadow: var(--au-ui-focus-ring);
                  }
                  html[data-au-theme] body .dsh-au-pr-toggle-btn[aria-expanded="true"],
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn[aria-expanded="true"] {
                    background: var(--au-accent-soft);
                    border-color: color-mix(in srgb, var(--au-accent) 52%, transparent);
                    color: var(--au-accent);
                  }
                  html[data-au-theme] body .dsh-au-pr-item + .dsh-au-pr-item,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-item + .dsh-au-pr-item {
                    border-top-style: var(--au-ui-divider-style);
                    border-top-color: var(--au-ui-divider-color);
                  }
                  html[data-au-theme] body .dsh-au-pr-row.is-clickable:hover,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-row.is-clickable:hover {
                    background: var(--au-surface2);
                  }
                  html[data-au-theme] body .dsh-au-pr-details,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-details {
                    background: var(--au-surface2);
                    border-top-style: var(--au-ui-divider-style);
                    border-top-color: var(--au-ui-divider-color);
                    color: var(--au-sub);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-list,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-list {
                    border-left-color: color-mix(in srgb, var(--au-accent) 45%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-item,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-item {
                    border-radius: var(--au-ui-radius-field);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-item.is-warn,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-item.is-warn {
                    background: color-mix(in srgb, var(--au-warn-soft) 68%, var(--au-panel));
                    border-left: 3px solid var(--au-warn);
                    padding-left: 9px;
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-item.is-danger,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-item.is-danger {
                    background: color-mix(in srgb, var(--au-danger-soft) 68%, var(--au-panel));
                    border-left: 3px solid var(--au-danger);
                    padding-left: 9px;
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-tag,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-tag {
                    border-radius: var(--au-ui-radius-chip);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-tag.is-neutral,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-neutral {
                    background: var(--au-info-soft);
                    color: var(--au-info);
                    border-color: color-mix(in srgb, var(--au-info) 36%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-tag.is-warn,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-warn {
                    background: var(--au-warn-soft);
                    color: var(--au-warn);
                    border-color: color-mix(in srgb, var(--au-warn) 38%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-tag.is-danger,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-danger {
                    background: var(--au-danger-soft);
                    color: var(--au-danger);
                    border-color: color-mix(in srgb, var(--au-danger) 38%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-detail-tag.is-ok,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-detail-tag.is-ok {
                    background: var(--au-ok-soft);
                    color: var(--au-ok);
                    border-color: color-mix(in srgb, var(--au-ok) 38%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-subitem::before,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-subitem::before {
                    background: var(--au-faint);
                  }
                  html[data-au-theme] body .dsh-au-pr-qbox,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-qbox {
                    background: color-mix(in srgb, var(--au-warn-soft) 45%, var(--au-panel));
                    border-color: color-mix(in srgb, var(--au-warn) 38%, transparent);
                    color: var(--au-ink);
                    border-radius: var(--au-ui-radius-group);
                    box-shadow: var(--au-ui-card-inset);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-item + .dsh-au-pr-q-item,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-item + .dsh-au-pr-q-item {
                    border-top-style: var(--au-ui-divider-style);
                    border-top-color: color-mix(in srgb, var(--au-warn) 32%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-tag,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-tag {
                    background: var(--au-warn-soft);
                    color: var(--au-warn);
                    border-radius: var(--au-ui-radius-chip);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option {
                    background: var(--au-panel);
                    border-color: var(--au-line-strong);
                    color: var(--au-sub);
                    border-radius: var(--au-ui-radius-field);
                    box-shadow: var(--au-ui-card-inset);
                    transition: var(--au-ui-transition-press), var(--au-ui-transition-state);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option:hover,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option:hover {
                    background: var(--au-surface2);
                    border-color: var(--au-accent);
                    transform: translateY(-1px);
                    box-shadow: var(--au-shadow-chip), var(--au-ui-card-inset);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option:active,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option:active {
                    transform: scale(var(--au-ui-press-scale));
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option:focus-visible,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option:focus-visible {
                    outline: none;
                    box-shadow: var(--au-ui-focus-ring);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option.is-recommended,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option.is-recommended {
                    background: color-mix(in srgb, var(--au-ok-soft) 56%, var(--au-panel));
                    border-color: color-mix(in srgb, var(--au-ok) 46%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option.is-recommended:hover,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option.is-recommended:hover {
                    border-color: var(--au-ok);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option.is-inserted,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option.is-inserted {
                    border-color: var(--au-ok);
                  }
                  html[data-au-theme] body .dsh-au-pr-opt-code,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-opt-code {
                    background: var(--au-surface-pill);
                    border-color: var(--au-line-strong);
                    color: var(--au-ink);
                    border-radius: var(--au-ui-radius-kbd);
                    box-shadow: 0 1.5px 0 var(--au-line-strong);
                    transition: var(--au-ui-transition-press), var(--au-ui-transition-state);
                  }
                  html[data-au-theme] body .dsh-au-pr-opt-code:hover,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-opt-code:hover {
                    border-color: var(--au-accent);
                    color: var(--au-accent);
                    background: var(--au-accent-soft);
                  }
                  html[data-au-theme] body .dsh-au-pr-q-option.is-recommended .dsh-au-pr-opt-code,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-q-option.is-recommended .dsh-au-pr-opt-code {
                    background: var(--au-ok-soft);
                    border-color: color-mix(in srgb, var(--au-ok) 48%, transparent);
                    color: var(--au-ok);
                  }
                  html[data-au-theme] body .dsh-au-pr-opt-rec,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-opt-rec {
                    background: color-mix(in srgb, var(--au-ok-soft) 88%, var(--au-panel));
                    color: var(--au-ok);
                    border-left-color: color-mix(in srgb, var(--au-ok) 38%, transparent);
                    border-bottom-color: color-mix(in srgb, var(--au-ok) 38%, transparent);
                  }
                  html[data-au-theme] body .dsh-au-pr-opt-body,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-opt-body {
                    color: var(--au-sub);
                  }
                  html[data-au-theme] body .dsh-au-pr-opt-body strong,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-opt-body strong {
                    color: var(--au-ink);
                  }
                  html[data-au-theme] body .dsh-au-pr-opt-feedback,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-opt-feedback {
                    color: var(--au-ok);
                  }
                  html[data-au-theme] body .dsh-au-po-hint,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-po-hint {
                    border-top-style: var(--au-ui-divider-style);
                    border-top-color: var(--au-ui-divider-color);
                    color: var(--au-faint);
                  }
                  html[data-au-theme] body .dsh-au-pr-code,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-code,
                  html[data-au-theme] body .dsh-au-pr-pre,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-pre {
                    background: var(--au-code-bg);
                    border-color: var(--au-line);
                    color: var(--au-ink);
                    font-family: var(--au-font-mono);
                    border-radius: var(--au-ui-radius-kbd);
                  }
                  html[data-au-theme] body .dsh-au-pr-link,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-link,
                  html[data-au-theme] body .dsh-au-pr-file-link,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-pr-file-link {
                    color: var(--au-info);
                  }
                  html[data-au-theme] body .dsh-au-ps-block,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-block {
                    background: color-mix(in srgb, var(--au-panel) 90%, var(--au-bg));
                    border: var(--au-ui-card-border);
                    border-left: 3px solid var(--au-accent);
                    border-radius: var(--au-ui-radius-card);
                    padding: 10px 14px;
                    box-shadow: var(--au-ui-card-shadow);
                    color: var(--au-ink);
                    font-family: var(--au-font-sans);
                  }
                  html[data-au-theme] body .dsh-au-sn-row,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-sn-row {
                    padding: 5px 12px;
                    border-radius: var(--au-ui-radius-btn);
                    background: var(--au-panel);
                    border: var(--au-ui-card-border);
                    box-shadow: var(--au-shadow-chip), var(--au-ui-card-inset);
                    color: var(--au-sub);
                    font-family: var(--au-font-sans);
                  }
                  html[data-au-theme] body .dsh-au-ps-status.is-done,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-status.is-done {
                    color: var(--au-ok);
                  }
                  html[data-au-theme] body .dsh-au-ps-status.is-running,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-status.is-running {
                    color: var(--au-info);
                  }
                  html[data-au-theme] body .dsh-au-ps-status.is-error,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-status.is-error {
                    color: var(--au-danger);
                  }
                  html[data-au-theme] body .dsh-au-ps-status.is-pending,
                  html[data-au-theme] body[data-ds-dark-theme] .dsh-au-ps-status.is-pending {
                    color: var(--au-faint);
                  }
                  html[data-au-theme-family="dsh"] body .dsh-au-ps-block,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-ps-block {
                    border-left-color: color-mix(in srgb, var(--au-accent) 42%, var(--au-line-strong));
                    box-shadow: var(--au-shadow-chip);
                  }
                  html[data-au-theme-family="dsh"] body .dsh-au-sn-row,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-sn-row {
                    box-shadow: none;
                  }
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-toggle-all:hover,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-toggle-all:hover,
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-toggle-btn:hover,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn:hover,
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-row.is-clickable:hover .dsh-au-pr-toggle-btn,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-row.is-clickable:hover .dsh-au-pr-toggle-btn,
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-toggle-btn[aria-expanded="true"],
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-toggle-btn[aria-expanded="true"],
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-q-option:hover,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-q-option:hover,
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-opt-code:hover,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-opt-code:hover {
                    border-color: color-mix(in srgb, var(--au-accent) 42%, var(--au-line-strong));
                    color: var(--au-ink);
                  }
                  html[data-au-theme-family="dsh"] body .dsh-au-pr-q-option:hover,
                  html[data-au-theme-family="dsh"] body[data-ds-dark-theme] .dsh-au-pr-q-option:hover {
                    transform: none;
                  }
                  html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-pr-card,
                  html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-po-card,
                  html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-ps-block,
                  html[data-au-theme-scheme="light"] body[data-ds-dark-theme] .dsh-au-sn-row {
                    color-scheme: light;
                  }
                  html[data-au-theme-scheme="dark"] body .dsh-au-pr-card,
                  html[data-au-theme-scheme="dark"] body .dsh-au-po-card,
                  html[data-au-theme-scheme="dark"] body .dsh-au-ps-block,
                  html[data-au-theme-scheme="dark"] body .dsh-au-sn-row {
                    color-scheme: dark;
                  }
                  @media (prefers-reduced-motion: reduce) {
                    html[data-au-theme] body .dsh-au-pr-toggle-all,
                    html[data-au-theme] body .dsh-au-pr-toggle-btn,
                    html[data-au-theme] body .dsh-au-pr-q-option,
                    html[data-au-theme] body .dsh-au-pr-opt-code {
                      transition: none !important;
                      transform: none !important;
                    }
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
                    const afterBold = content.slice(closeIdx + 2);
                    const rest = afterBold.trimStart();
                    if (!rest) return { label, summary: '' };
                    if (rest.startsWith('：') || rest.startsWith(':')) {
                        return { label, summary: rest.slice(1).trim() };
                    }
                    if (/^(?:—|–|-{1,2})\s+/.test(rest)) {
                        return { label, summary: rest.replace(/^(?:—|–|-{1,2})\s+/, '').trim() };
                    }
                    // 加粗后紧跟逗号/句号/续句文字（如「**已完成**，核心改动见…」），属于同一句自然排版，不硬拆为两行。
                    return { label: '', summary: content };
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

        function extractQuestionInfo(rawPrompt) {
            const prompt = String(rawPrompt || '').trim();
            if (!prompt) return null;
            const plain = prompt.replace(/\*\*/g, '').trim();
            if (!plain) return null;
            const numMatch = plain.match(/^(\d+)(?:[、：:）)]|\.(?!\d))/);
            if (numMatch) {
                return {
                    explicitTag: true,
                    tag: numMatch[1].replace(/^0+(?=\d)/, ''),
                    prompt,
                };
            }
            const qMatch = plain.match(/^Q(\d+)(?=$|[^A-Za-z0-9_])/i);
            return {
                explicitTag: Boolean(qMatch),
                tag: qMatch ? qMatch[1].replace(/^0+(?=\d)/, '') : '',
                prompt,
            };
        }

        function stripLegacyQuestionPrefix(rawPrompt) {
            return String(rawPrompt || '')
                .trim()
                .replace(/^(\*{0,2})\s*q(?=\d+(?:$|[.、：:）)\s]))/i, '$1');
        }

        function stripInlineMarkdownToPlain(text) {
            return String(text || '')
                .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
                .replace(/\*\*/g, '')
                .replace(/`/g, '')
                .replace(/\s+/g, ' ')
                .trim();
        }

        function parseQuestionOption(rawOption, questionTag = '') {
            const source = String(rawOption || '').trim().replace(/^[-*]\s+/, '').trim();
            const isRecommended = /（推荐）|\(推荐\)|\(recommended\)/i.test(source)
                || /\*\*[^*]*(?:推荐|recommended)[^*]*\*\*/i.test(source);
            const normalizedTag = String(questionTag || '').trim();

            let letter = '';
            let body = source;
            let strippedRecommend = false;

            const boldPrefixMatch = source.match(/^\*\*([^*]+)\*\*\s*(.*)$/);
            if (boldPrefixMatch) {
                const boldInner = boldPrefixMatch[1].trim();
                const afterBold = boldPrefixMatch[2].trim();
                const innerMatch = boldInner.match(/^([A-Za-z])(?:\s*(?:（([^）]*)）|\(([^)]*)\)))?\s*[：:、.）)]?$/);
                if (innerMatch) {
                    letter = innerMatch[1].toUpperCase();
                    const parenText = (innerMatch[2] || innerMatch[3] || '').trim();
                    if (/推荐|recommended/i.test(parenText)) strippedRecommend = true;
                    body = afterBold.replace(/^[：:、.]\s*/, '').trim();
                }
            }

            if (!letter) {
                const recPrefixMatch = source.match(/^([A-Za-z])\s*(?:（([^）]*)）|\(([^)]*)\))\s*(?:[：:、.]\s*)?(.*)$/);
                if (recPrefixMatch && /推荐|recommended/i.test(recPrefixMatch[2] || recPrefixMatch[3] || '')) {
                    letter = recPrefixMatch[1].toUpperCase();
                    strippedRecommend = true;
                    body = String(recPrefixMatch[4] || '').trim();
                }
            }

            if (!letter) {
                const plainPrefixMatch = source.match(/^([A-Za-z])\s*[：:、.）)]\s*(.*)$/);
                if (plainPrefixMatch) {
                    letter = plainPrefixMatch[1].toUpperCase();
                    body = String(plainPrefixMatch[2] || '').trim();
                    const bodyRecMatch = body.match(/^(?:（(?:推荐|recommended)）|\((?:推荐|recommended)\))\s*(?:[：:、.]\s*)?(.*)$/i);
                    if (bodyRecMatch) {
                        strippedRecommend = true;
                        body = String(bodyRecMatch[1] || '').trim();
                    }
                }
            }

            const code = letter ? (normalizedTag ? `${normalizedTag}${letter}` : letter) : '';
            const token = code || stripInlineMarkdownToPlain(source);
            return {
                raw: source,
                letter,
                code,
                token,
                body,
                isRecommended,
                strippedRecommend,
            };
        }

        function formatOptionInsertPayload(token, draft = '', span = null) {
            const clean = String(token || '').trim();
            if (!clean) return '';
            const current = typeof draft === 'string' ? draft : '';
            if (span && typeof span.start === 'number' && span.start >= 0 && span.start <= current.length) {
                const before = current.slice(0, span.start);
                if (!before || /\s$/.test(before)) return clean;
                return ` ${clean}`;
            }
            if (!current || /\s$/.test(current)) return clean;
            return ` ${clean}`;
        }

        function parsePlainReport(code) {
            const normalized = String(code ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const lines = normalized.split('\n');
            let title = '';
            let mode = 'done';
            const items = [];
            let currentItem = null;
            let currentQuestion = null;
            let totalQuestions = 0;
            const usedQuestionTags = new Set();

            const appendQuestion = (qInfo) => {
                totalQuestions += 1;
                let tag = qInfo.tag;
                if (!qInfo.explicitTag) {
                    let seq = totalQuestions;
                    while (usedQuestionTags.has(String(seq))) seq += 1;
                    tag = String(seq);
                }
                usedQuestionTags.add(tag);
                const question = {
                    id: `q-${totalQuestions - 1}`,
                    tag,
                    prompt: qInfo.prompt,
                    options: [],
                };
                currentItem.questions.push(question);
                currentQuestion = question;
            };

            for (const rawLine of lines) {
                if (!rawLine || !rawLine.trim()) continue;
                const indent = countIndent(rawLine);
                const trimmed = rawLine.slice(indent).trimEnd();
                if (!trimmed) continue;

                if (currentItem && (indent >= 2 || (rawLine[0] === '\t' && indent >= 1))) {
                    if (trimmed.startsWith('>')) {
                        currentQuestion = null;
                        const detailText = trimmed.slice(1).trim();
                        if (detailText) currentItem.details.push(detailText);
                        continue;
                    }
                    if (trimmed === '?') continue;
                    if (trimmed.startsWith('? ')) {
                        const qInfo = extractQuestionInfo(trimmed.slice(2));
                        if (!qInfo) continue;
                        appendQuestion(qInfo);
                        continue;
                    }
                    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                        const listBody = trimmed.slice(2).trim();
                        if (!listBody) continue;
                        const qInfo = extractQuestionInfo(listBody);
                        if (qInfo && qInfo.explicitTag) {
                            appendQuestion(qInfo);
                            continue;
                        }
                        if (currentQuestion) {
                            currentQuestion.options.push(listBody);
                            continue;
                        }
                        currentItem.details.push(listBody);
                        continue;
                    }
                    currentQuestion = null;
                    const detailText = stripDetailPrefix(trimmed);
                    if (detailText) currentItem.details.push(detailText);
                    continue;
                }

                if (currentItem && trimmed.startsWith('>')) {
                    currentQuestion = null;
                    const detailText = trimmed.slice(1).trim();
                    if (detailText) currentItem.details.push(detailText);
                    continue;
                }

                if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    currentQuestion = null;
                    const { label, summary } = splitItemContent(trimmed.slice(2));
                    if (!label && !summary) continue;
                    currentItem = {
                        id: `item-${items.length}`,
                        label,
                        summary,
                        details: [],
                        questions: [],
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

            const questionCount = items.reduce((sum, item) => sum + item.questions.length, 0);
            return {
                valid: items.length > 0,
                title,
                mode,
                items,
                hasAnyDetails: items.some((item) => item.details.length > 0),
                questionCount,
                hasAnyQuestions: questionCount > 0,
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
                                    onClick: (ev) => {
                                        ev?.stopPropagation?.();
                                    },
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

        function resolveDetailTagTone(tag) {
            const text = String(tag || '');
            if (/(?:盲区|未覆盖|局限|留意|注意)/.test(text)) return 'is-warn';
            if (/(?:风险|副作用|回退|警告)/.test(text)) return 'is-danger';
            if (/(?:实测|验证|通过|结果)/.test(text)) return 'is-ok';
            return 'is-neutral';
        }

        function parseDetailTagLine(line) {
            const text = String(line || '').trim();
            if (!text.startsWith('**')) return null;
            const closeIdx = text.indexOf('**', 2);
            if (closeIdx <= 2) return null;
            const tag = text.slice(2, closeIdx).trim();
            if (!tag) return null;
            const rest = text.slice(closeIdx + 2).trimStart();
            if (!rest.startsWith('：') && !rest.startsWith(':')) return null;
            return {
                tag,
                body: rest.slice(1).trim(),
                tone: resolveDetailTagTone(tag),
            };
        }

        function renderDetailLines(details, handlers) {
            const linkOpts = typeof handlers === 'function'
                ? { onCopyPath: handlers }
                : { onOpenFile: handlers?.onOpenFile, onCopyPath: handlers?.onCopyPath };
            const segments = [];
            let listBuffer = [];
            let codeBuffer = null;

            const renderDetailEntry = (entry, idx) => {
                const parsedTag = entry.text ? parseDetailTagLine(entry.text) : null;
                const itemToneClass = parsedTag && (parsedTag.tone === 'is-warn' || parsedTag.tone === 'is-danger')
                    ? parsedTag.tone
                    : '';
                const itemClass = [
                    'dsh-au-pr-detail-item',
                    itemToneClass,
                    !entry.text && entry.subitems.length > 0 ? 'is-sublist-only' : '',
                ].filter(Boolean).join(' ');
                const contentNodes = [];
                if (parsedTag) {
                    contentNodes.push(
                        h('span', { key: 'tag', className: `dsh-au-pr-detail-tag ${parsedTag.tone}` }, parsedTag.tag)
                    );
                    if (parsedTag.body) {
                        contentNodes.push(...renderInlineRichText(parsedTag.body, linkOpts));
                    }
                } else if (entry.text) {
                    contentNodes.push(...renderInlineRichText(entry.text, linkOpts));
                }
                if (entry.subitems.length > 0) {
                    contentNodes.push(
                        h(
                            'ul',
                            { key: 'sublist', className: 'dsh-au-pr-sublist' },
                            entry.subitems.map((sub, sIdx) => h(
                                'li',
                                { key: `sub-${sIdx}`, className: 'dsh-au-pr-subitem' },
                                ...renderInlineRichText(sub, linkOpts)
                            ))
                        )
                    );
                }
                return h('li', { key: `li-${idx}`, className: itemClass }, ...contentNodes);
            };

            const flushList = () => {
                if (listBuffer.length === 0) return;
                const items = listBuffer;
                listBuffer = [];
                segments.push(
                    h(
                        'ul',
                        { key: `ul-${segments.length}`, className: 'dsh-au-pr-detail-list' },
                        items.map((entry, idx) => renderDetailEntry(entry, idx))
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

            for (const rawLine of (Array.isArray(details) ? details : [])) {
                const line = String(rawLine ?? '');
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
                } else if (line.startsWith('- ') || line.startsWith('* ')) {
                    const subText = line.slice(2).trim();
                    if (!subText) continue;
                    if (listBuffer.length === 0) {
                        listBuffer.push({ text: '', subitems: [subText] });
                    } else {
                        listBuffer[listBuffer.length - 1].subitems.push(subText);
                    }
                } else {
                    listBuffer.push({ text: line, subitems: [] });
                }
            }
            flushCode();
            flushList();
            return segments;
        }

        function ChevronIcon() {
            return h(
                'svg',
                { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, 'aria-hidden': 'true' },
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

        function isInteractiveLinkEvent(ev) {
            const target = ev?.target;
            if (!target || typeof target.closest !== 'function') return false;
            return Boolean(target.closest('a, button, input, textarea, select, .dsh-au-pr-file-link'));
        }

        function hasActiveTextSelection() {
            const win = typeof window !== 'undefined' ? window : globalThis.window;
            try {
                return Boolean(String(win?.getSelection?.()?.toString?.() || '').trim());
            } catch {
                return false;
            }
        }

        function OptionChoiceGroup(props = {}) {
            const {
                questions = [],
                onOpenFile = null,
                onCopyPath = null,
                insertOptionText = null,
                submitComposer = null,
                inputActions = null,
                focusComposer = null,
                onOptionFeedback = null,
                confirmSendWindowMs = 0,
                now = () => Date.now(),
                className = '',
            } = props || {};

            const [insertedKey, setInsertedKey] = useState('');
            const [feedbackText, setFeedbackText] = useState('');
            const feedbackTimerRef = useRef(null);
            const armedOptionRef = useRef(null);

            useEffect(() => {
                ensureStyles();
                return () => {
                    armedOptionRef.current = null;
                    if (feedbackTimerRef.current && typeof clearTimeout === 'function') {
                        clearTimeout(feedbackTimerRef.current);
                        feedbackTimerRef.current = null;
                    }
                };
            }, []);

            const scheduleClearFeedback = (durationMs = 1400) => {
                if (feedbackTimerRef.current && typeof clearTimeout === 'function') {
                    clearTimeout(feedbackTimerRef.current);
                    feedbackTimerRef.current = null;
                }
                if (typeof setTimeout === 'function') {
                    feedbackTimerRef.current = setTimeout(() => {
                        feedbackTimerRef.current = null;
                        armedOptionRef.current = null;
                        setInsertedKey('');
                        setFeedbackText('');
                    }, durationMs);
                    if (typeof feedbackTimerRef.current?.unref === 'function') {
                        feedbackTimerRef.current.unref();
                    }
                }
            };

            const triggerFeedback = (optKey, text, durationMs = 1400) => {
                setInsertedKey(optKey);
                setFeedbackText(text);
                scheduleClearFeedback(durationMs);
            };

            const canDoubleClickSend = Number(confirmSendWindowMs) > 0
                && (typeof submitComposer === 'function' || typeof inputActions?.submit === 'function');

            const markInserted = (optKey, token) => {
                if (canDoubleClickSend) {
                    const windowMs = Number(confirmSendWindowMs);
                    armedOptionRef.current = {
                        key: optKey,
                        token,
                        expiresAt: now() + windowMs,
                    };
                    triggerFeedback(optKey, '已上屏 · 再点发送', windowMs);
                } else {
                    armedOptionRef.current = null;
                    triggerFeedback(optKey, '已上屏 ✓', 1400);
                }
            };

            const trySubmitArmed = (optKey) => {
                if (typeof submitComposer === 'function') {
                    try {
                        const res = submitComposer(inputActions);
                        if (res && res.ok) {
                            armedOptionRef.current = null;
                            triggerFeedback(optKey, '已发送 ✓', 1400);
                            return 'submitted';
                        }
                        if (res && res.mode === 'empty-draft') {
                            armedOptionRef.current = null;
                            return 'empty-draft';
                        }
                    } catch {}
                }
                if (inputActions && typeof inputActions.submit === 'function') {
                    try {
                        inputActions.submit();
                        armedOptionRef.current = null;
                        triggerFeedback(optKey, '已发送 ✓', 1400);
                        return 'submitted';
                    } catch {}
                }
                armedOptionRef.current = null;
                return 'unavailable';
            };

            const fallbackCopyOption = (optKey, token) => {
                armedOptionRef.current = null;
                void copyPathSafely(token);
                const msg = `已复制 ${token}`;
                triggerFeedback(optKey, msg, 1400);
                if (typeof onOptionFeedback === 'function') onOptionFeedback(msg);
            };

            const handlePickOption = (optKey, token) => {
                if (!token || hasActiveTextSelection()) return;

                // 若在 5 秒确认窗口内再次点击同一选项，直接触发发送，不再重复插入选项文本。
                const armed = armedOptionRef.current;
                if (canDoubleClickSend && armed && armed.key === optKey && now() <= armed.expiresAt) {
                    const submitOutcome = trySubmitArmed(optKey);
                    if (submitOutcome === 'submitted') return;
                    if (submitOutcome === 'unavailable') {
                        triggerFeedback(optKey, '请按回车发送', 1400);
                        return;
                    }
                    // 草稿已被用户清空（empty-draft）：回落为重新上屏并开启新一轮 5 秒窗口。
                }

                armedOptionRef.current = null;

                if (typeof insertOptionText === 'function') {
                    let result;
                    try {
                        result = insertOptionText(token, inputActions);
                    } catch {
                        result = { ok: false };
                    }
                    if (result && typeof result.then === 'function') {
                        void result.then((resolved) => {
                            if (resolved && resolved.ok) {
                                markInserted(optKey, token);
                            } else {
                                fallbackCopyOption(optKey, token);
                            }
                        }, () => {
                            fallbackCopyOption(optKey, token);
                        });
                        return;
                    }
                    if (result && result.ok) {
                        markInserted(optKey, token);
                        return;
                    }
                }

                if (inputActions && typeof inputActions.captureInsertion === 'function' && typeof inputActions.insertText === 'function') {
                    try {
                        const span = inputActions.captureInsertion();
                        const draft = typeof inputActions.getDraft === 'function' ? inputActions.getDraft() : '';
                        const payload = formatOptionInsertPayload(token, draft, span);
                        const applied = inputActions.insertText(payload, span);
                        if (applied !== false) {
                            if (typeof focusComposer === 'function') {
                                try { focusComposer(); } catch {}
                            }
                            markInserted(optKey, token);
                            return;
                        }
                    } catch {}
                }

                fallbackCopyOption(optKey, token);
            };

            if (!Array.isArray(questions) || questions.length === 0) return null;

            const groupClass = className ? `dsh-au-pr-q-group ${className}` : 'dsh-au-pr-q-group';
            return h(
                'div',
                { className: groupClass },
                questions.map((q) => {
                    const displayPrompt = stripLegacyQuestionPrefix(q.prompt);
                    const plainPrompt = displayPrompt.replace(/\*\*/g, '').trim();
                    const hasExplicitNum = /^\d+(?:[、：:）)]|\.(?!\d))/.test(plainPrompt);
                    const hasOptions = Array.isArray(q.options) && q.options.length > 0;
                    return h(
                        'div',
                        { key: q.id, className: 'dsh-au-pr-q-item' },
                        (displayPrompt || q.tag)
                            ? h(
                                'div',
                                { className: 'dsh-au-pr-q-prompt' },
                                (!hasExplicitNum && q.tag)
                                    ? h('span', { className: 'dsh-au-pr-q-tag' }, q.tag)
                                    : null,
                                displayPrompt
                                    ? renderInlineRichText(displayPrompt, { onOpenFile, onCopyPath })
                                    : null
                            )
                            : null,
                        hasOptions
                            ? h(
                                'ul',
                                { className: 'dsh-au-pr-q-options' },
                                q.options.map((opt, optIdx) => {
                                    const optKey = `${q.id}-opt-${optIdx}`;
                                    const parsedOpt = parseQuestionOption(opt, q.tag);
                                    const isInserted = insertedKey === optKey && Boolean(feedbackText);
                                    const bodyText = parsedOpt.body || (parsedOpt.code ? '' : parsedOpt.raw);
                                    const showRecCorner = Boolean(parsedOpt.strippedRecommend || parsedOpt.isRecommended);
                                    const itemClass = [
                                        'dsh-au-pr-q-option',
                                        parsedOpt.isRecommended ? 'is-recommended' : '',
                                        showRecCorner ? 'has-rec-corner' : '',
                                        isInserted ? 'is-inserted' : '',
                                    ].filter(Boolean).join(' ');
                                    const pillLabel = parsedOpt.code || '填入';
                                    return h(
                                        'li',
                                        {
                                            key: optKey,
                                            className: itemClass,
                                            'data-option-code': parsedOpt.code || undefined,
                                            onClick: (ev) => {
                                                if (isInteractiveLinkEvent(ev)) return;
                                                handlePickOption(optKey, parsedOpt.token);
                                            },
                                        },
                                        h(
                                            'button',
                                            {
                                                type: 'button',
                                                className: 'dsh-au-pr-opt-code',
                                                title: `点击上屏：${parsedOpt.token}`,
                                                onClick: (ev) => {
                                                    ev?.stopPropagation?.();
                                                    handlePickOption(optKey, parsedOpt.token);
                                                },
                                            },
                                            pillLabel
                                        ),
                                        bodyText
                                            ? h(
                                                'span',
                                                { className: 'dsh-au-pr-opt-body' },
                                                ...renderInlineRichText(bodyText, { onOpenFile, onCopyPath })
                                            )
                                            : null,
                                        isInserted
                                            ? h('span', { className: 'dsh-au-pr-opt-feedback', role: 'status' }, feedbackText)
                                            : null,
                                        showRecCorner
                                            ? h('span', { className: 'dsh-au-pr-opt-rec' }, '推荐')
                                            : null
                                    );
                                })
                            )
                            : null
                    );
                })
            );
        }

        function FenceLayer(props = {}) {
            const { code, streaming, children, openFile, insertOptionText, inputActions, focusComposer } = props || {};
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
                        h('span', { className: 'dsh-au-pr-title' }, cardTitle),
                        parsed.questionCount > 0
                            ? h('span', { className: 'dsh-au-pr-q-summary' }, `含 ${parsed.questionCount} 项待拍板`)
                            : null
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
                        const hasQuestions = item.questions.length > 0;
                        const isExpanded = hasDetails && expandedIds.has(item.id);
                        // 保持整行标题与正文为普通 div（而非 button），有细节时支持整行单击展开/收起，同时保留自由划词与文件链接点击。
                        const toggleBtn = hasDetails
                            ? h(
                                'button',
                                {
                                    type: 'button',
                                    className: 'dsh-au-pr-toggle-btn',
                                    'aria-expanded': isExpanded,
                                    'aria-label': isExpanded ? '收起细节' : '展开细节',
                                    title: isExpanded ? '收起细节' : '展开细节',
                                    onClick: (ev) => {
                                        ev?.stopPropagation?.();
                                        toggleItem(item.id);
                                    },
                                },
                                h('span', { className: 'dsh-au-pr-chevron' }, h(ChevronIcon))
                            )
                            : null;
                        const qBadgeNode = hasQuestions
                            ? h('span', { className: 'dsh-au-pr-q-badge' }, `待拍板 ${item.questions.map((q) => q.tag).join('/')}`)
                            : null;
                        const labelNodes = item.label
                            ? renderInlineRichText(item.label, { onOpenFile, onCopyPath: handleCopyPath })
                            : [];
                        const summaryNode = item.summary
                            ? h('div', { className: 'dsh-au-pr-summary' }, ...renderInlineRichText(item.summary, { onOpenFile, onCopyPath: handleCopyPath }))
                            : null;
                        const detailsNode = isExpanded
                            ? h(
                                'div',
                                { className: 'dsh-au-pr-details' },
                                ...renderDetailLines(item.details, { onOpenFile, onCopyPath: handleCopyPath })
                            )
                            : null;
                        const qboxNode = hasQuestions
                            ? h(
                                'div',
                                { className: 'dsh-au-pr-qbox' },
                                h(OptionChoiceGroup, {
                                    questions: item.questions,
                                    onOpenFile,
                                    onCopyPath: handleCopyPath,
                                    insertOptionText,
                                    inputActions,
                                    focusComposer,
                                })
                            )
                            : null;
                        return h(
                            'div',
                            { key: item.id, className: 'dsh-au-pr-item' },
                            h(
                                'div',
                                {
                                    className: `dsh-au-pr-row${hasDetails ? ' is-clickable' : ' is-static'}`,
                                    onClick: hasDetails
                                        ? (ev) => {
                                            if (hasActiveTextSelection() || isInteractiveLinkEvent(ev)) return;
                                            toggleItem(item.id);
                                        }
                                        : undefined,
                                },
                                item.label
                                    ? h(
                                        'div',
                                        { className: 'dsh-au-pr-row-head' },
                                        h('div', { className: 'dsh-au-pr-label' }, ...labelNodes, qBadgeNode),
                                        toggleBtn
                                    )
                                    : ((hasDetails || hasQuestions)
                                        ? h('div', { className: 'dsh-au-pr-row-head' }, summaryNode, qBadgeNode, toggleBtn)
                                        : null),
                                item.label ? summaryNode : ((hasDetails || hasQuestions) ? null : summaryNode)
                            ),
                            detailsNode,
                            qboxNode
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

        function parsePlainOptions(code) {
            const normalized = String(code ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const lines = normalized.split('\n');
            let title = '';
            const questions = [];
            const hints = [];
            let currentQuestion = null;
            const usedTags = new Set();

            const appendQuestion = (qInfo) => {
                const bodyAfterTag = qInfo.prompt
                    .replace(/\*\*/g, '')
                    .replace(/^(?:Q?\d+)\s*[.、：:）)]?\s*/i, '')
                    .trim();
                if (!bodyAfterTag) return;
                let tag = qInfo.tag;
                if (!qInfo.explicitTag) {
                    let seq = questions.length + 1;
                    while (usedTags.has(String(seq))) seq += 1;
                    tag = String(seq);
                }
                usedTags.add(tag);
                const question = {
                    id: `opt-q-${questions.length}`,
                    tag,
                    prompt: qInfo.prompt,
                    options: [],
                };
                questions.push(question);
                currentQuestion = question;
            };

            for (const rawLine of lines) {
                if (!rawLine || !rawLine.trim()) continue;
                const trimmed = rawLine.trim();

                if (trimmed.startsWith('>')) {
                    currentQuestion = null;
                    const hintText = trimmed.slice(1).trim();
                    if (hintText) hints.push(hintText);
                    continue;
                }

                if (trimmed === '?') continue;
                if (trimmed.startsWith('? ')) {
                    const qInfo = extractQuestionInfo(trimmed.slice(2));
                    if (qInfo) appendQuestion(qInfo);
                    continue;
                }

                if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    const body = trimmed.slice(2).trim();
                    if (!body || !body.replace(/\*/g, '').trim()) continue;
                    const qInfo = extractQuestionInfo(body);
                    if (qInfo && qInfo.explicitTag) {
                        appendQuestion(qInfo);
                        continue;
                    }
                    if (!currentQuestion) {
                        const fallbackTag = usedTags.has('1') ? '' : '1';
                        if (fallbackTag) usedTags.add(fallbackTag);
                        currentQuestion = {
                            id: `opt-q-${questions.length}`,
                            tag: fallbackTag,
                            prompt: '',
                            options: [],
                        };
                        questions.push(currentQuestion);
                    }
                    currentQuestion.options.push(body);
                    continue;
                }

                if (questions.length === 0) {
                    const header = parseHeaderField(trimmed);
                    if (header?.field === 'title') {
                        title = header.value;
                        continue;
                    }
                }

                const qInfo = extractQuestionInfo(trimmed);
                if (qInfo && qInfo.explicitTag) {
                    appendQuestion(qInfo);
                }
            }

            return {
                valid: questions.length > 0,
                title,
                questions,
                hints,
            };
        }

        function OptionsFenceLayer(props = {}) {
            const { code, streaming, children, openFile, insertOptionText, submitComposer, inputActions, focusComposer, now } = props || {};
            const features = typeof useFeatures === 'function' ? useFeatures() : { plainReportCard: false };
            const enabled = features?.plainReportCard === true;
            const { copyFeedback, handleCopyPath } = useCopyFeedback();

            const parsed = useMemo(() => parsePlainOptions(code), [code]);

            if (!enabled || !parsed.valid) {
                return children !== undefined ? children : null;
            }

            const onOpenFile = typeof openFile === 'function' ? openFile : null;
            const cardTitle = parsed.title || '下一步';

            return h(
                'section',
                {
                    className: 'dsh-au-po-card',
                    'data-au-options': '1',
                    'data-streaming': streaming ? 'true' : 'false',
                },
                h(
                    'header',
                    { className: 'dsh-au-po-head' },
                    h(
                        'div',
                        { className: 'dsh-au-po-head-left' },
                        h('span', { className: 'dsh-au-po-badge' }, '下一步'),
                        cardTitle !== '下一步'
                            ? h('span', { className: 'dsh-au-po-title' }, cardTitle)
                            : null
                    ),
                    copyFeedback
                        ? h('span', { className: 'dsh-au-pr-toast', role: 'status' }, copyFeedback)
                        : null
                ),
                h(
                    'div',
                    { className: 'dsh-au-po-body' },
                    h(OptionChoiceGroup, {
                        questions: parsed.questions,
                        onOpenFile,
                        onCopyPath: handleCopyPath,
                        insertOptionText,
                        submitComposer,
                        inputActions,
                        focusComposer,
                        confirmSendWindowMs: 5000,
                        now,
                    })
                ),
                parsed.hints.length > 0
                    ? h(
                        'div',
                        { className: 'dsh-au-po-hint' },
                        parsed.hints.map((hint, idx) => h(
                            'div',
                            { key: `hint-${idx}` },
                            ...renderInlineRichText(hint, { onOpenFile, onCopyPath: handleCopyPath })
                        ))
                    )
                    : null
            );
        }

        function resolveStepNoteTone(tag, body) {
            const t = String(tag || '').trim();
            const b = String(body || '').trim();
            if (/失败|异常|阻塞|错误|报错|\[!\]/i.test(t)) return 'danger';
            if (/微调|调整|变更|改道|注意|\[~\]/i.test(t) || /微调为|后续步骤调整/i.test(b)) return 'warn';
            if (/完成|通过|就绪|搞定|\[x\]/i.test(t)) return 'ok';
            return 'neutral';
        }

        function parsePlainStepNote(code) {
            const normalized = String(code ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const lines = normalized.split('\n');
            const entries = [];

            for (const rawLine of lines) {
                const trimmed = rawLine.trim();
                if (!trimmed) continue;
                const cleaned = trimmed.replace(/^[-*]\s+/, '').trim();
                if (!cleaned) continue;

                let tag = '';
                let body = '';
                const sepMatch = cleaned.match(/^(.{1,24}?)\s*(?:\||：|:(?=\s|$)|—|–)\s*(.*)$/);
                if (sepMatch) {
                    tag = sepMatch[1].replace(/\*\*/g, '').trim();
                    body = sepMatch[2].trim();
                } else {
                    const boldMatch = cleaned.match(/^\*\*(.{1,24}?)\*\*\s*(.*)$/);
                    if (boldMatch) {
                        tag = boldMatch[1].trim();
                        body = boldMatch[2].trim();
                    } else {
                        const stepPrefix = cleaned.match(/^(第\s*\d+\s*步(?:已完成|完成|微调|调整|异常|失败)?|步骤\s*\d+)(?:\s*[，,]\s*|\s+)(.*)$/);
                        if (stepPrefix) {
                            tag = stepPrefix[1].replace(/\s+/g, '');
                            body = stepPrefix[2].trim();
                        } else {
                            tag = cleaned.length <= 16 ? cleaned : '进度';
                            body = cleaned.length <= 16 ? '' : cleaned;
                        }
                    }
                }

                if (!tag && !body) continue;
                entries.push({
                    id: `sn-${entries.length}`,
                    tag: tag || '进度',
                    body,
                    tone: resolveStepNoteTone(tag, body),
                });
            }

            return {
                valid: entries.length > 0,
                entries,
            };
        }

        function StepNoteFenceLayer(props = {}) {
            const { code, streaming, children, openFile } = props || {};
            const features = typeof useFeatures === 'function' ? useFeatures() : { plainReportCard: false };
            const enabled = features?.plainReportCard === true;
            const { copyFeedback, handleCopyPath } = useCopyFeedback();

            if (!enabled) return children ?? null;

            const parsed = parsePlainStepNote(code);
            if (!parsed.valid) {
                if (streaming) return null;
                return children ?? null;
            }

            const onOpenFile = typeof openFile === 'function' ? openFile : null;
            return h(
                'div',
                {
                    className: 'dsh-au-sn-list',
                    'data-au-step-note': '1',
                    'data-streaming': streaming ? '1' : '0',
                },
                parsed.entries.map((entry) => h(
                    'div',
                    { key: entry.id, className: 'dsh-au-sn-row' },
                    h('span', { className: `dsh-au-pr-detail-tag is-${entry.tone}` }, entry.tag),
                    entry.body
                        ? h(
                            'span',
                            { className: 'dsh-au-sn-body' },
                            ...renderInlineRichText(entry.body, { onOpenFile, onCopyPath: handleCopyPath })
                        )
                        : null
                )),
                copyFeedback
                    ? h('span', { className: 'dsh-au-pr-toast', role: 'status' }, copyFeedback)
                    : null
            );
        }

        return {
            ensureStyles,
            parsePlainReport,
            parsePlainSteps,
            parsePlainStepNote,
            parsePlainOptions,
            parseQuestionOption,
            formatOptionInsertPayload,
            parseFileLinkTarget,
            buildSessionFileResourceUrl,
            renderInlineRichText,
            renderDetailLines,
            OptionChoiceGroup,
            FenceLayer,
            StepsFenceLayer,
            StepNoteFenceLayer,
            OptionsFenceLayer,
            helpers: {
                ensureStyles,
                parsePlainReport,
                parsePlainSteps,
                parsePlainStepNote,
                parsePlainOptions,
                parseQuestionOption,
                formatOptionInsertPayload,
                parseFileLinkTarget,
                buildSessionFileResourceUrl,
                renderInlineRichText,
                renderDetailLines,
                OptionChoiceGroup,
                FenceLayer,
                StepsFenceLayer,
                StepNoteFenceLayer,
                OptionsFenceLayer,
            },
        };
    })();
