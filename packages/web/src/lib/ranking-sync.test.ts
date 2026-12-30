import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A fake server: `put` answers each save in turn. */
async function load(
  answers: (call: {
    expectedVersion: number;
    state: unknown;
  }) =>
    | { status: number; body: unknown }
    | Promise<{ status: number; body: unknown }>,
) {
  vi.resetModules();
  const calls: { expectedVersion: number; state: unknown }[] = [];
  const keepalive: boolean[] = [];
  vi.doMock('./toast', () => ({ showError: vi.fn(), showNote: vi.fn() }));
  vi.doMock('./api', async () => {
    const real = await vi.importActual<typeof import('./api')>('./api');
    return {
      ...real,
      api: {
        lists: {
          ':id': {
            ranking: {
              $put: async (
                { json }: { json: (typeof calls)[number] },
                options?: { init?: RequestInit },
              ) => {
                calls.push(json);
                keepalive.push(options?.init?.keepalive === true);
                const r = await answers(json);
                return {
                  ok: r.status < 300,
                  status: r.status,
                  json: async () => r.body,
                };
              },
            },
          },
        },
      },
    };
  });
  const sync = await import('./ranking-sync');
  const conflicts: unknown[] = [];
  let n = 0;
  sync.configureSync({
    state: () => ({ n: ++n }) as never,
    conflict: (_id, current) => void conflicts.push(current),
  });
  return { ...sync, calls, conflicts, keepalive };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ranking saves', () => {
  it('turns many quick answers into one save, with the version it was based on', async () => {
    const s = await load(() => ({ status: 200, body: { version: 8 } }));
    s.setVersion('a', 7);
    for (let i = 0; i < 20; i++) s.markDirty('a');
    expect(s.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 10);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.expectedVersion).toBe(7);
    expect(s.versionOf('a')).toBe(8);
    expect(s.isUnsaved('a')).toBe(false);
  });

  it('never waits longer than the maximum while answers keep coming', async () => {
    const s = await load(() => ({ status: 200, body: { version: 1 } }));
    for (let t = 0; t < s.MAX_WAIT_MS + 1000; t += 100) {
      s.markDirty('a');
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(s.calls.length).toBeGreaterThan(0);
  });

  it('an answer made during a save is sent after it, with the new version', async () => {
    let first = true;
    const s = await load(() => {
      const v = first ? 1 : 2;
      first = false;
      return { status: 200, body: { version: v } };
    });
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    expect(s.calls.map((c) => c.expectedVersion)).toEqual([0, 1]);
  });

  it('on a version conflict adopts the server state and does not resend', async () => {
    const current = { version: 5, state: null };
    const s = await load(() => ({
      status: 409,
      body: { error: { code: 'version_conflict' }, current },
    }));
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    expect(s.conflicts).toEqual([current]);
    expect(s.versionOf('a')).toBe(5);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.calls).toHaveLength(1);
  });

  it('retries later when the server is unreachable, keeping the answers', async () => {
    let up = false;
    const s = await load(() => {
      if (!up) throw new TypeError('offline');
      return { status: 200, body: { version: 1 } };
    });
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    expect(s.isUnsaved('a')).toBe(true);
    up = true;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(s.isUnsaved('a')).toBe(false);
    expect(s.calls.length).toBeGreaterThan(1);
  });

  it('flush saves at once', async () => {
    const s = await load(() => ({ status: 200, body: { version: 1 } }));
    s.markDirty('a');
    await s.flush('a');
    expect(s.calls).toHaveLength(1);
  });
});

/**
 * A server that checks versions like the real one. `hold()` keeps the next
 * save from arriving until `release()`.
 */
async function loadVersioned() {
  const server = { version: 0, state: null as unknown };
  let local = { answers: 1 };
  let held: Promise<void> | null = null;
  let release = () => {};
  const s = await load(async ({ expectedVersion, state }) => {
    const wait = held;
    held = null;
    await wait;
    if (expectedVersion !== server.version)
      return { status: 409, body: { current: { ...server } } };
    server.version++;
    server.state = state;
    return { status: 200, body: { version: server.version } };
  });
  const conflicts: unknown[] = [];
  s.configureSync({
    state: () => ({ ...local }) as never,
    conflict: (_id, current) => void conflicts.push(current),
  });
  return {
    ...s,
    server,
    conflicts,
    answer: () => {
      local = { answers: local.answers + 1 };
      s.markDirty('a');
    },
    hold: () => {
      held = new Promise<void>((r) => (release = r));
    },
    release: () => release(),
  };
}

describe('saving as the page is hidden or closed', () => {
  it('sends once, and the page knows the new version if it stays open', async () => {
    const s = await loadVersioned();
    s.markDirty('a');
    s.saveOnLeave(); // visibilitychange
    s.saveOnLeave(); // pagehide
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.calls).toHaveLength(1);
    expect(s.keepalive).toEqual([true]);
    expect(s.conflicts).toEqual([]);
    expect(s.versionOf('a')).toBe(1);
    expect(s.isUnsaved('a')).toBe(false);
  });

  it('adds nothing when the save on its way already has everything', async () => {
    const s = await loadVersioned();
    s.hold();
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    s.saveOnLeave();
    expect(s.calls).toHaveLength(1);
    expect(s.keepalive).toEqual([true]); // so closing the page can't cut it off
  });

  it('sends answers made during a save, without calling its own write a conflict', async () => {
    const s = await loadVersioned();
    s.hold();
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    s.answer();
    // The first save reaches the server, but its answer isn't back yet when
    // the app is hidden.
    s.server.version = 1;
    s.saveOnLeave();
    s.saveOnLeave();
    await vi.advanceTimersByTimeAsync(1);
    expect(s.calls.map((c) => c.expectedVersion)).toEqual([0, 1]);
    expect(s.server.state).toEqual({ answers: 2 });
  });

  it('carries on when the page stays open after that', async () => {
    const s = await loadVersioned();
    s.hold();
    s.markDirty('a');
    await vi.advanceTimersByTimeAsync(s.DEBOUNCE_MS + 1);
    s.answer();
    s.saveOnLeave();
    s.release();
    await vi.advanceTimersByTimeAsync(60_000);
    s.answer();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.conflicts).toEqual([]);
    expect(s.server.state).toEqual({ answers: 3 });
    expect(s.isUnsaved('a')).toBe(false);
  });
});
