import { describe, expect, it } from 'vitest';
import { defaultLabels, isUnnamed } from './photos';

describe('defaultLabels', () => {
  it('numbers after the items already on the list', () => {
    expect(defaultLabels(2, [])).toEqual(['Item 1', 'Item 2']);
    expect(defaultLabels(2, ['Catan', 'Azul', 'Root'])).toEqual([
      'Item 4',
      'Item 5',
    ]);
  });
  it('goes past an "Item N" already there, so none repeats', () => {
    expect(defaultLabels(2, ['Item 7', 'Azul'])).toEqual(['Item 8', 'Item 9']);
  });
  it('ignores labels that only look similar', () => {
    expect(defaultLabels(1, ['Item 12b', 'item 40', 'Item  9'])).toEqual([
      'Item 4',
    ]);
  });
});

describe('isUnnamed', () => {
  const photo = { full: 'f', thumb: 't' };
  it('is a default label with a picture', () => {
    expect(isUnnamed({ label: 'Item 9', photo })).toBe(true);
    expect(isUnnamed({ label: 'Item 9', image: 'https://x/y.jpg' })).toBe(true);
  });
  it('is not a named picture, or a row without one', () => {
    expect(isUnnamed({ label: 'Azul', photo })).toBe(false);
    expect(isUnnamed({ label: 'Item 9' })).toBe(false);
  });
});
