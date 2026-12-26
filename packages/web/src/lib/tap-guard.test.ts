import { describe, expect, it } from 'vitest';
import {
  markRankScreenLeft,
  resultsTapBlocked,
  tapBlocked,
  TAP_GUARD_MS,
} from './tap-guard';

describe('tapBlocked', () => {
  it('never blocks when nothing started a window', () => {
    expect(tapBlocked(1000, null)).toBe(false);
  });
  it('blocks inside the window and lets taps through after it', () => {
    expect(tapBlocked(1000, 1000)).toBe(true);
    expect(tapBlocked(1000 + TAP_GUARD_MS - 1, 1000)).toBe(true);
    expect(tapBlocked(1000 + TAP_GUARD_MS, 1000)).toBe(false);
  });
  it('takes a custom window', () => {
    expect(tapBlocked(1250, 1000, 300)).toBe(true);
    expect(tapBlocked(1300, 1000, 300)).toBe(false);
  });
});

describe('resultsTapBlocked', () => {
  it('blocks right after the ranking screen leaves', () => {
    markRankScreenLeft(5000);
    expect(resultsTapBlocked(5100)).toBe(true);
    expect(resultsTapBlocked(5400)).toBe(false);
  });
});
