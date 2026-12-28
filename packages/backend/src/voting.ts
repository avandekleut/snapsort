import {
  ballotHasVotes,
  ballotOf,
  countsInVoting,
  personProgress,
  reconcileRankingState,
  schulze,
  type Ballot,
  type DraftRun,
  type GroupRanking,
} from 'shared';
import type { Candidate } from './draft';

/** More items than this is refused for a voting run: the ranking costs the cube of the count. */
export const MAX_VOTING_ITEMS = 300;

export interface VoterSnapshot {
  userId: string;
  name: string;
  /** The saved ranking's version and time, to see later who changed it. */
  version: number;
  updatedAt: string;
  ballot: Ballot;
  /** Set by the route when they have left the list since. */
  gone?: 'removed' | 'left';
}

/** Everything a voting run needs, so it can be redone exactly. */
export interface VotingSnapshot {
  people: VoterSnapshot[];
  items: { id: string; label: string }[];
}

/**
 * Who counts, and what their rankings decide. A ranking counts when it decides
 * at least one pair (a swipe-only start does), and is finished unless
 * `includeUnfinished` is on. Copies are ignored.
 */
export function pickVoters(
  candidates: Candidate[],
  itemIds: ReadonlySet<string>,
  includeUnfinished: boolean,
): { people: VoterSnapshot[]; leftOut: DraftRun['leftOut'] } {
  const people: VoterSnapshot[] = [];
  const leftOut: DraftRun['leftOut'] = [];
  for (const c of candidates) {
    const state = c.row
      ? reconcileRankingState(c.row.state, itemIds).state
      : null;
    const ballot = state ? ballotOf(state) : null;
    if (!c.row || !state || !ballot || !ballotHasVotes(ballot)) {
      leftOut.push({ userId: c.userId, name: c.name, reason: 'nothingPlaced' });
      continue;
    }
    if (!countsInVoting(personProgress(itemIds, state), includeUnfinished)) {
      leftOut.push({ userId: c.userId, name: c.name, reason: 'notFinished' });
      continue;
    }
    people.push({
      userId: c.userId,
      name: c.name,
      version: c.row.version,
      updatedAt: c.row.updatedAt,
      ballot,
    });
  }
  return { people, leftOut };
}

export interface VotingOutput {
  ranking: GroupRanking;
  condorcetWinner: string | null;
  swipeOnly: number;
}

/** The group ranking of a snapshot. The same snapshot always gives the same output. */
export function computeVoting(snapshot: VotingSnapshot): VotingOutput {
  const label = new Map(snapshot.items.map((i) => [i.id, i.label]));
  const result = schulze(
    snapshot.items.map((i) => i.id),
    snapshot.people.map((p) => p.ballot),
  );
  return {
    ranking: {
      order: result.order.map((o) => ({ ...o, label: label.get(o.id) ?? '' })),
      matrix: result.matrix,
    },
    condorcetWinner: result.condorcetWinner,
    swipeOnly: snapshot.people.filter((p) => p.ballot.ranked.length === 0)
      .length,
  };
}
