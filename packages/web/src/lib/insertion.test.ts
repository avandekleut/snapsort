import { describe, expect, it } from 'vitest';
import {
  addItems,
  answer,
  estimateQuestions,
  isDone,
  move,
  moveMidSort,
  progress,
  question,
  rankAgain,
  remaining,
  removeItem,
  shuffle,
  start,
  type SortState,
} from './insertion';

/** A seeded random number generator, so failures can be replayed. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

/** Answer every question by a hidden true order (lower rank is better). */
function run(state: SortState, rank: Map<string, number>) {
  let questions = 0;
  for (;;) {
    const q = question(state);
    if (!q) return { state, questions };
    const before = remaining(state);
    state = answer(
      state,
      rank.get(q.current)! < rank.get(q.opponent)! ? 'current' : 'opponent',
    );
    questions++;
    expect(remaining(state)).toBeLessThan(before);
  }
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `item${i}`);

describe('binary insertion', () => {
  it('recovers the true order', () => {
    for (let n = 0; n <= 60; n++) {
      const random = seeded(n);
      const truth = shuffle(ids(n), random);
      const rank = new Map(truth.map((id, i) => [id, i]));
      const { state, questions } = run(start(ids(n), random), rank);
      expect(state.sorted).toEqual(truth);
      expect(isDone(state)).toBe(true);
      expect(progress(state)).toBe(1);
      // Worst case of binary insertion: sum of ceil(log2 k) for k = 1..n.
      let bound = 0;
      for (let k = 1; k <= n; k++) bound += Math.ceil(Math.log2(k));
      expect(questions).toBeLessThanOrEqual(bound);
    }
  });

  it('places 100 items in about 530 questions', () => {
    const truth = ids(100);
    const rank = new Map(truth.map((id, i) => [id, i]));
    const { questions } = run(start(truth, seeded(7)), rank);
    expect(questions).toBeLessThanOrEqual(573);
    expect(questions).toBeGreaterThan(480);
  });

  it('asks nothing for one item', () => {
    const state = start(['a']);
    expect(question(state)).toBeNull();
    expect(state.sorted).toEqual(['a']);
  });

  it('puts a tie right above the item it tied with', () => {
    let state = start(['a', 'b'], seeded(1));
    const q = question(state)!;
    state = answer(state, 'tie');
    expect(state.sorted).toEqual([q.current, q.opponent]);
  });

  it('inserts added items into a finished ranking', () => {
    const truth = ids(30);
    const rank = new Map(truth.map((id, i) => [id, i]));
    const first = truth.filter((_, i) => i % 3 !== 0);
    let { state } = run(start(first, seeded(3)), rank);
    state = addItems(
      state,
      truth.filter((_, i) => i % 3 === 0),
      seeded(4),
    );
    expect(isDone(state)).toBe(false);
    ({ state } = run(state, rank));
    expect(state.sorted).toEqual(truth);
  });

  it('removes an item in the middle of a search and still sorts correctly', () => {
    const truth = ids(20);
    const rank = new Map(truth.map((id, i) => [id, i]));
    let state = start(truth, seeded(9));
    for (let i = 0; i < 25; i++) {
      const q = question(state)!;
      state = answer(
        state,
        rank.get(q.current)! < rank.get(q.opponent)! ? 'current' : 'opponent',
      );
    }
    const gone = state.sorted[1]!;
    state = removeItem(state, gone);
    ({ state } = run(state, rank));
    expect(state.sorted).toEqual(truth.filter((id) => id !== gone));
  });

  it('moves an item when reordering', () => {
    const state = {
      sorted: ['a', 'b', 'c', 'd'],
      pending: [],
      lo: 0,
      hi: 4,
      answered: 0,
    };
    expect(move(state, 'd', 0).sorted).toEqual(['d', 'a', 'b', 'c']);
    expect(move(state, 'a', 3).sorted).toEqual(['b', 'c', 'd', 'a']);
  });
});

