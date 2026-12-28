import { describe, expect, it } from 'vitest';
import {
  allocate,
  type AllocationInput,
  type AllocationResult,
  type Person,
} from '../src/index.js';
import {
  bruteForceSignature,
  prng,
  randInt,
  shuffled,
  type Edge,
} from './helpers/oracles.js';

const strict = (...ids: string[]): string[][] => ids.map((id) => [id]);
const person = (
  id: string,
  tiers: string[][],
  unwanted: string[] = [],
): Person => ({ id, tiers, unwanted });

describe('locks', () => {
  const base = (): AllocationInput => ({
    people: ['a', 'b', 'c'].map((id) => person(id, strict('x', 'y', 'z'))),
    items: [{ id: 'x' }, { id: 'y' }, { id: 'z' }],
    settings: { itemsPerPerson: 'all', seed: 's' },
  });

  it('a result with no locks equals the original exactly (omitted, empty)', () => {
    const orig = allocate(base());
    expect(allocate({ ...base(), locks: [] })).toEqual(orig);
    expect(orig.locked).toEqual([]);
  });

  it('a lock holds, is marked, and is listed first in byPerson', () => {
    for (let s = 0; s < 20; s++) {
      const inp = base();
      inp.settings = { ...inp.settings, seed: `k${s}` };
      inp.locks = [{ personId: 'a', itemId: 'z' }];
      const res = allocate(inp);
      expect(res.byPerson['a']![0]).toBe('z');
      expect(res.locked).toEqual([
        { personId: 'a', itemId: 'z', rank: 3, unwanted: false, locked: true },
      ]);
      // the lock consumed z: nobody else gets it, and round assignments are not locked
      const all = res.rounds.flatMap((r) => r.assignments);
      expect(all.some((a) => a.itemId === 'z')).toBe(false);
      expect(all.every((a) => !a.locked)).toBe(true);
      expect(res.leftover).toEqual([]);
    }
  });

  it('locks count toward quota and standing', () => {
    const inp: AllocationInput = {
      people: [
        person('a', strict('x', 'y', 'z')),
        person('b', strict('x', 'y', 'z')),
      ],
      items: [{ id: 'x' }, { id: 'y' }, { id: 'z' }],
      settings: { itemsPerPerson: 2, seed: 's' },
      locks: [{ personId: 'a', itemId: 'z' }],
    };
    const res = allocate(inp);
    expect(res.byPerson['a']).toHaveLength(2);
    expect(res.byPerson['b']).toHaveLength(1);
    // a starts round 1 with standing 3 (the locked rank), b has no history
    expect(res.rounds[0]!.standing).toEqual({ a: 3, b: null });
  });

  it('a lock of a disliked or unlisted item is allowed (admin override) and flagged unwanted', () => {
    const inp: AllocationInput = {
      people: [person('a', strict('x'), ['y'])],
      items: [{ id: 'x' }, { id: 'y' }, { id: 'w' }],
      settings: { seed: 's' },
      locks: [{ personId: 'a', itemId: 'y' }],
    };
    const res = allocate(inp);
    expect(res.locked).toEqual([
      expect.objectContaining({ itemId: 'y', unwanted: true, locked: true }),
    ]);
    expect(res.rounds).toEqual([]); // quota 1 is met by the lock
    expect(res.leftover.map((l) => l.itemId).sort()).toEqual(['w', 'x']);
  });

  it('counts a lock to an unwanted item at the unwanted rank in standing', () => {
    const res = allocate({
      people: [person('a', strict('x'), ['y'])],
      items: [{ id: 'x' }, { id: 'y' }],
      settings: { seed: 's' },
      locks: [{ personId: 'a', itemId: 'y' }],
    });
    // The longest list has one item, so the unwanted tier is rank 2.
    expect(res.locked[0]).toMatchObject({ rank: 2, unwanted: true });
    expect(res.finalStanding.a).toBe(2);
  });

  it('rejects invalid locks with a clear error', () => {
    const run = (locks: AllocationInput['locks'], settings = {}) =>
      allocate({
        people: [person('a', strict('x', 'y')), person('b', strict('x', 'y'))],
        items: [{ id: 'x', copies: 2 }, { id: 'y' }],
        settings: { seed: 's', ...settings },
        locks,
      });
    expect(() => run([{ personId: 'zed', itemId: 'x' }])).toThrow(
      /unknown person zed/,
    );
    expect(() => run([{ personId: 'a', itemId: 'nope' }])).toThrow(
      /unknown item nope/,
    );
    expect(() =>
      run([
        { personId: 'a', itemId: 'y' },
        { personId: 'b', itemId: 'y' },
      ]),
    ).toThrow(/item y has 1 copy but 2 locks/);
    expect(() =>
      run([
        { personId: 'a', itemId: 'x' },
        { personId: 'a', itemId: 'y' },
      ]),
    ).toThrow(/person a has 2 locks but itemsPerPerson is 1/);
    expect(() =>
      run(
        [
          { personId: 'a', itemId: 'x' },
          { personId: 'a', itemId: 'x' },
        ],
        { itemsPerPerson: 2 },
      ),
    ).toThrow(/person a is locked to item x twice/);
    // allowed when same item twice is on, and when quota is 'all'
    expect(() =>
      run(
        [
          { personId: 'a', itemId: 'x' },
          { personId: 'a', itemId: 'x' },
        ],
        { itemsPerPerson: 2, sameItemTwice: true },
      ),
    ).not.toThrow();
    expect(() =>
      run(
        [
          { personId: 'a', itemId: 'x' },
          { personId: 'a', itemId: 'y' },
        ],
        { itemsPerPerson: 'all' },
      ),
    ).not.toThrow();
  });

  it('locks that fill everything leave no rounds', () => {
    const res = allocate({
      people: [person('a', strict('x')), person('b', strict('y'))],
      items: [{ id: 'x' }, { id: 'y' }],
      settings: { seed: 's' },
      locks: [
        { personId: 'a', itemId: 'y' },
        { personId: 'b', itemId: 'x' },
      ],
    });
    expect(res.rounds).toEqual([]);
    expect(res.byPerson).toEqual({ a: ['y'], b: ['x'] });
  });
});

