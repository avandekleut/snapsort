import { describe, expect, it } from 'vitest';
import {
  allocate,
  type AllocationInput,
  type AllocationResult,
  type Person,
} from '../src/index.js';
import {
  type Edge,
  bruteForceSignature,
  prng,
  randInt,
  shuffled,
} from './helpers/oracles.js';

const strict = (...ids: string[]): string[][] => ids.map((id) => [id]);
const person = (
  id: string,
  tiers: string[][],
  unwanted: string[] = [],
): Person => ({ id, tiers, unwanted });
const items = (spec: Record<string, number> | string[]) =>
  Array.isArray(spec)
    ? spec.map((id) => ({ id }))
    : Object.entries(spec).map(([id, copies]) => ({ id, copies }));

function got(res: AllocationResult, id: string): string[] {
  return res.byPerson[id] ?? [];
}

describe('copies', () => {
  it('three copies of one item, five people who all want it first', () => {
    const tiers = strict('x', 'y', 'z');
    const res = allocate({
      people: ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => person(id, tiers)),
      items: items({ x: 3, y: 1, z: 1 }),
      settings: { seed: 'a' },
    });
    expect(res.rounds).toHaveLength(1);
    expect(res.rounds[0]?.signature).toEqual([3, 1, 1]);
    const all = res.rounds[0]!.assignments.map((a) => a.itemId).sort();
    expect(all).toEqual(['x', 'x', 'x', 'y', 'z']);
    expect(res.leftover).toEqual([]);
  });
});

describe('same item twice', () => {
  const base = (sameItemTwice: boolean): AllocationInput => ({
    people: [
      person('a', strict('F', 'g', 'h')),
      person('b', strict('F', 'h', 'g')),
    ],
    items: items({ F: 3, g: 1, h: 1 }),
    settings: { itemsPerPerson: 'all', sameItemTwice, seed: 's' },
  });

  it('off (default): each person gets at most one copy across rounds', () => {
    const res = allocate(base(false));
    for (const id of ['a', 'b'])
      expect(got(res, id).filter((x) => x === 'F')).toHaveLength(1);
    expect(res.leftover).toEqual([{ itemId: 'F', copies: 1 }]);
  });

  it('is off when the setting is omitted', () => {
    const input = base(false);
    delete input.settings!.sameItemTwice;
    expect(allocate(input).leftover).toEqual([{ itemId: 'F', copies: 1 }]);
  });

  it('on: several copies can go to one person and every item goes out', () => {
    const res = allocate(base(true));
    expect(res.leftover).toEqual([]);
    const counts = ['a', 'b'].map(
      (id) => got(res, id).filter((x) => x === 'F').length,
    );
    expect(counts.reduce((s, c) => s + c, 0)).toBe(3);
    expect(Math.max(...counts)).toBe(2);
  });
});