describe('moving a placed item mid-sort', () => {
  /** A state part-way through placing a 12th item into 11 ranked ones. */
  function midSearch() {
    const sorted = ids(11);
    // The current item is better than item5 and worse than item2: range [3, 5].
    return {
      sorted,
      pending: ['cur', 'later'],
      lo: 3,
      hi: 5,
      answered: 10,
    } satisfies SortState;
  }

  it('is the plain move when nothing is pending', () => {
    const state = {
      sorted: ['a', 'b', 'c'],
      pending: [],
      lo: 0,
      hi: 3,
      answered: 0,
    };
    expect(moveMidSort(state, 'c', 0)).toEqual(move(state, 'c', 0));
  });

  it('ignores unknown ids and moves to the same place', () => {
    const state = midSearch();
    expect(moveMidSort(state, 'nope', 2)).toBe(state);
    expect(moveMidSort(state, 'item4', 4)).toBe(state);
  });

  it('shifts the range when an outside item moves', () => {
    const state = midSearch();
    // item0 (outside, above) moves above item1: nothing changes for the range.
    let next = moveMidSort(state, 'item0', 1);
    expect(next.sorted.slice(0, 3)).toEqual(['item1', 'item0', 'item2']);
    expect([next.lo, next.hi]).toEqual([3, 5]);
    // item0 jumps to the very bottom: everything shifts up by one.
    next = moveMidSort(state, 'item0', 10);
    expect(next.sorted.at(-1)).toBe('item0');
    expect([next.lo, next.hi]).toEqual([2, 4]);
    // an item from below moves to the top: everything shifts down by one.
    next = moveMidSort(state, 'item9', 0);
    expect([next.lo, next.hi]).toEqual([4, 6]);
  });

  it('grows the range when an outside item is dragged into it', () => {
    const state = midSearch();
    const next = moveMidSort(state, 'item9', 4);
    expect(next.sorted[4]).toBe('item9');
    expect([next.lo, next.hi]).toEqual([3, 6]);
  });

  it('shrinks the range when an item inside it is dragged out', () => {
    const state = midSearch();
    const next = moveMidSort(state, 'item3', 9);
    expect(next.sorted[9]).toBe('item3');
    // Bounds item2 and item5 are now at 2 and 4.
    expect([next.lo, next.hi]).toEqual([3, 4]);
    expect(next.sorted[next.lo - 1]).toBe('item2');
    expect(next.sorted[next.hi]).toBe('item5');
  });

  it('restarts the search when a bound item moves', () => {
    const state = midSearch();
    for (const id of ['item2', 'item5']) {
      for (const to of [0, 4, 10]) {
        const next = moveMidSort(state, id, to);
        expect([next.lo, next.hi]).toEqual([0, 11]);
        expect(next.sorted[to]).toBe(id);
        expect(next.pending).toEqual(state.pending);
        expect(next.answered).toBe(state.answered);
      }
    }
  });

  it('restarts only on the bounds that exist at the edges of the list', () => {
    // Range reaches the top: there is no upper bound item, so moving item0 is
    // just an item inside the range.
    const top = { ...midSearch(), lo: 0, hi: 2 };
    expect(moveMidSort(top, 'item0', 8)).toMatchObject({ lo: 0, hi: 1 });
    // Range reaches the bottom: no lower bound item. item10 was inside the
    // range, so the range shrinks and the item above it shifts down.
    const bottom = { ...midSearch(), lo: 9, hi: 11 };
    expect(moveMidSort(bottom, 'item10', 0)).toMatchObject({ lo: 10, hi: 11 });
  });

  it('asks at most ceil(log2(n + 1)) more questions for the current item after a restart', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const random = seeded(seed);
      let truth = shuffle(ids(40), random);
      let state = start(ids(40), random);
      const rankOf = () => new Map(truth.map((id, i) => [id, i]));
      while (state.sorted.length < 25 || state.hi - state.lo === 0) {
        const q = question(state)!;
        const rank = rankOf();
        state = answer(
          state,
          rank.get(q.current)! < rank.get(q.opponent)! ? 'current' : 'opponent',
        );
      }
      const bound = state.sorted[state.lo > 0 ? state.lo - 1 : state.hi]!;
      const to = Math.floor(random() * state.sorted.length);
      const next = moveMidSort(state, bound, to);
      expect([next.lo, next.hi]).toEqual([0, next.sorted.length]);
      // Keep the hidden order in step with the move.
      const rest = truth.filter((t) => t !== bound);
      const before = to > 0 ? next.sorted[to - 1]! : null;
      truth = [
        ...rest.slice(0, before === null ? 0 : rest.indexOf(before) + 1),
        bound,
        ...rest.slice(before === null ? 0 : rest.indexOf(before) + 1),
      ];
      state = next;
      const current = state.pending[0]!;
      let asked = 0;
      while (state.pending[0] === current) {
        const q = question(state)!;
        const rank = rankOf();
        state = answer(
          state,
          rank.get(q.current)! < rank.get(q.opponent)! ? 'current' : 'opponent',
        );
        asked++;
      }
      expect(asked).toBeLessThanOrEqual(
        Math.ceil(Math.log2(state.sorted.length)),
      );
    }
  });

  /**
   * The invariant, with a hidden total order `truth` standing in for what the
   * person wants. Every answer comes from it. A move edits it too: the moved
   * item goes to the new place the person put it in, between its new
   * neighbours (and anywhere among not-yet-placed items in that gap). Then at
   * every step:
   *   1. the placed items are in `truth` order;
   *   2. the true place of the current item among them lies in [lo, hi];
   *   3. the moved item sits exactly where it was dropped.
   * So at the end the list equals `truth`: it agrees with every move the user
   * made, and with the original order everywhere the user didn't touch.
   */
  it('keeps the list consistent with every move and the true order', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const random = seeded(seed);
      const n = 2 + Math.floor(random() * 40);
      let truth = shuffle(ids(n), random);
      let state = start(ids(n), random);
      for (let step = 0; step < 5000 && !isDone(state); step++) {
        const check = () => {
          const rank = new Map(truth.map((id, i) => [id, i]));
          const order = state.sorted.map((id) => rank.get(id)!);
          expect(order).toEqual([...order].sort((a, b) => a - b));
          const current = state.pending[0]!;
          const gap = order.filter((r) => r < rank.get(current)!).length;
          expect(gap).toBeGreaterThanOrEqual(state.lo);
          expect(gap).toBeLessThanOrEqual(state.hi);
        };
        check();
        if (random() < 0.3 && state.sorted.length >= 2) {
          const id = state.sorted[Math.floor(random() * state.sorted.length)]!;
          const to = Math.floor(random() * state.sorted.length);
          const next = moveMidSort(state, id, to);
          expect(next.sorted[to]).toBe(id);
          expect(next.sorted.length).toBe(state.sorted.length);
          expect([...next.sorted].sort()).toEqual([...state.sorted].sort());
          // Only the moved item changes place relative to the others.
          expect(next.sorted.filter((s) => s !== id)).toEqual(
            state.sorted.filter((s) => s !== id),
          );
          expect(next.pending).toEqual(state.pending);
          expect(next.answered).toBe(state.answered);
          // The person's new order: id between its new neighbours.
          const before = to > 0 ? next.sorted[to - 1]! : null;
          const after =
            to < next.sorted.length - 1 ? next.sorted[to + 1]! : null;
          if (next === state) continue; // dropped where it was: no move
          const rest = truth.filter((t) => t !== id);
          const low = before === null ? 0 : rest.indexOf(before) + 1;
          const high = after === null ? rest.length : rest.indexOf(after);
          const slot = low + Math.floor(random() * (high - low + 1));
          truth = [...rest.slice(0, slot), id, ...rest.slice(slot)];
          state = next;
        } else {
          const q = question(state)!;
          const rank = new Map(truth.map((id, i) => [id, i]));
          state = answer(
            state,
            rank.get(q.current)! < rank.get(q.opponent)!
              ? 'current'
              : 'opponent',
          );
        }
      }
      expect(isDone(state)).toBe(true);
      expect(state.sorted).toEqual(truth);
    }
  });
});

