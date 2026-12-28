import { describe, expect, it } from 'vitest';
import { inOrder, shuffled, sortedAZ } from './item-order';

const items = ['pear', 'Apple', 'set 10', 'Set 2', 'éclair'].map(
  (label, i) => ({
    id: `i${i}`,
    label,
  }),
);

describe('item order', () => {
  it('sorts A to Z ignoring case, with numbers in order', () => {
    expect(
      sortedAZ(items).map((id) => items.find((i) => i.id === id)!.label),
    ).toEqual(['Apple', 'éclair', 'pear', 'Set 2', 'set 10']);
  });

  it('shuffles into a permutation', () => {
    let n = 0;
    const out = shuffled(items, () => (n += 0.37) % 1);
    expect([...out].sort()).toEqual(items.map((i) => i.id).sort());
    expect(out).not.toEqual(items.map((i) => i.id));
  });

  it('puts named items first in the given order and keeps the rest after', () => {
    expect(inOrder(items, ['i3', 'i1', 'nope']).map((i) => i.id)).toEqual([
      'i3',
      'i1',
      'i0',
      'i2',
      'i4',
    ]);
  });
});
