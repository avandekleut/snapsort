/** A press that moves less than this many pixels is not the start of a swipe. */
export const TAP_MOVE = 8;
/** ...and one that lasts longer than this many milliseconds is a hold. */
export const TAP_TIME = 300;

/**
 * Tell a tap (opens the detail view) from the start of a swipe: the pointer
 * moved under `TAP_MOVE` pixels and was released within `TAP_TIME` ms.
 */
export function isTap(dx: number, dy: number, ms: number): boolean {
  return Math.hypot(dx, dy) < TAP_MOVE && ms <= TAP_TIME;
}
