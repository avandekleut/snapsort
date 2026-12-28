import type { Config } from '../config';
import { hmac, safeEqual } from '../ids';

/**
 * The one-click "Stop emails about this list" link carries a signed token for
 * one person on one list. It needs no sign-in and never expires (an opt-out
 * link has to keep working), and it can't be forged without the session secret.
 */
export function stopToken(
  config: Pick<Config, 'SESSION_SECRET'>,
  listId: string,
  userId: string,
): string {
  const sig = hmac(config.SESSION_SECRET, `stop:${listId}:${userId}`).slice(
    0,
    32,
  );
  return `${listId}.${userId}.${sig}`;
}

/** The list and person a token is for, or null if it isn't one of ours. */
export function readStopToken(
  config: Pick<Config, 'SESSION_SECRET'>,
  token: string,
): { listId: string; userId: string } | null {
  const [listId, userId, sig, ...rest] = token.split('.');
  if (!listId || !userId || !sig || rest.length > 0) return null;
  return safeEqual(sig, stopToken(config, listId, userId).split('.')[2]!)
    ? { listId, userId }
    : null;
}
