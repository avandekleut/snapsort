// Test-only oracles and generators. Nothing here is used by the library.

export interface Edge {
  left: number;
  right: number;
  rank: number; // 1-based
}

export interface Instance {
  nLeft: number;
  nRight: number;
  edges: Edge[];
}

/** Small seeded PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rand: () => number, lo: number, hi: number): number {
  return lo + Math.floor(rand() * (hi - lo + 1));
}

export function shuffled<T>(rand: () => number, xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

export function signatureOf(
  matching: ReadonlyArray<readonly [number, number]>,
  edges: Edge[],
  r: number,
): number[] {
  const rank = new Map(edges.map((e) => [`${e.left},${e.right}`, e.rank]));
  const sig = new Array<number>(r).fill(0);
  for (const [l, p] of matching) {
    const k = rank.get(`${l},${p}`);
    if (k === undefined) throw new Error(`matching uses non-edge ${l},${p}`);
    sig[k - 1] = (sig[k - 1] ?? 0) + 1;
  }
  return sig;
}

/** Lexicographic compare of signatures: >0 when a is better. */
export function lexCompare(a: readonly number[], b: readonly number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function maxRank(edges: Edge[]): number {
  return edges.reduce((m, e) => Math.max(m, e.rank), 1);
}

/** Enumerates every partial matching; returns the best signature. */
export function bruteForceSignature(inst: Instance): number[] {
  const r = maxRank(inst.edges);
  const byLeft: Edge[][] = Array.from({ length: inst.nLeft }, () => []);
  for (const e of inst.edges) byLeft[e.left]?.push(e);
  let best: number[] | null = null;
  const cur = new Array<number>(r).fill(0);
  const used = new Set<number>();
  const rec = (a: number) => {
    if (a === inst.nLeft) {
      if (best === null || lexCompare(cur, best) > 0) best = [...cur];
      return;
    }
    rec(a + 1);
    for (const e of byLeft[a] ?? []) {
      if (used.has(e.right)) continue;
      used.add(e.right);
      cur[e.rank - 1]!++;
      rec(a + 1);
      cur[e.rank - 1]!--;
      used.delete(e.right);
    }
  };
  rec(0);
  return best ?? new Array<number>(r).fill(0);
}

/**
 * Max-weight assignment (Hungarian, potentials version) on BigInt weights
 * B^(r - rank) with B = min(nLeft, nRight) + 1. Non-edges weigh 0 and are
 * dropped from the result. Returns the signature and the matching.
 */
export function hungarianSignature(inst: Instance): {
  signature: number[];
  matching: [number, number][];
} {
  const r = maxRank(inst.edges);
  const base = BigInt(Math.min(inst.nLeft, inst.nRight) + 1);
  const n = Math.max(inst.nLeft, inst.nRight);
  const w: bigint[][] = Array.from({ length: n }, () =>
    new Array<bigint>(n).fill(0n),
  );
  for (const e of inst.edges) {
    const row = w[e.left] as bigint[];
    row[e.right] = base ** BigInt(r - e.rank);
  }
  // minimise cost = -weight; 1-indexed arrays as in the classic formulation
  const INF = 1n << 4000n;
  const u = new Array<bigint>(n + 1).fill(0n);
  const v = new Array<bigint>(n + 1).fill(0n);
  const p = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<bigint>(n + 1).fill(INF);
    const used = new Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0] as number;
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cost = -((w[i0 - 1] as bigint[])[j - 1] as bigint);
        const cur = cost - (u[i0] as bigint) - (v[j] as bigint);
        if (cur < (minv[j] as bigint)) {
          minv[j] = cur;
          way[j] = j0;
        }
        if ((minv[j] as bigint) < delta) {
          delta = minv[j] as bigint;
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j] as number] = (u[p[j] as number] as bigint) + delta;
          v[j] = (v[j] as bigint) - delta;
        } else {
          minv[j] = (minv[j] as bigint) - delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0] as number;
      p[j0] = p[j1] as number;
      j0 = j1;
    } while (j0 !== 0);
  }
  const matching: [number, number][] = [];
  for (let j = 1; j <= n; j++) {
    const i = p[j] as number;
    if (i === 0) continue;
    const l = i - 1;
    const rr = j - 1;
    if (l < inst.nLeft && rr < inst.nRight && (w[l] as bigint[])[rr] !== 0n)
      matching.push([l, rr]);
  }
  return { signature: signatureOf(matching, inst.edges, r), matching };
}

/**
 * Round-robin draft: people in a random order each take their best remaining
 * item (random among a tie). Returns the signature of the draft.
 */
export function roundRobinSignature(
  inst: Instance,
  rand: () => number,
): number[] {
  const r = maxRank(inst.edges);
  const sig = new Array<number>(r).fill(0);
  const taken = new Set<number>();
  for (const a of shuffled(
    rand,
    Array.from({ length: inst.nLeft }, (_, i) => i),
  )) {
    const options = inst.edges.filter(
      (e) => e.left === a && !taken.has(e.right),
    );
    if (options.length === 0) continue;
    const best = Math.min(...options.map((e) => e.rank));
    const pick = shuffled(
      rand,
      options.filter((e) => e.rank === best),
    )[0] as Edge;
    taken.add(pick.right);
    sig[best - 1] = (sig[best - 1] ?? 0) + 1;
  }
  return sig;
}

export type Shape = 'strict' | 'ties' | 'partial';

/** Random small instance. */
export function randomInstance(rand: () => number, shape: Shape): Instance {
  const nLeft = randInt(rand, 1, 5);
  const nRight = randInt(rand, 1, 5);
  const edges: Edge[] = [];
  for (let a = 0; a < nLeft; a++) {
    const items = shuffled(
      rand,
      Array.from({ length: nRight }, (_, i) => i),
    ).filter(() => shape !== 'partial' || rand() < 0.6);
    let rank = 1;
    for (const p of items) {
      edges.push({ left: a, right: p, rank });
      // strict: always advance; ties/partial: sometimes stay on the same rank
      if (shape === 'strict' || rand() < 0.6) rank++;
    }
  }
  return { nLeft, nRight, edges };
}

/** Same instance with people and items relabelled by random permutations. */
export function permuteInstance(inst: Instance, rand: () => number): Instance {
  const pl = shuffled(
    rand,
    Array.from({ length: inst.nLeft }, (_, i) => i),
  );
  const pr = shuffled(
    rand,
    Array.from({ length: inst.nRight }, (_, i) => i),
  );
  return {
    nLeft: inst.nLeft,
    nRight: inst.nRight,
    edges: shuffled(
      rand,
      inst.edges.map((e) => ({
        left: pl[e.left] as number,
        right: pr[e.right] as number,
        rank: e.rank,
      })),
    ),
  };
}
