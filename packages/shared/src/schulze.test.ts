import { describe, expect, it } from 'vitest';
import {
  ballotHasVotes,
  ballotOf,
  schulze,
  type Ballot,
  type SchulzeResult,
} from './schulze';
import { answer, question, start } from './insertion';
import type { RankingState } from './schemas';

const full = (ranked: string): Ballot => ({
  ranked: [...ranked],
  waiting: [],
  out: [],
  placing: null,
});

const times = (n: number, b: Ballot): Ballot[] =>
  Array.from({ length: n }, () => b);

const order = (r: SchulzeResult) => r.order.map((o) => o.id);
const places = (r: SchulzeResult) =>
  Object.fromEntries(r.order.map((o) => [o.id, o.place]));
const wins = (r: SchulzeResult, a: string, b: string) => {
  const i = order(r).indexOf(a);
  const j = order(r).indexOf(b);
  return [r.matrix[i]![j], r.matrix[j]![i]];
};

describe('schulze', () => {
  it('finds a Condorcet winner and says so', () => {
    const r = schulze(['a', 'b', 'c'], [full('abc'), full('acb'), full('bac')]);
    expect(order(r)[0]).toBe('a');
    expect(r.condorcetWinner).toBe('a');
    expect(r.order[0]).toMatchObject({ beat: 2, of: 2 });
  });

  it('settles a three-way cycle by strongest paths', () => {
    // A beats B 8-4, B beats C 9-3, C beats A 7-5.
    const r = schulze(
      ['a', 'b', 'c'],
      [
        ...times(5, full('abc')),
        ...times(4, full('bca')),
        ...times(3, full('cab')),
      ],
    );
    expect(order(r)).toEqual(['a', 'b', 'c']);
    expect(r.condorcetWinner).toBeNull();
    expect(wins(r, 'a', 'b')).toEqual([8, 4]);
    expect(wins(r, 'c', 'a')).toEqual([7, 5]);
    // Head to head, A beat B only; the cycle shows in the beat counts.
    expect(r.order.map((o) => o.beat)).toEqual([1, 1, 1]);
  });

  it('gives the Wikipedia 45-voter example: E, A, C, B, D', () => {
    const ballots = [
      ...times(5, full('acbed')),
      ...times(5, full('adecb')),
      ...times(8, full('bedac')),
      ...times(3, full('cabed')),
      ...times(7, full('caebd')),
      ...times(2, full('cbade')),
      ...times(7, full('dceba')),
      ...times(8, full('ebadc')),
    ];
    const r = schulze(['a', 'b', 'c', 'd', 'e'], ballots);
    expect(order(r)).toEqual(['e', 'a', 'c', 'b', 'd']);
    expect(r.condorcetWinner).toBeNull();
    expect(wins(r, 'a', 'b')).toEqual([20, 25]);
    expect(Object.values(places(r))).toEqual([1, 2, 3, 4, 5]);
  });

  it('ties a perfect cycle for every place', () => {
    const r = schulze(['a', 'b', 'c'], [full('abc'), full('bca'), full('cab')]);
    expect(r.order.map((o) => o.place)).toEqual([1, 1, 1]);
    expect(r.order.every((o) => o.tied)).toBe(true);
    expect(r.condorcetWinner).toBeNull();
  });

  it('two people who disagree tie for first', () => {
    const r = schulze(['a', 'b'], [full('ab'), full('ba')]);
    expect(r.order.map((o) => o.place)).toEqual([1, 1]);
    expect(r.order.every((o) => o.tied)).toBe(true);
    expect(r.condorcetWinner).toBeNull();
  });

  it('numbers places after a tie like a race: tied 2nd, then 4th', () => {
    // a first for both; b and c split; d last for both.
    const r = schulze(['a', 'b', 'c', 'd'], [full('abcd'), full('acbd')]);
    expect(order(r)[0]).toBe('a');
    expect(order(r)[3]).toBe('d');
    expect(r.order.map((o) => o.place)).toEqual([1, 2, 2, 4]);
    expect(r.order.map((o) => o.tied)).toEqual([false, true, true, false]);
  });

  it('ties items nobody beats even when a third is behind only one of them', () => {
    // a beats c 2-0; a and b tie 1-1; b and c tie 1-1.
    const r = schulze(['a', 'b', 'c'], [full('acb'), full('bac')]);
    expect(places(r)).toEqual({ a: 1, b: 1, c: 3 });
  });

  it('ignores copies: the ballot only lists each item once', () => {
    const r = schulze(['a', 'b'], [full('ab')]);
    expect(r.order[0]!.id).toBe('a');
  });

  it('ignores ids that are not items', () => {
    const r = schulze(['a', 'b'], [full('zab')]);
    expect(order(r)).toEqual(['a', 'b']);
  });

  it('with no ballots every item is tied', () => {
    const r = schulze(['a', 'b'], []);
    expect(r.order.map((o) => o.place)).toEqual([1, 1]);
  });
});

