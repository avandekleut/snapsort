import { allocate } from 'allocation';
import {
  personProgress,
  reconcileRankingState,
  type DraftAssignment,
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
    if (!c.row || !state || state.sort.sorted.length === 0) {
      leftOut.push({ userId: c.userId, name: c.name, reason: 'nothingPlaced' });
      continue;
    }
    const done = personProgress(itemIds, state).done;
    if (!done && !includeUnfinished) {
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
}

/** Runs the allocation on a snapshot. The same snapshot, settings and seed always give the same output. */
export function computeDraft(
  snapshot: Snapshot,
  settings: DraftSettings,
  seed: string,
): DraftOutput {
  const result = allocate({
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
  });
  return {
    assignments: result.rounds.flatMap((r) =>
      r.assignments.map((a) => ({
        userId: a.personId,
        itemId: a.itemId,
        rank: a.rank,
        unwanted: a.unwanted,
      })),
    ),
    leftover: result.leftover,
  };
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
