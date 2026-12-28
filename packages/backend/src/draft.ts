import {
  allocate,
  continueAllocation,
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
  type DraftStep,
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

interface SnapshotItem {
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
  /** Everyone is at their limit and "Hand out more" (one more each) would give someone something. */
  canHandMore: boolean;
  /** How many items each step gave, in step order. */
  gave: number[];
}

export interface DraftOptions {
  locks?: DraftLock[];
  /** Hand-outs after the rounds, oldest first (see `DraftStep`). */
  steps?: DraftStep[];
}

type Limit = number | 'all';

function limitOf(s: Pick<DraftSettings, 'items' | 'max'>): Limit {
  return s.items === 'one' ? 1 : s.items === 'upTo' ? s.max : 'all';
}

/** The items-per-person setting the run started with, before any "Hand out more". */
export function baseSettings(
  settings: DraftSettings,
  steps: DraftStep[],
): DraftSettings {
  const first = steps.find((s) => s.kind === 'more');
  return first?.from
    ? { ...settings, items: first.from.items, max: first.from.max }
    : settings;
}

function allocationInput(
  snapshot: Snapshot,
  settings: DraftSettings,
  seed: string,
  locks: DraftLock[],
  lockLimit: Limit = limitOf(settings),
): AllocationInput {
  return {
    people: snapshot.people.map((p) => ({
      id: p.userId,
      tiers: p.ranked.map((id) => [id]),
      unwanted: p.unwanted,
    })),
    items: snapshot.items.map((i) => ({ id: i.id, copies: i.copies })),
    settings: {
      itemsPerPerson: limitOf(settings),
      lockLimit,
      sameItemTwice: settings.sameItemTwice,
      unwanted: settings.unwanted,
      seed,
    },
    locks: locks.map((l) => ({ personId: l.userId, itemId: l.itemId })),
  };
}

function flatten(
  result: AllocationResult,
  stepOfRound: Map<number, DraftStep>,
): DraftAssignment[] {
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
      r.assignments.map((a) => {
        const step = stepOfRound.get(r.round);
        return one(
          a,
          step
            ? {
                step: step.id,
                ...(step.kind === 'lastResort' ? { handedOut: true } : {}),
              }
            : {},
        );
      }),
    ),
  ];
}

/**
 * Runs the allocation on a snapshot, then each hand-out step in order. The
 * same snapshot, settings, seed, locks and steps always give the same output;
 * no locks and no steps is the original result, and dropping the last step
 * gives back exactly the result before it. `settings` are the current ones
 * (after any "Hand out more").
 */
export function computeDraft(
  snapshot: Snapshot,
  settings: DraftSettings,
  seed: string,
  options: DraftOptions = {},
): DraftOutput {
  const steps = options.steps ?? [];
  const base = baseSettings(settings, steps);
  const input = allocationInput(
    snapshot,
    base,
    seed,
    options.locks ?? [],
    limitOf(settings),
  );
  let result = allocate(input);
  let quota = limitOf(base);
  const stepOfRound = new Map<number, DraftStep>();
  const gave: number[] = [];
  for (const step of steps) {
    const had = result.rounds.length;
    if (step.kind === 'more') {
      quota = step.to ? limitOf(step.to) : quota;
      result = continueAllocation(input, result, {
        itemsPerPerson: quota,
        kind: 'more',
      });
    } else
      result = continueAllocation(input, result, {
        itemsPerPerson: quota,
        kind: 'leftovers',
      });
    let n = 0;
    for (const r of result.rounds.slice(had)) {
      stepOfRound.set(r.round, step);
      n += r.assignments.length;
    }
    gave.push(n);
  }
  const left = result.leftover.length > 0;
  const gives = (r: AllocationResult) => r.rounds.length > result.rounds.length;
  const canHandOut =
    left &&
    settings.unwanted === 'never' &&
    gives(
      continueAllocation(input, result, {
        itemsPerPerson: quota,
        kind: 'leftovers',
      }),
    );
  const atLimit =
    typeof quota === 'number' &&
    snapshot.people.every(
      (p) => (result.byPerson[p.userId] ?? []).length >= quota,
    );
  const canHandMore =
    left &&
    atLimit &&
    typeof quota === 'number' &&
    quota < 100 &&
    gives(
      continueAllocation(input, result, {
        itemsPerPerson: quota + 1,
        kind: 'more',
      }),
    );
  return {
    assignments: flatten(result, stepOfRound),
    leftover: result.leftover,
    canHandOut,
    canHandMore,
    gave,
  };
}

/** The settings after "Hand out more" up to `limit` (a number of at least 2, or 'all'). */
export function settingsFor(
  settings: DraftSettings,
  limit: number | 'all',
): DraftSettings {
  return limit === 'all'
    ? { ...settings, items: 'all' }
    : { ...settings, items: 'upTo', max: limit };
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
    if (!why) kept.push({ userId: l.userId, itemId: l.itemId });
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
