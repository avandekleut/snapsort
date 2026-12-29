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

  it.each([
    // An old base64url token: case and dashes matter.
    'Zk3vQ1x8n2Lw9sTq7YbHc4RpA6eUj0MfDgNoXiVtKaE',
    'aB-cD_eF-gH-iJ-kL-mN-pQ-rS-tU-vW-xY-z2-34',
    // Not a code: too short, too long, or a character codes don't use.
    'K7M3X-Q9TF',
    'K7M3X-Q9TFAB',
    'K7M3X-Q9TF0',
    'K7M3X-Q9TFl',
  ])('leaves %j as it is', (input) => {
    expect(normalizeInviteCode(input)).toBe(input);
  });

  it('shows codes in two halves and old tokens whole', () => {
    expect(formatInviteCode('k7m3xq9tfa')).toBe('k7m3x-q9tfa');
    expect(invitePath('k7m3xq9tfa')).toBe('/j/k7m3x-q9tfa');
    const old = 'Zk3vQ1x8n2Lw9sTq7YbHc4RpA6eUj0MfDgNoXiVtKaE';
    expect(formatInviteCode(old)).toBe(old);
    expect(invitePath(old)).toBe(`/j/${old}`);
  });
});
