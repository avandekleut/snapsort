import { describe, expect, it } from 'vitest';
import { answer, question, start } from './insertion';
import { LIMITS } from './limits';
import {
  countsInDraft,
  countsInVoting,
  hasBegun,
  orderedInListOrder,
  personProgress,
  reconcileRankingState,
  rerankItem,
  summarizeList,
  validateRankingState,
} from './ranking';
import {
  rankingStateSchema,
  saveRankingSchema,
  type RankingState,
} from './schemas';

function stateOf(ids: string[], answers = 0): RankingState {
  let sort = start(ids, () => 0.5);
  for (let i = 0; i < answers && question(sort); i++)
    sort = answer(sort, 'current');
  return {
    sort,
    notInterested: [],
    triage: null,
    sidebar: null,
    choice: null,
    milestones: [],
    again: null,
    lastAgain: null,
  };
}

describe('validateRankingState', () => {
  const ids = new Set(['a', 'b', 'c', 'd']);

  it('accepts a state made by the insertion logic', () => {
    expect(validateRankingState(stateOf(['a', 'b', 'c'], 2), ids)).toBeNull();
  });

  it('rejects unknown, duplicated and out-of-range data', () => {
    const ok = stateOf(['a', 'b', 'c']);
    expect(validateRankingState(stateOf(['a', 'zzz']), ids)).toMatch(
      /not in this list/,
    );
    const dup = { ...ok, notInterested: [ok.sort.sorted[0]!] };
    expect(validateRankingState(dup, ids)).toMatch(/more than once/);
    const range = stateOf(['a', 'b', 'c'], 1);
    range.sort = { ...range.sort, hi: 99 };
    expect(validateRankingState(range, ids)).toMatch(/range/);
  });

  it('rejects a pass item that is also ranked', () => {
    const s = stateOf(['a', 'b']);
    s.triage = { queue: [s.sort.sorted[0]!], kept: [], log: [] };
    expect(validateRankingState(s, ids)).toMatch(/also ranked/);
  });
});

describe('rank again fields', () => {
  const all = new Set(['a', 'b', 'c', 'd']);

  function withRun(): RankingState {
    const before = stateOf(['a', 'b', 'c']).sort;
    const done = {
      ...before,
      sorted: ['a', 'b', 'c'],
      pending: [],
      lo: 0,
      hi: 3,
    };
    return {
      ...stateOf(['a', 'b', 'c']),
      sort: { ...done, sorted: ['a', 'c'], pending: ['b'], lo: 0, hi: 2 },
      again: {
        ids: ['b'],
        before: {
          sort: done,
          milestones: [50],
          notInterested: [],
          lastAgain: null,
        },
      },
      lastAgain: { ids: ['a'] },
      choice: 'all',
      milestones: [50],
    };
  }

  it('fills the new fields in for a state saved without them', () => {
    const old = {
      sort: stateOf(['a']).sort,
      notInterested: [],
      triage: null,
      sidebar: null,
    };
    expect(rankingStateSchema.parse(old)).toMatchObject({
      choice: null,
      milestones: [],
      again: null,
      lastAgain: null,
    });
  });

  it('accepts a run and rejects ids that are not in the list', () => {
    const s = withRun();
    expect(validateRankingState(s, all)).toBeNull();
    expect(
      validateRankingState({ ...s, again: { ...s.again!, ids: ['zz'] } }, all),
    ).toMatch(/not in this list/);
    expect(
      validateRankingState({ ...s, lastAgain: { ids: ['zz'] } }, all),
    ).toMatch(/not in this list/);
    expect(
      rankingStateSchema.safeParse({ ...s, milestones: [500] }).success,
    ).toBe(false);
  });

  it('drops deleted items from the run too', () => {
    const { state } = reconcileRankingState(withRun(), new Set(['a', 'c']));
    expect(state.again!.ids).toEqual([]);
    expect(state.again!.before.sort.sorted).toEqual(['a', 'c']);
    expect(state.lastAgain).toEqual({ ids: ['a'] });
    expect(validateRankingState(state, new Set(['a', 'c']))).toBeNull();
  });
});

describe('reconcileRankingState', () => {
  it('drops deleted items and reports unplaced ones', () => {
    const s = stateOf(['a', 'b', 'c']);
    const { state, unplacedItemIds } = reconcileRankingState(
      s,
      new Set(['a', 'c', 'd']),
    );
    expect([...state.sort.sorted, ...state.sort.pending].sort()).toEqual([
      'a',
      'c',
    ]);
    expect(unplacedItemIds).toEqual(['d']);
    expect(validateRankingState(state, new Set(['a', 'c', 'd']))).toBeNull();
  });
});