describe('unwanted items', () => {
  it('"never given" (default): unwanted items are never handed out, even when left over', () => {
    const res = allocate({
      people: [
        person('a', strict('x'), ['y', 'z']),
        person('b', strict('x', 'w'), ['y', 'z']),
      ],
      items: items(['x', 'y', 'z', 'w']),
      settings: { itemsPerPerson: 'all', seed: 's' },
    });
    expect(
      res.rounds.flatMap((r) => r.assignments).every((a) => !a.unwanted),
    ).toBe(true);
    expect(res.leftover.map((l) => l.itemId).sort()).toEqual(['y', 'z']);
  });

  it('"last resort": every item goes out when items run out', () => {
    const res = allocate({
      people: [
        person('a', strict('x'), ['y', 'z']),
        person('b', strict('w'), ['x', 'y', 'z']),
      ],
      items: items(['x', 'y', 'z', 'w']),
      settings: { itemsPerPerson: 'all', unwanted: 'lastResort', seed: 's' },
    });
    expect(res.leftover).toEqual([]);
    expect(got(res, 'a').concat(got(res, 'b')).sort()).toEqual([
      'w',
      'x',
      'y',
      'z',
    ]);
    expect(got(res, 'a')).toContain('x');
    expect(got(res, 'b')).toContain('w');
  });

  it('last resort: nobody gets an unwanted item while a wanted option exists for them', () => {
    // one item p: a wants it, b threw it out. a must get it.
    for (let s = 0; s < 20; s++) {
      const res = allocate({
        people: [person('a', strict('p')), person('b', [], ['p'])],
        items: items(['p']),
        settings: { unwanted: 'lastResort', seed: `s${s}` },
      });
      expect(got(res, 'a')).toEqual(['p']);
      expect(got(res, 'b')).toEqual([]);
    }
  });

  it('the shared bottom tier is below every wanted item of every person', () => {
    // a wants only p; b wants q then r; item s is unwanted by both.
    // 3 items for 2 people... all of the wanted items go out before s does.
    const res = allocate({
      people: [
        person('a', strict('p'), ['q', 'r', 's']),
        person('b', strict('q', 'r'), ['p', 's']),
      ],
      items: items(['p', 'q', 'r', 's']),
      settings: { itemsPerPerson: 'all', unwanted: 'lastResort', seed: 'x' },
    });
    const r = res.rounds;
    expect(r[0]!.assignments.every((a) => !a.unwanted)).toBe(true);
    expect(r[0]!.signature).toEqual([2, 0, 0]);
    expect(r[0]!.assignments.map((x) => x.itemId).sort()).toEqual(['p', 'q']);
  });

  it('throwing out 3 items or 60 is treated the same: both lose the shared item equally often', () => {
    const ids = Array.from({ length: 63 }, (_, i) => `i${i}`);
    const a = person('a', [], ids.slice(0, 3).concat(['u']));
    const b = person('b', [], ids.slice(3, 63).concat(['u']));
    const winners = new Set<string>();
    for (let s = 0; s < 40; s++) {
      const res = allocate({
        people: [a, b],
        items: items(['u']),
        settings: { unwanted: 'lastResort', seed: `t${s}` },
      });
      expect(res.rounds[0]!.signature).toEqual([1]);
      winners.add(res.rounds[0]!.assignments[0]!.personId);
    }
    expect([...winners].sort()).toEqual(['a', 'b']);
  });

  it('person A throws out 3 items and B 60: neither is given an unwanted item while wanted ones remain', () => {
    const ids = Array.from({ length: 70 }, (_, i) => `i${i}`);
    const aOut = ids.slice(0, 3);
    const bOut = ids.slice(10, 70); // B keeps i0..i9
    const aTiers = ids.filter((x) => !aOut.includes(x)).map((x) => [x]);
    const bTiers = ids.filter((x) => !bOut.includes(x)).map((x) => [x]);
    const res = allocate({
      people: [person('a', aTiers, aOut), person('b', bTiers, bOut)],
      items: items(ids),
      settings: { itemsPerPerson: 2, unwanted: 'never', seed: 'z' },
    });
    for (const round of res.rounds)
      for (const asg of round.assignments) expect(asg.unwanted).toBe(false);
    expect(got(res, 'b').every((x) => !bOut.includes(x))).toBe(true);
    expect(got(res, 'a').every((x) => !aOut.includes(x))).toBe(true);
    expect(got(res, 'a')).toHaveLength(2);
    expect(got(res, 'b')).toHaveLength(2);
  });
});

describe('unlisted items count as unwanted', () => {
  it('"never given": an unlisted item is not handed out', () => {
    const res = allocate({
      people: [person('a', strict('x'))],
      items: items(['x', 'y']),
      settings: { itemsPerPerson: 'all', seed: 's' },
    });
    expect(got(res, 'a')).toEqual(['x']);
    expect(res.leftover).toEqual([{ itemId: 'y', copies: 1 }]);
  });

  it('"last resort": an unlisted item is a bottom-tier edge, flagged unwanted', () => {
    const res = allocate({
      people: [person('a', strict('x'))],
      items: items(['x', 'y']),
      settings: { itemsPerPerson: 'all', unwanted: 'lastResort', seed: 's' },
    });
    expect(got(res, 'a')).toEqual(['x', 'y']);
    expect(res.rounds[1]!.assignments).toEqual([
      expect.objectContaining({ itemId: 'y', unwanted: true, rank: 2 }),
    ]);
    expect(res.leftover).toEqual([]);
  });

  it('shares the bottom tier with explicitly unwanted items, wanted still first', () => {
    // p is unlisted for a (bottom tier) and wanted by b: b must get it.
    const res = allocate({
      people: [person('a', []), person('b', strict('p'))],
      items: items(['p']),
      settings: { unwanted: 'lastResort', seed: 's' },
    });
    expect(got(res, 'b')).toEqual(['p']);
    expect(got(res, 'a')).toEqual([]);
  });
});

