import { INVITE_ALPHABET, normalizeInviteCode } from 'shared';
import { describe, expect, it } from 'vitest';
import { newInviteCode } from './ids';

describe('newInviteCode', () => {
  const codes = Array.from({ length: 2000 }, newInviteCode);

  it('is 10 characters of the invite alphabet, already normalised', () => {
    const format = new RegExp(`^[${INVITE_ALPHABET}]{10}$`);
    for (const code of codes) {
      expect(code).toMatch(format);
      expect(normalizeInviteCode(code)).toBe(code);
    }
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('uses the whole alphabet', () => {
    expect(new Set(codes.join('')).size).toBe(INVITE_ALPHABET.length);
  });
});
