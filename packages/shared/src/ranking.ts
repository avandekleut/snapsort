import { removeItem } from './insertion';
import type { RankingState } from './schemas';

/** The ids a state mentions as placed, waiting, thrown out or in a pass. */
function mentioned(state: RankingState): Set<string> {
  return new Set([
    ...state.sort.sorted,
    ...state.sort.pending,
    ...state.notInterested,
    ...(state.triage?.queue ?? []),
    ...(state.triage?.kept ?? []),
  ]);
}

/**
 * Checks a saved state against the list's items. Returns the first problem
 * found, or null. The schema has already checked shapes and sizes.
 */
export function validateRankingState(
  state: RankingState,
  itemIds: ReadonlySet<string>,
): string | null {
  const { sorted, pending, lo, hi } = state.sort;
  const seen = new Set<string>();
  for (const id of [...sorted, ...pending, ...state.notInterested]) {
    if (seen.has(id)) return `item ${id} appears more than once`;
    seen.add(id);
  }
  const all = [
    ...seen,
    ...(state.triage?.queue ?? []),
    ...(state.triage?.kept ?? []),
    ...(state.triage?.log.map((l) => l.id) ?? []),
  ];
  for (const id of all) {
    if (!itemIds.has(id)) return `item ${id} is not in this list`;
  }
  for (const id of [
    ...(state.triage?.queue ?? []),
    ...(state.triage?.kept ?? []),
  ]) {
    if (seen.has(id)) return `item ${id} is in the pass and also ranked`;
  }
  if (lo > hi || hi > sorted.length) return 'search range is outside the list';
  if (pending.length === 0 && (lo !== 0 || hi !== sorted.length)) {
    return 'a finished ranking has no search range';
  }
  return null;
}

/**
 * Brings a saved state in line with the list's current items: drops ids of
 * items deleted since, and reports items it doesn't mention (added since) for
 * the client to place. Pure and not saved: the next save writes it back.
 */
export function reconcileRankingState(
  state: RankingState,
  itemIds: ReadonlySet<string>,
): { state: RankingState; unplacedItemIds: string[] } {
  let sort = state.sort;
  for (const id of [...sort.sorted, ...sort.pending]) {
    if (!itemIds.has(id)) sort = removeItem(sort, id);
  }
  const keep = (id: string) => itemIds.has(id);
  const next: RankingState = {
    ...state,
    sort,
    notInterested: state.notInterested.filter(keep),
    triage: state.triage && {
      queue: state.triage.queue.filter(keep),
      kept: state.triage.kept.filter(keep),
      log: state.triage.log.filter((l) => keep(l.id)),
    },
  };
  const known = mentioned(next);
  return {
    state: next,
    unplacedItemIds: [...itemIds].filter((id) => !known.has(id)),
  };
}
