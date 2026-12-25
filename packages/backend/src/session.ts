import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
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

/** Reads the session cookie, or makes an anonymous user and sets one. */
export function sessionMiddleware(
  config: Config,
  db: Db,
): MiddlewareHandler<SessionEnv> {
  return async (c, next) => {
    const value = await getSignedCookie(
      c,
      config.SESSION_SECRET,
      COOKIE,
      config.secureCookies ? 'host' : undefined,
    );
    let userId = typeof value === 'string' && value ? value : null;
    if (!userId) {
      userId = (await createUser(db)).id;
      await startSession(c, config, userId);
    }
    c.set('userId', userId);
    await next();
  };
}
