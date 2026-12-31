import { describe, expect, it } from 'vitest';
import {
  formatInviteCode,
  INVITE_ALPHABET,
  invitePath,
  normalizeInviteCode,
} from './invite-code';

describe('invite codes', () => {
  it('has 32 characters, none of them lookalikes', () => {
    expect(new Set(INVITE_ALPHABET).size).toBe(32);
    expect(INVITE_ALPHABET).not.toMatch(/[l1o0A-Z_-]/);
  });

  it.each([
    'k7m3xq9tfa',
    'k7m3x-q9tfa',
    'K7M3X Q9TFA',
    ' K7m3x-Q9tfa\n',
    'k7-m3-xq-9t-fa',
  ])('reads %j as the same code', (spelling) => {
    expect(normalizeInviteCode(spelling)).toBe('k7m3xq9tfa');
  });

  it('shows codes in two halves', () => {
    expect(formatInviteCode('k7m3xq9tfa')).toBe('k7m3x-q9tfa');
    expect(invitePath('k7m3xq9tfa')).toBe('/j/k7m3x-q9tfa');
  });
});