describe('what a partial ballot decides', () => {
  const sorted = (s: Partial<Ballot> & { ranked: string[] }): Ballot => ({
    waiting: [],
    out: [],
    placing: null,
    ...s,
  });

  it('a kept item beats not interested; two not interested are no vote', () => {
    const r = schulze(
      ['a', 'b', 'c'],
      [sorted({ ranked: ['a'], out: ['b', 'c'] })],
    );
    expect(order(r)[0]).toBe('a');
    expect(wins(r, 'b', 'c')).toEqual([0, 0]);
    expect(wins(r, 'a', 'b')).toEqual([1, 0]);
    // b and c are tied below a.
    expect(places(r)).toMatchObject({ a: 1, b: 2, c: 2 });
  });

  it('items waiting to be placed beat not interested but nothing else', () => {
    const r = schulze(
      ['a', 'b', 'c', 'd'],
      [sorted({ ranked: ['a'], waiting: ['b', 'c'], out: ['d'] })],
    );
    expect(wins(r, 'b', 'd')).toEqual([1, 0]);
    expect(wins(r, 'c', 'd')).toEqual([1, 0]);
    expect(wins(r, 'a', 'b')).toEqual([0, 0]);
    expect(wins(r, 'b', 'c')).toEqual([0, 0]);
  });

  it('uncompared items give no vote against each other', () => {
    const r = schulze(['a', 'b', 'c'], [sorted({ ranked: ['a', 'b'] })]);
    expect(wins(r, 'a', 'c')).toEqual([0, 0]);
    expect(wins(r, 'b', 'c')).toEqual([0, 0]);
    expect(wins(r, 'a', 'b')).toEqual([1, 0]);
  });

  it('the item being placed is known above and below its search range', () => {
    // sorted w x y z, c is worse than w and x (lo 2) and better than z (hi 3).
    const r = schulze(
      ['w', 'x', 'y', 'z', 'c'],
      [
        sorted({
          ranked: ['w', 'x', 'y', 'z'],
          waiting: ['c'],
          placing: { id: 'c', lo: 2, hi: 3 },
        }),
      ],
    );
    expect(wins(r, 'w', 'c')).toEqual([1, 0]);
    expect(wins(r, 'x', 'c')).toEqual([1, 0]);
    expect(wins(r, 'y', 'c')).toEqual([0, 0]);
    expect(wins(r, 'c', 'z')).toEqual([1, 0]);
  });

  it('a swipe-only person counts: kept beat thrown out', () => {
    const state: RankingState = {
      sort: { sorted: [], pending: [], lo: 0, hi: 0, answered: 0 },
      notInterested: ['c'],
      triage: { queue: ['d'], kept: ['a', 'b'], log: [] },
      sidebar: null,
      choice: 'narrow',
      milestones: [],
      again: null,
      lastAgain: null,
    };
    const b = ballotOf(state);
    expect(ballotHasVotes(b)).toBe(true);
    const r = schulze(['a', 'b', 'c', 'd'], [b]);
    expect(wins(r, 'a', 'c')).toEqual([1, 0]);
    expect(wins(r, 'a', 'd')).toEqual([0, 0]);
  });

  it('a person with nothing decided has no votes', () => {
    const state: RankingState = {
      sort: { sorted: [], pending: ['a', 'b'], lo: 0, hi: 0, answered: 0 },
      notInterested: [],
      triage: null,
      sidebar: null,
      choice: null,
      milestones: [],
      again: null,
      lastAgain: null,
    };
    expect(ballotHasVotes(ballotOf(state))).toBe(false);
    expect(ballotHasVotes(ballotOf({ ...state, notInterested: ['c'] }))).toBe(
      true,
    );
  });

  it('reads a real insertion in progress', () => {
    let sort = start(['a', 'b', 'c', 'd'], () => 0.5);
    // Answer until at least two are placed and one is mid-search.
    sort = answer(sort, 'current');
    const q = question(sort);
    expect(q).not.toBeNull();
    const b = ballotOf({
      sort,
      notInterested: [],
      triage: null,
      sidebar: null,
      choice: null,
      milestones: [],
      again: null,
      lastAgain: null,
    });
    expect(b.ranked).toEqual(sort.sorted);
    expect(b.placing?.id).toBe(sort.pending[0]);
  });
});
