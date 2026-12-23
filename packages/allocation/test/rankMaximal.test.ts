import { describe, expect, it } from 'vitest';
import { rankMaximalMatching } from '../src/index.js';
import {
  type Edge,
  type Instance,
  bruteForceSignature,
  hungarianSignature,
  lexCompare,
  maxRank,
  permuteInstance,
  prng,
  randomInstance,
  roundRobinSignature,
  shuffled,
  signatureOf,
  type Shape,
} from './helpers/oracles.js';

/** Builds an instance from per-person lists of [item, rank] pairs. */
function inst(nRight: number, lists: Array<Array<[number, number]>>): Instance {
  const edges: Edge[] = [];
  lists.forEach((list, left) =>
    list.forEach(([right, rank]) => edges.push({ left, right, rank })),
  );
  return { nLeft: lists.length, nRight, edges };
}

function pairs(i: Instance, order?: Parameters<typeof rankMaximalMatching>[1]) {
  const res = rankMaximalMatching(i, order);
  return { ...res, sorted: [...res.matching].sort((a, b) => a[0] - b[0]) };
}

/** Throws unless matching is valid: real edges, nobody twice. */
function assertValid(
  i: Instance,
  matching: ReadonlyArray<readonly [number, number]>,
) {
  const ranks = new Set(i.edges.map((e) => `${e.left},${e.right}`));
  const ls = new Set<number>();
  const rs = new Set<number>();
  for (const [l, r] of matching) {
    expect(ranks.has(`${l},${r}`)).toBe(true);
    expect(ls.has(l)).toBe(false);
    expect(rs.has(r)).toBe(false);
    ls.add(l);
    rs.add(r);
  }
}

describe('worked examples (docs/rank-maximal-allocation.md section 8)', () => {
  it('1. Wikipedia example: signature (2,0,1), one of two matchings', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 2],
        [2, 3],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
      ],
      [
        [1, 1],
        [0, 2],
        [2, 3],
      ],
    ]);
    const { signature, sorted } = pairs(i);
    expect(signature).toEqual([2, 0, 1]);
    expect([
      JSON.stringify([
        [0, 0],
        [1, 2],
        [2, 1],
      ]),
      JSON.stringify([
        [0, 2],
        [1, 0],
        [2, 1],
      ]),
    ]).toContain(JSON.stringify(sorted));
  });

  it('2. ties: signature (2,0), never three matched', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 1],
        [2, 2],
      ],
      [[0, 1]],
      [[0, 1]],
    ]);
    const { signature, matching } = pairs(i);
    expect(signature).toEqual([2, 0]);
    expect(matching).toHaveLength(2);
    expect(matching).toContainEqual([0, 1]);
  });

  it('3. the greedy trap: unique matching a1-p1, a2-p2, a3-p3', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 2],
      ],
      [
        [1, 1],
        [2, 2],
      ],
      [
        [1, 2],
        [2, 2],
      ],
    ]);
    const { signature, sorted } = pairs(i);
    expect(signature).toEqual([2, 1]);
    expect(sorted).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
  });

  it('4. an O vertex and a U vertex: signature (2,0), p3 unmatched', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 1],
        [2, 2],
      ],
      [[0, 1]],
      [[0, 1]],
    ]);
    const { signature, matching } = pairs(i);
    expect(signature).toEqual([2, 0]);
    expect(matching).toContainEqual([0, 1]);
    expect(matching.some(([, r]) => r === 2)).toBe(false);
  });

  it('5. rank-maximal is not maximum cardinality: only a1-p1', () => {
    const i = inst(2, [
      [
        [0, 1],
        [1, 2],
      ],
      [[0, 2]],
    ]);
    const { signature, sorted } = pairs(i);
    expect(signature).toEqual([1, 0]);
    expect(sorted).toEqual([[0, 0]]);
  });

  it('6. copies as separate vertices: signature (2,1)', () => {
    // x#1 = 0, x#2 = 1, y = 2; everyone ranks x copies first, y second
    const list: Array<[number, number]> = [
      [0, 1],
      [1, 1],
      [2, 2],
    ];
    const { signature, matching } = pairs(inst(3, [list, list, list]));
    expect(signature).toEqual([2, 1]);
    expect(matching).toHaveLength(3);
  });

  it('7. person copies with identical lists: any perfect matching, (1,1,1,1)', () => {
    const list: Array<[number, number]> = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ];
    // A1, A2, B1, B2 all rank w>x>y>z
    const { signature, matching } = pairs(inst(4, [list, list, list, list]));
    expect(signature).toEqual([1, 1, 1, 1]);
    expect(matching).toHaveLength(4);
  });
});

