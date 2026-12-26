import { describe, expect, it, vi } from 'vitest';
import { LEGO_DRAFT, sampleLists } from './samples';

describe('sample lists', () => {
  it('has the 60 Lego sets with names, quantities and details', () => {
    expect(LEGO_DRAFT).toHaveLength(60);
    for (const item of LEGO_DRAFT) {
      expect(item.label).toBeTruthy();
      expect(item.copies).toBeGreaterThanOrEqual(1);
      expect(item.details?.['Set number']).toMatch(/^\d+$/);
      expect(item.details?.Category).toBeTruthy();
      expect(item.image).toContain(`${item.details?.['Set number']}-1.jpg`);
    }
    expect(LEGO_DRAFT[0]).toMatchObject({
      label: 'Flower Bouquet',
      copies: 1,
    });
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
      { id: 'x', name: 'Lego draft (2023)' },
      { id: 'y', name: 'My own list' },
    ]);
    expect(deleted).toEqual(['x']);
    expect(created).toEqual(['Weekend plans (sample)', 'Lego draft (2023)']);
    vi.doUnmock('@/lib/lists');
  });
});
