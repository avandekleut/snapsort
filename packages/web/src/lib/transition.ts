/**
 * How the compare screen moves between questions.
 *
 * Binary insertion asks about one item (the current one) several times in a
 * row against different opponents, so the current item keeps its card and its
 * side, and only the opponent changes.
 */

/** Which side (0 = first slot, 1 = second) the item being placed sits on. */
export function sideOf(currentId: string): 0 | 1 {
  // FNV-1a, then a murmur-style finaliser so the low bit is well mixed.
  let h = 0x811c9dc5;
  for (let i = 0; i < currentId.length; i++) {
    h = Math.imul(h ^ currentId.charCodeAt(i), 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h & 1) as 0 | 1;
}

export interface Shown {
  current: string;
  answered: number;
}

/**
 * - `fade`: nothing before it, or an undo across a placement.
 * - `slide`: same current item, new opponent: old one leaves left, new one
 *   arrives from the right.
 * - `slide-back`: undo within a run: the previous opponent returns from the left.
 * - `placed`: a new current item after the old one was placed.
 * - `drop`: the current item was thrown out with ×.
 */
export type TransitionKind =
  'fade' | 'slide' | 'slide-back' | 'placed' | 'drop';

export function transitionKind(
  prev: Shown | null,
  next: Shown,
): TransitionKind {
  if (!prev) return 'fade';
  const undone = next.answered < prev.answered;
  if (prev.current === next.current) return undone ? 'slide-back' : 'slide';
  return undone ? 'fade' : 'placed';
}
