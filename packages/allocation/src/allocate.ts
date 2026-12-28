import { rankMaximalMatching, type Edge } from './rankMaximal.js';

/** One person's ranking of the list. */
export interface Person {
  id: string;
  /**
   * Wanted items, best first. Each tier is a set of items they like equally.
   * A full strict ranking is a list of one-item tiers. An item missing from
   * both `tiers` and `unwanted` counts as unwanted (the shared bottom tier).
   * Item ids that aren't in `items` are ignored, but their tiers still count
   * for ranks.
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
  /**
   * Most locks one person may have. Default: `itemsPerPerson`. Higher when
   * earlier hand-outs raised the limit and the owner locked one of those items.
   */
  lockLimit?: number | 'all';
}

/**
 * "This person gets this item", set by an admin. Not tied to a round: the round
 * a person would get an item in is an output of the allocation, not something
 * an admin chooses, and everything else is re-allocated around the locks.
 */
export interface Lock {
  personId: string;
  itemId: string;
}

export interface AllocationInput {
  people: Person[];
  items: Item[];
  settings?: Settings;
  /** Locked assignments. Each uses one copy and counts toward the person's items and standing. */
  locks?: Lock[];
}

export interface Assignment {
  personId: string;
  itemId: string;
  /** 1-based tier of the item in the person's list; the unwanted tier is one below the longest list. */
  rank: number;
  unwanted: boolean;
  /** True on assignments that came from a lock (see `AllocationResult.locked`). */
  locked?: boolean;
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
  /** True on rounds added by `giveLeftovers`. */
  leftovers?: boolean;
}

