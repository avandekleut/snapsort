/**
 * Rank-maximal matching (Irving, Kavitha, Mehlhorn, Michail, Paluch 2006) on a
 * bipartite graph with ranked edges and ties, plus a tie-break among the
 * rank-maximal matchings. See README.md and docs/rank-maximal-allocation.md.
 *
 * "Left" is people, "right" is items (one vertex per copy).
 */

export interface Edge {
  left: number;
  right: number;
  /** 1 is a first choice. Ties share a rank. Gaps in the numbering are fine. */
  rank: number;
}

export interface Graph {
  nLeft: number;
  nRight: number;
  edges: readonly Edge[];
}

export interface MatchingOptions {
  /**
   * Left vertices, best claim first. Among rank-maximal matchings, the result
   * matches the earliest people in this order, then gives the earliest the
   * best ranks. Left vertices missing from the list come last, by index.
   */
  priority?: readonly number[];
  /** Right vertices in order of preference among equal ranks (earlier wins). */
  rightOrder?: readonly number[];
}

export interface MatchingResult {
  /** Matched [left, right] pairs, ordered by left. */
  matching: Array<[number, number]>;
  /**
   * Counts per rank: signature[k - 1] is how many matched pairs have rank k.
   * Length is the largest rank in the input. Equal for every rank-maximal
   * matching.
   */
  signature: number[];
}

const UNLABELLED = 0;
const EVEN = 1;
const ODD = 2;

/** Hopcroft-Karp, warm-started from the given matching (modified in place). */
function augment(
  adj: readonly (readonly number[])[],
  matchL: number[],
  matchR: number[],
  order: readonly number[],
): void {
  const nL = adj.length;
  const dist = new Array<number>(nL).fill(0);
  const INF = Number.MAX_SAFE_INTEGER;
  for (;;) {
    // BFS from free left vertices
    const queue: number[] = [];
    for (const l of order) {
      if (matchL[l] === -1) {
        dist[l] = 0;
        queue.push(l);
      } else dist[l] = INF;
    }
    let found = false;
    for (let qi = 0; qi < queue.length; qi++) {
      const l = queue[qi] as number;
      for (const r of adj[l] as readonly number[]) {
        const mate = matchR[r] as number;
        if (mate === -1) found = true;
        else if (dist[mate] === INF) {
          dist[mate] = (dist[l] as number) + 1;
          queue.push(mate);
        }
      }
    }
    if (!found) return;
    const dfs = (l: number): boolean => {
      for (const r of adj[l] as readonly number[]) {
        const mate = matchR[r] as number;
        if (
          mate === -1 ||
          ((dist[mate] as number) === (dist[l] as number) + 1 && dfs(mate))
        ) {
          matchL[l] = r;
          matchR[r] = l;
          return true;
        }
      }
      dist[l] = INF;
      return false;
    };
    for (const l of order) if (matchL[l] === -1) dfs(l);
  }
}

/** E/O/U labels of every vertex relative to a maximum matching. */
function label(
  adjL: readonly (readonly number[])[],
  adjR: readonly (readonly number[])[],
  matchL: readonly number[],
  matchR: readonly number[],
): { left: Uint8Array; right: Uint8Array } {
  const left = new Uint8Array(adjL.length);
  const right = new Uint8Array(adjR.length);
  // queue entries: left vertex l as l, right vertex r as nL + r
  const nL = adjL.length;
  const queue: number[] = [];
  for (let l = 0; l < nL; l++)
    if (matchL[l] === -1) {
      left[l] = EVEN;
      queue.push(l);
    }
  for (let r = 0; r < adjR.length; r++)
    if (matchR[r] === -1) {
      right[r] = EVEN;
      queue.push(nL + r);
    }
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi] as number;
    if (u < nL) {
      for (const r of adjL[u] as readonly number[]) {
        if (right[r] !== UNLABELLED) continue;
        right[r] = ODD;
        const mate = matchR[r] as number; // exists: matching is maximum
        if (mate !== -1 && left[mate] === UNLABELLED) {
          left[mate] = EVEN;
          queue.push(mate);
        }
      }
    } else {
      for (const l of adjR[u - nL] as readonly number[]) {
        if (left[l] !== UNLABELLED) continue;
        left[l] = ODD;
        const mate = matchL[l] as number;
        if (mate !== -1 && right[mate] === UNLABELLED) {
          right[mate] = EVEN;
          queue.push(nL + mate);
        }
      }
    }
  }
  return { left, right };
}

function transpose(
  adj: readonly (readonly number[])[],
  nR: number,
): number[][] {
  const out: number[][] = Array.from({ length: nR }, () => []);
  adj.forEach((rs, l) => rs.forEach((r) => (out[r] as number[]).push(l)));
  return out;
}

interface Core {
  /** Final working graph G': every rank-maximal matching is a maximum matching of it, and vice versa. */
  adj: number[][];
  matchL: number[];
  matchR: number[];
  rankOf: Map<number, number>;
  maxRank: number;
  /**
   * Vertices that were odd or unreachable at some phase. Every rank-maximal
   * matching covers all of them, and a maximum matching of adj that covers all
   * of them is rank-maximal. (A maximum matching of adj alone need not be.)
   */
  frozenL: boolean[];
  frozenR: boolean[];
}

