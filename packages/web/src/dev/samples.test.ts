import { describe, expect, it, vi } from 'vitest';
import { CITIES, sampleLists } from './samples';

describe('sample lists', () => {
  it('has a long list of 60 distinct items', () => {
    expect(CITIES).toHaveLength(60);
    expect(new Set(CITIES.map((c) => c.label)).size).toBe(60);
    expect(sampleLists[0]!.offerNarrowDown).toBe(true);
  });

  it('has a short plain list and sample names are unique', () => {
    const short = sampleLists[1]!;
    expect(short.items.length).toBeLessThanOrEqual(10);
    expect(short.offerNarrowDown).toBe(false);
    expect(new Set(sampleLists.map((s) => s.name)).size).toBe(2);
  });

  it('loading replaces existing samples by name and creates them newest-first', async () => {
    vi.resetModules();
    const created: string[] = [];
    const deleted: string[] = [];
    vi.doMock('@/lib/lists', () => ({
      createList: async (name: string) => void created.push(name),
      deleteListNow: async (id: string) => void deleted.push(id),
    }));
    const { loadSampleLists } = await import('./samples');
    await loadSampleLists([
      { id: 'x', name: 'Cities to visit (sample)' },
      { id: 'y', name: 'My own list' },
    ]);
    expect(deleted).toEqual(['x']);
    expect(created).toEqual([
      'Weekend plans (sample)',
      'Cities to visit (sample)',
    ]);
    vi.doUnmock('@/lib/lists');
  });
});
