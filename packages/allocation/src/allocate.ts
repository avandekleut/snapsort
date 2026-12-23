import { rankMaximalMatching, type Edge } from './rankMaximal.js';

/** One person's ranking of the list. */
export interface Person {
  id: string;
  /**
   * Wanted items, best first. Each tier is a set of items they like equally.
   * A full strict ranking is a list of one-item tiers. An item missing from
   * both `tiers` and `unwanted` is not acceptable to this person. Item ids that
   * aren't in `items` are ignored, but their tiers still count for ranks.
   */
  tiers: string[][];
  /** Items they threw out ("not interested"). Wins if an item is also in `tiers`. */
  unwanted?: string[];
}

export interface Item {
  id: string;
  /** Number of copies, default 1. A person ranks the item once. */
  copies?: number;
}

export interface Settings {
  /** Items each person can get: a number, or 'all' to keep going until items run out. Default 1. */
  itemsPerPerson?: number | 'all';
  /** Can one person get several copies of the same item? Default false. */
  sameItemTwice?: boolean;
  /**
   * 'never' (default): unwanted items are never given.
   * 'lastResort': unwanted items form one shared bottom tier, given only when
   * nothing wanted can go to that person.
   */
  unwanted?: 'never' | 'lastResort';
  /** Seed for the random tie-break. One is drawn if omitted; the result stores it. */
  seed?: string | number;
}

export interface AllocationInput {
  people: Person[];
  items: Item[];
  settings?: Settings;
}

export interface Assignment {
  personId: string;
  itemId: string;
  /** 1-based tier of the item in the person's list; the unwanted tier is one below the longest list. */
  rank: number;
  unwanted: boolean;
}

export interface Unmatched {
  personId: string;
  /**
   * 'nothingAvailable': no item left that they could be given (neutral: it
   * does not count against them in tie-breaks).
   * 'missedOut': there were items they could have had, others got them.
   */
  reason: 'nothingAvailable' | 'missedOut';
}

export interface Round {
  /** 1-based. */
  round: number;
  assignments: Assignment[];
  /** signature[k - 1] is how many people got an item of rank k. */
  signature: number[];
  /** People still in the running this round who got nothing. */
  unmatched: Unmatched[];
  /** Each person's average rank so far, as used for this round's tie-break; null if nothing counts yet. Higher is worse. */
  standing: Record<string, number | null>;
}

export interface AllocationResult {
  seed: string;
  rounds: Round[];
  /** Items each person got, in round order. */
  byPerson: Record<string, string[]>;
  /** Copies not handed out. */
  leftover: Array<{ itemId: string; copies: number }>;
  /** Standing after the last round. */
  finalStanding: Record<string, number | null>;
}

