/** How long after leaving the ranking screen its list page must not send the person straight back. */
export const LEFT_RANK_MS = 3000;

/**
 * Whether opening a list should go straight into the comparisons: only for
 * participants (owners always land on the list page), only part way through a
 * ranking (not before it starts, so "order them yourself" stays on offer, and
 * not once done), never in a rank-again run, and never right after leaving the
 * ranking screen (Back from it must stay on the list page), and not once the
 * draft is over and its results are shared with them (they should see that).
 */
export function autoEnters(s: {
  isOwner: boolean;
  started: boolean;
  done: boolean;
  again: boolean;
  justLeftRank: boolean;
  /** The owner has shared a draft run with this person. */
  resultsShared?: boolean;
}): boolean {
  return (
    !s.isOwner &&
    s.started &&
    !s.done &&
    !s.again &&
    !s.justLeftRank &&
    !s.resultsShared
  );
}
