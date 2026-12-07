// Shared to-do list: server list cached for offline, plus a queue of changes made
// offline (kept in localStorage — the list is small). Flushed on app open, on
// `online`, and right after every change.
export interface Todo {
  id: string;
  text: string;
  /** Free-form description; may be long and have line breaks. */
  note: string | null;
  addedBy: string;
  createdAt: string;
  done: boolean;
  doneBy: string | null;
  doneAt: string | null;
  /** Changed on this phone, not on the server yet. */
  pending?: boolean;
}
type Op =
  | { kind: 'create'; todo: Todo }
  | { kind: 'set'; id: string; done: boolean; by: string; at: string }
  | { kind: 'delete'; id: string };

const API = '/api/todos.php';
const CACHE_KEY = 'tc.todos.cache';
const QUEUE_KEY = 'tc.todos.queue';
export const TODOS_EVENT = 'tc:todos';

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
const queue = () => read<Op[]>(QUEUE_KEY, []);
const notify = () => dispatchEvent(new Event(TODOS_EVENT));

/** What to show now: cached server list with local changes applied. */
export function localTodos(): Todo[] {
  const list = new Map(read<Todo[]>(CACHE_KEY, []).map((t) => [t.id, t]));
  for (const op of queue()) {
    if (op.kind === 'create') list.set(op.todo.id, { ...op.todo, pending: true });
    else if (op.kind === 'delete') list.delete(op.id);
    else {
      const t = list.get(op.id);
      if (t) list.set(op.id, { ...t, done: op.done, doneBy: op.done ? op.by : null, doneAt: op.done ? op.at : null, pending: true });
    }
  }
  return [...list.values()];
}

export const pendingCount = () => queue().length;

/** Fetch the server list into the cache. Returns false when offline/unreachable. */
export async function refresh(): Promise<boolean> {
  try {
    const r = await fetch(API, { cache: 'no-store' });
    if (!r.ok) return false;
    write(CACHE_KEY, ((await r.json()) as { todos: Todo[] }).todos);
    notify();
    return true;
  } catch {
    return false;
  }
}

function send(op: Op): Promise<Response> {
  const json = (method: string, body: unknown) =>
    fetch(API, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (op.kind === 'create') return json('POST', op.todo);
  if (op.kind === 'set') return json('PATCH', { id: op.id, done: op.done, by: op.by });
  return fetch(`${API}?id=${encodeURIComponent(op.id)}`, { method: 'DELETE' });
}

/** Send queued changes in order. False: stopped (offline or server trouble), retry later. */
async function sendAll(): Promise<boolean> {
  for (let op = queue()[0]; op; op = queue()[0]) {
    let res: Response;
    try {
      res = await send(op);
    } catch {
      return false; // offline
    }
    // 5xx/auth trouble: keep it queued. 4xx (bad data, already deleted): drop it.
    if (res.status >= 500 || res.status === 401 || res.status === 403) return false;
    if (!res.ok && res.status !== 404) console.warn('Dropped to-do change', op, res.status);
    write(QUEUE_KEY, queue().slice(1));
  }
  return true;
}

let flushing: Promise<void> | null = null;
let again = false;
/** Sync now. Called while a sync runs, it makes that sync go round once more. */
export function flush(): Promise<void> {
  if (flushing) {
    again = true;
    return flushing;
  }
  flushing = (async () => {
    do {
      again = false;
      if (!(await sendAll())) break;
    } while (again);
    await refresh();
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

function change(op: Op) {
  write(QUEUE_KEY, [...queue(), op]);
  notify();
  flush();
}

function uuid(): string {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function addTodo(text: string, note: string, addedBy: string) {
  const now = new Date().toISOString();
  change({
    kind: 'create',
    todo: { id: uuid(), text: text.trim().slice(0, 200), note: note.trim() || null, addedBy, createdAt: now, done: false, doneBy: null, doneAt: null },
  });
}

export function setDone(todo: Todo, done: boolean, by: string) {
  change({ kind: 'set', id: todo.id, done, by, at: new Date().toISOString() });
}

export function deleteTodo(todo: Todo) {
  // Never reached the server? Just drop its queued changes.
  const q = queue();
  if (q.some((op) => op.kind === 'create' && op.todo.id === todo.id)) {
    write(QUEUE_KEY, q.filter((op) => (op.kind === 'create' ? op.todo.id : op.id) !== todo.id));
    notify();
  } else change({ kind: 'delete', id: todo.id });
}

/** Call once per page: sync on open and whenever the connection returns. */
export function startTodoSync() {
  flush();
  addEventListener('online', () => flush());
}
