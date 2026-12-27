import { Hono } from 'hono';
import { updateMeSchema } from 'shared';
import { deleteAccount } from '../db/account';
import { ensureUser, setUserName } from '../db/users';
import type { Deps } from '../deps';
import { validate } from '../http';
import { endSession, type SessionEnv } from '../session';

/** `PATCH /me` sets the name shown to people you invite; `DELETE /me` deletes the account and all it owns. */
export function meRoutes({ db, storage, config }: Deps) {
  return new Hono<SessionEnv>()
    .patch('/', validate('json', updateMeSchema), async (c) => {
      const id = c.get('userId');
      await ensureUser(db, id);
      await setUserName(db, id, c.req.valid('json').name);
      return c.json({ ok: true });
    })
    .delete('/', async (c) => {
      await deleteAccount(db, storage, c.get('userId'));
      endSession(c, config);
      return c.json({ ok: true });
    });
}
