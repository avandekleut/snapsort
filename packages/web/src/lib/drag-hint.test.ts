import { describe, expect, it } from 'vitest';
import { hintDone, hintText, markHintDone } from './drag-hint';

function fakeStore(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
}

describe('drag hint', () => {
  it('shows until marked done, then stays done', () => {
    const store = fakeStore();
    expect(hintDone(store)).toBe(false);
    markHintDone(store);
    expect(hintDone(store)).toBe(true);
  });
  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
    };
    expect(hintDone(broken)).toBe(false);
    expect(() => markHintDone(broken)).not.toThrow();
  });
  it('words the hint for touch and mouse', () => {
    expect(hintText(true)).toBe(
      'Tap an item for options, hold and drag to reorder',
    );
    expect(hintText(false)).toBe('Click an item for options, drag to reorder');
    expect(hintText(true, false)).toBe('Hold and drag a row to reorder');
    expect(hintText(false, false)).toBe('Drag a row to reorder');
  });
});
