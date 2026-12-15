import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalTodoActions, isBlankTodoCard, isEligibleRecentCard } from '../lib/todo/index.js';
import { listConversationSummaries } from '../lib/session-reader.js';
import {
  hideTodoConversation,
  isPinnedOrHighPriority,
  loadTodoStore,
  normalizeRecentPriority,
  savePinned,
  savePriority,
} from '../lib/todo/todo-store.js';

function withTempTodoStore(fn) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-au-recent-group-'));
    process.env.DSH_AU_TODO_PATH = join(dir, 'dsh-au-todo.json');
    try {
      await fn();
    } finally {
      delete process.env.DSH_AU_TODO_PATH;
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('normalizeRecentPriority keeps P0-P2 and normalizes P3-P8 or empty values to empty string', () => {
  assert.equal(normalizeRecentPriority('P0'), 'P0');
  assert.equal(normalizeRecentPriority('P1'), 'P1');
  assert.equal(normalizeRecentPriority('P2'), 'P2');

  for (const legacy of ['P3', 'P4', 'P5', 'P6', 'P7', 'P8', '', null, undefined, 'P9']) {
    assert.equal(normalizeRecentPriority(legacy), '');
  }

  assert.equal(isPinnedOrHighPriority({ pinned: true, priority: 'P4' }), true);
  assert.equal(isPinnedOrHighPriority({ pinned: false, priority: 'P0' }), true);
  assert.equal(isPinnedOrHighPriority({ pinned: false, priority: 'P2' }), true);
  assert.equal(isPinnedOrHighPriority({ pinned: false, priority: 'P3' }), false);
  assert.equal(isPinnedOrHighPriority({ pinned: false, priority: 'P4' }), false);
  assert.equal(isPinnedOrHighPriority(null), false);
});

test('savePinned(id, true) clears hidden and hiddenAt after hideTodoConversation', withTempTodoStore(() => {
  const sessionId = 'sess-pin-reopen';
  assert.deepEqual(hideTodoConversation(sessionId, { updatedAt: 10_000 }), { ok: true });
  let entry = loadTodoStore().conversations[sessionId];
  assert.equal(entry.hidden, true);
  assert.equal(entry.hiddenAt, 10_000);

  // 取消固定不会误解除隐藏
  assert.deepEqual(savePinned(sessionId, false), { ok: true });
  entry = loadTodoStore().conversations[sessionId];
  assert.equal(entry.hidden, true);
  assert.equal(entry.hiddenAt, 10_000);

  // 手动固定立即解除隐藏并清理完成水位线
  assert.deepEqual(savePinned(sessionId, true), { ok: true });
  entry = loadTodoStore().conversations[sessionId];
  assert.equal(entry.pinned, true);
  assert.equal(entry.hidden, false);
  assert.equal('hiddenAt' in entry, false);
}));

test('savePriority clears hidden for P0-P2 while keeping hidden for P4', withTempTodoStore(() => {
  const sessionId = 'sess-prio-reopen';
  assert.deepEqual(hideTodoConversation(sessionId, { lastUserMessageAt: 20_000 }), { ok: true });

  // 设为 P4（清除优先级）不解除隐藏
  assert.deepEqual(savePriority(sessionId, 'P4'), { ok: true });
  let entry = loadTodoStore().conversations[sessionId];
  assert.equal(entry.priority, 'P4');
  assert.equal(entry.hidden, true);
  assert.equal(entry.hiddenAt, 20_000);

  // 设为 P1（及 P0/P2）自动解除隐藏并清理 hiddenAt
  assert.deepEqual(savePriority(sessionId, 'P1'), { ok: true });
  entry = loadTodoStore().conversations[sessionId];
  assert.equal(entry.priority, 'P1');
  assert.equal(entry.hidden, false);
  assert.equal('hiddenAt' in entry, false);
}));

test('getLocalSessions supplements missing pinned or high-priority sessions from listLocalWorkspaces without duplicates or unnecessary calls', withTempTodoStore(async () => {
  savePinned('sess-old-pinned', true);
  savePriority('sess-old-p0', 'P0');
  savePinned('sess-hidden-pinned', true);
  hideTodoConversation('sess-hidden-pinned', { updatedAt: 30_000 });

  const workspaceCalls = [];
  const actions = createLocalTodoActions({
    getLocalDevice: () => ({ deviceId: 'demo-device', name: '示例设备' }),
    listLocalSessions: async () => [
      { sessionId: 'sess-recent', title: '近期会话', summary: 'recent', workspace: 'demo-ws', updatedAt: 50_000, status: 'idle' },
    ],
    listLocalWorkspaces: async (limit) => {
      workspaceCalls.push(limit);
      return [
        {
          workspaceId: 'ws-1',
          title: 'demo-workspace',
          path: '/tmp/demo-workspace',
          sessions: [
            {
              sessionId: 'sess-old-pinned',
              title: '老固定对话',
              summary: 'pinned summary',
              cwd: '/tmp/demo-workspace',
              updatedAt: 1000,
              lastUserMessageAt: 900,
              status: 'idle',
              stateSeq: 5,
              endSeq: 5,
              ackedSeq: 5,
            },
            {
              sessionId: 'sess-hidden-pinned',
              title: '已移出的固定对话',
              summary: 'hidden',
              updatedAt: 2000,
              status: 'idle',
            },
          ],
        },
        {
          workspaceId: 'ws-2',
          title: 'other-workspace',
          path: '/tmp/other-workspace',
          sessions: [
            // 同一 sessionId 出现在多个工作区条目时不得重复加入
            {
              sessionId: 'sess-old-pinned',
              title: '老固定对话重复项',
              updatedAt: 1000,
              status: 'idle',
            },
            {
              sessionId: 'sess-old-p0',
              title: '老高优对话',
              summary: 'p0 summary',
              updatedAt: 1500,
              status: 'done',
              stateSeq: 8,
              endSeq: 8,
              ackedSeq: 6,
            },
          ],
        },
      ];
    },
  });

  const cards = await actions.getLocalSessions();
  assert.deepEqual(workspaceCalls, [200]);
  assert.deepEqual(cards.map((c) => c.sessionId), ['sess-recent', 'sess-old-pinned', 'sess-old-p0']);

  const pinnedCard = cards.find((c) => c.sessionId === 'sess-old-pinned');
  assert.equal(pinnedCard.title, '老固定对话');
  assert.equal(pinnedCard.summary, 'pinned summary');
  assert.equal(pinnedCard.workspace, 'demo-workspace');
  assert.equal(pinnedCard.cwd, '/tmp/demo-workspace');
  assert.equal(pinnedCard.workspaceId, 'ws-1');
  assert.equal(pinnedCard.updatedAt, 1000);
  assert.equal(pinnedCard.lastUserMessageAt, 900);
  assert.equal(pinnedCard.status, 'idle');
  assert.equal(pinnedCard.stateSeq, 5);
  assert.equal(pinnedCard.endSeq, 5);
  assert.equal(pinnedCard.ackedSeq, 5);
  assert.equal(pinnedCard.pinned, true);
  assert.equal(pinnedCard.deviceId, 'demo-device');
  assert.equal(pinnedCard.deviceName, '示例设备');
  assert.equal(pinnedCard.isLocal, true);

  const p0Card = cards.find((c) => c.sessionId === 'sess-old-p0');
  assert.equal(p0Card.priority, 'P0');
  assert.equal(p0Card.workspace, 'other-workspace');
  assert.equal(p0Card.cwd, '/tmp/other-workspace');
  assert.equal(p0Card.workspaceId, 'ws-2');
  assert.equal(p0Card.status, 'done');

  // 若固定/高优会话均已在 listLocalSessions(50) 中返回，则不再额外调用 listLocalWorkspaces
  const noExtraCalls = [];
  const fastActions = createLocalTodoActions({
    getLocalDevice: () => ({ deviceId: 'demo-device', name: '示例设备' }),
    listLocalSessions: async () => [
      { sessionId: 'sess-old-pinned', title: '已在前50', updatedAt: 50_000, status: 'idle' },
      { sessionId: 'sess-old-p0', title: '已在前50', updatedAt: 40_000, status: 'idle' },
    ],
    listLocalWorkspaces: async (limit) => {
      noExtraCalls.push(limit);
      return [];
    },
  });
  const fastCards = await fastActions.getLocalSessions();
  assert.equal(fastCards.length, 2);
  assert.deepEqual(noExtraCalls, []);
}));

test('isEligibleRecentCard evicts stale idle cards after 48h while protecting pinned, P0-P2, and active/unread cards', () => {
  const now = 1_700_000_000_000;
  const staleAt = now - 72 * 60 * 60 * 1000;

  assert.equal(isEligibleRecentCard({ status: 'idle', priority: 'P4', updatedAt: staleAt }, now), false);
  assert.equal(isEligibleRecentCard({ status: 'idle', priority: 'P3', updatedAt: staleAt }, now), false);
  assert.equal(isEligibleRecentCard({ status: 'idle', updatedAt: now - 1000 }, now), true);

  assert.equal(isEligibleRecentCard({ status: 'idle', pinned: true, priority: 'P4', updatedAt: staleAt }, now), true);
  for (const priority of ['P0', 'P1', 'P2']) {
    assert.equal(isEligibleRecentCard({ status: 'idle', priority, updatedAt: staleAt }, now), true);
  }
  for (const status of ['waiting', 'error', 'busy', 'running', 'done']) {
    assert.equal(isEligibleRecentCard({ status, priority: 'P4', updatedAt: staleAt }, now), true);
  }

  assert.equal(isBlankTodoCard({ title: '未命名对话', priority: 'P1', status: 'idle' }), false);
  assert.equal(isBlankTodoCard({ title: '未命名对话', priority: 'P3', status: 'idle' }), true);
});

test('listConversationSummaries supports explicit limit up to 200 while keeping default 50', async () => {
  const records = Array.from({ length: 80 }, (_, index) => ({
    header: { id: `sess-${index}`, title: `会话 ${index}`, createdAt: 10_000 - index },
  }));
  const ctx = {
    get: (key) => (key === 'sessionQuery'
      ? {
          listSessions: async () => records,
          observeSession: async () => ({ events: [] }),
        }
      : null),
  };

  const defaultList = await listConversationSummaries(ctx, null);
  assert.equal(defaultList.length, 50);

  const extendedList = await listConversationSummaries(ctx, null, 200);
  assert.equal(extendedList.length, 80);
});

async function loadClientPluginHelpers() {
  const { outFile } = await import('../scripts/build-client.js');
  const code = readFileSync(outFile, 'utf8');
  let captured = null;
  const win = {
    name: '',
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
    location: { href: 'http://127.0.0.1:8722/' },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    __ModuleLoader__: {
      load(def) {
        captured = def;
      },
    },
  };
  const fakeReact = {
    createElement: (type, props, children) => ({ type, props: { ...(props || {}), children } }),
    Fragment: 'Fragment',
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (val) => ({ current: val }),
  };
  const fakeReactDom = {
    createPortal: (child, container) => ({ portal: child, container }),
    render: () => {},
    unmountComponentAtNode: () => {},
  };
  new Function('window', 'document', 'navigator', 'localStorage', code)(
    win,
    { documentElement: { setAttribute() {}, getAttribute: () => null }, head: { appendChild() {} }, querySelector: () => null, querySelectorAll: () => [] },
    win.navigator,
    { getItem: () => null, setItem() {}, removeItem() {} },
  );
  return captured.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return fakeReactDom;
    throw new Error(`unexpected require: ${id}`);
  });
}

