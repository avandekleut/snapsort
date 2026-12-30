import type { Context, MiddlewareHandler } from 'hono';
import {
  deleteCookie,
  getCookie,
  getSignedCookie,
  setCookie,
  setSignedCookie,
} from 'hono/cookie';
import { LIMITS } from 'shared';
import { newToken } from './ids';
import type { Config } from './config';
import { countHit, createUser } from './db/users';
import type { Db } from './db/client';
import { ApiError, notFound } from './errors';
import { clientIp, ipBucket } from './http';

const COOKIE = 'sid';
const MAX_AGE = 400 * 24 * 60 * 60; // the longest browsers keep a cookie

export type SessionEnv = { Variables: { sessionUserId: string | null } };

/**
 * The session is the user id, signed with HMAC-SHA256 (Hono's signed cookie).
 * Nothing is stored for it, so a request costs no database read. httpOnly (no
 * script access), Secure and the `__Host-` prefix over https, SameSite=Lax.
 */
function cookieOptions(config: Config) {
  return {
    httpOnly: true,
    sameSite: 'Lax' as const,
    path: '/',
    maxAge: MAX_AGE,
    ...(config.secureCookies ? { secure: true, prefix: 'host' as const } : {}),
  };
}

export async function startSession(
  c: Context,
  config: Config,
  userId: string,
): Promise<void> {
  await setSignedCookie(
    c,
    COOKIE,
    userId,
    config.SESSION_SECRET,
    cookieOptions(config),
  );
}

export function endSession(c: Context, config: Config): void {
  deleteCookie(c, COOKIE, {
    path: '/',
    ...(config.secureCookies ? { secure: true, prefix: 'host' as const } : {}),
  });
}

/** The user id in the browser's session cookie, if it has a valid one. */
export async function readSessionUserId(
  c: Context,
  config: Config,
): Promise<string | null> {
  const value = await getSignedCookie(
    c,
    config.SESSION_SECRET,
    COOKIE,
    config.secureCookies ? 'host' : undefined,
  );
  return typeof value === 'string' && value ? value : null;
}

/** Reads the session cookie. Never makes a user: see `guestUserId`. */
export function sessionMiddleware(
  config: Config,
): MiddlewareHandler<SessionEnv> {
  return async (c, next) => {
    c.set('sessionUserId', await readSessionUserId(c, config));
    await next();
  };
}

/**
 * The session's user id, for anything about an existing list: with no session
 * there is no list this person could see, so it is the same 404 as a stranger.
 */
export function userOf(c: Context<SessionEnv>): string {
  const id = c.get('sessionUserId');
  if (!id) throw notFound('List not found');
  return id;
}

/**
 * The session's user id, making a guest (and setting the cookie) if there is
 * none. Only for writes that need a user. New guests are limited per IP
 * address, loosely: a class behind one address must not be stopped.
 */
export async function guestUserId(
  c: Context<SessionEnv>,
  config: Config,
  db: Db,
): Promise<string> {
  const existing = c.get('sessionUserId');
  if (existing) return existing;
  const scope = `guest:${ipBucket(clientIp(c))}`;
  if ((await countHit(db, scope)) > config.GUESTS_PER_HOUR)
    throw new ApiError(
      429,
      'rate_limited',
      'Too many new visitors from your network. Try again in an hour.',
    );
  const { id } = await createUser(db);
  await startSession(c, config, id);
  c.set('sessionUserId', id);
  return id;
}

const BINDER = 'lb';
const BINDER_PATH = '/api/auth';

/**
 * The binding cookie ties a magic link to the browser that asked for it. It is
 * a random value (only its hash goes in the table), httpOnly, SameSite=Lax so
 * it still arrives when the link is opened from an email, short-lived, and
 * scoped to /api/auth. It is separate from `sid`, which changes at sign-in.
 */
const binderOptions = (config: Config) => ({
  httpOnly: true,
  sameSite: 'Lax' as const,
  path: BINDER_PATH,
  maxAge: LIMITS.linkMinutes * 60,
  ...(config.secureCookies ? { secure: true, prefix: 'secure' as const } : {}),
});

/** The binding cookie's value, if the browser has a plausible one. */
export function readBinder(c: Context, config: Config): string | undefined {
  const value = getCookie(
    c,
    BINDER,
    config.secureCookies ? 'secure' : undefined,
  );
  return value && value.length >= 20 && value.length <= 100 ? value : undefined;
}

/** Keeps the browser's binding value (so earlier links still work) or makes one; returns it. */
export function setBinder(c: Context, config: Config): string {
  const value = readBinder(c, config) ?? newToken();
  setCookie(c, BINDER, value, binderOptions(config));
  return value;
}

export function clearBinder(c: Context, config: Config): void {
  deleteCookie(c, BINDER, {
    path: BINDER_PATH,
    ...(config.secureCookies
      ? { secure: true, prefix: 'secure' as const }
      : {}),
  });
}
