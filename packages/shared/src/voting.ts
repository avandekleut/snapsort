/**
 * The cut of a group ranking for Pick one (the top 1) and Pick top N, and how
 * a tie at the cut-off is settled (see "Round mode: voting" in DESIGN.md).
 */
import type { SchulzeEntry } from './schulze';

/** How the owner settled a tie at one cut-off. Stored with the run. */
export interface TieResolution {
  /** The cut-off it settles: 1 for Pick one, N for Pick top N. */
  cut: number;
  /** The tied items it was made for. */
  tied: string[];
  /** The tied items that are in. */
  chosen: string[];
  /** Picked by the owner, drawn at random, or all of them included. */
  how: 'picked' | 'random' | 'all';
  /** The owner's name when they settled it. */
  by: string;
  at: string;
  /** The seed of a random draw. */
  seed?: string;
}

/** A tie across the cut-off: some of these items are in, the rest out. */
export interface OpenTie {
  ids: string[];
  /** The place they share. */
  place: number;
  /** How many of them fit inside the cut. */
  need: number;
}

export interface Cut {
  /** Items inside the cut, in order. Without a settlement, only those clear of the tie. */
  top: string[];
  /** A tie at the cut-off that is still to settle. */
  tie: OpenTie | null;
  /** The settlement applied, if any. */
  resolution: TieResolution | null;
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length &&
  [...a].sort().join('\n') === [...b].sort().join('\n');

/** The tie that straddles the cut-off, if any. */
export function tieAt(order: SchulzeEntry[], k: number): OpenTie | null {
  if (k < 1 || k >= order.length) return null;
  const last = order[k - 1]!;
  if (order[k]!.place !== last.place) return null;
  const ids = order.filter((o) => o.place === last.place).map((o) => o.id);
  return { ids, place: last.place, need: k - (last.place - 1) };
}

/** The first `k` of the order, with a tie at the cut-off left open or settled. */
export function cutOf(
  order: SchulzeEntry[],
  k: number,
  resolutions: TieResolution[],
): Cut {
  const tie = tieAt(order, k);
  if (!tie)
    return {
      top: order.slice(0, k).map((o) => o.id),
      tie: null,
      resolution: null,
    };
  const clear = order.filter((o) => o.place < tie.place).map((o) => o.id);
  const resolution =
    resolutions.find(
      (r) =>
        r.cut === k &&
        same(r.tied, tie.ids) &&
        tieChoices(tie, r.chosen, r.how),
    ) ?? null;
  if (!resolution) return { top: clear, tie, resolution: null };
  // Keep the group's own order among the chosen.
  const chosen = tie.ids.filter((id) => resolution.chosen.includes(id));
  return { top: [...clear, ...chosen], tie: null, resolution };
}

/** Whether `chosen` is a valid way to settle `tie`: `need` of them, or all (a longer shortlist). */
export function tieChoices(
  tie: OpenTie,
  chosen: readonly string[],
  how: TieResolution['how'] = 'picked',
): boolean {
  if (new Set(chosen).size !== chosen.length) return false;
  if (!chosen.every((id) => tie.ids.includes(id))) return false;
  return how === 'all'
    ? chosen.length === tie.ids.length
    : chosen.length === tie.need;
}

/** A seeded 32-bit generator (mulberry32) from any string. */
function generator(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` distinct members of `ids`, drawn with the seed: the same seed always draws the same. */
export function seededPick(
  ids: readonly string[],
  count: number,
  seed: string,
): string[] {
  const random = generator(seed);
  const pool = [...ids];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, count);
}
