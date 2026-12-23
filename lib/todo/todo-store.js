import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const STORE_VERSION = 1;
const PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
const RECENT_PRIORITIES = new Set(['P0', 'P1', 'P2']);
const MAX_NOTE_LENGTH = 500;
const TRANSIENT_FS_ERROR_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const FS_RETRY_MAX_ATTEMPTS = 3;
// 按文件路径缓存进程内最后一份已知有效快照（含 mtimeMs/size），兼顾 Windows 并发读锁兜底与外部修改/单测切路径即时感知。
const lastKnownGoodByPath = new Map();

/** 仅保留「最近」分组支持的 3 档有效优先级（P0/P1/P2），其余旧档位与空值统一归为无优先级。 */
export function normalizeRecentPriority(priority) {
  return RECENT_PRIORITIES.has(priority) ? priority : '';
}

/** 规范化单条对话备注文本（去首尾空白并限制长度，避免超长文本撑坏账本）。 */
export function normalizeNoteText(note) {
  return typeof note === 'string' ? note.trim().slice(0, MAX_NOTE_LENGTH) : '';
}

/** 判断条目是否已手动固定或设定了有效高优先级（P0/P1/P2）。 */
export function isPinnedOrHighPriority(entry) {
  return entry?.pinned === true || Boolean(normalizeRecentPriority(entry?.priority));
}

/** 判断条目是否受保护（已固定、高优先级或标为「待验收」），免于 48 小时自动退场并保留历史补齐。 */
export function isProtectedRecentEntry(entry) {
  return isPinnedOrHighPriority(entry) || entry?.reviewing === true;
}

export function resolveTodoStorePath() {
  if (process.env.DSH_AU_TODO_PATH) return process.env.DSH_AU_TODO_PATH;
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-au-todo.json');
}

function emptyStore() {
  return { version: STORE_VERSION, conversations: {} };
}

function cloneStore(store) {
  try {
    return structuredClone(store);
  } catch {
    return JSON.parse(JSON.stringify(store));
  }
}

function isValidStoreShape(raw) {
  return Boolean(raw && raw.version === STORE_VERSION && raw.conversations && typeof raw.conversations === 'object' && !Array.isArray(raw.conversations));
}

/** 读取当前设备私有的对话优先级、拖拽权重与 Todo 队列。 */
export function loadTodoStore() {
  const filePath = resolveTodoStorePath();
  const cached = lastKnownGoodByPath.get(filePath);
  let lastError = null;
  for (let attempt = 0; attempt < FS_RETRY_MAX_ATTEMPTS; attempt += 1) {
    let stat;
    try {
      stat = statSync(filePath);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        // 文件明确不存在（首次使用或被删除）：清理旧路径缓存并返回空账本。
        lastKnownGoodByPath.delete(filePath);
        return emptyStore();
      }
      lastError = error;
      if (TRANSIENT_FS_ERROR_CODES.has(error?.code) && attempt + 1 < FS_RETRY_MAX_ATTEMPTS) continue;
      break;
    }
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cloneStore(cached.store);
    }
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8'));
      if (!isValidStoreShape(raw)) {
        return cached ? cloneStore(cached.store) : emptyStore();
      }
      lastKnownGoodByPath.set(filePath, { store: cloneStore(raw), mtimeMs: stat.mtimeMs, size: stat.size });
      return raw;
    } catch (error) {
      lastError = error;
      if (attempt + 1 < FS_RETRY_MAX_ATTEMPTS) continue;
    }
  }
  // Windows 并发 rename/读锁等瞬态异常时绝不回退空表抹掉全员固定项，优先回退进程内最后有效快照。
  if (cached && lastError) return cloneStore(cached.store);
  return emptyStore();
}

