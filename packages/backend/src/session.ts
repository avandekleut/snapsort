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
import { createUser } from './db/users';
import type { Db } from './db/client';

const COOKIE = 'sid';
const MAX_AGE = 400 * 24 * 60 * 60; // the longest browsers keep a cookie

export type SessionEnv = { Variables: { userId: string } };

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

/** Reads the session cookie, or makes an anonymous user and sets one. */
export function sessionMiddleware(
  config: Config,
  db: Db,
): MiddlewareHandler<SessionEnv> {
  return async (c, next) => {
    let userId = await readSessionUserId(c, config);
    if (!userId) {
      userId = (await createUser(db)).id;
      await startSession(c, config, userId);
    }
    c.set('userId', userId);
    await next();
  };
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
