import type { SortState } from 'shared';

/**
 * Undo history is never stored on the server (it would grow with the square
 * of a list's size), so it lives in this browser, per list. A saved copy is
 * only used if the list's ranking is exactly what it was when the copy was
 * written: if another device changed it meanwhile, the old steps no longer fit.
 */
export interface UndoBlob<H> {
  history: H[];
  /** The history held by a "rank again" run's `before` (cancel restores it). */
  againHistory: H[];
  /** The ranking the history leads to. */
  current: SortState;
}

const PREFIX = 'snapsort.undo.';
const DELAY_MS = 400;

const storage = (): Storage | null =>
  typeof localStorage === 'undefined' ? null : localStorage;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const waiting = new Map<string, () => UndoBlob<unknown>>();

function writeNow(id: string) {
  const make = waiting.get(id);
  waiting.delete(id);
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (!make) return;
  try {
    storage()?.setItem(PREFIX + id, JSON.stringify(make()));
  } catch {
    // Storage full or blocked: undo just won't survive a reload.
  }
}

/** Save soon (history changes on every answer, so writes are batched). */
export function saveUndo<H>(id: string, make: () => UndoBlob<H>) {
  waiting.set(id, make as () => UndoBlob<unknown>);
  if (!timers.has(id))
    timers.set(
      id,
      setTimeout(() => writeNow(id), DELAY_MS),
    );
}

/** Write anything waiting (the page is going away). */
export function flushUndo() {
  for (const id of [...waiting.keys()]) writeNow(id);
}

export function loadUndo<H>(id: string): UndoBlob<H> | null {
  try {
    const raw = storage()?.getItem(PREFIX + id);
    return raw ? (JSON.parse(raw) as UndoBlob<H>) : null;
  } catch {
    return null;
  }
}

export function sameSort(a: SortState, b: SortState): boolean {
  return (
    a.answered === b.answered &&
    a.lo === b.lo &&
    a.hi === b.hi &&
    a.sorted.length === b.sorted.length &&
    a.pending.length === b.pending.length &&
    a.sorted.every((id, i) => id === b.sorted[i]) &&
    a.pending.every((id, i) => id === b.pending[i])
  );
}

export function dropUndo(id: string) {
  waiting.delete(id);
  clearTimeout(timers.get(id));
  timers.delete(id);
  try {
    storage()?.removeItem(PREFIX + id);
  } catch {
    /* nothing to do */
  }
}

/** Forget undo history of lists that no longer exist. */
export function keepOnlyUndo(ids: ReadonlySet<string>) {
  const s = storage();
  if (!s) return;
  for (const key of Object.keys(s)) {
    if (key.startsWith(PREFIX) && !ids.has(key.slice(PREFIX.length)))
      s.removeItem(key);
  }
}

/** The app used to keep everything in this browser; that data is dropped, not migrated. */
export function clearOldBrowserStorage() {
  try {
    localStorage.removeItem('snapsort.lists.v1');
  } catch {
    /* blocked */
  }
  try {
    indexedDB?.deleteDatabase('snapsort');
  } catch {
    /* blocked */
  }
}
