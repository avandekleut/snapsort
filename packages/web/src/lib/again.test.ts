import { describe, expect, it } from 'vitest';
import { againText } from './again';
import { remaining, start, answer, rankAgain, question } from 'shared';

describe('againText', () => {
  it('names one item and counts several', () => {
    expect(againText(['Cherry'], 6)).toBe(
      'Ranking Cherry again: about 6 questions',
    );
    expect(againText(['a', 'b', 'c'], 18)).toBe(
      'Ranking 3 again: about 18 questions',
    );
    expect(againText(['a'], 1)).toBe('Ranking a again: about 1 question');
  });

  it('uses the worst-case questions left in the run', () => {
    const ids = Array.from({ length: 64 }, (_, i) => `i${i}`);
    let s = start(ids);
    while (question(s)) s = answer(s, 'current');
    const run = rankAgain(s, ['i5']);
    expect(remaining(run)).toBe(6); // log2(64) over 63 ranked items
    const three = rankAgain(s, ['i1', 'i2', 'i3']);
    // 61, 62, 63 ranked items: 6 + 6 + 6
    expect(remaining(three)).toBe(18);
  });
});
