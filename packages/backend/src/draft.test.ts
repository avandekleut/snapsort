import { describe, expect, it } from 'vitest';
import type { DraftSettings, DraftStep } from 'shared';
import {
  baseSettings,
  computeDraft,
  settingsFor,
  type Snapshot,
} from './draft';

const settings = (over: Partial<DraftSettings> = {}): DraftSettings => ({
  items: 'one',
  max: 3,
  unwanted: 'never',
  sameItemTwice: false,
  includeUnfinished: false,
  ...over,
});

const person = (userId: string, ranked: string[], unwanted: string[] = []) => ({
  userId,
  name: userId,
  version: 1,
  updatedAt: '2026-12-28T00:00:00.000Z',
  ranked,
  unwanted,
});

// Three people, plenty of copies: everyone gets their first pick and copies are left.
const snapshot = (): Snapshot => ({
  people: [
    person('u1', ['x', 'y', 'z']),
    person('u2', ['x', 'z', 'y']),
    person('u3', ['y', 'x', 'z']),
  ],
  items: [
    { id: 'x', label: 'X', copies: 4 },
    { id: 'y', label: 'Y', copies: 4 },
    { id: 'z', label: 'Z', copies: 4 },
  ],
});

const more = (
  id: string,
  from: DraftSettings,
  to: DraftSettings,
): DraftStep => ({
  id,
  kind: 'more',
  at: '2026-12-28T00:00:00.000Z',
  gave: 0,
  from: { items: from.items, max: from.max },
  to: { items: to.items, max: to.max },
});

describe('computeDraft: hand-out steps', () => {
  it('offers hand out more when everyone is at their limit and copies are left', () => {
    const out = computeDraft(snapshot(), settings(), 'seed');
    expect(out.assignments).toHaveLength(3);
    expect(out.canHandMore).toBe(true);
    // nobody has room, so a last-resort hand-out has nothing to give
    expect(out.canHandOut).toBe(false);
  });

  it('hand out more keeps everything already given and tags what it added', () => {
    const s0 = settings();
    const s1 = settingsFor(s0, 2);
    const before = computeDraft(snapshot(), s0, 'seed');
    const after = computeDraft(snapshot(), s1, 'seed', {
      steps: [more('s1', s0, s1)],
    });
    expect(after.assignments.slice(0, before.assignments.length)).toEqual(
      before.assignments,
    );
    const added = after.assignments.slice(before.assignments.length);
    expect(added).toHaveLength(3);
    expect(added.every((a) => a.step === 's1' && !a.handedOut)).toBe(true);
    expect(after.gave).toEqual([3]);
    expect(after.canHandMore).toBe(true);
  });

  it('removing the last step gives back exactly the result before it', () => {
    const s0 = settings();
    const s1 = settingsFor(s0, 2);
    const s2 = settingsFor(s1, 3);
    const steps = [more('s1', s0, s1), more('s2', s1, s2)];
    const two = computeDraft(snapshot(), s1, 'seed', {
      steps: steps.slice(0, 1),
    });
    const three = computeDraft(snapshot(), s2, 'seed', { steps });
    expect(three.assignments.slice(0, two.assignments.length)).toEqual(
      two.assignments,
    );
    // the run's settings go back with the step, so base and replay agree
    expect(baseSettings(s2, steps)).toEqual(s0);
    expect(baseSettings(s1, steps.slice(0, 1))).toEqual(s0);
    const original = computeDraft(snapshot(), s0, 'seed');
    expect(computeDraft(snapshot(), s0, 'seed', { steps: [] })).toEqual(
      original,
    );
  });

  it('a later rerun with the raised setting gives the same counts per person', () => {
    const s0 = settings();
    const s1 = settingsFor(s0, 2);
    const stepped = computeDraft(snapshot(), s1, 'seed', {
      steps: [more('s1', s0, s1)],
    });
    const rerun = computeDraft(snapshot(), s1, 'seed');
    // same seed and no locks: exactly the same
    expect(rerun.assignments.map(({ step: _s, ...a }) => a)).toEqual(
      stepped.assignments.map(({ step: _s, ...a }) => a),
    );
  });

  it('a lock on an item a step gave is allowed above the starting limit', () => {
    const s0 = settings();
    const s1 = settingsFor(s0, 2);
    const base = computeDraft(snapshot(), s0, 'seed', {});
    const first = base.assignments.find((a) => a.userId === 'u1')!.itemId;
    const other = ['x', 'y', 'z'].find((i) => i !== first)!;
    const out = computeDraft(snapshot(), s1, 'seed', {
      locks: [
        { userId: 'u1', itemId: first },
        { userId: 'u1', itemId: other, step: 's1' },
      ],
      steps: [more('s1', s0, s1)],
    });
    expect(
      out.assignments.filter((a) => a.userId === 'u1' && a.locked),
    ).toHaveLength(2);
  });

  it('hand them out is a step too, and does not offer hand out more when nobody wants what is left', () => {
    const snap: Snapshot = {
      people: [person('u1', ['x'], ['z']), person('u2', ['y'], ['z'])],
      items: [
        { id: 'x', label: 'X', copies: 1 },
        { id: 'y', label: 'Y', copies: 1 },
        { id: 'z', label: 'Z', copies: 3 },
      ],
    };
    const s = settings({ items: 'upTo', max: 3 });
    const out = computeDraft(snap, s, 'seed');
    expect(out.canHandOut).toBe(true);
    expect(out.canHandMore).toBe(false);
    const step: DraftStep = {
      id: 'h1',
      kind: 'lastResort',
      at: '2026-12-28T00:00:00.000Z',
      gave: 0,
    };
    const after = computeDraft(snap, s, 'seed', { steps: [step] });
    const added = after.assignments.slice(out.assignments.length);
    expect(added.length).toBeGreaterThan(0);
    expect(
      added.every((a) => a.step === 'h1' && a.handedOut && a.unwanted),
    ).toBe(true);
    expect(after.gave).toEqual([added.length]);
  });
});
