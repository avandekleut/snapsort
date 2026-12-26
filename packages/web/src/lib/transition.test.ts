import { describe, expect, it } from 'vitest';
import { answer, question, start } from './insertion';
import { sideOf, transitionKind } from './transition';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `item-${i}`);

describe('sideOf', () => {
  it('gives the same side for every question about one item', () => {
    let state = start(ids(40), () => 0.3);
    const sides = new Map<string, Set<number>>();
    while (state.pending.length) {
      const q = question(state)!;
      const set = sides.get(q.current) ?? new Set<number>();
      set.add(sideOf(q.current));
      sides.set(q.current, set);
      state = answer(state, state.answered % 3 ? 'current' : 'opponent');
    }
    expect(sides.size).toBe(39); // the first item needs no question
    for (const set of sides.values()) expect(set.size).toBe(1);
  });

  it('is about half and half across many items', () => {
    const n = 4000;
    let zero = 0;
    for (let i = 0; i < n; i++) if (sideOf(`id-${i}-x${i * 7}`) === 0) zero++;
    expect(zero / n).toBeGreaterThan(0.46);
    expect(zero / n).toBeLessThan(0.54);
  });

  it('is the same after an undo, which restores the earlier state', () => {
    const state = start(ids(10), () => 0.7);
    const q = question(state)!;
    const later = answer(state, 'current');
    expect(sideOf(question(later)!.current)).toBe(sideOf(q.current));
    expect(sideOf(question(state)!.current)).toBe(sideOf(q.current));
  });
});

describe('transitionKind', () => {
  const a = { current: 'a', answered: 3 };
  it('fades when there is nothing before', () => {
    expect(transitionKind(null, a)).toBe('fade');
  });
  it('slides for the same current item', () => {
    expect(transitionKind(a, { current: 'a', answered: 4 })).toBe('slide');
  });
  it('slides back for an undo within a run', () => {
    expect(transitionKind(a, { current: 'a', answered: 2 })).toBe('slide-back');
  });
  it('marks a placement when the current item changes', () => {
    expect(transitionKind(a, { current: 'b', answered: 4 })).toBe('placed');
  });
  it('fades for an undo across a placement', () => {
    expect(transitionKind(a, { current: 'b', answered: 2 })).toBe('fade');
  });
});