describe('locks: random instances', () => {
  interface Gen {
    input: AllocationInput;
  }
  function generate(rand: () => number, t: number): Gen {
    const ids = Array.from({ length: randInt(rand, 1, 4) }, (_, i) => `i${i}`);
    const people = Array.from({ length: randInt(rand, 1, 4) }, (_, k) => {
      const out = ids.filter(() => rand() < 0.25);
      const wanted = shuffled(
        rand,
        ids.filter((x) => !out.includes(x)),
      ).filter(() => rand() < 0.85);
      const tiers: string[][] = [];
      for (const w of wanted)
        if (tiers.length > 0 && rand() < 0.4) tiers[tiers.length - 1]!.push(w);
        else tiers.push([w]);
      return person(`p${k}`, tiers, out);
    });
    const items = ids.map((id) => ({ id, copies: randInt(rand, 1, 3) }));
    const quota = ([1, 2, 'all'] as const)[t % 3]!;
    const twice = t % 4 === 0;
    // random locks, kept valid by construction
    const left = new Map(items.map((i) => [i.id, i.copies]));
    const count = new Map(people.map((p) => [p.id, 0]));
    const has = new Map(people.map((p) => [p.id, new Set<string>()]));
    const locks: NonNullable<AllocationInput['locks']> = [];
    for (let n = randInt(rand, 0, 3); n > 0; n--) {
      const p = people[randInt(rand, 0, people.length - 1)]!;
      const id = ids[randInt(rand, 0, ids.length - 1)]!;
      if ((left.get(id) as number) < 1) continue;
      if (quota !== 'all' && (count.get(p.id) as number) >= quota) continue;
      if (!twice && has.get(p.id)!.has(id)) continue;
      left.set(id, (left.get(id) as number) - 1);
      count.set(p.id, (count.get(p.id) as number) + 1);
      has.get(p.id)!.add(id);
      locks.push({ personId: p.id, itemId: id });
    }
    return {
      input: {
        people,
        items,
        locks,
        settings: {
          itemsPerPerson: quota,
          sameItemTwice: twice,
          unwanted: t % 2 === 0 ? 'never' : 'lastResort',
          seed: `k${t}`,
        },
      },
    };
  }

  const tiersOf = (p: Person) => p.tiers.length;

  it('valid, every lock holds, and each round is rank-maximal over what remains', () => {
    const rand = prng(21);
    for (let t = 0; t < 1500; t++) {
      const { input } = generate(rand, t);
      const res: AllocationResult = allocate(input);
      const settings = input.settings!;
      const quota = settings.itemsPerPerson as number | 'all';
      const twice = settings.sameItemTwice as boolean;
      const never = settings.unwanted === 'never';
      const locks = input.locks!;
      const ctx = JSON.stringify(input);

      // every lock holds, listed first per person
      for (const l of locks)
        expect(res.byPerson[l.personId], ctx).toContain(l.itemId);
      expect(
        res.locked.map((a) => `${a.personId}:${a.itemId}`).sort(),
        ctx,
      ).toEqual(locks.map((l) => `${l.personId}:${l.itemId}`).sort());
      for (const p of input.people) {
        const mine = locks
          .filter((l) => l.personId === p.id)
          .map((l) => l.itemId);
        expect(res.byPerson[p.id]!.slice(0, mine.length).sort(), ctx).toEqual(
          [...mine].sort(),
        );
      }

      // replay: state before each round, check validity and rank-maximality
      const nTiers = input.people.reduce((m, p) => Math.max(m, tiersOf(p)), 0);
      const copies = new Map(
        input.items.map((i) => [i.id, i.copies as number]),
      );
      const received = new Map(input.people.map((p) => [p.id, 0]));
      const owned = new Map(
        input.people.map((p) => [p.id, new Map<string, number>()]),
      );
      const take = (pid: string, id: string) => {
        copies.set(id, copies.get(id)! - 1);
        received.set(pid, received.get(pid)! + 1);
        const m = owned.get(pid)!;
        m.set(id, (m.get(id) ?? 0) + 1);
        expect(copies.get(id)!, ctx).toBeGreaterThanOrEqual(0);
        if (!twice) expect(m.get(id), ctx).toBeLessThanOrEqual(1);
      };
      for (const l of locks) take(l.personId, l.itemId);
      for (const round of res.rounds) {
        const eligible = input.people.filter(
          (p) => quota === 'all' || received.get(p.id)! < quota,
        );
        const verts: string[] = [];
        for (const it of input.items)
          for (let c = 0; c < copies.get(it.id)!; c++) verts.push(it.id);
        const edges: Edge[] = [];
        eligible.forEach((p, left) =>
          verts.forEach((id, right) => {
            if (!twice && owned.get(p.id)!.has(id)) return;
            const ti = p.tiers.findIndex((tier) => tier.includes(id));
            const isUn = (p.unwanted ?? []).includes(id) || ti < 0;
            if (!isUn) edges.push({ left, right, rank: ti + 1 });
            else if (!never) edges.push({ left, right, rank: nTiers + 1 });
          }),
        );
        const want = bruteForceSignature({
          nLeft: eligible.length,
          nRight: verts.length,
          edges,
        });
        const padded = [
          ...round.signature,
          ...new Array<number>(want.length).fill(0),
        ].slice(0, want.length);
        expect(padded, ctx).toEqual(want);
        for (const a of round.assignments) {
          expect(
            eligible.some((p) => p.id === a.personId),
            ctx,
          ).toBe(true);
          take(a.personId, a.itemId);
        }
      }
      for (const [pid, n] of received) {
        if (quota !== 'all') expect(n, ctx).toBeLessThanOrEqual(quota);
        expect(res.byPerson[pid]!.length, ctx).toBe(n);
      }
      for (const l of res.leftover)
        expect(copies.get(l.itemId), ctx).toBe(l.copies);
      if (never)
        for (const a of res.rounds.flatMap((r) => r.assignments))
          expect(a.unwanted, ctx).toBe(false);
    }
  });

  it('same seed and same locks give the same result; input order does not matter', () => {
    const rand = prng(22);
    for (let t = 0; t < 400; t++) {
      const { input } = generate(rand, t);
      const a = allocate(input);
      expect(allocate(input)).toEqual(a);
      const b = allocate({
        ...input,
        people: shuffled(rand, input.people),
        items: shuffled(rand, input.items),
        locks: shuffled(rand, input.locks!),
      });
      expect(b.byPerson).toEqual(a.byPerson);
      expect(b.rounds.map((r) => r.signature)).toEqual(
        a.rounds.map((r) => r.signature),
      );
      expect(b.locked.map((x) => `${x.personId}:${x.itemId}`).sort()).toEqual(
        a.locked.map((x) => `${x.personId}:${x.itemId}`).sort(),
      );
    }
  });

  it('unlocking: the same input without locks equals the original result', () => {
    const rand = prng(23);
    for (let t = 0; t < 300; t++) {
      const { input } = generate(rand, t);
      const { locks: _locks, ...plain } = input;
      const orig = allocate(plain);
      expect(allocate({ ...plain, locks: [] })).toEqual(orig);
    }
  });
});
