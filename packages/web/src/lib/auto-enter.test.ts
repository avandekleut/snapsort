import { describe, expect, it } from 'vitest';
import { autoEnters } from './auto-enter';

const base = {
  isOwner: false,
  started: true,
  done: false,
  again: false,
  justLeftRank: false,
};

describe('autoEnters', () => {
  it('sends a participant part way through straight in', () => {
    expect(autoEnters(base)).toBe(true);
  });
  it('never for owners', () => {
    expect(autoEnters({ ...base, isOwner: true })).toBe(false);
  });
  it('not before starting or once done', () => {
    expect(autoEnters({ ...base, started: false })).toBe(false);
    expect(autoEnters({ ...base, done: true })).toBe(false);
  });
  it('not in a rank-again run', () => {
    expect(autoEnters({ ...base, again: true })).toBe(false);
  });
  it('not right after leaving the ranking screen', () => {
    expect(autoEnters({ ...base, justLeftRank: true })).toBe(false);
  });
  it('not once the draft results are shared with them', () => {
    expect(autoEnters({ ...base, resultsShared: true })).toBe(false);
    expect(autoEnters({ ...base, resultsShared: false })).toBe(true);
  });
});