describe('edge cases', () => {
  it('no edges: empty matching, empty signature', () => {
    const res = rankMaximalMatching({ nLeft: 3, nRight: 2, edges: [] });
    expect(res.matching).toEqual([]);
    expect(res.signature).toEqual([]);
  });
  it('a person with an empty list stays unmatched', () => {
    const { matching } = pairs(inst(1, [[], [[0, 1]]]));
    expect(matching).toEqual([[1, 0]]);
  });
  it('an item nobody ranked stays unmatched', () => {
    const { matching } = pairs(inst(3, [[[0, 1]]]));
    expect(matching).toEqual([[0, 0]]);
  });
  it('all ties at rank 1 reduces to maximum matching', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 1],
      ],
      [[0, 1]],
      [
        [1, 1],
        [2, 1],
      ],
    ]);
    expect(pairs(i).matching).toHaveLength(3);
  });
  it('gaps in rank numbers change nothing', () => {
    const a = inst(3, [
      [
        [0, 1],
        [1, 2],
      ],
      [
        [1, 1],
        [2, 2],
      ],
      [
        [1, 2],
        [2, 2],
      ],
    ]);
    const b = inst(3, [
      [
        [0, 1],
        [1, 5],
      ],
      [
        [1, 1],
        [2, 5],
      ],
      [
        [1, 5],
        [2, 5],
      ],
    ]);
    expect(pairs(b).signature).toEqual([2, 0, 0, 0, 1]);
    expect(pairs(a).matching.length).toBe(pairs(b).matching.length);
  });
  it('duplicate edges keep the better rank', () => {
    const i: Instance = {
      nLeft: 1,
      nRight: 1,
      edges: [
        { left: 0, right: 0, rank: 3 },
        { left: 0, right: 0, rank: 1 },
      ],
    };
    expect(rankMaximalMatching(i).signature).toEqual([1, 0, 0]);
  });
  it('rejects edges outside the vertex ranges and ranks below 1', () => {
    expect(() =>
      rankMaximalMatching({
        nLeft: 1,
        nRight: 1,
        edges: [{ left: 1, right: 0, rank: 1 }],
      }),
    ).toThrow();
    expect(() =>
      rankMaximalMatching({
        nLeft: 1,
        nRight: 1,
        edges: [{ left: 0, right: 0, rank: 0 }],
      }),
    ).toThrow();
  });
  it('same E/O/U outcome whichever vertex order is searched (example 4, both matchings reachable)', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 1],
        [2, 2],
      ],
      [[0, 1]],
      [[0, 1]],
    ]);
    const outcomes = new Set<string>();
    for (const priority of [
      [0, 1, 2],
      [0, 2, 1],
      [1, 2, 0],
      [2, 1, 0],
    ]) {
      const { matching, signature } = pairs(i, { priority });
      expect(signature).toEqual([2, 0]);
      outcomes.add(JSON.stringify([...matching].sort()));
    }
    expect(outcomes.size).toBe(2); // a2 or a3 gets p1 depending on priority
  });
});

