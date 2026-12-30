import { Hono, type Context } from 'hono';
import { LIMITS, type JoinPreview } from 'shared';
import type { Deps } from '../deps';
import { getList } from '../db/lists';
import {
  findInvite,
  getGone,
  getMember,
  inviteStatus,
  joinWithInvite,
  listIsFull,
} from '../db/members';
import {
  countHits,
  ensureUser,
  getEmailOwner,
  getUser,
  readHits,
} from '../db/users';
import { ApiError } from '../errors';
import { clientIp } from '../http';
import { claimEmailInvites, joinName, takenNames } from '../linked-invites';
import type { SessionEnv } from '../session';

const removedMessage = 'The list owner removed you from this list.';
const fullMessage = 'This list is full. Ask the list owner to make room.';

const reasons = {
  disabled: 'This invite link has been turned off',
  expired: 'This invite link has expired',
  full: 'This invite link has reached its limit',
  used: 'This email invite has already been used',
} as const;

/** Opening and using an invite (`/j/<code>` in the app). The link never signs anyone in. */
export function joinRoutes({ db }: Deps) {
  const none: JoinPreview = {
    status: 'invalid',
    list: null,
    joinMode: null,
    alreadyMember: false,
    needsEmail: false,
  };
  /**
   * For an email invite whose address has an account that isn't the one
   * opening it (and the opener has no email of their own): that account.
   */
  async function linkedAccount(
    invite: NonNullable<Awaited<ReturnType<typeof findInvite>>>,
    userId: string,
    openerEmail: string | null,
  ): Promise<string | null> {
    if (invite.kind !== 'email' || openerEmail) return null;
    const owner = await getEmailOwner(db, invite.address);
    return owner && owner !== userId ? owner : null;
  }

  /**
   * The invite and list a code opens, or null if there are none. Unknown codes
   * are counted per IP address; past the limit every lookup from it is refused,
   * good codes too, so guessing learns nothing.
   */
  async function lookUp(c: Context, code: string) {
    const scope = `join-miss:${clientIp(c)}`;
    const misses = await readHits(db, scope, LIMITS.joinMissSeconds);
    if (misses >= LIMITS.joinMisses)
      throw new ApiError(
        429,
        'rate_limited',
        'Too many tries. Wait a few minutes and try again.',
      );
    const invite = await findInvite(db, code);
    const list = invite && (await getList(db, invite.listId));
    if (invite && list) return { invite, list };
    await countHits(db, scope, 1, LIMITS.joinMissSeconds);
    return null;
  }

  return new Hono<SessionEnv>()
    .get('/:token', async (c) => {
      const userId = c.get('userId');
      const found = await lookUp(c, c.req.param('token'));
      if (!found) return c.json(none);
      const { invite, list } = found;
      const [owner, user, member] = await Promise.all([
        getUser(db, list.ownerId),
        ensureUser(db, userId),
        list.ownerId === userId ? null : getMember(db, list.id, userId),
      ]);
      const alreadyMember = list.ownerId === userId || member !== null;
      let status: JoinPreview['status'] = alreadyMember
        ? 'ok'
        : inviteStatus(invite, userId);
      // A link doesn't work for someone the owner removed (an email invite does).
      if (
        status === 'ok' &&
        !alreadyMember &&
        invite.kind === 'link' &&
        (await getGone(db, list.id, userId)) === 'removed'
      )
        status = 'removed';
      else if (
        status === 'ok' &&
        !alreadyMember &&
        (await listIsFull(db, list.id))
      )
        status = 'listFull';
      // An email invite to an address with an account joins that account: this
      // browser must sign in with the address to open the list.
      const linkedTo =
        status === 'ok' && !alreadyMember
          ? await linkedAccount(invite, userId, user.email)
          : null;
      const needsEmail =
        !linkedTo &&
        !alreadyMember &&
        list.settings.joinMode === 'email' &&
        !user.email;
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
        needsEmail,
        ...(linkedTo ? { signInRequired: true } : {}),
        // Whoever holds an email invite's code got it at this address.
        ...(invite.kind === 'email' &&
        status === 'ok' &&
        (needsEmail || linkedTo)
          ? { email: invite.address }
          : {}),
      };
      return c.json(preview);
    })
    .post('/:token', async (c) => {
      const userId = c.get('userId');
      const found = await lookUp(c, c.req.param('token'));
      if (!found)
        throw new ApiError(
          409,
          'invite_unavailable',
          'This invite link isn’t valid',
        );
      const { invite, list } = found;
      if (list.ownerId === userId || (await getMember(db, list.id, userId)))
        return c.json({ listId: list.id, joined: false });
      const status = inviteStatus(invite, userId);
      if (status !== 'ok')
        throw new ApiError(409, 'invite_unavailable', reasons[status]);
      if (
        invite.kind === 'link' &&
        (await getGone(db, list.id, userId)) === 'removed'
      )
        throw new ApiError(403, 'forbidden', removedMessage);
      const user = await ensureUser(db, userId);
      // The address has an account: the invite joins that account, and this
      // browser signs in with the address to open the list.
      const linkedId = await linkedAccount(invite, userId, user.email);
      if (linkedId) {
        const account = await getUser(db, linkedId);
        await claimEmailInvites(db, account!.id, account!.email);
        return c.json({
          listId: list.id,
          joined: false,
          signInRequired: true,
        });
      }
      if (list.settings.joinMode === 'email' && !user.email)
        throw new ApiError(
          409,
          'email_required',
          'Confirm your email address to join this list',
        );
      // The owner's name is shown too, so it counts as taken.
      const taken = await takenNames(db, list.id, list.ownerId);
      const result = await joinWithInvite(
        db,
        invite,
        userId,
        joinName(
          (invite.kind === 'email' && invite.byName) || user.name,
          taken,
        ),
      );
      if (result === 'joined' || result === 'already')
        return c.json({ listId: list.id, joined: result === 'joined' });
      if (result === 'removed')
        throw new ApiError(403, 'forbidden', removedMessage);
      if (result === 'listFull')
        throw new ApiError(409, 'limit_reached', fullMessage);
      throw new ApiError(
        409,
        'invite_unavailable',
        result === 'ok' ? 'This invite link isn’t valid' : reasons[result],
      );
    });
}
