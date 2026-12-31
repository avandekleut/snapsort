import { reconcileRankingState, type Ballot } from 'shared';
import { pickPeople, type Candidate, type Snapshot } from './draft';
import { pickVoters, type VotingSnapshot } from './voting';

/**
 * Whether running again would read something different from a person's
 * ranking. A saved version alone says little: the app also saves a ranking
 * when nothing a run reads has moved (items added, then waiting to be
 * placed). Items deleted since are ignored on both sides.
 */
export type Stored =
  | { kind: 'draft'; snapshot: Snapshot; includeUnfinished: boolean }
  | { kind: 'voting'; snapshot: VotingSnapshot; includeUnfinished: boolean };

/** What a draft run reads. */
function draftInput(
  ranked: readonly string[],
  unwanted: readonly string[],
  ids: ReadonlySet<string>,
): string {
  return JSON.stringify([
    ranked.filter((id) => ids.has(id)),
    unwanted.filter((id) => ids.has(id)).sort(),
  ]);
}

/**
 * What a voting run reads. An item added since the run and not compared with
 * anything yet is left out: waiting to be placed is not an opinion.
 */
function votingInput(
  b: Ballot,
  ids: ReadonlySet<string>,
  atRun: ReadonlySet<string>,
): string {
  const has = (id: string) => ids.has(id);
  const p = b.placing;
  const narrowed = p && has(p.id) && (p.lo > 0 || p.hi < b.ranked.length);
  return JSON.stringify([
    b.ranked.filter(has),
    b.out.filter(has).sort(),
    b.waiting.filter((id) => has(id) && atRun.has(id)).sort(),
    narrowed
      ? [
          p.id,
          b.ranked.slice(0, p.lo).filter(has),
          b.ranked.slice(p.hi).filter(has),
        ]
      : null,
  ]);
}

export function rankingChanged(
  stored: Stored,
  candidate: Candidate,
  ids: ReadonlySet<string>,
): boolean {
  const { userId, row } = candidate;
  if (stored.kind === 'draft') {
    const then = stored.snapshot.people.find((p) => p.userId === userId);
    // Not counted then: it matters only if they would be now.
    if (!then)
      return (
        pickPeople([candidate], ids, stored.includeUnfinished).people.length > 0
      );
    const state = row ? reconcileRankingState(row.state, ids).state : null;
    return (
      draftInput(then.ranked, then.unwanted, ids) !==
      draftInput(state?.sort.sorted ?? [], state?.notInterested ?? [], ids)
    );
  }
  const then = stored.snapshot.people.find((p) => p.userId === userId);
  if (!then)
    return (
      pickVoters([candidate], ids, stored.includeUnfinished).people.length > 0
    );
  const now = pickVoters([candidate], ids, true).people[0];
  if (!now) return true;
  const atRun = new Set(stored.snapshot.items.map((i) => i.id));
  return (
    votingInput(then.ballot, ids, atRun) !== votingInput(now.ballot, ids, atRun)
  );
}