/** 原子替换本机 Todo 文件，防止 DSH 退出中途留下半份 JSON。 */
export function saveTodoStore(store) {
  const filePath = resolveTodoStorePath();
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const serialized = `${JSON.stringify(store, null, 2)}\n`;
  writeFileSync(tempPath, serialized, 'utf8');
  let renamed = false;
  let renameError = null;
  for (let attempt = 0; attempt < FS_RETRY_MAX_ATTEMPTS; attempt += 1) {
    try {
      renameSync(tempPath, filePath);
      renamed = true;
      break;
    } catch (error) {
      renameError = error;
      if (!TRANSIENT_FS_ERROR_CODES.has(error?.code) || attempt + 1 >= FS_RETRY_MAX_ATTEMPTS) break;
    }
  }
  if (!renamed) {
    try { if (existsSync(tempPath)) rmSync(tempPath, { force: true }); } catch {}
    throw renameError;
  }
  let mtimeMs = Date.now();
  let size = Buffer.byteLength(serialized, 'utf8');
  try {
    const stat = statSync(filePath);
    mtimeMs = stat.mtimeMs;
    size = stat.size;
  } catch {}
  lastKnownGoodByPath.set(filePath, { store: cloneStore(store), mtimeMs, size });
  return store;
}

function entryFor(store, sessionId) {
  const current = store.conversations[sessionId];
  if (current && typeof current === 'object') return current;
  const created = { priority: 'P4', sortOrder: 0, todos: [], hidden: false, pinned: false };
  store.conversations[sessionId] = created;
  return created;
}

function normalizeTodos(todos) {
  return Array.isArray(todos)
    ? todos.filter((todo) => todo && typeof todo.text === 'string' && todo.text.trim()).map((todo) => ({
      id: typeof todo.id === 'string' ? todo.id : randomUUID(),
      text: todo.text.trim().slice(0, 12_000),
      createdAt: Number(todo.createdAt) || Date.now(),
    }))
    : [];
}

/** 将本机持久化元数据合并到 dsh-au 读取的原生会话摘要。 */
export function applyTodoMetadata(cards, store = loadTodoStore()) {
  let dirty = false;
  const result = cards.map((card) => {
    const entry = entryFor(store, card.sessionId);
    const priority = PRIORITIES.has(entry.priority) ? entry.priority : 'P4';
    const todos = normalizeTodos(entry.todos);
    const lastUserMessageAt = Number(card.lastUserMessageAt) || 0;
    if (entry.hidden === true) {
      if (!Number.isFinite(entry.hiddenAt) || entry.hiddenAt <= 0) {
        // 兼容历史已隐藏条目：首次补齐完成水位线，避免存量旧消息误触发解封。
        const fallbackAt = Math.max(lastUserMessageAt, Number(card.updatedAt) || 0);
        entry.hiddenAt = fallbackAt > 0 ? fallbackAt : Date.now();
        dirty = true;
      } else if (lastUserMessageAt > entry.hiddenAt) {
        // 仅当用户本人在聊天框主动发送了晚于完成水位线的新消息时，自动解除完成隐藏。
        entry.hidden = false;
        delete entry.hiddenAt;
        dirty = true;
      }
    }
    return {
      ...card,
      priority,
      // 默认按最近更新时间逆序；一旦拖拽则使用持久化的数值位置。
      sortOrder: Number.isFinite(entry.sortOrder) && entry.sortOrder !== 0 ? entry.sortOrder : -card.updatedAt,
      todos,
      // 暂存表示必须完成的最高优先级事项；完成仅取消面板展示，均不触碰原生会话。
      pinned: entry.pinned === true,
      reviewing: entry.reviewing === true,
      note: normalizeNoteText(entry.note),
      hidden: entry.hidden === true,
      ...(Number.isFinite(entry.hiddenAt) && entry.hiddenAt > 0 ? { hiddenAt: entry.hiddenAt } : {}),
    };
  });
  if (dirty) {
    try { saveTodoStore(store); } catch {}
  }
  return result;
}

