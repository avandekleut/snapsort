/**
 * Group ranking by the Schulze method, its ties broken by head-to-head record,
 * for Pick one and Pick top N (see "Round mode: voting" in DESIGN.md).
 *
 * Each person gives a ballot: what their ranking decides. Only decided pairs
 * are votes, so a half-finished ranking still counts for what it has settled.
 * Pure functions on plain data, so a run can be redone from its snapshot.
 */
import type { RankingState } from './schemas';

/** What one person's ranking has decided. Ids are item ids. */
export interface Ballot {
  /** Placed items, best first. Every pair among them is decided. */
  ranked: string[];
  /** Kept but not placed yet (waiting their turn, or kept in a swipe pass). */
  waiting: string[];
  /** Thrown out ("not interested"). */
  out: string[];
  /**
   * The item being placed now: it goes between `ranked[lo]` and
   * `ranked[hi - 1]`, so it is worse than everything before `lo` and better
   * than everything from `hi`.
   */
  placing: { id: string; lo: number; hi: number } | null;
}

/**
 * The ballot a saved ranking makes. Placed items are in order. Items kept
 * (placed, waiting or kept in a swipe pass) beat items thrown out. The item
 * being placed is known to lie below the items before its search range and
 * above the ones after it. Everything else is undecided.
 */
export function ballotOf(state: RankingState): Ballot {
  const { sorted, pending, lo, hi } = state.sort;
  const waiting = [...pending, ...(state.triage?.kept ?? [])];
  const cur = pending[0];
  return {
    ranked: sorted,
    waiting,
    out: state.notInterested,
    placing:
      cur !== undefined && lo <= hi && hi <= sorted.length
        ? { id: cur, lo, hi }
        : null,
  };
}

/** Whether a ballot decides any pair at all. */
export function ballotHasVotes(b: Ballot): boolean {
  if (b.ranked.length >= 2) return true;
  if (b.out.length > 0 && b.ranked.length + b.waiting.length > 0) return true;
  const p = b.placing;
  return (
    p !== null && b.ranked.length > 0 && (p.lo > 0 || p.hi < b.ranked.length)
  );
}

export interface SchulzeEntry {
  id: string;
  /** 1-based; tied items share the place of the first of them (1, 2, 2, 4). */
  place: number;
  /** Shares its place with at least one other item. */
  tied: boolean;
  /** Other items it won head to head (more people for it than against). */
  beat: number;
  /** Other items it lost to head to head. */
  losses: number;
  /** Other items there are. */
  of: number;
}

export interface SchulzeResult {
  /** Items best first. */
  order: SchulzeEntry[];
  /**
   * People who preferred the row's item to the column's, by `order` index:
   * `matrix[i][j]` is for `order[i]` over `order[j]`.
   */
  matrix: number[][];
  /** The item that beat every other head to head, if there is one. */
  condorcetWinner: string | null;
}

/**
 * Counts, for every pair, how many ballots put one above the other.
 * `index` maps item id to position in the matrix; unknown ids are ignored.
 */
function tally(n: number, index: Map<string, number>, ballots: Ballot[]) {
  const d = Array.from({ length: n }, () => new Int32Array(n));
  const add = (a: string, b: string) => {
    const i = index.get(a);
    const j = index.get(b);
    if (i !== undefined && j !== undefined && i !== j) d[i]![j]!++;
  };
  for (const b of ballots) {
    const ranked = b.ranked.filter((id) => index.has(id));
    for (let i = 0; i < ranked.length; i++)
      for (let j = i + 1; j < ranked.length; j++) add(ranked[i]!, ranked[j]!);
    const kept = new Set([...ranked, ...b.waiting]);
    for (const k of kept) for (const o of b.out) if (!kept.has(o)) add(k, o);
    const p = b.placing;
    if (p && index.has(p.id)) {
      for (let i = 0; i < Math.min(p.lo, b.ranked.length); i++)
        add(b.ranked[i]!, p.id);
      for (let i = p.hi; i < b.ranked.length; i++) add(p.id, b.ranked[i]!);
    }
  }
  return d;
}

/** Ranks the items from the ballots (see `rankMatrix`). */
export function schulze(
  itemIds: readonly string[],
  ballots: Ballot[],
): SchulzeResult {
  const index = new Map(itemIds.map((id, i) => [id, i] as const));
  return rankMatrix(itemIds, tally(itemIds.length, index, ballots));
}