describe('size', () => {
  it('a deliberately oversized state for a full list (about 270 KB) stays below the 400 KB item limit', () => {
    const ids = Array.from(
      { length: LIMITS.itemsPerList },
      (_, i) => `Zx${String(i).padStart(10, '0')}`,
    );
    const state: RankingState = {
      sort: {
        sorted: ids,
        pending: [],
        lo: 0,
        hi: ids.length,
        answered: 99999,
      },
      notInterested: [],
      // The same ids again in a pass log: more than a real state holds.
      triage: {
        queue: [],
        kept: ids,
        log: ids.map((id) => ({ id, keep: true })),
      },
      sidebar: true,
      choice: 'all',
      milestones: [50, 75],
      // A "rank again" run with everything in it, and its before state.
      again: {
        ids,
        before: {
          sort: {
            sorted: ids,
            pending: [],
            lo: 0,
            hi: ids.length,
            answered: 99999,
          },
          milestones: [50, 75],
          notInterested: ids,
          lastAgain: { ids },
        },
      },
      lastAgain: { ids },
    };
    expect(rankingStateSchema.safeParse(state).success).toBe(true);
    expect(
      saveRankingSchema.safeParse({ expectedVersion: 1, state }).success,
    ).toBe(true);
    const bytes = new TextEncoder().encode(JSON.stringify(state)).length;
    expect(bytes).toBeLessThan(300 * 1024);
  });
});

describe('summarizeList', () => {
  const list = {
    id: 'l1',
    name: 'L',
    itemCount: 4,
    settings: { sidebar: true, offerNarrowDown: false },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  it('treats a never-ranked list as unplaced items', () => {
    const s = summarizeList(list, null, null);
    expect(s).toMatchObject({ done: false, inPass: false, placedCount: 1 });
  });
  it('is not started until something is placed, however it was saved', () => {
    expect(summarizeList(list, null, null).started).toBe(false);
    const empty: RankingState = {
      sort: { sorted: [], pending: [], lo: 0, hi: 0, answered: 0 },
      notInterested: [],
      triage: null,
      sidebar: null,
      choice: null,
      milestones: [],
      again: null,
      lastAgain: null,
    };
    expect(summarizeList(list, empty, null).started).toBe(false);
    expect(
      summarizeList(list, { ...empty, notInterested: ['a'] }, null).started,
    ).toBe(true);
  });
  it('puts unplaced items in the pass when the list offers one', () => {
    const s = summarizeList(
      { ...list, settings: { sidebar: true, offerNarrowDown: true } },
      null,
      null,
    );
    expect(s.inPass).toBe(true);
    expect(s.done).toBe(false);
  });
  it('is done for an empty list', () => {
    expect(summarizeList({ ...list, itemCount: 0 }, null, null).done).toBe(
      true,
    );
  });
});

describe('rerankItem', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('puts a ranked item back to waiting', () => {
    const done = stateOf(ids, 100);
    const target = done.sort.sorted[1]!;
    const next = rerankItem(done, target);
    expect(next.sort.sorted).not.toContain(target);
    expect(next.sort.pending).toEqual([target]);
    expect(next.sort.sorted).toHaveLength(3);
    expect(validateRankingState(next, new Set(ids))).toBeNull();
  });

  it('brings a thrown-out item back and ends a rank-again run', () => {
    const base = stateOf(['a', 'b', 'c'], 100);
    const state: RankingState = {
      ...base,
      notInterested: ['d'],
      lastAgain: { ids: ['a'] },
    };
    const next = rerankItem(state, 'd');
    expect(next.notInterested).toEqual([]);
    expect(next.sort.pending).toEqual(['d']);
    expect(next.lastAgain).toBeNull();
    expect(validateRankingState(next, new Set(ids))).toBeNull();
  });

  it('works mid-ranking, and ignores items it does not hold', () => {
    const mid = stateOf(ids, 1);
    const current = mid.sort.pending[0]!;
    const next = rerankItem(mid, current);
    expect(next.sort.pending).toContain(current);
    expect(validateRankingState(next, new Set(ids))).toBeNull();
    expect(rerankItem(mid, 'zzz')).toBe(mid);
  });
});