/** 32-bit FNV-1a, used for seeded keys that don't depend on input order. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

export function allocate(input: AllocationInput): AllocationResult {
  const settings = input.settings ?? {};
  const seed = String(settings.seed ?? Math.random().toString(16).slice(2, 10));
  const sameItemTwice = settings.sameItemTwice ?? false;
  const lastResort = settings.unwanted === 'lastResort';
  const quota = settings.itemsPerPerson ?? 1;
  if (quota !== 'all' && (!Number.isInteger(quota) || quota < 1))
    throw new Error('itemsPerPerson must be a whole number >= 1, or "all"');

  const personIds = new Set<string>();
  for (const p of input.people) {
    if (personIds.has(p.id)) throw new Error(`duplicate person id ${p.id}`);
    personIds.add(p.id);
  }
  const copies = new Map<string, number>();
  for (const it of input.items) {
    if (copies.has(it.id)) throw new Error(`duplicate item id ${it.id}`);
    const c = it.copies ?? 1;
    if (!Number.isInteger(c) || c < 0)
      throw new Error(`item ${it.id}: copies must be a whole number >= 0`);
    copies.set(it.id, c);
  }
  const itemOrder = input.items.map((i) => i.id);

  const maxTiers = input.people.reduce(
    (m, p) => Math.max(m, p.tiers.length),
    0,
  );
  const unwantedRank = maxTiers + 1;

  // tier rank (1-based) of each item for each person; unwanted ones are removed
  const wantedRank = new Map<string, Map<string, number>>();
  const unwantedSet = new Map<string, Set<string>>();
  for (const p of input.people) {
    const un = new Set(p.unwanted ?? []);
    unwantedSet.set(p.id, un);
    const m = new Map<string, number>();
    p.tiers.forEach((tier, k) => {
      for (const id of tier) if (!un.has(id) && !m.has(id)) m.set(id, k + 1);
    });
    wantedRank.set(p.id, m);
  }

  const owned = new Map<string, Map<string, number>>(
    input.people.map((p) => [p.id, new Map()]),
  );
  const received = new Map<string, number>(input.people.map((p) => [p.id, 0]));
  const history = new Map<string, { sum: number; count: number }>(
    input.people.map((p) => [p.id, { sum: 0, count: 0 }]),
  );
  const byPerson: Record<string, string[]> = Object.fromEntries(
    input.people.map((p) => [p.id, []]),
  );

  const standing = (id: string): number | null => {
    const h = history.get(id) as { sum: number; count: number };
    return h.count === 0 ? null : h.sum / h.count;
  };
  const standings = (): Record<string, number | null> =>
    Object.fromEntries(input.people.map((p) => [p.id, standing(p.id)]));

  const rounds: Round[] = [];
  for (let round = 1; quota === 'all' || round <= quota; round++) {
    const eligible = input.people.filter(
      (p) => quota === 'all' || (received.get(p.id) as number) < quota,
    );
    // one vertex per remaining copy
    const vertices: string[] = [];
    for (const id of itemOrder)
      for (let c = 0; c < (copies.get(id) as number); c++) vertices.push(id);
    if (eligible.length === 0 || vertices.length === 0) break;

    const edges: Edge[] = [];
    const hasEdge = new Set<string>();
    eligible.forEach((p, left) => {
      const wanted = wantedRank.get(p.id) as Map<string, number>;
      const un = unwantedSet.get(p.id) as Set<string>;
      const mine = owned.get(p.id) as Map<string, number>;
      vertices.forEach((id, right) => {
        if (!sameItemTwice && mine.has(id)) return;
        const w = wanted.get(id);
        if (w !== undefined) edges.push({ left, right, rank: w });
        else if (lastResort && un.has(id))
          edges.push({ left, right, rank: unwantedRank });
        else return;
        hasEdge.add(p.id);
      });
    });
    if (edges.length === 0) break;

    // Priority: worst standing first; people with nothing counted yet sit at the
    // average of everyone else's; equal standings in a seeded random order.
    let sum = 0;
    let count = 0;
    for (const h of history.values()) {
      sum += h.sum;
      count += h.count;
    }
    const frac = (id: string): [number, number] => {
      const h = history.get(id) as { sum: number; count: number };
      return h.count === 0
        ? count === 0
          ? [0, 1]
          : [sum, count]
        : [h.sum, h.count];
    };
    const key = (id: string) => hash(`${seed}\u0000${round}\u0000p\u0000${id}`);
    const order = eligible
      .map((p, left) => ({ p, left }))
      .sort((a, b) => {
        const [as, ac] = frac(a.p.id);
        const [bs, bc] = frac(b.p.id);
        return (
          bs * ac - as * bc ||
          key(a.p.id) - key(b.p.id) ||
          (a.p.id < b.p.id ? -1 : 1)
        );
      })
      .map((x) => x.left);
    const seenCopy = new Map<string, number>();
    const vkey = vertices.map((id) => {
      const n = seenCopy.get(id) ?? 0;
      seenCopy.set(id, n + 1);
      return hash(`${seed}\u0000${round}\u0000i\u0000${id}\u0000${n}`);
    });
    const rightOrder = vertices
      .map((_, i) => i)
      .sort((a, b) => (vkey[a] as number) - (vkey[b] as number) || a - b);

    const { matching, signature } = rankMaximalMatching(
      { nLeft: eligible.length, nRight: vertices.length, edges },
      { priority: order, rightOrder },
    );
    if (matching.length === 0) break;

    const standingNow = standings();
    const matchedLeft = new Set(matching.map(([l]) => l));
    const assignments: Assignment[] = [];
    for (const [l, r] of matching) {
      const p = eligible[l] as Person;
      const itemId = vertices[r] as string;
      const isUnwanted = !(wantedRank.get(p.id) as Map<string, number>).has(
        itemId,
      );
      const rank = isUnwanted
        ? unwantedRank
        : ((wantedRank.get(p.id) as Map<string, number>).get(itemId) as number);
      assignments.push({ personId: p.id, itemId, rank, unwanted: isUnwanted });
    }
    assignments.sort(
      (a, b) =>
        input.people.findIndex((p) => p.id === a.personId) -
        input.people.findIndex((p) => p.id === b.personId),
    );
    const unmatched: Unmatched[] = [];
    eligible.forEach((p, l) => {
      if (matchedLeft.has(l)) return;
      unmatched.push({
        personId: p.id,
        reason: hasEdge.has(p.id) ? 'missedOut' : 'nothingAvailable',
      });
    });

    for (const a of assignments) {
      copies.set(a.itemId, (copies.get(a.itemId) as number) - 1);
      const mine = owned.get(a.personId) as Map<string, number>;
      mine.set(a.itemId, (mine.get(a.itemId) ?? 0) + 1);
      received.set(a.personId, (received.get(a.personId) as number) + 1);
      (byPerson[a.personId] as string[]).push(a.itemId);
      const h = history.get(a.personId) as { sum: number; count: number };
      h.sum += a.rank;
      h.count += 1;
    }
    for (const u of unmatched) {
      if (u.reason !== 'missedOut') continue;
      const h = history.get(u.personId) as { sum: number; count: number };
      h.sum += unwantedRank;
      h.count += 1;
    }
    rounds.push({
      round,
      assignments,
      signature,
      unmatched,
      standing: standingNow,
    });
  }

  return {
    seed,
    rounds,
    byPerson,
    leftover: itemOrder
      .filter((id) => (copies.get(id) as number) > 0)
      .map((id) => ({ itemId: id, copies: copies.get(id) as number })),
    finalStanding: standings(),
  };
}
