import { describe, expect, it } from 'vitest';
import {
  allocate,
  giveLeftovers,
  type AllocationInput,
  type Person,
} from '../src/index.js';
import { prng, randInt, shuffled } from './helpers/oracles.js';

const strict = (...ids: string[]): string[][] => ids.map((id) => [id]);
const person = (
  id: string,
  tiers: string[][],
  unwanted: string[] = [],
): Person => ({ id, tiers, unwanted });
const items = (ids: string[]) => ids.map((id) => ({ id }));

describe('giveLeftovers', () => {
  const input = (): AllocationInput => ({
    // a only wants x; b wants everything. y and z are unwanted by a.
    people: [
      person('a', strict('x'), ['y', 'z']),
      person('b', strict('x', 'y')),
    ],
    items: items(['x', 'y', 'z', 'w']),
    settings: { itemsPerPerson: 'all', seed: 's' },
  });

  it('hands out what "never given" left, flagged unwanted, keeping the earlier rounds', () => {
    const inp = input();
    const first = allocate(inp);
    expect(first.leftover.length).toBeGreaterThan(0);
    const res = giveLeftovers(inp, first);
    expect(res.leftover).toEqual([]);
    expect(res.rounds.slice(0, first.rounds.length)).toEqual(first.rounds);
    const added = res.rounds.slice(first.rounds.length);
    expect(added.length).toBeGreaterThan(0);
    for (const r of added) {
      expect(r.leftovers).toBe(true);
      expect(r.round).toBe(
        first.rounds[first.rounds.length - 1]!.round + 1 + added.indexOf(r),
      );
    }
    const all = Object.values(res.byPerson).flat().sort();
    expect(all).toEqual(['w', 'x', 'y', 'z']);
    // the added assignments of items someone ranked below the cut are unwanted-flagged
    for (const a of added.flatMap((r) => r.assignments))
      if (a.personId === 'a') expect(a.unwanted).toBe(true);
  });

  it('is reproducible and does not change its input', () => {
    const inp = input();
    const first = allocate(inp);
    const snapshot = JSON.stringify(first);
    const a = giveLeftovers(inp, first);
    const b = giveLeftovers(inp, first);
    expect(a).toEqual(b);
    expect(JSON.stringify(first)).toBe(snapshot);
  });

  it('respects itemsPerPerson: people at their quota get nothing more', () => {
    const inp: AllocationInput = {
      people: [person('a', strict('x')), person('b', strict('y'))],
      items: items(['x', 'y', 'z']),
      settings: { itemsPerPerson: 1, seed: 's' },
    };
    const first = allocate(inp);
    expect(first.leftover).toEqual([{ itemId: 'z', copies: 1 }]);
    const res = giveLeftovers(inp, first);
    expect(res).toEqual(first);
  });

  it('with "up to N", a person who got fewer than N gets leftovers up to N', () => {
    const inp: AllocationInput = {
      people: [person('a', strict('x')), person('b', strict('x', 'y', 'z'))],
      items: items(['x', 'y', 'z', 'w']),
      settings: { itemsPerPerson: 2, seed: 's' },
    };
    const first = allocate(inp);
    expect(first.byPerson['a']).toHaveLength(1);
    const res = giveLeftovers(inp, first);
    expect(res.byPerson['a']).toHaveLength(2);
    expect(res.byPerson['b']).toHaveLength(2);
  });

  it('options.itemsPerPerson overrides the quota to hand out the rest', () => {
    const inp: AllocationInput = {
      people: [person('a', strict('x')), person('b', strict('y'))],
      items: items(['x', 'y', 'z']),
      settings: { itemsPerPerson: 1, seed: 's' },
    };
    const res = giveLeftovers(inp, allocate(inp), { itemsPerPerson: 'all' });
    expect(res.leftover).toEqual([]);
    expect(Object.values(res.byPerson).flat().sort()).toEqual(['x', 'y', 'z']);
  });

  it('is a no-op after a "last resort" allocation', () => {
    const inp = input();
    inp.settings = { ...inp.settings, unwanted: 'lastResort' };
    const first = allocate(inp);
    expect(giveLeftovers(inp, first)).toEqual(first);
  });

  it('random instances: valid, earlier rounds kept, nothing left that someone could take', () => {
    const rand = prng(31);
    for (let t = 0; t < 1500; t++) {
      const ids = Array.from(
        { length: randInt(rand, 1, 5) },
        (_, i) => `i${i}`,
      );
      const people = Array.from({ length: randInt(rand, 1, 4) }, (_, k) => {
        const out = ids.filter(() => rand() < 0.3);
        const wanted = shuffled(
          rand,
          ids.filter((x) => !out.includes(x)),
        ).filter(() => rand() < 0.8);
        return person(
          `p${k}`,
          wanted.map((x) => [x]),
          out,
        );
      });
      const quota = ([1, 2, 'all'] as const)[t % 3]!;
      const twice = t % 4 === 0;
      const inp: AllocationInput = {
        people,
        items: ids.map((id) => ({ id, copies: randInt(rand, 1, 3) })),
        settings: {
          itemsPerPerson: quota,
          sameItemTwice: twice,
          unwanted: 'never',
          seed: `l${t}`,
        },
      };
      const first = allocate(inp);
      const res = giveLeftovers(inp, first);
      expect(res.rounds.slice(0, first.rounds.length)).toEqual(first.rounds);
      const used = new Map<string, number>();
      for (const a of res.rounds.flatMap((r) => r.assignments))
        used.set(a.itemId, (used.get(a.itemId) ?? 0) + 1);
      for (const it of inp.items) {
        const left = res.leftover.find((l) => l.itemId === it.id)?.copies ?? 0;
        expect((used.get(it.id) ?? 0) + left).toBe(it.copies);
      }
      for (const p of people) {
        const mine = res.byPerson[p.id]!;
        if (quota !== 'all') expect(mine.length).toBeLessThanOrEqual(quota);
        if (!twice) expect(new Set(mine).size).toBe(mine.length);
        // nothing left over that this person could still take
        const room = quota === 'all' || mine.length < quota;
        if (room)
          for (const l of res.leftover)
            expect(!twice && mine.includes(l.itemId)).toBe(true);
      }
    }
  });
});