export interface AllocationResult {
  seed: string;
  /** Locked assignments (all marked `locked: true`), made before round 1. */
  locked: Assignment[];
  rounds: Round[];
  /** Items each person got: locked ones first, then in round order. */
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

interface History {
  sum: number;
  count: number;
}

interface State {
  copies: Map<string, number>;
  itemOrder: string[];
  unwantedRank: number;
  wantedRank: Map<string, Map<string, number>>;
  owned: Map<string, Map<string, number>>;
  received: Map<string, number>;
  history: Map<string, History>;
  byPerson: Record<string, string[]>;
}

interface Config {
  seed: string;
  quota: number | 'all';
  lockQuota: number | 'all';
  sameItemTwice: boolean;
}

function configOf(input: AllocationInput, seed?: string): Config {
  const settings = input.settings ?? {};
  const quota = settings.itemsPerPerson ?? 1;
  if (quota !== 'all' && (!Number.isInteger(quota) || quota < 1))
    throw new Error('itemsPerPerson must be a whole number >= 1, or "all"');
  return {
    seed:
      seed ?? String(settings.seed ?? Math.random().toString(16).slice(2, 10)),
    quota,
    lockQuota: settings.lockLimit ?? quota,
    sameItemTwice: settings.sameItemTwice ?? false,
  };
}

function setup(input: AllocationInput): State {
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
  const maxTiers = input.people.reduce(
    (m, p) => Math.max(m, p.tiers.length),
    0,
  );
  // tier rank (1-based) of each wanted item for each person. Anything else is
  // unwanted: thrown out or unlisted.
  const wantedRank = new Map<string, Map<string, number>>();
  for (const p of input.people) {
    const un = new Set(p.unwanted ?? []);
    const m = new Map<string, number>();
    p.tiers.forEach((tier, k) => {
      for (const id of tier) if (!un.has(id) && !m.has(id)) m.set(id, k + 1);
    });
    wantedRank.set(p.id, m);
  }
  return {
    copies,
    itemOrder: input.items.map((i) => i.id),
    unwantedRank: maxTiers + 1,
    wantedRank,
    owned: new Map(input.people.map((p) => [p.id, new Map()])),
    received: new Map(input.people.map((p) => [p.id, 0])),
    history: new Map(input.people.map((p) => [p.id, { sum: 0, count: 0 }])),
    byPerson: Object.fromEntries(input.people.map((p) => [p.id, []])),
  };
}

function give(state: State, a: Assignment): void {
  const left = state.copies.get(a.itemId);
  if (left === undefined || left < 1)
    throw new Error(`item ${a.itemId} has no copy left for ${a.personId}`);
  state.copies.set(a.itemId, left - 1);
  const mine = state.owned.get(a.personId) as Map<string, number>;
  mine.set(a.itemId, (mine.get(a.itemId) ?? 0) + 1);
  state.received.set(
    a.personId,
    (state.received.get(a.personId) as number) + 1,
  );
  (state.byPerson[a.personId] as string[]).push(a.itemId);
  const h = state.history.get(a.personId) as History;
  h.sum += a.rank;
  h.count += 1;
}

function missOut(state: State, personId: string): void {
  const h = state.history.get(personId) as History;
  h.sum += state.unwantedRank;
  h.count += 1;
}

/** Checks the locks and turns them into assignments, in a canonical order. */
function lockAssignments(
  input: AllocationInput,
  state: State,
  cfg: Config,
): Assignment[] {
  const locks = input.locks ?? [];
  const personIdx = new Map(input.people.map((p, i) => [p.id, i]));
  const perItem = new Map<string, number>();
  const perPerson = new Map<string, number>();
  const pairs = new Set<string>();
  for (const l of locks) {
    if (!personIdx.has(l.personId))
      throw new Error(`lock: unknown person ${l.personId}`);
    if (!state.copies.has(l.itemId))
      throw new Error(`lock: unknown item ${l.itemId}`);
    const pair = `${l.personId}\u0000${l.itemId}`;
    if (!cfg.sameItemTwice && pairs.has(pair))
      throw new Error(
        `lock: person ${l.personId} is locked to item ${l.itemId} twice but sameItemTwice is off`,
      );
    pairs.add(pair);
    perItem.set(l.itemId, (perItem.get(l.itemId) ?? 0) + 1);
    perPerson.set(l.personId, (perPerson.get(l.personId) ?? 0) + 1);
  }
  for (const [id, n] of perItem) {
    const c = state.copies.get(id) as number;
    if (n > c)
      throw new Error(
        `lock: item ${id} has ${c} ${c === 1 ? 'copy' : 'copies'} but ${n} locks`,
      );
  }
  if (cfg.lockQuota !== 'all')
    for (const [id, n] of perPerson)
      if (n > cfg.lockQuota)
        throw new Error(
          `lock: person ${id} has ${n} locks but itemsPerPerson is ${cfg.lockQuota}`,
        );
  const out = [...locks]
    .sort(
      (a, b) =>
        (personIdx.get(a.personId) as number) -
          (personIdx.get(b.personId) as number) ||
        (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0),
    )
    .map((l): Assignment => {
      const rank = (
        state.wantedRank.get(l.personId) as Map<string, number>
      ).get(l.itemId);
      return {
        personId: l.personId,
        itemId: l.itemId,
        rank: rank ?? state.unwantedRank,
        unwanted: rank === undefined,
        locked: true,
      };
    });
  for (const a of out) give(state, a);
  return out;
}

interface RunOptions {
  lastResort: boolean;
  quota: number | 'all';
  startRound: number;
  /** Stop after `quota` rounds (the first run). Leftover runs go on while anyone has room. */
  boundByQuota: boolean;
  leftovers: boolean;
}

function runRounds(
  input: AllocationInput,
  state: State,
  cfg: Config,
  opts: RunOptions,
): Round[] {
  const { seed, sameItemTwice } = cfg;
  const { quota, lastResort } = opts;
  const { copies, itemOrder, wantedRank, owned, received, history } = state;
  const unwantedRank = state.unwantedRank;
  const standing = (id: string): number | null => {
    const h = history.get(id) as History;
    return h.count === 0 ? null : h.sum / h.count;
  };
  const standings = (): Record<string, number | null> =>
    Object.fromEntries(input.people.map((p) => [p.id, standing(p.id)]));

  const rounds: Round[] = [];
  for (let round = opts.startRound; ; round++) {
    if (opts.boundByQuota && quota !== 'all' && round > quota) break;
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
      const mine = owned.get(p.id) as Map<string, number>;
      vertices.forEach((id, right) => {
        if (!sameItemTwice && mine.has(id)) return;
        const w = wanted.get(id);
        if (w !== undefined) edges.push({ left, right, rank: w });
        else if (lastResort) edges.push({ left, right, rank: unwantedRank });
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
      const h = history.get(id) as History;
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
      const w = (wantedRank.get(p.id) as Map<string, number>).get(itemId);
      assignments.push({
        personId: p.id,
        itemId,
        rank: w ?? unwantedRank,
        unwanted: w === undefined,
      });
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

    for (const a of assignments) give(state, a);
    for (const u of unmatched)
      if (u.reason === 'missedOut') missOut(state, u.personId);
    const r: Round = {
      round,
      assignments,
      signature,
      unmatched,
      standing: standingNow,
    };
    if (opts.leftovers) r.leftovers = true;
    rounds.push(r);
  }
  return rounds;
}

function finish(
  input: AllocationInput,
  state: State,
  seed: string,
  locked: Assignment[],
  rounds: Round[],
): AllocationResult {
  return {
    seed,
    locked,
    rounds,
    byPerson: state.byPerson,
    leftover: state.itemOrder
      .filter((id) => (state.copies.get(id) as number) > 0)
      .map((id) => ({ itemId: id, copies: state.copies.get(id) as number })),
    finalStanding: Object.fromEntries(
      input.people.map((p) => {
        const h = state.history.get(p.id) as History;
        return [p.id, h.count === 0 ? null : h.sum / h.count];
      }),
    ),
  };
}

/**
 * Allocates. With `input.locks`, the locked assignments are made first (they
 * use a copy, count toward the person's items and standing) and everything else
 * is allocated around them by the same rounds and tie-break. The same input,
 * seed and locks always give the same result; no locks gives the same result
 * as an input without the field.
 */
export function allocate(input: AllocationInput): AllocationResult {
  const cfg = configOf(input);
  const state = setup(input);
  const locked = lockAssignments(input, state, cfg);
  const rounds = runRounds(input, state, cfg, {
    lastResort: input.settings?.unwanted === 'lastResort',
    quota: cfg.quota,
    startRound: 1,
    boundByQuota: true,
    leftovers: false,
  });
  return finish(input, state, cfg.seed, locked, rounds);
}

/**
 * Continues the rounds of `result` (made by `allocate(input)`, possibly
 * continued before) on the same snapshot, seed and standing. Earlier rounds are
 * kept exactly; new rounds follow them.
 *
 * - `kind: 'leftovers'` also allows unwanted items (the "Hand them out"
 *   step), with no round limit: it goes on while anyone has room. New rounds
 *   are marked `leftovers: true`.
 * - `kind: 'more'` is "Hand out more": the same rounds as before with a
 *   higher `itemsPerPerson` (unwanted items follow the input's setting), and
 *   it stops after round `itemsPerPerson`. For input without locks this is
 *   exactly what `allocate` gives with the higher limit.
 *
 * `options.itemsPerPerson` overrides the input's limit (default: the input's).
 */
export function continueAllocation(
  input: AllocationInput,
  result: AllocationResult,
  options: { itemsPerPerson?: number | 'all'; kind: 'leftovers' | 'more' },
): AllocationResult {
  const cfg = configOf(input, result.seed);
  const quota = options.itemsPerPerson ?? cfg.quota;
  if (quota !== 'all' && (!Number.isInteger(quota) || quota < 1))
    throw new Error('itemsPerPerson must be a whole number >= 1, or "all"');
  const state = setup(input);
  for (const a of result.locked) give(state, a);
  for (const round of result.rounds) {
    for (const a of round.assignments) give(state, a);
    for (const u of round.unmatched)
      if (u.reason === 'missedOut') missOut(state, u.personId);
  }
  const last = result.rounds[result.rounds.length - 1];
  const leftovers = options.kind === 'leftovers';
  const added = runRounds(input, state, cfg, {
    lastResort: leftovers || input.settings?.unwanted === 'lastResort',
    quota,
    startRound: (last?.round ?? 0) + 1,
    boundByQuota: !leftovers,
    leftovers,
  });
  return finish(input, state, cfg.seed, result.locked, [
    ...result.rounds,
    ...added,
  ]);
}

/**
 * Gives out the leftovers of `result` as a last resort: `continueAllocation`
 * with unwanted items allowed. It is not "rerun everything with lastResort"
 * (that would change the earlier rounds), and it respects `itemsPerPerson`:
 * people who are full get nothing. `options.itemsPerPerson` overrides the
 * quota. New rounds are marked `leftovers: true`; locks stay as they were.
 */
export function giveLeftovers(
  input: AllocationInput,
  result: AllocationResult,
  options: { itemsPerPerson?: number | 'all' } = {},
): AllocationResult {
  return continueAllocation(input, result, { ...options, kind: 'leftovers' });
}
