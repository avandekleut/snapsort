import { describe, expect, it } from 'vitest';
import { cutOf, seededPick, tieChoices, type TieResolution } from './voting';
import { schulze, type Ballot, type SchulzeEntry } from './schulze';

/** Entries from places: [id, place]. */
const entries = (...xs: [string, number][]): SchulzeEntry[] =>
  xs.map(([id, place], i) => ({
    id,
    place,
    tied: xs.some(([, p], j) => j !== i && p === place),
    beat: 0,
    losses: 0,
    of: xs.length - 1,
  }));

const res = (
  cut: number,
  tied: string[],
  chosen: string[],
  how: TieResolution['how'] = 'picked',
): TieResolution => ({
  cut,
  tied,
  chosen,
  how,
  by: 'Alex',
  at: '2026-12-28T10:00:00.000Z',
});

describe('cutOf', () => {
  it('takes the first k when nothing is tied at the cut', () => {
    const o = entries(['a', 1], ['b', 2], ['c', 3]);
    expect(cutOf(o, 1, [])).toMatchObject({ top: ['a'], tie: null });
    expect(cutOf(o, 2, [])).toMatchObject({ top: ['a', 'b'], tie: null });
  });

  it('a tie away from the cut is no tie at the cut', () => {
    const o = entries(['a', 1], ['b', 2], ['c', 2], ['d', 4]);
    expect(cutOf(o, 1, []).tie).toBeNull();
    expect(cutOf(o, 3, []).tie).toBeNull();
    expect(cutOf(o, 3, []).top).toEqual(['a', 'b', 'c']);
  });

  it('a tie for first leaves the pick open until it is settled', () => {
    const o = entries(['a', 1], ['b', 1], ['c', 3]);
    const open = cutOf(o, 1, []);
    expect(open.top).toEqual([]);
    expect(open.tie).toEqual({ ids: ['a', 'b'], place: 1, need: 1 });
    const done = cutOf(o, 1, [res(1, ['a', 'b'], ['b'])]);
    expect(done.top).toEqual(['b']);
    expect(done.tie).toBeNull();
    expect(done.resolution?.how).toBe('picked');
  });

  it('a tie across the cut of a shortlist needs some of the tied', () => {
    const o = entries(['a', 1], ['b', 2], ['c', 2], ['d', 2], ['e', 5]);
    const open = cutOf(o, 3, []);
    expect(open.top).toEqual(['a']);
    expect(open.tie).toEqual({ ids: ['b', 'c', 'd'], place: 2, need: 2 });
    expect(cutOf(o, 3, [res(3, ['b', 'c', 'd'], ['d', 'b'])]).top).toEqual([
      'a',
      'b',
      'd',
    ]);
  });

  it('include all makes the shortlist longer', () => {
    const o = entries(['a', 1], ['b', 2], ['c', 2], ['d', 2], ['e', 5]);
    const r = cutOf(o, 3, [res(3, ['b', 'c', 'd'], ['b', 'c', 'd'], 'all')]);
    expect(r.top).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores a settlement for another cut or another group', () => {
    const o = entries(['a', 1], ['b', 1], ['c', 3]);
    expect(cutOf(o, 1, [res(2, ['a', 'b'], ['a'])]).tie).not.toBeNull();
    expect(cutOf(o, 1, [res(1, ['a', 'c'], ['a'])]).tie).not.toBeNull();
  });

  it('a cut past the end takes everything', () => {
    const o = entries(['a', 1], ['b', 2]);
    expect(cutOf(o, 5, []).top).toEqual(['a', 'b']);
  });
});

describe('the cut of a ranking with its Schulze ties broken', () => {
  const full = (ranked: string): Ballot => ({
    ranked: [...ranked],
    waiting: [],
    out: [],
    placing: null,
  });
  // a beats c; a and b split, as do b and c. a's record settles it.
  const broken = schulze(['b', 'a', 'c'], [full('acb'), full('bac')]).order;
  // a and b both beat c and split each other: nothing to tell them apart.
  const even = schulze(['a', 'b', 'c'], [full('abc'), full('bac')]).order;

  it('Pick one asks only about a dead heat', () => {
    expect(cutOf(broken, 1, [])).toMatchObject({ top: ['a'], tie: null });
    expect(cutOf(even, 1, []).tie).toEqual({
      ids: ['a', 'b'],
      place: 1,
      need: 1,
    });
  });

  it('Pick top N asks only about a dead heat', () => {
    expect(cutOf(broken, 2, [])).toMatchObject({
      top: ['a', 'b'],
      tie: null,
    });
    expect(cutOf(even, 2, []).tie).toBeNull();
  });

  it('ignores a settlement of a tie that the record now breaks', () => {
    expect(cutOf(broken, 1, [res(1, ['a', 'b'], ['b'])])).toEqual({
      top: ['a'],
      tie: null,
      resolution: null,
    });
  });
});

describe('tieChoices', () => {
  it('accepts exactly the number needed, from the tied group', () => {
    const tie = { ids: ['a', 'b', 'c'], place: 2, need: 2 };
    expect(tieChoices(tie, ['a', 'b'])).toBe(true);
    expect(tieChoices(tie, ['a'])).toBe(false);
    expect(tieChoices(tie, ['a', 'a'])).toBe(false);
    expect(tieChoices(tie, ['a', 'z'])).toBe(false);
  });
});

describe('seededPick', () => {
  it('is repeatable for a seed and picks distinct members', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const x = seededPick(ids, 3, 'seed-1');
    expect(seededPick(ids, 3, 'seed-1')).toEqual(x);
    expect(new Set(x).size).toBe(3);
    expect(x.every((i) => ids.includes(i))).toBe(true);
  });

  it('can pick every member over many seeds', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++)
      seen.add(seededPick(['a', 'b', 'c'], 1, `s${i}`)[0]!);
    expect(seen.size).toBe(3);
  });
});
