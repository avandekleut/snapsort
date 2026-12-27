/** How long taps on the results page are ignored after the ranking screen hands over to it. */
export const TAP_GUARD_MS = 400;
/** A click this soon after a drag ended is the drag's own release, not a tap. */
export const DRAG_RELEASE_MS = 300;

/** Whether a tap at `now` falls inside the guard window that began at `since` (null: none). */
export function tapBlocked(
  now: number,
  since: number | null,
  windowMs: number = TAP_GUARD_MS,
): boolean {
  return since !== null && now - since < windowMs;
}

let returnedAt: number | null = null;

/** Called when the ranking screen goes away: the last answer's extra taps must not land on the results page. */
export function markRankScreenLeft(now: number = performance.now()) {
  returnedAt = now;
}

export function resultsTapBlocked(now: number = performance.now()): boolean {
  return tapBlocked(now, returnedAt);
}

/** Whether the ranking screen went away less than `windowMs` ago. */
export function rankScreenLeftWithin(
  windowMs: number,
  now: number = performance.now(),
): boolean {
  return tapBlocked(now, returnedAt, windowMs);
}