describe('"never given" and neutral rounds', () => {
  const input = (): AllocationInput => ({
    // a only wants x. After x is gone, a has nothing left they could be given.
    people: [
      person('a', strict('x'), ['y', 'z']),
      person('b', strict('x', 'y', 'z')),
    ],
    items: items(['x', 'y', 'z']),
    settings: { itemsPerPerson: 'all', seed: 'k' },
  });

  it('gets nothing that round, flagged as nothing available, not as missing out', () => {
    const res = allocate(input());
    expect(res.rounds[0]!.assignments.map((x) => x.itemId).sort()).toEqual([
      'x',
      'y',
    ]);
    const r2 = res.rounds[1]!;
    expect(r2.assignments).toEqual([
      expect.objectContaining({ personId: 'b', itemId: 'z' }),
    ]);
    expect(r2.unmatched).toEqual([
      { personId: 'a', reason: 'nothingAvailable' },
    ]);
  });

  it("doesn't count against them: standing is unchanged by a neutral round", () => {
    const res = allocate(input());
    // a got x (their rank 1) in round 1. Round 2 and any later standing is unchanged.
    expect(res.rounds[1]!.standing['a']).toBe(1);
    expect(res.finalStanding['a']).toBe(1);
  });

  it('missing out while a wanted item existed does count against them', () => {
    // 3 people, 1 item x then 3 rounds of 1 item... 3 people want x; two miss out
    const res = allocate({
      people: ['a', 'b', 'c'].map((id) =>
        person(id, strict('x', 'y', 'z', 'w')),
      ),
      items: items(['x', 'y', 'z', 'w']),
      settings: { itemsPerPerson: 'all', seed: 'm' },
    });
    // round 1 gives x,y,z; w is left for round 2 which two people miss
    const r2 = res.rounds[1]!;
    expect(r2.unmatched.map((u) => u.reason)).toEqual([
      'missedOut',
      'missedOut',
    ]);
    for (const u of r2.unmatched) {
      expect(res.finalStanding[u.personId]!).toBeGreaterThan(
        res.rounds[0]!.standing[u.personId] ?? 0,
      );
    }
  });
});