function core(
  g: Graph,
  leftOrder: readonly number[],
  rightPos: readonly number[],
): Core {
  const rankOf = new Map<number, number>();
  let maxRank = 0;
  for (const e of g.edges) {
    if (!Number.isInteger(e.left) || e.left < 0 || e.left >= g.nLeft)
      throw new Error(`edge left ${e.left} out of range`);
    if (!Number.isInteger(e.right) || e.right < 0 || e.right >= g.nRight)
      throw new Error(`edge right ${e.right} out of range`);
    if (!Number.isInteger(e.rank) || e.rank < 1)
      throw new Error(`edge rank ${e.rank} must be an integer >= 1`);
    const key = e.left * g.nRight + e.right;
    const prev = rankOf.get(key);
    if (prev === undefined || e.rank < prev) rankOf.set(key, e.rank);
    maxRank = Math.max(maxRank, e.rank);
  }
  // edges by rank, with the search order fixed by leftOrder / rightPos
  const byRank = new Map<number, Array<[number, number]>>();
  for (const [key, rank] of rankOf) {
    const l = Math.floor(key / g.nRight);
    const r = key % g.nRight;
    const list = byRank.get(rank);
    if (list) list.push([l, r]);
    else byRank.set(rank, [[l, r]]);
  }
  const ranks = [...byRank.keys()].sort((a, b) => a - b);

  const cur: Array<Set<number>> = Array.from(
    { length: g.nLeft },
    () => new Set(),
  );
  const frozenL = new Array<boolean>(g.nLeft).fill(false);
  const frozenR = new Array<boolean>(g.nRight).fill(false);
  const matchL = new Array<number>(g.nLeft).fill(-1);
  const matchR = new Array<number>(g.nRight).fill(-1);
  const sortedAdj = (): number[][] =>
    cur.map((s) =>
      [...s].sort((a, b) => (rightPos[a] as number) - (rightPos[b] as number)),
    );
  ranks.forEach((rank, phase) => {
    for (const [l, r] of byRank.get(rank) as Array<[number, number]>) {
      if (phase === 0 || (!frozenL[l] && !frozenR[r])) cur[l]!.add(r);
    }
    const adj = sortedAdj();
    augment(adj, matchL, matchR, leftOrder);
    if (phase === ranks.length - 1) return;
    const { left, right } = label(
      adj,
      transpose(adj, g.nRight),
      matchL,
      matchR,
    );
    for (let l = 0; l < g.nLeft; l++) if (left[l] !== EVEN) frozenL[l] = true;
    for (let r = 0; r < g.nRight; r++) if (right[r] !== EVEN) frozenR[r] = true;
    // drop edges no maximum matching uses: OO and OU
    for (let l = 0; l < g.nLeft; l++) {
      for (const r of [...(cur[l] as Set<number>)]) {
        const a = left[l];
        const b = right[r];
        if ((a === ODD && b !== EVEN) || (b === ODD && a !== EVEN))
          (cur[l] as Set<number>).delete(r);
      }
    }
  });
  return {
    adj: sortedAdj(),
    matchL,
    matchR,
    rankOf,
    maxRank,
    frozenL,
    frozenR,
  };
}