export function savePriority(sessionId, priority) {
  if (!PRIORITIES.has(priority)) return { ok: false, error: '优先级必须是 P0 到 P8' };
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.priority = priority;
  // 设为 P0/P1/P2 高优先级时自动解除隐藏，使曾被移出的对话立即回到「最近」分组。
  if (normalizeRecentPriority(priority) && entry.hidden === true) {
    entry.hidden = false;
    delete entry.hiddenAt;
  }
  saveTodoStore(store);
  return { ok: true };
}

/** 暂存是可逆的最高优先级置顶标记，不修改普通 P0-P8 优先级；固定时自动解除历史隐藏。 */
export function savePinned(sessionId, pinned) {
  if (typeof sessionId !== 'string' || !sessionId || typeof pinned !== 'boolean') {
    return { ok: false, error: '暂存参数无效' };
  }
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.pinned = pinned;
  // 手动「固定到最近」时同步解除历史隐藏，确保曾被移出的对话立即重新浮现。
  if (pinned === true && entry.hidden === true) {
    entry.hidden = false;
    delete entry.hiddenAt;
  }
  saveTodoStore(store);
  return { ok: true };
}

/** 标注/取消「待验收」：标为待验收时同步解除历史隐藏并免疫 48 小时自动退场。 */
export function saveReviewing(sessionId, reviewing) {
  if (typeof sessionId !== 'string' || !sessionId || typeof reviewing !== 'boolean') {
    return { ok: false, error: '待验收参数无效' };
  }
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.reviewing = reviewing;
  if (reviewing === true && entry.hidden === true) {
    entry.hidden = false;
    delete entry.hiddenAt;
  }
  saveTodoStore(store);
  return { ok: true };
}

/** 保存或清空对话备注（传入空串即清除备注）。 */
export function saveNote(sessionId, note) {
  if (typeof sessionId !== 'string' || !sessionId || typeof note !== 'string') {
    return { ok: false, error: '备注参数无效' };
  }
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  const cleanNote = normalizeNoteText(note);
  if (cleanNote) entry.note = cleanNote;
  else delete entry.note;
  saveTodoStore(store);
  return { ok: true, note: cleanNote };
}

export function saveSortOrder(sessionId, priority, sortOrder) {
  if (!PRIORITIES.has(priority) || !Number.isFinite(sortOrder)) return { ok: false, error: '拖拽排序参数无效' };
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.priority = priority;
  entry.sortOrder = sortOrder;
  saveTodoStore(store);
  return { ok: true };
}

export function appendTodo(sessionId, text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'Todo 不能为空' };
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.todos = normalizeTodos(entry.todos);
  const todo = { id: randomUUID(), text: text.trim().slice(0, 12_000), createdAt: Date.now() };
  entry.todos.push(todo);
  // 手动追加新待办时，自动解除该会话的完成隐藏状态。
  if (entry.hidden === true) {
    entry.hidden = false;
    delete entry.hiddenAt;
  }
  saveTodoStore(store);
  return { ok: true, todo };
}

/** 仅将卡片从 Todo 面板隐藏；保留对应 DSH 会话、优先级和待发 Todo 队列。 */
export function hideTodoConversation(sessionId, options = {}) {
  if (typeof sessionId !== 'string' || !sessionId) return { ok: false, error: '缺少 sessionId' };
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.hidden = true;
  const explicitBaseline = Math.max(
    Number(options?.hiddenAt) || 0,
    Number(options?.lastUserMessageAt) || 0,
    Number(options?.updatedAt) || 0,
  );
  entry.hiddenAt = explicitBaseline > 0 ? explicitBaseline : Date.now();
  saveTodoStore(store);
  return { ok: true };
}

export function peekTodo(sessionId) {
  const store = loadTodoStore();
  const todos = normalizeTodos(store.conversations[sessionId]?.todos);
  return todos[0] || null;
}

/** 成功投递后才移除首项，网络失败时用户仍可重试。 */
export function removeTodo(sessionId, todoId) {
  const store = loadTodoStore();
  const entry = entryFor(store, sessionId);
  entry.todos = normalizeTodos(entry.todos).filter((todo) => todo.id !== todoId);
  saveTodoStore(store);
  return { ok: true };
}