describe('tie-break among equally good results', () => {
  it('whoever did worst so far wins the last item', () => {
    // x is first choice of both, y second, z third. Round 1: one gets x, the
    // other y. Round 2: only z left, so the one who got y must get it.
    for (let s = 0; s < 40; s++) {
      const res = allocate({
        people: [
          person('a', strict('x', 'y', 'z')),
          person('b', strict('x', 'y', 'z')),
        ],
        items: items(['x', 'y', 'z']),
        settings: { itemsPerPerson: 'all', seed: `seed${s}` },
      });
      const loser = res.rounds[0]!.assignments.find(
        (a) => a.itemId === 'y',
      )!.personId;
      expect(res.rounds[1]!.assignments).toEqual([
        expect.objectContaining({ personId: loser, itemId: 'z' }),
      ]);
    }
  });

  it('the worst-off person also gets the better item when ranks are equal (more rounds)', () => {
    // 4 people with the same list over 8 items, 'all': each round hands out the
    // same ranks; over rounds the worse-off person gets the better item.
    const tiers = strict('1', '2', '3', '4', '5', '6', '7', '8');
    const res = allocate({
      people: ['a', 'b', 'c', 'd'].map((id) => person(id, tiers)),
      items: items(['1', '2', '3', '4', '5', '6', '7', '8']),
      settings: { itemsPerPerson: 'all', seed: 'q' },
    });
    const first = res.rounds[0]!.assignments.map((a) => a.personId);
    const second = res.rounds[1]!.assignments;
    // round 1 gave items 1-4 and round 2 gives 5-8. The person who got item 4 (worst) gets item 5 (best of round 2)
    const worst = res.rounds[0]!.assignments.find(
      (a) => a.itemId === '4',
    )!.personId;
    expect(second.find((a) => a.itemId === '5')!.personId).toBe(worst);
    expect(first).toHaveLength(4);
  });

  it('same seed, same result; the seed is stored; different seeds can differ', () => {
    const mk = (seed?: string): AllocationInput => ({
      people: ['a', 'b', 'c'].map((id) => person(id, [['x', 'y', 'z']])),
      items: items(['x', 'y', 'z']),
      settings: seed === undefined ? {} : { seed },
    });
    const r1 = allocate(mk('abc'));
    const r2 = allocate(mk('abc'));
    expect(r1).toEqual(r2);
    expect(r1.seed).toBe('abc');
    const outcomes = new Set<string>();
    for (let s = 0; s < 30; s++)
      outcomes.add(JSON.stringify(allocate(mk(`s${s}`)).byPerson));
    expect(outcomes.size).toBeGreaterThan(1);
    // no seed: one is drawn, stored, and reproduces the result
    const auto = allocate(mk());
    expect(auto.seed).toBeTruthy();
    expect(allocate(mk(auto.seed))).toEqual(auto);
  });

  it('the full result does not depend on the order of people or items in the input', () => {
    const rand = prng(99);
    for (let t = 0; t < 200; t++) {
      const ids = ['a', 'b', 'c', 'd', 'e'];
      const people = ids.map((id) =>
        person(
          id,
          shuffled(rand, ['w', 'x', 'y', 'z', 'v', 'u']).map((i) => [i]),
        ),
      );
      const its = items({ w: 1, x: 2, y: 1, z: 1, v: 1, u: 1 });
      const settings = { itemsPerPerson: 'all' as const, seed: `o${t}` };
      const a = allocate({ people, items: its, settings });
      const b = allocate({
        people: shuffled(rand, people),
        items: shuffled(rand, its),
        settings,
      });
      expect(b.byPerson).toEqual(a.byPerson);
      expect(b.rounds.map((r) => r.signature)).toEqual(
        a.rounds.map((r) => r.signature),
      );
    }
  });

  it('a numeric seed works and is stored as given', () => {
    const res = allocate({
      people: [person('a', strict('x'))],
      items: items(['x']),
      settings: { seed: 42 },
    });
    expect(res.seed).toBe('42');
  });
});

