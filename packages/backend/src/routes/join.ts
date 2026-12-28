import { Hono } from 'hono';
import type { JoinPreview } from 'shared';
import type { Deps } from '../deps';
import { getList } from '../db/lists';
import {
  findInvite,
  getMember,
  inviteStatus,
  joinWithInvite,
  listMembers,
} from '../db/members';
import { ensureUser, getUser } from '../db/users';
import { ApiError } from '../errors';
import { randomName } from '../names';
import type { SessionEnv } from '../session';

/**
 * The name someone gets on a list they join: their account name when they have
 * one and nobody on the list (owner included) already goes by it, otherwise a
 * random "Colour Animal". It is a copy: renaming on the list doesn't touch the
 * account.
 */
export function joinName(
  accountName: string | null | undefined,
  taken: ReadonlySet<string>,
): string {
  const lower = new Set([...taken].map((n) => n.toLowerCase()));
  if (accountName && !lower.has(accountName.toLowerCase())) return accountName;
  return randomName(taken);
}

const reasons = {
  disabled: 'This invite link has been turned off',
  expired: 'This invite link has expired',
  full: 'This invite link has reached its limit',
  used: 'This email invite has already been used',
} as const;

/** Opening and using an invite (`/join/<token>`). The link never signs anyone in. */
export function joinRoutes({ db }: Deps) {
  const none: JoinPreview = {
    status: 'invalid',
    list: null,
    joinMode: null,
    alreadyMember: false,
    needsEmail: false,
  };
  return new Hono<SessionEnv>()
    .get('/:token', async (c) => {
      const userId = c.get('userId');
      const invite = await findInvite(db, c.req.param('token'));
      const list = invite && (await getList(db, invite.listId));
      if (!invite || !list) return c.json(none);
      const [owner, user, member] = await Promise.all([
        getUser(db, list.ownerId),
        ensureUser(db, userId),
        list.ownerId === userId ? null : getMember(db, list.id, userId),
      ]);
      const alreadyMember = list.ownerId === userId || member !== null;
      const status = alreadyMember ? 'ok' : inviteStatus(invite, userId);
      const preview: JoinPreview = {
        status,
        // Only a usable invite shows the list (a turned-off one reveals nothing).
        list:
          status === 'ok'
            ? {
                id: list.id,
                name: list.name,
                itemCount: list.itemCount,
                ownerName: owner?.name ?? null,
              }
            : null,
        joinMode: list.settings.joinMode,
        alreadyMember,
        needsEmail:
          !alreadyMember && list.settings.joinMode === 'email' && !user.email,
      };
      return c.json(preview);
    })
    .post('/:token', async (c) => {
      const userId = c.get('userId');
      const invite = await findInvite(db, c.req.param('token'));
      const list = invite && (await getList(db, invite.listId));
      if (!invite || !list)
        throw new ApiError(
          409,
          'invite_unavailable',
          'This invite link isn’t valid',
        );
      if (list.ownerId === userId || (await getMember(db, list.id, userId)))
        return c.json({ listId: list.id, joined: false });
      const status = inviteStatus(invite, userId);
      if (status !== 'ok')
        throw new ApiError(409, 'invite_unavailable', reasons[status]);
      const user = await ensureUser(db, userId);
      if (list.settings.joinMode === 'email' && !user.email)
        throw new ApiError(
          409,
          'email_required',
          'Confirm your email address to join this list',
        );
      const taken = new Set(
        (await listMembers(db, list.id)).map((m) => m.name),
      );
      // The owner's name is shown too, so it counts as taken.
      const ownerName = (await getUser(db, list.ownerId))?.name;
      if (ownerName) taken.add(ownerName);
      const result = await joinWithInvite(
        db,
        invite,
        userId,
        joinName(user.name, taken),
      );
      if (result === 'joined' || result === 'already')
        return c.json({ listId: list.id, joined: result === 'joined' });
      throw new ApiError(
        409,
        'invite_unavailable',
        result === 'ok' ? 'This invite link isn’t valid' : reasons[result],
      );
    });
}
