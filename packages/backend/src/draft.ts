import {
  allocate,
  giveLeftovers,
  type AllocationInput,
  type AllocationResult,
  type Assignment,
} from 'allocation';
import {
  countsInDraft,
  personProgress,
  reconcileRankingState,
  type DraftAssignment,
  type DraftLock,
  type DraftRun,
  type DraftSettings,
  type RankingState,
} from 'shared';

/** One person's ranking as the allocation reads it, plus what it was saved as. */
export interface SnapshotPerson {
  userId: string;
  name: string;
  /** The saved ranking's version and time, to see later who changed it. */
  version: number;
  updatedAt: string;
  /** Ranked item ids, best first. */
  ranked: string[];
  /** Items thrown out. Items in neither list count as unwanted. */
  unwanted: string[];
}

export interface SnapshotItem {
  id: string;
  label: string;
  copies: number;
}

/** Everything a run needs, so it can be redone exactly. */
export interface Snapshot {
  people: SnapshotPerson[];
  items: SnapshotItem[];
}

export interface Candidate {
  userId: string;
  name: string;
  /** Null: never saved a ranking. */
  row: { version: number; state: RankingState; updatedAt: string } | null;
}

/**
 * Who counts, and what they ranked. A finished ranking always counts; an
 * unfinished one only when `includeUnfinished` is on; someone who placed
 * nothing never does.
 */
export function pickPeople(
  candidates: Candidate[],
  itemIds: ReadonlySet<string>,
  includeUnfinished: boolean,
): { people: SnapshotPerson[]; leftOut: DraftRun['leftOut'] } {
  const people: SnapshotPerson[] = [];
  const leftOut: DraftRun['leftOut'] = [];
  for (const c of candidates) {
    const state = c.row
      ? reconcileRankingState(c.row.state, itemIds).state
      : null;
    const progress = personProgress(itemIds, state);
    if (!c.row || !state || !progress.placed) {
      leftOut.push({ userId: c.userId, name: c.name, reason: 'nothingPlaced' });
      continue;
    }
    if (!countsInDraft(progress, includeUnfinished)) {
      leftOut.push({ userId: c.userId, name: c.name, reason: 'notFinished' });
      continue;
    }
    people.push({
      userId: c.userId,
      name: c.name,
      version: c.row.version,
      updatedAt: c.row.updatedAt,
      ranked: state.sort.sorted,
      unwanted: state.notInterested,
    });
  }
  return { people, leftOut };
}

export interface DraftOutput {
  assignments: DraftAssignment[];
  /** Copies nobody got, by item. */
  leftover: { itemId: string; copies: number }[];
  /** Handing out the leftovers (as a last resort) would give someone something. */
  canHandOut: boolean;
}

export interface DraftOptions {
  locks?: DraftLock[];
  /** Give the leftovers out as a last resort, after the rounds. */
  handOut?: boolean;
}

function allocationInput(
  snapshot: Snapshot,
  settings: DraftSettings,
  seed: string,
  locks: DraftLock[],
): AllocationInput {
  return {
    people: snapshot.people.map((p) => ({
      id: p.userId,
      tiers: p.ranked.map((id) => [id]),
      unwanted: p.unwanted,
    })),
    items: snapshot.items.map((i) => ({ id: i.id, copies: i.copies })),
    settings: {
      itemsPerPerson:
        settings.items === 'one'
          ? 1
          : settings.items === 'upTo'
            ? settings.max
            : 'all',
      sameItemTwice: settings.sameItemTwice,
      unwanted: settings.unwanted,
      seed,
    },
    locks: locks.map((l) => ({ personId: l.userId, itemId: l.itemId })),
  };
}

function flatten(result: AllocationResult): DraftAssignment[] {
  const one = (a: Assignment, extra: Partial<DraftAssignment> = {}) => ({
    userId: a.personId,
    itemId: a.itemId,
    rank: a.rank,
    unwanted: a.unwanted,
    ...extra,
  });
  return [
    ...result.locked.map((a) => one(a, { locked: true })),
    ...result.rounds.flatMap((r) =>
      r.assignments.map((a) => one(a, r.leftovers ? { handedOut: true } : {})),
    ),
  ];
}