describe('shapes: more people than items, fewer, uneven', () => {
  const same = (n: number, ids: string[]) =>
    Array.from({ length: n }, (_, i) => person(`p${i}`, strict(...ids)));

  it('more people than items: the matching misses some people out', () => {
    const ids = ['x', 'y', 'z'];
    const res = allocate({
      people: same(5, ids),
      items: items(ids),
      settings: { itemsPerPerson: 'all', seed: 'a' },
    });
    expect(res.rounds).toHaveLength(1);
    expect(res.rounds[0]!.assignments).toHaveLength(3);
    expect(res.rounds[0]!.unmatched).toHaveLength(2);
    expect(
      res.rounds[0]!.unmatched.every((u) => u.reason === 'missedOut'),
    ).toBe(true);
  });

  it('fewer people than items: several rounds, everyone within one item of each other', () => {
    const ids = Array.from({ length: 7 }, (_, i) => `i${i}`);
    const res = allocate({
      people: same(2, ids),
      items: items(ids),
      settings: { itemsPerPerson: 'all', seed: 'a' },
    });
    expect(res.rounds.map((r) => r.assignments.length)).toEqual([2, 2, 2, 1]);
    const counts = Object.values(res.byPerson).map((l) => l.length);
    expect(counts.sort()).toEqual([3, 4]);
    expect(res.leftover).toEqual([]);
  });

  it('items not dividing evenly: the short last round goes to those who did worst', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `i${i}`);
    const res = allocate({
      people: same(4, ids),
      items: items(ids),
      settings: { itemsPerPerson: 'all', seed: 'a' },
    });
    expect(res.rounds.map((r) => r.assignments.length)).toEqual([4, 4, 2]);
    // identical lists: the two people missing from round 3 got better items
    const sumRank = (id: string) =>
      res.rounds
        .flatMap((r) => r.assignments)
        .filter((a) => a.personId === id)
        .reduce((s, a) => s + a.rank, 0);
    const inLast = new Set(res.rounds[2]!.assignments.map((a) => a.personId));
    const outLast = ['p0', 'p1', 'p2', 'p3'].filter((p) => !inLast.has(p));
    const maxOut = Math.max(...outLast.map((p) => sumRank(p) - 0));
    const minIn = Math.min(
      ...[...inLast].map(
        (p) =>
          sumRank(p) -
          res.rounds[2]!.assignments.find((a) => a.personId === p)!.rank,
      ),
    );
    // those who sit out the last round had no worse a time before it
    expect(maxOut).toBeLessThanOrEqual(minIn);
  });

  it('items per person: one (default) stops after one round', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const res = allocate({
      people: same(2, ids),
      items: items(ids),
      settings: { seed: 's' },
    });
    expect(res.rounds).toHaveLength(1);
    expect(res.leftover).toHaveLength(4);
  });

  it('items per person: up to N gives each person N', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `i${i}`);
    const res = allocate({
      people: same(5, ids),
      items: items(ids),
      settings: { itemsPerPerson: 2, seed: 's' },
    });
    expect(res.rounds).toHaveLength(2);
    for (const l of Object.values(res.byPerson)) expect(l).toHaveLength(2);
  });

  it('up to N with too few items: stops when the items run out', () => {
    const res = allocate({
      people: same(3, ['a', 'b', 'c', 'd']),
      items: items(['a', 'b', 'c', 'd']),
      settings: { itemsPerPerson: 5, seed: 's' },
    });
    expect(res.rounds.map((r) => r.assignments.length)).toEqual([3, 1]);
  });

  it('no people, no items, unknown item ids in lists: no crash', () => {
    expect(
      allocate({ people: [], items: [], settings: { seed: 's' } }).rounds,
    ).toEqual([]);
    const res = allocate({
      people: [person('a', strict('ghost', 'x'))],
      items: items(['x']),
      settings: { seed: 's' },
    });
    expect(got(res, 'a')).toEqual(['x']);
    expect(res.rounds[0]!.assignments[0]!.rank).toBe(2); // rank still counts the ignored tier
  });

  it('rejects duplicate person or item ids', () => {
    expect(() =>
      allocate({ people: [person('a', []), person('a', [])], items: [] }),
    ).toThrow();
    expect(() => allocate({ people: [], items: items(['x', 'x']) })).toThrow();
  });
});

