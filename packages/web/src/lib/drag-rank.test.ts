import { describe, expect, it } from 'vitest';
import { projectedIndex } from './drag-rank';

const order = (n: number, a: number, o: number) =>
  Array.from({ length: n }, (_, i) => projectedIndex(i, a, o));

describe('projectedIndex', () => {
  it('leaves everything alone outside a drag or when over itself', () => {
    expect(order(4, -1, -1)).toEqual([0, 1, 2, 3]);
    expect(order(4, 1, -1)).toEqual([0, 1, 2, 3]);
    expect(order(4, 2, 2)).toEqual([0, 1, 2, 3]);
  });
  it('moving down: the row takes the over index, rows passed shift up', () => {
    expect(order(5, 1, 3)).toEqual([0, 3, 1, 2, 4]);
  });
  it('moving up: the row takes the over index, rows passed shift down', () => {
    expect(order(5, 3, 1)).toEqual([0, 2, 3, 1, 4]);
  });
  it('is always a permutation', () => {
    for (let a = 0; a < 6; a++)
      for (let o = 0; o < 6; o++)
        expect([...order(6, a, o)].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