test('client partitionRecentCards enforces two-tier ordering and 48h eviction immunity', async () => {
  const plugin = await loadClientPluginHelpers();
  const { partitionRecentCards } = plugin.apply.todo;
  assert.equal(typeof partitionRecentCards, 'function');

  const now = 1_700_000_000_000;
  const staleAt = now - 72 * 60 * 60 * 1000;
  const cards = [
    { sessionId: 'stale-idle-p4', deviceId: 'local', status: 'idle', priority: 'P4', pinned: false, updatedAt: staleAt },
    { sessionId: 'stale-idle-p3', deviceId: 'local', status: 'idle', priority: 'P3', pinned: false, updatedAt: staleAt },
    { sessionId: 'pinned-only-stale', deviceId: 'local', status: 'idle', priority: 'P4', pinned: true, updatedAt: staleAt },
    { sessionId: 'p2-stale', deviceId: 'local', status: 'idle', priority: 'P2', pinned: false, updatedAt: staleAt },
    { sessionId: 'p0-stale', deviceId: 'local', status: 'idle', priority: 'P0', pinned: false, updatedAt: staleAt },
    { sessionId: 'p1-recent', deviceId: 'local', status: 'idle', priority: 'P1', pinned: false, updatedAt: now - 5000 },
    { sessionId: 'dyn-idle-older', deviceId: 'local', status: 'idle', priority: 'P4', pinned: false, updatedAt: now - 60_000 },
    { sessionId: 'dyn-idle-newer', deviceId: 'local', status: 'idle', priority: 'P4', pinned: false, updatedAt: now - 10_000 },
    { sessionId: 'dyn-busy-stale', deviceId: 'local', status: 'busy', priority: 'P4', pinned: false, updatedAt: staleAt },
    { sessionId: 'dyn-done-stale', deviceId: 'local', status: 'done', priority: 'P4', pinned: false, updatedAt: staleAt },
    { sessionId: 'dyn-waiting-stale', deviceId: 'local', status: 'waiting', priority: 'P4', pinned: false, updatedAt: staleAt },
    { sessionId: 'dyn-error-stale', deviceId: 'local', status: 'error', priority: 'P4', pinned: false, updatedAt: staleAt },
  ];

  const { pinnedCards, dynamicCards } = partitionRecentCards(cards, now);
  assert.deepEqual(
    pinnedCards.map((c) => c.sessionId),
    ['p0-stale', 'p1-recent', 'p2-stale', 'pinned-only-stale'],
  );
  assert.deepEqual(
    dynamicCards.map((c) => c.sessionId),
    ['dyn-error-stale', 'dyn-waiting-stale', 'dyn-done-stale', 'dyn-busy-stale', 'dyn-idle-newer', 'dyn-idle-older'],
  );
});