describe('allocation layer against brute force and validity (random instances)', () => {
  interface Gen {
    input: AllocationInput;
    nTiers: number;
  }
  function generate(rand: () => number, opts: { copies: boolean }): Gen {
    const nItems = randInt(rand, 1, 4);
    const itemIds = Array.from({ length: nItems }, (_, i) => `i${i}`);
    const nPeople = randInt(rand, 1, 4);
    const people: Person[] = [];
    let nTiers = 0;
    for (let p = 0; p < nPeople; p++) {
      const unwanted = itemIds.filter(() => rand() < 0.25);
      const wanted = shuffled(
        rand,
        itemIds.filter((x) => !unwanted.includes(x)),
      ).filter(() => rand() < 0.85);
      const tiers: string[][] = [];
      for (const w of wanted) {
        if (tiers.length > 0 && rand() < 0.4) tiers[tiers.length - 1]!.push(w);
        else tiers.push([w]);
      }
      nTiers = Math.max(nTiers, tiers.length);
      people.push(person(`p${p}`, tiers, unwanted));
    }
    return {
      nTiers,
      input: {
        people,
        items: itemIds.map((id) => ({
          id,
          copies: opts.copies ? randInt(rand, 1, 3) : 1,
        })),
        settings: {},
      },
    };
  }

  it('one round, last resort: the round signature equals the brute-force optimum', () => {
    const rand = prng(11);
    for (let t = 0; t < 1500; t++) {
      const { input, nTiers } = generate(rand, { copies: true });
      input.settings = { unwanted: 'lastResort', seed: `s${t}` };
      const res = allocate(input);
      // build the same instance by hand
      const verts: string[] = [];
      for (const it of input.items)
        for (let c = 0; c < (it.copies ?? 1); c++) verts.push(it.id);
      const edges: Edge[] = [];
      input.people.forEach((p, left) => {
        verts.forEach((id, right) => {
          const ti = p.tiers.findIndex((tier) => tier.includes(id));
          if ((p.unwanted ?? []).includes(id) || ti < 0)
            edges.push({ left, right, rank: nTiers + 1 });
          else edges.push({ left, right, rank: ti + 1 });
        });
      });
      const sig = res.rounds[0]?.signature ?? [];
      if (edges.length === 0) {
        expect(res.rounds).toEqual([]);
        continue;
      }
      const want = bruteForceSignature({
        nLeft: input.people.length,
        nRight: verts.length,
        edges,
      });
      const padded = [...sig, ...new Array<number>(want.length).fill(0)].slice(
        0,
        want.length,
      );
      expect(padded, JSON.stringify(input)).toEqual(want);
    }
  });

  it('every result respects quotas, copies, unwanted and same-item rules', () => {
    const rand = prng(12);
    for (let t = 0; t < 3000; t++) {
      const { input } = generate(rand, { copies: true });
      const quota = ([1, 2, 'all'] as const)[t % 3]!;
      const never = t % 2 === 0;
      const twice = t % 5 === 0;
      input.settings = {
        itemsPerPerson: quota,
        unwanted: never ? 'never' : 'lastResort',
        sameItemTwice: twice,
        seed: `v${t}`,
      };
      const res = allocate(input);
      const copies = new Map(input.items.map((i) => [i.id, i.copies ?? 1]));
      const used = new Map<string, number>();
      const perPerson = new Map<string, string[]>();
      for (const round of res.rounds) {
        const seen = new Set<string>();
        for (const a of round.assignments) {
          expect(seen.has(a.personId), 'one item per person per round').toBe(
            false,
          );
          seen.add(a.personId);
          used.set(a.itemId, (used.get(a.itemId) ?? 0) + 1);
          perPerson.set(a.personId, [
            ...(perPerson.get(a.personId) ?? []),
            a.itemId,
          ]);
          const p = input.people.find((x) => x.id === a.personId)!;
          // unlisted items count as unwanted
          const isUnwanted =
            (p.unwanted ?? []).includes(a.itemId) ||
            !p.tiers.some((tier) => tier.includes(a.itemId));
          expect(a.unwanted).toBe(isUnwanted);
          if (never) expect(isUnwanted).toBe(false);
        }
      }
      for (const [id, n] of used)
        expect(n).toBeLessThanOrEqual(copies.get(id)!);
      for (const [pid, list] of perPerson) {
        if (quota !== 'all') expect(list.length).toBeLessThanOrEqual(quota);
        if (!twice) expect(new Set(list).size).toBe(list.length);
        expect(res.byPerson[pid]).toEqual(list);
      }
      const left = res.leftover.reduce((s, l) => s + l.copies, 0);
      const total = [...copies.values()].reduce((s, c) => s + c, 0);
      expect(left + [...used.values()].reduce((s, c) => s + c, 0)).toBe(total);
    }
  });

  it('reordering people and items does not change round-1 signatures', () => {
    const rand = prng(13);
    for (let t = 0; t < 800; t++) {
      const { input } = generate(rand, { copies: true });
      input.settings = { unwanted: t % 2 ? 'never' : 'lastResort', seed: 'r' };
      const a = allocate(input);
      const b = allocate({
        ...input,
        people: shuffled(rand, input.people),
        items: shuffled(rand, input.items),
      });
      expect(b.rounds[0]?.signature).toEqual(a.rounds[0]?.signature);
    }
  });
});