/**
 * A stored group ranking ranked again from its matrix, so a run made under an
 * earlier rule reads as one made now. Anything else on an entry is kept.
 */
export function rerank<T extends { id: string }>(stored: {
  order: T[];
  matrix: number[][];
}): { order: (T & SchulzeEntry)[]; matrix: number[][] } {
  const byId = new Map(stored.order.map((o) => [o.id, o]));
  const { order, matrix } = rankMatrix(
    stored.order.map((o) => o.id),
    stored.matrix,
  );
  return {
    order: order.map((o) => ({ ...byId.get(o.id)!, ...o })),
    matrix,
  };
}

/**
 * Ranks the items from the head-to-head counts: `d[i][j]` people put item `i`
 * above item `j`. An item beats another when its strongest path to it (a chain
 * of head-to-head wins, as strong as its weakest link) is stronger than the
 * path back. That relation has no cycles but isn't a weak order (a and b tied,
 * b and c tied, a still ahead of c), so the order is made by repeatedly taking
 * the items nothing else beats. Those taken together are ordered by more
 * head-to-head wins, then fewer losses; only items level on both share a place.
 * Cost grows with the cube of the item count.
 */
export function rankMatrix(
  itemIds: readonly string[],
  d: ArrayLike<ArrayLike<number>>,
): SchulzeResult {
  const n = itemIds.length;
  const count = (i: number, j: number) => d[i]![j]!;
  const beat = new Array<number>(n).fill(0);
  const losses = new Array<number>(n).fill(0);
  // Strongest paths (Floyd-Warshall): a link counts only where it is a win.
  const p = Array.from({ length: n }, () => new Int32Array(n));
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j || count(i, j) <= count(j, i)) continue;
      p[i]![j] = count(i, j);
      beat[i]!++;
      losses[j]!++;
    }
  for (let k = 0; k < n; k++) {
    const pk = p[k]!;
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const pi = p[i]!;
      const ik = pi[k]!;
      if (ik === 0) continue;
      for (let j = 0; j < n; j++) {
        if (j === i || j === k) continue;
        const via = Math.min(ik, pk[j]!);
        if (via > pi[j]!) pi[j] = via;
      }
    }
  }
  // Place the Schulze winners (items no other remaining item beats) first,
  // then repeat on the rest. Winners are tied as far as paths go; that is not
  // the same as counting wins, because "no one beats either" isn't transitive,
  // so their records only order them among themselves.
  const record = (i: number, j: number) =>
    beat[j]! - beat[i]! || losses[i]! - losses[j]!;
  const at: number[] = [];
  const groupOf: number[] = [];
  const left = new Set(Array.from({ length: n }, (_, i) => i));
  for (let group = 0; left.size > 0; group++) {
    const winners = [...left].filter(
      (i) => ![...left].some((j) => j !== i && p[j]![i]! > p[i]![j]!),
    );
    // A weak order always has a winner; guard anyway so a bug can't loop.
    const take = winners.length > 0 ? winners : [...left];
    take.sort(record);
    take.forEach((i, k) => {
      if (k > 0 && record(take[k - 1]!, i) !== 0) group++;
      at.push(i);
      groupOf.push(group);
      left.delete(i);
    });
  }
  const order: SchulzeEntry[] = [];
  for (let k = 0; k < n; k++) {
    const i = at[k]!;
    const tiedWithPrev = k > 0 && groupOf[k - 1] === groupOf[k];
    order.push({
      id: itemIds[i]!,
      place: tiedWithPrev ? order[k - 1]!.place : k + 1,
      tied: false,
      beat: beat[i]!,
      losses: losses[i]!,
      of: n - 1,
    });
  }
  for (let k = 0; k < n; k++)
    order[k]!.tied =
      (k > 0 && order[k - 1]!.place === order[k]!.place) ||
      (k + 1 < n && order[k + 1]!.place === order[k]!.place);
  const matrix = at.map((i) => at.map((j) => count(i, j)));
  const winner = order.find((o) => n > 1 && o.beat === o.of);
  return { order, matrix, condorcetWinner: winner?.id ?? null };
}
