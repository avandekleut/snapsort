import { createHash, randomBytes } from 'node:crypto';

/** 12 url-safe characters (72 random bits). */
export function newId(): string {
  return randomBytes(9).toString('base64url');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