test('client shouldSwitchToLocalOnSidebarClick returns false for clicks inside [data-dsh-au-recent-group="1"]', async () => {
  const plugin = await loadClientPluginHelpers();
  const { shouldSwitchToLocalOnSidebarClick } = plugin.apply.remoteWorkspaces;
  assert.equal(typeof shouldSwitchToLocalOnSidebarClick, 'function');

  const doc = {
    documentElement: {
      getAttribute: (name) => (name === 'data-dsh-au-remote-active' ? 'true' : null),
    },
  };
  const makeTarget = (matchedSelectors, attrs = {}) => ({
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector) => {
      for (const item of matchedSelectors) {
        if (selector.includes(item)) {
          return {
            getAttribute: (name) => attrs[name] ?? null,
          };
        }
      }
      return null;
    },
  });

  const recentTarget = makeTarget(['aside[data-slot="sidebar"]', '[data-dsh-au-recent-group="1"]']);
  assert.equal(shouldSwitchToLocalOnSidebarClick(recentTarget, doc), false);

  const localRowTarget = makeTarget(
    ['aside[data-slot="sidebar"]', '[data-row-key^="session:"]'],
    { 'data-row-key': 'session:local-sess-1' },
  );
  assert.equal(shouldSwitchToLocalOnSidebarClick(localRowTarget, doc), true);
});

