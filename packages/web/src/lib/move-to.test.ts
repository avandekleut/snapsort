import { describe, expect, it } from 'vitest';
import { parseMoveTo } from './move-to';

describe('parseMoveTo', () => {
  it('accepts the whole range and returns a zero-based index', () => {
    expect(parseMoveTo('1', 10)).toEqual({ ok: true, index: 0 });
    expect(parseMoveTo(' 10 ', 10)).toEqual({ ok: true, index: 9 });
  });
  it('rejects out of range', () => {
    expect(parseMoveTo('0', 10).ok).toBe(false);
    expect(parseMoveTo('11', 10)).toEqual({
      ok: false,
      error: 'Pick a number from 1 to 10',
    });
  });
  it('rejects empty, fractional, negative and non-numeric text', () => {
    for (const text of ['', ' ', '2.5', '-3', 'abc', '1e1'])
      expect(parseMoveTo(text, 10).ok).toBe(false);
  });
});
