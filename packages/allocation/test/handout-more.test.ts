import { describe, expect, it } from 'vitest';
import {
  allocate,
  continueAllocation,
  type AllocationInput,
  type Person,
} from '../src/index.js';
import { prng, randInt, shuffled } from './helpers/oracles.js';

const person = (
  id: string,
  ranked: string[],
  unwanted: string[] = [],
): Person => ({
  id,
  tiers: ranked.map((x) => [x]),
  unwanted,
});

describe('continueAllocation: hand out more', () => {
  const base = (): AllocationInput => ({
    people: [
      person('a', ['x', 'y', 'z']),
      person('b', ['x', 'z', 'y']),
      person('c', ['y', 'x', 'z']),
    ],
    items: [
      { id: 'x', copies: 2 },
      { id: 'y', copies: 2 },
      { id: 'z', copies: 3 },
    ],
    settings: { itemsPerPerson: 1, seed: 'seed' },
  });

  it('keeps every earlier round and adds rounds after them', () => {
    const inp = base();
    const first = allocate(inp);
    expect(first.leftover.length).toBeGreaterThan(0);
    const more = continueAllocation(inp, first, {
      itemsPerPerson: 2,
      kind: 'more',
    });
    expect(more.rounds.slice(0, first.rounds.length)).toEqual(first.rounds);
    expect(more.locked).toEqual(first.locked);
    expect(more.rounds.length).toBeGreaterThan(first.rounds.length);
    for (const p of inp.people) {
      expect(more.byPerson[p.id]!.slice(0, 1)).toEqual(first.byPerson[p.id]);
      expect(more.byPerson[p.id]).toHaveLength(2);
    }
    // added rounds are not flagged as last-resort hand-outs
    expect(
      more.rounds.slice(first.rounds.length).some((r) => r.leftovers),
    ).toBe(false);
  });

  it('gives the same result as running again with the higher limit', () => {
    const inp = base();
    for (const to of [2, 3, 'all'] as const) {
      const more = continueAllocation(inp, allocate(inp), {
        itemsPerPerson: to,
        kind: 'more',
      });
      const again = allocate({
        ...inp,
        settings: { ...inp.settings, itemsPerPerson: to },
      });
      expect(more).toEqual(again);
    }
  });

  it('can be repeated: 1, then 2, then until gone, equals one run with the last limit', () => {
    const inp = base();
    const one = allocate(inp);
    const two = continueAllocation(inp, one, {
      itemsPerPerson: 2,
      kind: 'more',
    });
    const all = continueAllocation(inp, two, {
      itemsPerPerson: 'all',
      kind: 'more',
    });
    expect(all.rounds.slice(0, two.rounds.length)).toEqual(two.rounds);
    expect(all).toEqual(
      allocate({
        ...inp,
        settings: { ...inp.settings, itemsPerPerson: 'all' },
      }),
    );
  });

  it('gives nothing when nobody wants what is left (unwanted stays never given)', () => {
    const inp: AllocationInput = {
      people: [person('a', ['x'], ['z']), person('b', ['y'], ['z'])],
      items: [{ id: 'x' }, { id: 'y' }, { id: 'z', copies: 5 }],
      settings: { itemsPerPerson: 1, seed: 's' },
    };
    const first = allocate(inp);
    const more = continueAllocation(inp, first, {
      itemsPerPerson: 2,
      kind: 'more',
    });
    expect(more).toEqual(first);
  });

  it('a lock above the base limit is accepted with lockLimit', () => {
    const inp = base();
    inp.locks = [
      { personId: 'a', itemId: 'x' },
      { personId: 'a', itemId: 'y' },
    ];
    expect(() => allocate(inp)).toThrow(/itemsPerPerson/);
    inp.settings = { ...inp.settings, lockLimit: 2 };
    const res = allocate(inp);
    expect(res.byPerson['a']).toEqual(['x', 'y']);
  });

  it('random instances: earlier rounds kept, limits respected, matches a rerun without locks', () => {
    const rand = prng(77);
    for (let t = 0; t < 800; t++) {
      const ids = Array.from(
        { length: randInt(rand, 1, 5) },
        (_, i) => `i${i}`,
      );
      const people = Array.from({ length: randInt(rand, 1, 4) }, (_, k) => {
        const out = ids.filter(() => rand() < 0.2);
        const wanted = shuffled(
          rand,
          ids.filter((x) => !out.includes(x)),
        ).filter(() => rand() < 0.8);
        return person(`p${k}`, wanted, out);
      });
      const inp: AllocationInput = {
        people,
        items: ids.map((id) => ({ id, copies: randInt(rand, 1, 4) })),
        settings: {
          itemsPerPerson: 1,
          sameItemTwice: t % 3 === 0,
          unwanted: t % 2 ? 'lastResort' : 'never',
          seed: `m${t}`,
        },
      };
      const first = allocate(inp);
      const to = ([2, 3, 'all'] as const)[t % 3]!;
      const more = continueAllocation(inp, first, {
        itemsPerPerson: to,
        kind: 'more',
      });
      expect(more.rounds.slice(0, first.rounds.length)).toEqual(first.rounds);
      for (const p of people)
        if (to !== 'all')
          expect(more.byPerson[p.id]!.length).toBeLessThanOrEqual(to);
      expect(more).toEqual(
        allocate({ ...inp, settings: { ...inp.settings, itemsPerPerson: to } }),
      );
    }
  });
});
