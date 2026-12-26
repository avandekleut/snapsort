import { describe, expect, it } from 'vitest';
import { isTap } from './gesture';

describe('isTap', () => {
  it('is a tap when short and barely moved', () => {
    expect(isTap(0, 0, 90)).toBe(true);
    expect(isTap(3, -4, 299)).toBe(true);
  });
  it('is not a tap once it moves 8px or more', () => {
    expect(isTap(8, 0, 50)).toBe(false);
    expect(isTap(6, 6, 50)).toBe(false);
  });
  it('is not a tap when held too long', () => {
    expect(isTap(0, 0, 301)).toBe(false);
  });
});