/** Greedy tie-break among maximum matchings of the final graph. See README. */
function refine(
  g: Graph,
  c: Core,
  order: readonly number[],
  rightPos: readonly number[],
): void {
  const { adj, matchL, matchR, rankOf } = c;
  const rank = (l: number, r: number) => rankOf.get(l * g.nRight + r) as number;

  // Pass 1: who is matched. Take people in priority order; an unmatched person
  // takes the place of the lowest-claim matched person reachable by an even
  // alternating path. The sets of matchable people form a matroid, so this
  // greedy is exact.
  const locked = [...c.frozenL];
  for (const u of order) {
    if (matchL[u] !== -1) {
      locked[u] = true;
      continue;
    }
    const parentR = new Map<number, number>(); // right vertex -> left vertex it was reached from
    const queue = [u];
    const seenL = new Set<number>([u]);
    let victim = -1;
    let via = -1;
    search: for (let qi = 0; qi < queue.length; qi++) {
      const x = queue[qi] as number;
      for (const y of adj[x] as number[]) {
        if (parentR.has(y)) continue;
        parentR.set(y, x);
        const mate = matchR[y] as number;
        if (mate === -1 || seenL.has(mate)) continue;
        if (!locked[mate]) {
          victim = mate;
          via = y;
          break search;
        }
        seenL.add(mate);
        queue.push(mate);
      }
    }
    if (victim === -1) continue; // cannot be matched without dropping a higher claim
    // flip: walk back from `via` to u
    let y = via;
    for (;;) {
      const x = parentR.get(y) as number;
      const prevY = matchL[x] as number;
      matchL[x] = y;
      matchR[y] = x;
      if (x === u) break;
      y = prevY;
    }
    matchL[victim] = -1;
    locked[u] = true;
  }

  // Pass 2: with the matched people fixed, give the earliest people the best
  // ranks. First settle each person's rank, in priority order: the best rank
  // such that everyone can still be matched (fixing a rank, not an item, so a
  // tie between items doesn't block a later person). Then pick items. At each
  // step the rest must still be completable:
  // by the Mendelsohn-Dulmage theorem that holds iff (a) every remaining person
  // can be matched and (b) every remaining frozen item can be matched, each
  // checked on its own.
  const inS = matchL.map((m) => m !== -1);
  const fixedL = new Array<boolean>(g.nLeft).fill(false);
  const fixedR = new Array<boolean>(g.nRight).fill(false);
  const cap = new Array<number>(g.nLeft).fill(Infinity);
  const completable = (): boolean => {
    const persons: number[] = [];
    for (let l = 0; l < g.nLeft; l++) if (inS[l] && !fixedL[l]) persons.push(l);
    const lists = new Map<number, number[]>();
    for (const l of persons)
      lists.set(
        l,
        (adj[l] as number[]).filter(
          (r) => !fixedR[r] && rank(l, r) <= (cap[l] as number),
        ),
      );
    if (!saturates(persons, (l) => lists.get(l) as number[])) return false;
    const radj = new Map<number, number[]>();
    for (const [l, rs] of lists)
      for (const r of rs)
        if (c.frozenR[r]) (radj.get(r) ?? radj.set(r, []).get(r)!).push(l);
    const frozenItems: number[] = [];
    for (let r = 0; r < g.nRight; r++)
      if (c.frozenR[r] && !fixedR[r]) frozenItems.push(r);
    return saturates(frozenItems, (r) => radj.get(r) ?? []);
  };
  for (const i of order) {
    if (!inS[i]) continue;
    const levels = [
      ...new Set((adj[i] as number[]).map((r) => rank(i, r))),
    ].sort((a, b) => a - b);
    for (const k of levels) {
      cap[i] = k;
      if (completable()) break;
    }
  }
  const chosen = new Array<number>(g.nLeft).fill(-1);
  for (const i of order) {
    if (!inS[i]) continue;
    const cands = [...(adj[i] as number[])].sort(
      (a, b) =>
        rank(i, a) - rank(i, b) ||
        (rightPos[a] as number) - (rightPos[b] as number),
    );
    fixedL[i] = true;
    let picked = -1;
    for (const y of cands) {
      if (fixedR[y] || rank(i, y) > (cap[i] as number)) continue;
      fixedR[y] = true;
      if (completable()) {
        picked = y;
        break;
      }
      fixedR[y] = false;
    }
    if (picked === -1) throw new Error('internal error: no completable item');
    chosen[i] = picked;
  }
  for (let r = 0; r < g.nRight; r++) matchR[r] = -1;
  for (let l = 0; l < g.nLeft; l++) {
    matchL[l] = chosen[l] as number;
    if (matchL[l] !== -1) matchR[matchL[l] as number] = l;
  }
}

/** True when every node can be matched to a distinct neighbour (Kuhn). */
function saturates(
  nodes: readonly number[],
  neighbours: (n: number) => readonly number[],
): boolean {
  const mate = new Map<number, number>();
  const tryNode = (n: number, seen: Set<number>): boolean => {
    for (const m of neighbours(n)) {
      if (seen.has(m)) continue;
      seen.add(m);
      const other = mate.get(m);
      if (other === undefined || tryNode(other, seen)) {
        mate.set(m, n);
        return true;
      }
    }
    return false;
  };
  for (const n of nodes) if (!tryNode(n, new Set())) return false;
  return true;
}

export function rankMaximalMatching(
  g: Graph,
  options: MatchingOptions = {},
): MatchingResult {
  const seenL = new Set<number>();
  const order: number[] = [];
  for (const l of options.priority ?? []) {
    if (l < 0 || l >= g.nLeft || seenL.has(l)) continue;
    seenL.add(l);
    order.push(l);
  }
  for (let l = 0; l < g.nLeft; l++) if (!seenL.has(l)) order.push(l);
  const rightPos = new Array<number>(g.nRight).fill(0);
  const seenR = new Set<number>();
  let pos = 0;
  for (const r of options.rightOrder ?? []) {
    if (r < 0 || r >= g.nRight || seenR.has(r)) continue;
    seenR.add(r);
    rightPos[r] = pos++;
  }
  for (let r = 0; r < g.nRight; r++) if (!seenR.has(r)) rightPos[r] = pos++;

  const c = core(g, order, rightPos);
  refine(g, c, order, rightPos);
  const matching: Array<[number, number]> = [];
  const signature = new Array<number>(c.maxRank).fill(0);
  for (let l = 0; l < g.nLeft; l++) {
    const r = c.matchL[l] as number;
    if (r === -1) continue;
    matching.push([l, r]);
    const k = (c.rankOf.get(l * g.nRight + r) as number) - 1;
    signature[k] = (signature[k] as number) + 1;
  }
  return { matching, signature };
}
