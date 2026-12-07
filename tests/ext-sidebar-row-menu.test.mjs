// 扩展侧边栏条目「…」更多菜单：扩展只给 menu 数据，dsh-au 按 DSH 原生会话菜单样式绘制
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shell = readFileSync(new URL('../client/src/11-shell.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../client/src/02-styles.js', import.meta.url), 'utf8');

test('条目声明 menu 时渲染「…」按钮，菜单挂到 body 并可用 Esc / 点外部关闭', () => {
  assert.match(shell, /Array\.isArray\(item\.menu\)/);
  assert.match(shell, /className: `dsh-au-ext-row-more/);
  assert.match(shell, /'aria-haspopup': 'menu'/);
  assert.match(shell, /ReactDOM\.createPortal\(\s*h\('div', \{ className: 'dsh-au-ext-row-menu', role: 'menu'/);
  assert.match(shell, /event\.key === 'Escape'/);
  assert.match(shell, /role: 'menuitem'/);
});

test('菜单使用不透明主题实底变量，触屏设备常显「…」按钮，定位不写内联 fixed', () => {
  assert.match(styles, /\.dsh-au-ext-row-menu \{ position:fixed;[^}]*background:var\(--dsw-alias-bg-layer-2/);
  assert.doesNotMatch(styles, /\.dsh-au-ext-row-menu \{[^}]*var\(--dsw-menu-surface-fill/);
  assert.match(styles, /var\(--dsw-elevation-prominent/);
  assert.match(styles, /@media \(hover: none\) \{ \.dsh-au-remote-session-row\.has-menu \.dsh-au-ext-row-more \{ display:inline-flex; \}/);
  assert.doesNotMatch(shell, /position:\s*'fixed'/);
});