test('scrollSidebarToSession scrolls to top recent item when present and keeps bottom fallback when absent', async () => {
  const plugin = await loadClientPluginHelpers();
  const { scrollSidebarToSession } = plugin.apply.remoteWorkspaces;
  const { isSessionInRecentGroup, revealSessionInRecentGroup } = plugin.apply.todo;
  assert.equal(typeof isSessionInRecentGroup, 'function');
  assert.equal(typeof revealSessionInRecentGroup, 'function');

  // 注入一条近期会话缓存，模拟命中「最近」分组
  const now = Date.now();
  await plugin.apply.todo.togglePinSessionToRecent({
    deviceId: 'local',
    sessionId: 'sess-in-recent',
    title: '近期对话',
    workspace: 'DemoApp',
    updatedAt: now,
    isLocal: true,
    status: 'idle',
  });
  assert.equal(isSessionInRecentGroup('sess-in-recent', 'local'), true);
  assert.equal(isSessionInRecentGroup('sess-old-outside', 'local'), false);

  let recentScrolled = 0;
  let bottomScrolled = 0;
  const recentRowEl = {
    getAttribute: (name) => (name === 'data-recent-session-id' ? 'sess-in-recent' : null),
    scrollIntoView: () => { recentScrolled += 1; },
  };
  const recentRootEl = {
    hasAttribute: () => false,
    querySelectorAll: (sel) => (sel === '.dsh-au-recent-item' ? [recentRowEl] : []),
  };
  const bottomRowEl = {
    closest: () => null,
    scrollIntoView: () => { bottomScrolled += 1; },
  };
  const fakeDoc = {
    querySelector: (sel) => {
      if (sel.includes('data-dsh-au-recent-group="1"')) return recentRootEl;
      if (sel === '[data-row-key="session:sess-old-outside"]') return bottomRowEl;
      if (sel === '[data-row-key="session:sess-in-recent"]') return bottomRowEl;
      return null;
    },
  };

  // 1) 命中「最近」分组：只滚顶部最近条目，不滚底部树
  scrollSidebarToSession('sess-in-recent', { isLocal: true }, fakeDoc);
  assert.equal(recentScrolled, 1);
  assert.equal(bottomScrolled, 0);

  // 2) 不在「最近」分组：不触发顶部滚回，保持底部默认定位
  scrollSidebarToSession('sess-old-outside', { isLocal: true }, fakeDoc);
  assert.equal(recentScrolled, 1);
  assert.equal(bottomScrolled, 1);
});

