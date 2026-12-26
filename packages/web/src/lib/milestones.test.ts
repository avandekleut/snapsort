import { describe, expect, it } from 'vitest';
import { milestonesFor, newlyFired } from './milestones';
import { estimateQuestions } from './insertion';

const ats = (n: number) => milestonesFor(n).map((m) => m.at);

describe('milestonesFor', () => {
  it('has none for short lists, halfway for medium, three for long', () => {
    expect(ats(99)).toEqual([]);
    expect(ats(100)).toEqual([50]);
    expect(ats(250)).toEqual([50]);
    expect(ats(251)).toEqual([25, 50, 75]);
  });
  it('matches the estimate: 60 items is long, 20 is short', () => {
    expect(ats(estimateQuestions(60))).toEqual([25, 50, 75]);
    expect(ats(estimateQuestions(20))).toEqual([]);
  });
});

describe('newlyFired', () => {
  it('fires a milestone when crossed', () => {
    const r = newlyFired(300, 0.24, 0.26, []);
    expect(r.show?.label).toBe('25%');
    expect(r.fired).toEqual([25]);
  });
  it('labels 50 as Halfway', () => {
    expect(newlyFired(300, 0.49, 0.5, [25]).show?.label).toBe('Halfway');
  });
  it('does not repeat one already fired (undo, then cross again)', () => {
    expect(newlyFired(300, 0.24, 0.26, [25])).toEqual({
      show: null,
      fired: [25],
    });
  });
  it('shows only the highest when a jump crosses two, and marks both', () => {
    const r = newlyFired(300, 0.2, 0.55, []);
    expect(r.show?.at).toBe(50);
    expect(r.fired).toEqual([25, 50]);
  });
  it('does nothing without a crossing or for short lists', () => {
    expect(newlyFired(300, 0.3, 0.4, []).show).toBeNull();
    expect(newlyFired(50, 0.1, 0.9, []).show).toBeNull();
  });
  it('uses only the milestones of the current size (list shrinks or grows)', () => {
    // A × shrinks a 300-comparison list below 250: only halfway remains.
    expect(newlyFired(240, 0.2, 0.3, []).show).toBeNull();
    expect(newlyFired(240, 0.4, 0.6, []).show?.at).toBe(50);
    // A list growing past 100 doesn't fire a milestone it merely sits beyond.
    expect(newlyFired(110, 0.6, 0.6, []).show).toBeNull();
  });
  it('does not fire when progress falls', () => {
    expect(newlyFired(300, 0.6, 0.4, []).show).toBeNull();
  });
});
