import { describe, expect, it } from 'vitest';
import { startsFinish } from './finish';

const view = (done: boolean, again = false) => ({ done, again });

describe('startsFinish', () => {
  it('fires when the last item is placed', () => {
    expect(startsFinish(view(false), view(true))).toBe(true);
  });
  it('does not fire when the screen opens on a finished list', () => {
    expect(startsFinish(null, view(true))).toBe(false);
  });
  it('does not fire while still placing, or when undoing out of done', () => {
    expect(startsFinish(view(false), view(false))).toBe(false);
    expect(startsFinish(view(true), view(false))).toBe(false);
  });
  it('does not fire for a rank-again run finishing', () => {
    expect(startsFinish(view(false, true), view(true))).toBe(false);
  });
});