describe('properties over seeded random small instances', () => {
  const shapes: Shape[] = ['strict', 'ties', 'partial'];
  const N = 1500; // per shape

  it.each(shapes)('1. signature equals the brute-force best (%s)', (shape) => {
    const rand = prng(1000 + shapes.indexOf(shape));
    for (let t = 0; t < N; t++) {
      const i = randomInstance(rand, shape);
      if (i.edges.length === 0) continue;
      const res = rankMaximalMatching(i);
      assertValid(i, res.matching);
      const best = bruteForceSignature(i);
      expect(res.signature, JSON.stringify(i)).toEqual(best);
      expect(signatureOf(res.matching, i.edges, maxRank(i.edges))).toEqual(
        best,
      );
    }
  });

  it.each(shapes)(
    '2. signature equals the BigInt Hungarian result, larger instances (%s)',
    (shape) => {
      const rand = prng(2000 + shapes.indexOf(shape));
      for (let t = 0; t < 600; t++) {
        // bigger than the brute-force ones: up to 12 people and 15 items
        const nLeft = 1 + Math.floor(rand() * 12);
        const nRight = 1 + Math.floor(rand() * 15);
        const edges: Edge[] = [];
        for (let a = 0; a < nLeft; a++) {
          const items = shuffled(
            rand,
            Array.from({ length: nRight }, (_, k) => k),
          ).filter(() => shape !== 'partial' || rand() < 0.5);
          let rank = 1;
          for (const p of items) {
            edges.push({ left: a, right: p, rank });
            if (shape === 'strict' || rand() < 0.6) rank++;
          }
        }
        if (edges.length === 0) continue;
        const i = { nLeft, nRight, edges };
        const res = rankMaximalMatching(i);
        assertValid(i, res.matching);
        expect(res.signature, JSON.stringify(i)).toEqual(
          hungarianSignature(i).signature,
        );
      }
    },
  );

  it.each(shapes)('3. never worse than a round-robin draft (%s)', (shape) => {
    const rand = prng(3000 + shapes.indexOf(shape));
    for (let t = 0; t < N; t++) {
      const i = randomInstance(rand, shape);
      if (i.edges.length === 0) continue;
      const rm = rankMaximalMatching(i).signature;
      for (let k = 0; k < 3; k++) {
        expect(
          lexCompare(rm, roundRobinSignature(i, rand)),
          JSON.stringify(i),
        ).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('complete strict lists match min(people, items)', () => {
    const rand = prng(3500);
    for (let t = 0; t < N; t++) {
      const i = randomInstance(rand, 'strict');
      expect(rankMaximalMatching(i).matching).toHaveLength(
        Math.min(i.nLeft, i.nRight),
      );
    }
  });

  it.each(shapes)(
    '5. relabelling people and items keeps the signature (%s)',
    (shape) => {
      const rand = prng(5000 + shapes.indexOf(shape));
      for (let t = 0; t < N; t++) {
        const i = randomInstance(rand, shape);
        if (i.edges.length === 0) continue;
        const a = rankMaximalMatching(i).signature;
        const b = rankMaximalMatching(permuteInstance(i, rand)).signature;
        expect(b).toEqual(a);
      }
    },
  );

  it('the signature does not depend on priority or item order, and the matching stays valid', () => {
    const rand = prng(5500);
    for (let t = 0; t < N; t++) {
      const i = randomInstance(rand, t % 2 ? 'ties' : 'partial');
      if (i.edges.length === 0) continue;
      const base = rankMaximalMatching(i).signature;
      const res = rankMaximalMatching(i, {
        priority: shuffled(
          rand,
          Array.from({ length: i.nLeft }, (_, k) => k),
        ),
        rightOrder: shuffled(
          rand,
          Array.from({ length: i.nRight }, (_, k) => k),
        ),
      });
      assertValid(i, res.matching);
      expect(res.signature).toEqual(base);
    }
  });
});

describe('tie-break among rank-maximal matchings', () => {
  /** All matchings whose signature is the best one. */
  function allRankMaximal(i: Instance): Array<Array<[number, number]>> {
    const best = bruteForceSignature(i);
    const r = best.length;
    const byLeft: Edge[][] = Array.from({ length: i.nLeft }, () => []);
    for (const e of i.edges) byLeft[e.left]?.push(e);
    const out: Array<Array<[number, number]>> = [];
    const used = new Set<number>();
    const cur: Array<[number, number]> = [];
    const rec = (a: number) => {
      if (a === i.nLeft) {
        if (lexCompare(signatureOf(cur, i.edges, r), best) === 0)
          out.push([...cur]);
        return;
      }
      rec(a + 1);
      for (const e of byLeft[a] ?? []) {
        if (used.has(e.right)) continue;
        used.add(e.right);
        cur.push([a, e.right]);
        rec(a + 1);
        cur.pop();
        used.delete(e.right);
      }
    };
    rec(0);
    return out;
  }

  /**
   * The specification: among rank-maximal matchings, first prefer the one that
   * matches people earliest in priority order (compared as 1/0 flags), then,
   * with the matched set fixed, the one giving people earliest in priority
   * order the best (lowest) ranks.
   */
  function expectedBest(
    i: Instance,
    priority: number[],
  ): Array<[number, number]> {
    const rank = new Map(i.edges.map((e) => [`${e.left},${e.right}`, e.rank]));
    const key = (m: Array<[number, number]>) => {
      const mate = new Map(m);
      const flags = priority.map((p) => (mate.has(p) ? 1 : 0));
      const ranks = priority
        .filter((p) => mate.has(p))
        .map((p) => rank.get(`${p},${mate.get(p)}`) as number);
      return { flags, ranks };
    };
    let cands = allRankMaximal(i);
    let bestFlags: number[] = [];
    for (const m of cands)
      if (lexCompare(key(m).flags, bestFlags) > 0 || bestFlags.length === 0)
        bestFlags = key(m).flags;
    cands = cands.filter((m) => lexCompare(key(m).flags, bestFlags) === 0);
    return cands.reduce((a, b) =>
      lexCompare(key(b).ranks, key(a).ranks) < 0 ? b : a,
    );
  }

  it('example 2: the higher-priority of a2 and a3 gets p1', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 1],
        [2, 2],
      ],
      [[0, 1]],
      [[0, 1]],
    ]);
    expect(pairs(i, { priority: [2, 1, 0] }).matching).toContainEqual([2, 0]);
    expect(pairs(i, { priority: [1, 2, 0] }).matching).toContainEqual([1, 0]);
  });

  it('example 1: the higher-priority of A and B gets the better item', () => {
    const i = inst(3, [
      [
        [0, 1],
        [1, 2],
        [2, 3],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
      ],
      [
        [1, 1],
        [0, 2],
        [2, 3],
      ],
    ]);
    expect(pairs(i, { priority: [1, 0, 2] }).sorted).toEqual([
      [0, 2],
      [1, 0],
      [2, 1],
    ]);
    expect(pairs(i, { priority: [0, 1, 2] }).sorted).toEqual([
      [0, 0],
      [1, 2],
      [2, 1],
    ]);
  });

  it('priority can reach a matching that needs an alternating path', () => {
    // a0 is free after the first pass unless a1 steps aside
    const i = inst(2, [
      [
        [0, 1],
        [1, 1],
      ],
      [
        [0, 1],
        [1, 1],
      ],
      [[1, 1]],
    ]);
    const { matching } = pairs(i, { priority: [2, 0, 1] });
    expect(matching).toContainEqual([2, 1]);
    expect(matching).toContainEqual([0, 0]);
  });

  it.each(['ties', 'partial', 'strict'] as Shape[])(
    'equals the exhaustive optimum under the stated rule (%s)',
    (shape) => {
      const rand = prng(7000 + shape.length);
      for (let t = 0; t < 1200; t++) {
        const i = randomInstance(rand, shape);
        if (i.edges.length === 0) continue;
        const priority = shuffled(
          rand,
          Array.from({ length: i.nLeft }, (_, k) => k),
        );
        const got = pairs(i, { priority }).sorted;
        const want = [...expectedBest(i, priority)].sort((a, b) => a[0] - b[0]);
        // items in a tie of equal rank are interchangeable, so compare per-person ranks and matched sets
        const rk = new Map(
          i.edges.map((e) => [`${e.left},${e.right}`, e.rank]),
        );
        const view = (m: Array<[number, number]>) =>
          m.map(([l, r]) => [l, rk.get(`${l},${r}`)]);
        expect(view(got), JSON.stringify({ i, priority })).toEqual(view(want));
      }
    },
  );

  it('is deterministic for a given priority and item order', () => {
    const rand = prng(8000);
    for (let t = 0; t < 200; t++) {
      const i = randomInstance(rand, 'ties');
      const o = {
        priority: shuffled(
          rand,
          Array.from({ length: i.nLeft }, (_, k) => k),
        ),
        rightOrder: shuffled(
          rand,
          Array.from({ length: i.nRight }, (_, k) => k),
        ),
      };
      expect(rankMaximalMatching(i, o).matching).toEqual(
        rankMaximalMatching(i, o).matching,
      );
    }
  });
});
