import { describe, expect, it } from 'vitest';
import {
  addItems,
  answer,
  isDone,
  move,
  progress,
  question,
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
