import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A fake server: `put` answers each save in turn. */
async function load(
  answers: (call: { expectedVersion: number }) => {
    status: number;
    body: unknown;
  },
) {
  vi.resetModules();
  const calls: { expectedVersion: number; state: unknown }[] = [];
  vi.doMock('./toast', () => ({ showError: vi.fn(), showNote: vi.fn() }));
  vi.doMock('./api', async () => {
    const real = await vi.importActual<typeof import('./api')>('./api');
    return {
      ...real,
      api: {
        lists: {
          ':id': {
            ranking: {
              $put: async ({ json }: { json: (typeof calls)[number] }) => {
                calls.push(json);
                const r = answers(json);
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
  return { ...sync, calls, conflicts };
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
