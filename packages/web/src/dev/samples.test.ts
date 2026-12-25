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
    expect(short.notInterestedPass).toBe(false);
    expect(new Set(sampleLists.map((s) => s.name)).size).toBe(2);
  });

  it('loading twice does not duplicate lists', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    vi.stubGlobal('window', {
      addEventListener() {},
      removeEventListener() {},
    });
    vi.resetModules();
    const { loadSampleLists } = await import('./samples');
    const saved = () =>
      JSON.parse(store.get('snapsort.lists.v1')!) as {
        id: string;
        name: string;
        items: unknown[];
        triage: unknown;
      }[];
    loadSampleLists([]);
    loadSampleLists(saved());
    expect(saved().map((l) => l.name)).toEqual([
      'Lego draft (2023)',
      'Weekend plans (sample)',
    ]);
    expect(saved()[0]!.items).toHaveLength(60);
    expect(saved()[0]!.triage).not.toBeNull();
    expect(saved()[1]!.triage).toBeNull();
    vi.unstubAllGlobals();
  });
});
