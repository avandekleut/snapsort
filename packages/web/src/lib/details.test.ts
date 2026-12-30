import { describe, expect, it } from 'vitest';
import { detailRows } from './details';

describe('detailRows', () => {
  it('lists details in order, then copies over 1', () => {
    expect(
      detailRows({
        label: 'x',
        copies: 2,
        details: [
          ['Set number', '10280'],
          ['Category', 'Icons'],
        ],
      }),
    ).toEqual([
      ['Set number', '10280'],
      ['Category', 'Icons'],
      ['Copies', '2'],
    ]);
  });
  it('hides one copy and blank values', () => {
    expect(
      detailRows({
        label: 'x',
        copies: 1,
        details: [
          ['A', ' '],
          ['B', 'b'],
        ],
      }),
    ).toEqual([['B', 'b']]);
  });
  it('is empty with no details', () => {
    expect(detailRows({ label: 'x' })).toEqual([]);
  });
});
