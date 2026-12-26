import { Hono } from 'hono';
import { deleteAccount } from '../db/account';
import type { Deps } from '../deps';
import { endSession, type SessionEnv } from '../session';

/** `DELETE /me`: delete the account and all it owns, and sign the browser out. */
export function meRoutes({ db, storage, config }: Deps) {
  return new Hono<SessionEnv>().delete('/', async (c) => {
    await deleteAccount(db, storage, c.get('userId'));
    endSession(c, config);
    return c.json({ ok: true });
  });
}