describe('removing items mid-sort (not interested)', () => {
  /**
   * Hold a hidden order. At random steps remove the item being placed, or a
   * placed item (the opponent most often, else any), and check after every
   * step that the survivors still end up in the hidden order.
   */
  it('keeps the search correct when the current item or an opponent is removed', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const random = seeded(seed);
      const n = 2 + Math.floor(random() * 40);
      const truth = shuffle(ids(n), random);
      const rank = new Map(truth.map((id, i) => [id, i]));
      let state = start(ids(n), random);
      const gone = new Set<string>();
      for (let step = 0; step < 5000 && !isDone(state); step++) {
        const q = question(state)!;
        const roll = random();
        if (roll < 0.15) {
          gone.add(q.current);
          state = removeItem(state, q.current);
        } else if (roll < 0.3) {
          gone.add(q.opponent);
          state = removeItem(state, q.opponent);
        } else if (roll < 0.35 && state.sorted.length > 1) {
          const id = state.sorted[Math.floor(random() * state.sorted.length)]!;
          gone.add(id);
          state = removeItem(state, id);
        } else {
          state = answer(
            state,
            rank.get(q.current)! < rank.get(q.opponent)!
              ? 'current'
              : 'opponent',
          );
        }
        // Placed items stay in the hidden order, and the range holds the place.
        const order = state.sorted.map((id) => rank.get(id)!);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        const current = state.pending[0];
        if (current !== undefined) {
          const gap = order.filter((r) => r < rank.get(current)!).length;
          expect(gap).toBeGreaterThanOrEqual(state.lo);
          expect(gap).toBeLessThanOrEqual(state.hi);
        }
        for (const id of gone) {
          expect(state.sorted).not.toContain(id);
          expect(state.pending).not.toContain(id);
        }
      }
      expect(isDone(state)).toBe(true);
      expect(state.sorted).toEqual(truth.filter((id) => !gone.has(id)));
    }
  });

  it('estimates the worst case for ranking from scratch', () => {
    expect(estimateQuestions(0)).toBe(0);
    expect(estimateQuestions(1)).toBe(0);
    expect(estimateQuestions(2)).toBe(1);
    let bound = 0;
    for (let k = 1; k <= 60; k++) bound += Math.ceil(Math.log2(k));
    expect(estimateQuestions(60)).toBe(bound);
  });

  describe('rankAgain', () => {
    function ranked(n: number, seed: number) {
      const random = seeded(seed);
      const truth = shuffle(ids(n), random);
      const rank = new Map(truth.map((id, i) => [id, i]));
      const state = run(start(ids(n), random), rank).state;
      return { truth, rank, state, random };
    }

    it('puts one item back in its true place in at most ceil(log2 n) questions', () => {
      for (let seed = 1; seed <= 200; seed++) {
        const random = seeded(seed);
        const n = 2 + Math.floor(random() * 60);
        const { truth, rank, state } = ranked(n, seed);
        const pick = truth[Math.floor(random() * n)]!;
        const again = rankAgain(state, [pick], random);
        expect(again.sorted).not.toContain(pick);
        expect(again.pending).toEqual([pick]);
        // from scratch: the whole remaining list is the range
        expect(again.lo).toBe(0);
        expect(again.hi).toBe(n - 1);
        const result = run(again, rank);
        expect(result.state.sorted).toEqual(truth);
        expect(result.questions).toBeLessThanOrEqual(Math.ceil(Math.log2(n)));
      }
    });

    it('places several items one after another into the true order', () => {
      for (let seed = 1; seed <= 200; seed++) {
        const random = seeded(seed);
        const n = 3 + Math.floor(random() * 50);
        const { truth, rank, state } = ranked(n, seed);
        const picks = shuffle(truth, random).slice(
          0,
          1 + Math.floor(random() * Math.min(n, 8)),
        );
        const again = rankAgain(state, picks, random);
        expect([...again.pending].sort()).toEqual([...picks].sort());
        const result = run(again, rank);
        expect(result.state.sorted).toEqual(truth);
      }
    });

    it('can send everything back, and ignores unranked ids and unfinished sorts', () => {
      const { truth, rank, state } = ranked(6, 3);
      const all = rankAgain(state, truth);
      expect(all.sorted.length + all.pending.length).toBe(6);
      expect(run(all, rank).state.sorted).toEqual(truth);
      expect(rankAgain(state, ['nope'])).toBe(state);
      const midway = start(ids(5));
      expect(rankAgain(midway, ['0'])).toBe(midway);
    });
  });
});
