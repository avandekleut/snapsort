import {
  createHash,
  createHmac,
  randomInt,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { INVITE_ALPHABET, INVITE_CODE_LENGTH } from 'shared';

/** 12 url-safe characters (72 random bits). */
export function newId(): string {
  return randomBytes(9).toString('base64url');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * An invite code, in its stored form (no dash). `randomInt` draws each
 * character from a CSPRNG without modulo bias.
 */
export function newInviteCode(): string {
  return Array.from(
    { length: INVITE_CODE_LENGTH },
    () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)],
  ).join('');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 8 random digits (about 26.6 bits), from a CSPRNG. */
export function newCode(): string {
  return String(randomInt(0, 100_000_000)).padStart(8, '0');
}

/** Keyed hash, so a leaked table can't be used to brute-force a short code. */
export function hmac(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

/** Equality that takes the same time wherever the strings differ. */
export function safeEqual(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}
