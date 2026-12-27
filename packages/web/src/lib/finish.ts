/** How long the "All ranked" moment shows before the results page. */
export const FINISH_MS = 1000;

/** What the compare screen last saw, to tell a real finish from a visit. */
export interface FinishView {
  done: boolean;
  /** In a rank-again run (it has its own finish). */
  again: boolean;
}

/**
 * Whether the screen just went from placing items to everything ranked, so the
 * "All ranked" moment should show. Not for opening an already-ranked list, nor
 * for finishing a rank-again run.
 */
export function startsFinish(prev: FinishView | null, next: FinishView) {
  return prev !== null && !prev.done && next.done && !prev.again;
}