describe('personProgress', () => {
  const ids = new Set(['a', 'b', 'c', 'd']);

  it('is empty before anything is saved', () => {
    expect(personProgress(ids, null)).toEqual({
      started: false,
      percent: 0,
      done: false,
      placed: false,
      votes: false,
      newItems: 0,
    });
  });

  it('is done at 100, and counts items added since', () => {
    expect(personProgress(ids, stateOf([...ids], 100))).toEqual({
      started: true,
      percent: 100,
      done: true,
      placed: true,
      votes: true,
      newItems: 0,
    });
    const more = new Set([...ids, 'e', 'f']);
    const p = personProgress(more, stateOf([...ids], 100));
    expect(p).toMatchObject({ done: false, newItems: 2 });
    expect(p.percent).toBeLessThan(100);
  });

  it('counts a narrow-down pass by swipes and the comparisons still to come', () => {
    const all = Array.from({ length: 60 }, (_, i) => `i${i}`);
    const state = {
      ...stateOf(['i0', 'i2', 'i4'], 100),
      triage: {
        queue: all.slice(5),
        kept: ['i0', 'i2', 'i4'],
        log: all.slice(0, 5).map((id, i) => ({ id, keep: i % 2 === 0 })),
      },
    };
    const p = personProgress(new Set(all), state);
    expect(p.done).toBe(false);
    expect(p.percent).toBeGreaterThan(0);
    expect(p.percent).toBeLessThan(10);
  });
});

describe('countsInDraft', () => {
  const all = Array.from({ length: 10 }, (_, i) => `i${i}`);
  const ids = new Set(all);
  // Only swiped: started, but nothing in the ranked order yet.
  const swipeOnly: RankingState = {
    ...stateOf([], 0),
    triage: {
      queue: all.slice(2),
      kept: [],
      log: all.slice(0, 2).map((id) => ({ id, keep: false })),
    },
  };

  it('never counts someone who has only swiped, even with unfinished included', () => {
    const p = personProgress(ids, swipeOnly);
    expect(p).toMatchObject({ started: true, placed: false });
    expect(countsInDraft(p, false)).toBe(false);
    expect(countsInDraft(p, true)).toBe(false);
  });
  it('counts a finished ranking, and a part-way one only when included', () => {
    const done = personProgress(ids, stateOf(all, 100));
    expect(countsInDraft(done, false)).toBe(true);
    const part = personProgress(ids, stateOf(all.slice(0, 5), 3));
    expect(part).toMatchObject({ done: false, placed: true });
    expect(countsInDraft(part, false)).toBe(false);
    expect(countsInDraft(part, true)).toBe(true);
  });
  it('does not count someone who never saved', () => {
    expect(countsInDraft(personProgress(ids, null), true)).toBe(false);
  });
});

describe('orderedInListOrder', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('places every item in list order, finished, no pass', () => {
    const state = orderedInListOrder(null, ids);
    expect(state.sort).toEqual({
      sorted: ids,
      pending: [],
      lo: 0,
      hi: 4,
      answered: 0,
    });
    expect(state.triage).toBeNull();
    expect(state.notInterested).toEqual([]);
    expect(validateRankingState(state, new Set(ids))).toBeNull();
    expect(rankingStateSchema.parse(state)).toEqual(state);
  });

  it('leaves out items already thrown out and keeps them thrown out', () => {
    const base = { ...stateOf([]), notInterested: ['b'] };
    const state = orderedInListOrder(base, ids);
    expect(state.sort.sorted).toEqual(['a', 'c', 'd']);
    expect(state.notInterested).toEqual(['b']);
    expect(validateRankingState(state, new Set(ids))).toBeNull();
  });

  it('counts as done with nothing left to place', () => {
    const summary = summarizeList(
      {
        id: 'l',
        name: 'L',
        itemCount: 4,
        settings: { sidebar: true, offerNarrowDown: true },
        updatedAt: '',
      },
      orderedInListOrder(null, ids),
      null,
    );
    expect(summary.done).toBe(true);
    expect(summary.placedCount).toBe(4);
  });

  it('knows whether a state has begun', () => {
    expect(hasBegun(null)).toBe(false);
    expect(hasBegun(stateOf([]))).toBe(false);
    expect(hasBegun(stateOf(['a', 'b'], 1))).toBe(true);
    expect(hasBegun({ ...stateOf([]), notInterested: ['a'] })).toBe(true);
  });
});

describe('countsInVoting', () => {
  it('needs a decided pair, then finished or include unfinished', () => {
    expect(countsInVoting({ votes: true, done: true }, false)).toBe(true);
    expect(countsInVoting({ votes: true, done: false }, false)).toBe(false);
    expect(countsInVoting({ votes: true, done: false }, true)).toBe(true);
    expect(countsInVoting({ votes: false, done: true }, true)).toBe(false);
  });

  it('a swipe-only person has votes but has placed nothing', () => {
    const state = {
      ...stateOf([], 0),
      notInterested: ['c'],
      triage: { queue: ['d'], kept: ['a'], log: [] },
    };
    const p = personProgress(new Set(['a', 'c', 'd']), state);
    expect(p).toMatchObject({ placed: false, votes: true, done: false });
  });
});