/**
 * Runs the allocation on a snapshot. The same snapshot, settings, seed and
 * locks always give the same output; no locks and no hand-out is the original
 * result, so unlocking everything returns to it.
 */
export function computeDraft(
  snapshot: Snapshot,
  settings: DraftSettings,
  seed: string,
  options: DraftOptions = {},
): DraftOutput {
  const input = allocationInput(snapshot, settings, seed, options.locks ?? []);
  const base = allocate(input);
  let result = base;
  let canHandOut = false;
  if (settings.unwanted === 'never' && base.leftover.length > 0) {
    const more = giveLeftovers(input, base);
    const gave = more.rounds.some((r) => r.leftovers);
    if (options.handOut) result = more;
    else canHandOut = gave;
  }
  return {
    assignments: flatten(result),
    leftover: result.leftover,
    canHandOut,
  };
}

/** How many items each person may get under these settings (null: no limit). */
function quotaOf(settings: DraftSettings): number | null {
  return settings.items === 'one'
    ? 1
    : settings.items === 'upTo'
      ? settings.max
      : null;
}

/**
 * Why a lock can't be added to the ones already kept, or null if it can.
 * Messages name the person and the item, for the owner to read.
 */
function lockProblem(
  snapshot: Snapshot,
  settings: DraftSettings,
  kept: DraftLock[],
  lock: DraftLock,
): string | null {
  const person = snapshot.people.find((p) => p.userId === lock.userId);
  const item = snapshot.items.find((i) => i.id === lock.itemId);
  if (!person) return 'is not in this draft';
  if (!item) return 'is not on the list any more';
  const mine = kept.filter((l) => l.userId === lock.userId);
  const quota = quotaOf(settings);
  if (quota !== null && mine.length >= quota)
    return `${person.name} already has ${quota === 1 ? 'their one item' : `all ${quota} of their items`} locked`;
  if (!settings.sameItemTwice && mine.some((l) => l.itemId === lock.itemId))
    return `${person.name} can't get ${item.label} twice`;
  const used = kept.filter((l) => l.itemId === lock.itemId).length;
  if (used >= item.copies)
    return `all ${item.copies} ${item.copies === 1 ? 'copy' : 'copies'} of ${item.label} are locked to other people`;
  return null;
}

/** The owner's new set of locks, checked all at once. Returns an error message or null. */
export function checkLocks(
  snapshot: Snapshot,
  settings: DraftSettings,
  locks: DraftLock[],
): string | null {
  const kept: DraftLock[] = [];
  for (const l of locks) {
    const why = lockProblem(snapshot, settings, kept, l);
    if (why) {
      const person = snapshot.people.find((p) => p.userId === l.userId);
      return why.startsWith('is ')
        ? `${person ? person.name : 'That person'} ${why}`
        : `Can't lock that: ${why}`;
    }
    kept.push(l);
  }
  return null;
}

/** Keeps the locks that are still valid for a new snapshot or settings, in order, and says why the others went. */
export function keepValidLocks(
  snapshot: Snapshot,
  settings: DraftSettings,
  locks: DraftLock[],
  names: Map<string, string>,
  labels: Map<string, string>,
): {
  kept: DraftLock[];
  dropped: { name: string; label: string; reason: string }[];
} {
  const kept: DraftLock[] = [];
  const dropped: { name: string; label: string; reason: string }[] = [];
  for (const l of locks) {
    const why = lockProblem(snapshot, settings, kept, l);
    if (!why) kept.push(l);
    else
      dropped.push({
        name: names.get(l.userId) ?? 'Someone',
        label: labels.get(l.itemId) ?? 'an item',
        reason: why.startsWith('is ') ? why : 'no room for it any more',
      });
  }
  return { kept, dropped };
}

/** How many got their first, second, later choice, or an unwanted item. */
export function countRun(output: DraftOutput): DraftRun['counts'] {
  const counts = {
    first: 0,
    second: 0,
    later: 0,
    unwanted: 0,
    assigned: output.assignments.length,
    leftover: output.leftover.reduce((n, l) => n + l.copies, 0),
  };
  for (const a of output.assignments) {
    if (a.unwanted) counts.unwanted++;
    else if (a.rank === 1) counts.first++;
    else if (a.rank === 2) counts.second++;
    else counts.later++;
  }
  return counts;
}
