/**
 * Progress milestones for long rankings: a brief glow and label as the bar
 * passes 25%, 50% ("Halfway") and 75%. Short lists have none.
 */

export interface Milestone {
  /** Percent of the way through, 25, 50 or 75. */
  at: number;
  label: string;
}

/** Estimated comparisons below which a list has no milestones. */
export const MILESTONES_FROM = 100;
/** From here up it has three milestones; between the two, only halfway. */
export const MILESTONES_THREE_FROM = 250;

const HALFWAY: Milestone = { at: 50, label: 'Halfway' };
const QUARTER: Milestone = { at: 25, label: '25%' };
const THREE_QUARTERS: Milestone = { at: 75, label: '75%' };

/** The milestones for a list needing about `comparisons` questions. */
export function milestonesFor(comparisons: number): Milestone[] {
  if (comparisons < MILESTONES_FROM) return [];
  if (comparisons <= MILESTONES_THREE_FROM) return [HALFWAY];
  return [QUARTER, HALFWAY, THREE_QUARTERS];
}

/**
 * Milestones crossed going from progress `before` to `after` (both 0..1,
 * each measured on its own list size) that haven't fired yet. `show` is the
 * highest of them, the one to announce; `fired` is the new fired set, with
 * every crossed milestone marked so none repeats.
 */
export function newlyFired(
  comparisons: number,
  before: number,
  after: number,
  fired: readonly number[],
): { show: Milestone | null; fired: number[] } {
  const crossed = milestonesFor(comparisons).filter(
    (m) =>
      !fired.includes(m.at) && before * 100 < m.at && after * 100 >= m.at,
  );
  return {
    show: crossed.at(-1) ?? null,
    fired: crossed.length ? [...fired, ...crossed.map((m) => m.at)] : [...fired],
  };
}

/** The label for a milestone percent. */
export function milestoneLabel(at: number): string {
  return at === 50 ? HALFWAY.label : `${at}%`;
}