test('client bundle suppresses duplicate bottom selection highlight when recent item is selected and routes shortcuts through recent reveal', async () => {
  const { readFileSync } = await import('node:fs');
  const clientCode = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  assert.match(clientCode, /html\[data-dsh-au-recent-selected="true"\] \[data-row-key\^="session:"\]:not\(:hover\)/);
  assert.match(clientCode, /const revealedInRecent = revealSessionInRecentGroup\(/);
  assert.match(clientCode, /todoClient\.helpers\.revealSessionInRecentGroup\(/);
  assert.match(clientCode, /onContextMenu:/);
  assert.match(clientCode, /dsh-au-recent-ctx-menu/);
});

test('startNewSessionForRecentCard starts local session in matching workspace/cwd and remote session via activateRemoteWorkspace', async () => {
  const plugin = await loadClientPluginHelpers();
  const { startNewSessionForRecentCard } = plugin.apply.todo;
  assert.equal(typeof startNewSessionForRecentCard, 'function');

  // 1) 本机命中同目录工作区 -> 调用 uiWorkspace.startSession(workspaceId)
  const startedIds = [];
  const fakeCtx = {
    get: (name) => {
      if (name === 'uiWorkspace') {
        return { startSession: (wsId) => { startedIds.push(wsId); } };
      }
      if (name === 'workspaces') {
        return {
          list: {
            getSnapshot: () => ({
              items: [
                { workspaceId: 'ws-demo-1', path: '/demo/workspace-a', sessionIds: ['s-old'] },
                { workspaceId: 'ws-demo-2', path: '/demo/workspace-b', sessionIds: ['s-local-1'] },
              ],
            }),
          },
        };
      }
      if (name === 'sessions') {
        return { list: { getSnapshot: () => ({ byId: {} }) } };
      }
      return null;
    },
  };
  const localRes = await startNewSessionForRecentCard(
    { sessionId: 's-local-x', cwd: '/demo/workspace-a/', workspace: 'workspace-a', deviceId: 'local' },
    { isLocal: true, ctx: fakeCtx },
  );
  assert.equal(localRes.ok, true);
  assert.equal(localRes.workspaceId, 'ws-demo-1');
  assert.deepEqual(startedIds, ['ws-demo-1']);

  // 2) 本机未注册目录但支持 workspaces.create -> 自动按目录注册并开新对话
  const createdPaths = [];
  const fakeCreateCtx = {
    get: (name) => {
      if (name === 'uiWorkspace') return { startSession: (wsId) => { startedIds.push(wsId); } };
      if (name === 'workspaces') {
        return {
          list: { getSnapshot: () => ({ items: [] }) },
          create: async ({ path }) => { createdPaths.push(path); return { workspaceId: 'ws-created-99' }; },
        };
      }
      if (name === 'sessions') return { list: { getSnapshot: () => ({ byId: {} }) } };
      return null;
    },
  };
  const createRes = await startNewSessionForRecentCard(
    { sessionId: 's-local-newdir', cwd: '/demo/new-project', workspace: 'new-project', deviceId: 'local' },
    { isLocal: true, ctx: fakeCreateCtx },
  );
  assert.equal(createRes.ok, true);
  assert.equal(createRes.workspaceId, 'ws-created-99');
  assert.deepEqual(createdPaths, ['/demo/new-project']);

  // 3) 远端对话 -> 通过 activateRemoteWorkspace({ createNew: true }) 传入对应目录与工作区
  const rwStore = plugin.apply.remoteWorkspaces.store;
  const remoteWs = {
    deviceId: 'example-mac',
    deviceName: 'example-mac',
    workspaceId: 'remote-ws-7',
    path: '/Users/demo/project-x',
    title: 'project-x',
    key: 'example-mac:remote-ws-7',
    sessions: [],
  };
  rwStore.nativeSessionById.set('s-remote-1', { ws: remoteWs, session: { sessionId: 's-remote-1' } });
  const remoteRes = await startNewSessionForRecentCard(
    { sessionId: 's-remote-1', deviceId: 'example-mac', deviceName: 'example-mac', cwd: '/Users/demo/project-x', workspace: 'project-x' },
    { isLocal: false },
  );
  assert.equal(remoteRes.ok, true);
  assert.equal(remoteRes.isLocal, false);
  assert.equal(remoteRes.workspace.path, '/Users/demo/project-x');
  assert.equal(remoteRes.workspace.workspaceId, 'remote-ws-7');
});

test('writeConversationDraftToLocalStorage persists draft text for new session while preserving existing fields', async () => {
  const plugin = await loadClientPluginHelpers();
  const { writeConversationDraftToLocalStorage } = plugin.apply.todo;
  assert.equal(typeof writeConversationDraftToLocalStorage, 'function');

  const storeMap = new Map([
    ['dsh.conversation.sess-new-1', JSON.stringify({ view: 'chat', draft: 'old' })],
  ]);
  const storage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => { storeMap.set(k, String(v)); },
  };
  const draft = '请先读取以下历史会话日志压缩包，基于其中的完整上下文继续后续工作：\n/demo/exports/dsh-session-abc.zip\n先告诉我目标，和预期执行的步骤，以及下一步是什么';
  const ok = writeConversationDraftToLocalStorage('sess-new-1', draft, storage);
  assert.equal(ok, true);
  assert.deepEqual(JSON.parse(storeMap.get('dsh.conversation.sess-new-1')), { view: 'chat', draft });
});

test('recent group expands dynamic cards in batches of 5 and maps status to native StateDot', async () => {
  const plugin = await loadClientPluginHelpers();
  const {
    RECENT_DYNAMIC_LIMIT,
    RECENT_DYNAMIC_STEP,
    getNextRecentDynamicLimit,
    getRevealRecentDynamicLimit,
    resolveRecentNativeStatusDot,
  } = plugin.apply.todo;

  assert.equal(RECENT_DYNAMIC_LIMIT, 5);
  assert.equal(RECENT_DYNAMIC_STEP, 5);

  // 点击「展开其余」时按 5 条一组递增，而不是一次性展开全部
  assert.equal(getNextRecentDynamicLimit(5, 13), 10);
  assert.equal(getNextRecentDynamicLimit(10, 13), 13);
  assert.equal(getNextRecentDynamicLimit(13, 13), 13);
  assert.equal(getNextRecentDynamicLimit(5, 8), 8);
  assert.equal(getNextRecentDynamicLimit(5, 3), 5);

  // 外部定位隐藏条目时仅按 5 条步长向上展开到覆盖目标条目
  assert.equal(getRevealRecentDynamicLimit(5, 4), 5);
  assert.equal(getRevealRecentDynamicLimit(5, 5), 10);
  assert.equal(getRevealRecentDynamicLimit(5, 9), 10);
  assert.equal(getRevealRecentDynamicLimit(5, 10), 15);
  assert.equal(getRevealRecentDynamicLimit(10, 7), 10);

  // 左侧红绿灯状态与 DSH 原生 StateDot 严格对应
  assert.deepEqual(resolveRecentNativeStatusDot('busy'), { state: 'ongoing', label: '运行中' });
  assert.deepEqual(resolveRecentNativeStatusDot('running'), { state: 'ongoing', label: '运行中' });
  assert.deepEqual(resolveRecentNativeStatusDot('done'), { state: 'done', label: '已完成未读' });
  assert.deepEqual(resolveRecentNativeStatusDot('waiting'), { state: 'warning', label: '等待处理' });
  assert.deepEqual(resolveRecentNativeStatusDot('error'), { state: 'error', label: '执行报错' });
  assert.equal(resolveRecentNativeStatusDot('idle'), null);
  assert.equal(resolveRecentNativeStatusDot(''), null);

  const clientCode = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  assert.match(clientCode, /NativeStateDot = uiPrimitives\?\.StateDot \|\| null/);
  assert.match(clientCode, /h\(NativeStateDot, \{ state: statusDot\.state \}\)/);
  assert.match(clientCode, /getNextRecentDynamicLimit\(cur, dynamicCards\.length\)/);
  assert.match(clientCode, /className: 'dsh-au-recent-more-row'/);
  assert.match(clientCode, /canCollapseDynamic[\s\S]*setDynamicVisibleLimit\(RECENT_DYNAMIC_LIMIT\)/);
});

test('renameRecentSession renames local sessions via sessions.using and remote sessions via peer sync, and double-click rename is wired in bundle', async () => {
  const plugin = await loadClientPluginHelpers();
  const { renameRecentSession } = plugin.apply.todo;
  assert.equal(typeof renameRecentSession, 'function');

  // 1) 空名称被拦截，未变更直接短路返回
  const emptyRes = await renameRecentSession({ sessionId: 's1', title: '原名' }, '   ', { isLocal: true });
  assert.equal(emptyRes.ok, false);
  const sameRes = await renameRecentSession({ sessionId: 's1', title: '原名' }, ' 原名 ', { isLocal: true });
  assert.equal(sameRes.ok, true);
  assert.equal(sameRes.unchanged, true);

  // 2) 本机会话走 DSH 原生 sessions.using(..., { source: 'workspaceOperation' }, ref => ref.binding.session.rename)
  const localRenameCalls = [];
  const fakeLocalCtx = {
    get: (name) => (name === 'sessions' ? {
      using: async (sid, opts, fn) => {
        const res = await fn({
          binding: {
            session: {
              rename: async (newTitle) => {
                localRenameCalls.push({ sid, opts, newTitle });
                return { ok: true };
              },
            },
          },
        });
        return res;
      },
    } : null),
  };
  const localRes = await renameRecentSession(
    { sessionId: 's-local-rename', title: '旧标题', deviceId: 'local' },
    '  新标题  ',
    { isLocal: true, ctx: fakeLocalCtx },
  );
  assert.equal(localRes.ok, true);
  assert.equal(localRes.title, '新标题');
  assert.deepEqual(localRenameCalls, [{ sid: 's-local-rename', opts: { source: 'workspaceOperation' }, newTitle: '新标题' }]);

  // 3) 远端会话写入 sessionTitleOverrides 并走远端实体同步
  const rwStore = plugin.apply.remoteWorkspaces.store;
  rwStore.nativeSessionById.set('s-remote-rename', {
    ws: { deviceId: 'example-mac', deviceName: 'example-mac', workspaceId: 'ws-1', path: '/demo/app', title: 'app' },
    session: { sessionId: 's-remote-rename', title: '远端旧名' },
  });
  const remoteRes = await renameRecentSession(
    { sessionId: 's-remote-rename', title: '远端旧名', deviceId: 'example-mac' },
    '远端新名',
    { isLocal: false },
  );
  assert.equal(remoteRes.ok, true);
  assert.equal(remoteRes.title, '远端新名');
  assert.equal(rwStore.sessionTitleOverrides.get('s-remote-rename'), '远端新名');

  // 4) 校验客户端产物包含双击标题重命名输入框与右键重命名入口
  const clientCode = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8');
  assert.match(clientCode, /className: 'dsh-au-recent-rename-input'/);
  assert.match(clientCode, /onDoubleClick: \(ev\) => \{[\s\S]*onStartRename\?\.\(card\)/);
  assert.match(clientCode, /key: 'rename'[\s\S]*'重命名'/);
});
