import type { Ranking, RankingState } from 'shared';
import { api, ApiFailure, failure, messageOf } from './api';
import { showError } from './toast';

/**
 * Saves a list's ranking state to the server in the background. Answers
 * change the app's own copy at once; this sends the latest whole state a
 * moment later (many quick answers become one save), one request at a time,
 * with the version it was based on. Nothing here ever makes anyone wait.
 *
 * A 409 means another tab or device saved first, unless what the server holds
 * is something this page sent itself (see `saveOnLeave`).
 */

/** Wait this long after the last change before saving... */
export const DEBOUNCE_MS = 400;
/** ...but never longer than this while answers keep coming. */
export const MAX_WAIT_MS = 3000;
const RETRY_MS = [2000, 5000, 10000, 15000];
/**
 * Browsers cap the requests that may outlive the page at 64 KB, all together.
 * A normal save asks for that below half of it, which leaves room for one more.
 */
const KEEPALIVE_BYTES = 60_000;

interface Entry {
  version: number;
  dirty: boolean;
  busy: boolean;
  firstDirtyAt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  failures: number;
  /** Whether the save on its way will arrive even if the page closes. */
  keepalive: boolean;
  /** The state in the save on its way, and in one sent beside it. */
  sending: string;
  beside: string;
}

export interface SyncHost {
  /** The state to save, from the app's copy; undefined if the list is gone. */
  state(listId: string): RankingState | undefined;
  /** Another tab or device saved first: take the server's state instead. */
  conflict(listId: string, current: Ranking): void;
}

let host: SyncHost | null = null;
const entries = new Map<string, Entry>();

export function configureSync(h: SyncHost) {
  host = h;
}

function entry(id: string): Entry {
  let e = entries.get(id);
  if (!e) {
    e = {
      version: 0,
      dirty: false,
      busy: false,
      firstDirtyAt: 0,
      timer: undefined,
      failures: 0,
      keepalive: false,
      sending: '',
      beside: '',
    };
    entries.set(id, e);
  }
  return e;
}

/** The version the server holds, as of a fetch or a successful save. */
export function setVersion(id: string, version: number) {
  entry(id).version = version;
}

export function versionOf(id: string): number {
  return entry(id).version;
}

/** True while changes are waiting to be saved or on their way. */
export function isUnsaved(id: string): boolean {
  const e = entries.get(id);
  return Boolean(e && (e.dirty || e.busy));
}

function schedule(id: string, e: Entry, delay: number) {
  clearTimeout(e.timer);
  e.timer = setTimeout(() => void run(id), delay);
}

export function markDirty(id: string) {
  const e = entry(id);
  if (!e.dirty) e.firstDirtyAt = Date.now();
  e.dirty = true;
  if (e.busy) return; // the running save loops again when it finishes
  const waited = Date.now() - e.firstDirtyAt;
  schedule(id, e, Math.max(0, Math.min(DEBOUNCE_MS, MAX_WAIT_MS - waited)));
}

/** Save now (before the list is refetched, or at sign-out). Resolves when quiet. */
export async function flush(id: string): Promise<void> {
  const e = entries.get(id);
  if (!e) return;
  clearTimeout(e.timer);
  while (e.busy) await new Promise((r) => setTimeout(r, 25));
  if (e.dirty) await run(id);
}

/** Stop saving this list (deleted, or the session changed). */
export function forget(id: string) {
  const e = entries.get(id);
  if (e) clearTimeout(e.timer);
  entries.delete(id);
}

export function forgetAll() {
  for (const id of [...entries.keys()]) forget(id);
}

/** A state as text that doesn't depend on the order of its keys. */
function fingerprint(state: unknown): string {
  return JSON.stringify(state, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort())
      : value,
  );
}

function put(
  id: string,
  json: { expectedVersion: number; state: RankingState },
  keepalive: boolean,
) {
  return api.lists[':id'].ranking.$put(
    { param: { id }, json },
    keepalive ? { init: { keepalive: true } } : undefined,
  );
}

async function run(id: string) {
  const e = entry(id);
  if (e.busy || !host) return;
  e.busy = true;
  try {
    while (e.dirty) {
      const state = host.state(id);
      e.dirty = false;
      if (!state) return;
      const json = { expectedVersion: e.version, state };
      e.keepalive = JSON.stringify(json).length <= KEEPALIVE_BYTES / 2;
      e.sending = fingerprint(state);
      const res = await put(id, json, e.keepalive);
      if (res.ok) {
        e.version = (await res.json()).version;
        e.failures = 0;
      } else if ((res.status as number) === 409) {
        const body = (await res.json()) as unknown as { current: Ranking };
        e.version = body.current.version;
        const theirs = fingerprint(body.current.state);
        if (theirs === e.sending || theirs === e.beside) {
          // Our own other save got there first: nobody else changed it.
          const now = host.state(id);
          e.dirty = now !== undefined && fingerprint(now) !== theirs;
        } else {
          // Anything answered while this save was on its way is replaced too.
          e.dirty = false;
          host.conflict(id, body.current);
        }
      } else if ((res.status as number) === 404) {
        return; // the list was deleted somewhere else
      } else {
        throw await failure(res);
      }
    }
  } catch (error) {
    if (
      error instanceof ApiFailure &&
      !error.unreachable &&
      error.status < 500
    ) {
      // The server won't take this state (it didn't fit the list). Retrying
      // can't help; the next change will send a fresh one.
      showError(`Couldn't save your ranking: ${messageOf(error)}`);
    } else {
      e.dirty = true;
      const wait = RETRY_MS[Math.min(e.failures, RETRY_MS.length - 1)]!;
      e.failures++;
      showError(
        error instanceof ApiFailure && error.unreachable
          ? "Can't reach the server. Your answers are kept and will save when it's back."
          : `Couldn't save your ranking. Trying again…`,
      );
      schedule(id, e, wait);
    }
  } finally {
    e.busy = false;
    e.beside = '';
  }
}

/**
 * The page is hidden, and may be closing: send what is unsaved now. It may
 * also live on (another app for a moment), so this goes through the normal
 * save, which keeps track of the version. Only when a save is already on its
 * way is a second request sent beside it. A state too big to outlive the page
 * relies on the normal save having gone out.
 */
export function saveOnLeave() {
  if (!host) return;
  for (const [id, e] of entries) {
    if (!e.busy) {
      if (e.dirty) {
        clearTimeout(e.timer);
        void run(id);
      }
      continue;
    }
    const state = host.state(id);
    if (!state) continue;
    const print = fingerprint(state);
    const newer = print !== e.sending;
    // On its way, complete, and safe if the page closes: nothing to add.
    if (!newer && e.keepalive) continue;
    // Hiding and closing both call this: once is enough.
    if (print === e.beside) continue;
    // Newer answers build on the save that is on its way.
    const json = { expectedVersion: e.version + (newer ? 1 : 0), state };
    if (JSON.stringify(json).length > KEEPALIVE_BYTES) continue;
    e.beside = print;
    void put(id, json, true).catch(() => {});
  }
}
