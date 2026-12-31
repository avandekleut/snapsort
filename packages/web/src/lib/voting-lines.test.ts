import { rankMatrix, type TieResolution } from 'shared';
import { describe, expect, it } from 'vitest';
import { mineLine, winnerReason } from './voting-lines';

const mine = { id: 'a', label: 'Sushi', place: 1, tied: true };
const settled = (chosen: string[]): TieResolution => ({
  cut: 1,
  tied: ['a', 'b'],
  chosen,
  how: 'picked',
  by: 'Sam',
  at: '2026-01-01T00:00:00.000Z',
});

describe('mineLine', () => {
  it('says a settled winner won', () => {
    expect(
      mineLine(mine, 'pickOne', { top: ['a'], resolution: settled(['a']) }),
    ).toBe('Your #1, Sushi, won.');
  });

  it('says when the tie-break went the other way', () => {
    expect(
      mineLine(mine, 'pickOne', { top: ['b'], resolution: settled(['b']) }),
    ).toBe('Your #1, Sushi, tied for 1st and lost the tie-break.');
  });

  it('covers a settled cut of a shortlist', () => {
    const third = { ...mine, place: 3 };
    expect(
      mineLine(third, 'topN', {
        top: ['x', 'y', 'a'],
        resolution: settled(['a']),
      }),
    ).toBe('Your #1, Sushi, made the shortlist.');
    expect(
      mineLine(third, 'topN', {
        top: ['x', 'y', 'b'],
        resolution: settled(['b']),
      }),
    ).toBe('Your #1, Sushi, tied for 3rd and missed the shortlist.');
  });

  it('gives the place otherwise, an open tie included', () => {
    expect(mineLine(mine, 'pickOne', { top: [], resolution: null })).toBe(
      'Your #1, Sushi, came tied for 1st.',
    );
    expect(
      mineLine({ ...mine, place: 2, tied: false }, 'topN', {
        top: ['x', 'a'],
        resolution: null,
      }),
    ).toBe('Your #1, Sushi, came 2nd.');
  });
});

/** The group ranking of `ids` where each pair listed is a 2-0 win. */
const ranking = (ids: string[], ...wins: [string, string][]) => {
  const { order, matrix } = rankMatrix(
    ids,
    ids.map((a) =>
      ids.map((b) => (wins.some(([x, y]) => x === a && y === b) ? 2 : 0)),
    ),
  );
  return {
    order: order.map((o) => ({ ...o, label: o.id })),
    matrix,
  };
};

describe('winnerReason', () => {
  it('names the count of wins when that broke the tie', () => {
    // Nothing beats a or b; a beat c.
    expect(winnerReason(ranking(['a', 'b', 'c'], ['a', 'c']))).toBe(
      'Most head-to-head wins',
    );
  });

  it('names the record when losses broke it', () => {
    // b, c and d are an even cycle and a beat e: one win each for all four.
    const even = ranking(
      ['b', 'c', 'd', 'a', 'e'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'b'],
      ['a', 'e'],
    );
    expect(winnerReason(even)).toBe('Won on head-to-head record');
  });

  it('otherwise says the closest calls decided', () => {
    // A cycle where one link is weaker: a single winner by paths.
    const ids = ['a', 'b', 'c'];
    const { order, matrix } = rankMatrix(ids, [
      [0, 9, 4],
      [1, 0, 8],
      [6, 2, 0],
    ]);
    expect(
      winnerReason({
        order: order.map((o) => ({ ...o, label: o.id })),
        matrix,
      }),
    ).toBe('Won the closest calls');
  });
});
