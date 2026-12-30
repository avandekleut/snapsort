import { Hono } from 'hono';
import {
  createInviteLinkSchema,
  emailSchema,
  LIMITS,
  patchInviteLinkSchema,
  personProgress,
  renameMemberSchema,
  sendEmailInvitesSchema,
  type EmailInviteResult,
  type People,
  invitePath,
} from 'shared';
import { requireAccess, requireList } from '../access';
import type { Deps } from '../deps';
import { getItem, getItemIds } from '../db/lists';
import {
  createInviteLink,
  deleteEmailInvite,
  getInviteLink,
  getMember,
  leaveList,
  listEmailInvites,
  listInviteLinks,
  listMembers,
  patchInviteLink,
  relabelMembersOfLink,
  progressByUser,
  putEmailInvite,
  removeMember,
  removeMembersOfLink,
  renameMember,
  rerankItemForEveryone,
  deleteInviteLink,
} from '../db/members';
import {
  countHits,
  ensureDisplayName,
  ensureUser,
  getUser,
  peekHits,
} from '../db/users';
import { inviteEmail, oneLine } from '../email/templates';
import {
  SUPPRESSED_MESSAGE,
  SuppressedAddressError,
} from '../mail-suppression';
import { ApiError, notFound } from '../errors';
import { validate } from '../http';
import { newInviteCode, sha256 } from '../ids';
import { inviteCandidates, typedAddresses } from '../db/candidates';
import { addressHash } from '../db/members';
import type { SessionEnv } from '../session';

const DAY = 24 * 3600;

/** Times compare as strings in the table, so keep them in one format (UTC, with milliseconds). */
const normalizeTime = (t: string | null | undefined) =>
  t ? new Date(t).toISOString() : undefined;

/** Managing who is in a list (owner only), plus a member's own name. */
export function peopleRoutes(deps: Deps) {
  const { db, config, mailer } = deps;
  /** An invite not yet joined, found by the id the People response gives it. */
  async function pendingInvite(listId: string, inviteId: string) {
    const row = (await listEmailInvites(db, listId)).find(
      (i) => sha256(`row:${i.hash}`).slice(0, 16) === inviteId,
    );
    if (!row || row.joinedAt) throw notFound('Invite not found');
    return row;
  }
  return (
    new Hono<SessionEnv>()
      // Who am I in this list: the owner, or a member with a name.
      .get('/:id/membership', async (c) => {
        const userId = c.get('userId');
        const { list, role } = await requireAccess(
          db,
          c.req.param('id'),
          userId,
          'view',
        );
        const member =
          role === 'member' ? await getMember(db, list.id, userId) : null;
        return c.json({ role, name: member?.name ?? null });
      })
      .patch(
        '/:id/membership',
        validate('json', renameMemberSchema),
        async (c) => {
          const userId = c.get('userId');
          const { list, role } = await requireAccess(
            db,
            c.req.param('id'),
            userId,
            'view',
          );
          if (role === 'owner')
            throw new ApiError(
              409,
              'conflict',
              'The owner has no name on a list',
            );
          await renameMember(db, list.id, userId, c.req.valid('json').name);
          return c.json({ name: c.req.valid('json').name });
        },
      )
      // A member leaves: their membership and ranking go, and nothing stops
      // them rejoining through a link. The owner deletes the list instead.
      .delete('/:id/membership', async (c) => {
        const userId = c.get('userId');
        const { list, role } = await requireAccess(
          db,
          c.req.param('id'),
          userId,
          'view',
        );
        if (role === 'owner')
          throw new ApiError(
            409,
            'conflict',
            'The owner can’t leave their own list. Delete it instead.',
          );
        await leaveList(db, list.id, userId);
        return c.json({ ok: true });
      })
      // The owner's people screen in one request.
      .get('/:id/people', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        const [owner, members, links, invites, itemIds] = await Promise.all([
          getUser(db, list.ownerId),
          listMembers(db, list.id),
          listInviteLinks(db, list.id),
          listEmailInvites(db, list.id),
          getItemIds(db, list.id),
        ]);
        const ownerName = await ensureDisplayName(
          db,
          list.ownerId,
          new Set(members.map((m) => m.name)),
        );
        const progress = await progressByUser(db, list.id, itemIds);
        const none = personProgress(itemIds, null);
        const used = await peekHits(db, `invite:${list.ownerId}`, DAY);
        const body: People = {
          owner: {
            userId: list.ownerId,
            name: ownerName ?? owner?.name ?? null,
            ranking: list.settings.ownerRanks,
            progress: list.settings.ownerRanks
              ? (progress.get(list.ownerId) ?? none)
              : null,
          },
          members: members.map((m) => ({
            userId: m.userId,
            name: m.name,
            joinedAt: m.joinedAt,
            joinedVia: m.joinedVia,
            progress: progress.get(m.userId) ?? none,
          })),
          links,
          emailInvites: invites.map((i) => ({
            id: sha256(`row:${i.hash}`).slice(0, 16),
            // A person chosen by name from another list: the address stays here.
            address: i.byName ? null : i.address,
            name: i.byName ? i.name : null,
            sentAt: i.sentAt,
            joinedAt: i.joinedAt,
          })),
          ownerHasEmail: !!owner?.email,
          emailInvitesLeftToday: Math.max(0, LIMITS.emailInvitesPerDay - used),
        };
        return c.json(body);
      })
      .patch(
        '/:id/members/:userId',
        validate('json', renameMemberSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            c.get('userId'),
            'edit',
          );
          await renameMember(
            db,
            list.id,
            c.req.param('userId'),
            c.req.valid('json').name,
          );
          return c.json({ name: c.req.valid('json').name });
        },
      )
      .delete('/:id/members/:userId', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        if (!(await removeMember(db, list.id, c.req.param('userId'))))
          throw notFound('Person not found');
        return c.json({ ok: true });
      })
      .post(
        '/:id/invite-links',
        validate('json', createInviteLinkSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            c.get('userId'),
            'edit',
          );
          // Sharing needs a confirmed email, so a lost device doesn't lose a shared list.
          if (!(await ensureUser(db, c.get('userId'))).email)
            throw new ApiError(
              403,
              'email_required',
              'Add your email to share this list',
            );
          const body = c.req.valid('json');
          const link = await createInviteLink(
            db,
            list.id,
            {
              label: body.label || undefined,
              expiresAt: normalizeTime(body.expiresAt),
              maxUses: body.maxUses,
            },
            LIMITS.linksPerList,
          );
          return c.json({ link }, 201);
        },
      )
      .patch(
        '/:id/invite-links/:linkId',
        validate('json', patchInviteLinkSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            c.get('userId'),
            'edit',
          );
          const link = await patchInviteLink(
            db,
            list.id,
            c.req.param('linkId'),
            {
              ...c.req.valid('json'),
              ...(c.req.valid('json').expiresAt
                ? { expiresAt: normalizeTime(c.req.valid('json').expiresAt) }
                : {}),
            },
          );
          if (c.req.valid('json').label !== undefined)
            await relabelMembersOfLink(db, list.id, link.id, link.label);
          return c.json({ link });
        },
      )
      .delete('/:id/invite-links/:linkId', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        await deleteInviteLink(db, list.id, c.req.param('linkId'));
        return c.json({ ok: true });
      })
      .post('/:id/invite-links/:linkId/remove-members', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        if (!(await getInviteLink(db, list.id, c.req.param('linkId'))))
          throw notFound('Invite link not found');
        return c.json({
          removed: await removeMembersOfLink(
            db,
            list.id,
            c.req.param('linkId'),
          ),
        });
      })
      .post(
        '/:id/email-invites',
        validate('json', sendEmailInvitesSchema),
        async (c) => {
          const userId = c.get('userId');
          const list = await requireList(db, c.req.param('id'), userId, 'edit');
          const owner = await ensureUser(db, userId);
          if (!owner.email)
            throw new ApiError(
              409,
              'email_required',
              'Confirm your email address before inviting people by email',
            );
          const body = c.req.valid('json');
          // Entries may hold several addresses (a pasted column, commas).
          const wanted = [
            ...new Set(
              (body.emails ?? [])
                .flatMap((e) => e.split(/[\s,;]+/))
                .map((e) => e.trim().toLowerCase())
                .filter(Boolean),
            ),
          ];
          const picked = [...new Set(body.people ?? [])];
          if (wanted.length + picked.length > LIMITS.emailInvitesPerRequest)
            throw new ApiError(
              400,
              'bad_request',
              `At most ${LIMITS.emailInvitesPerRequest} people at a time`,
            );
          const results: EmailInviteResult[] = [];
          interface Target {
            address: string;
            /** Set for a person chosen by name: never shown with the address. */
            name: string | null;
          }
          const valid: Target[] = [];
          const seen = new Set<string>();
          for (const address of wanted) {
            if (emailSchema.safeParse(address).success) {
              seen.add(address);
              valid.push({ address, name: null });
            } else
              results.push({
                address,
                status: 'invalid',
                message: 'Not an email address',
              });
          }
          if (picked.length) {
            const found = new Map(
              (await inviteCandidates(db, config.SESSION_SECRET, list)).map(
                (cand) => [cand.id, cand],
              ),
            );
            for (const id of picked) {
              const cand = found.get(id);
              if (!cand)
                results.push({
                  address: null,
                  status: 'invalid',
                  message: 'That person can’t be invited from here',
                });
              else if (!seen.has(cand.address)) {
                seen.add(cand.address);
                valid.push({ address: cand.address, name: cand.name });
              }
            }
          }
          // Count them all first, so parallel requests can't beat the daily cap.
          let allowed = 0;
          if (valid.length) {
            const total = await countHits(
              db,
              `invite:${userId}`,
              valid.length,
              DAY,
            );
            allowed = Math.max(
              0,
              Math.min(
                valid.length,
                LIMITS.emailInvitesPerDay - (total - valid.length),
              ),
            );
          }
          const shown = (t: Target) =>
            t.name === null
              ? { address: t.address }
              : { address: null, name: t.name };
          for (const t of valid.slice(allowed))
            results.push({
              ...shown(t),
              status: 'limit',
              message: `Limit of ${LIMITS.emailInvitesPerDay} invites a day reached`,
            });

          const who = oneLine(owner.name ?? owner.email);
          const toSend = valid.slice(0, allowed);
          for (let i = 0; i < toSend.length; i += 5) {
            await Promise.all(
              toSend.slice(i, i + 5).map(async (t) => {
                const token = newInviteCode();
                try {
                  await putEmailInvite(db, list.id, t.address, token, t.name);
                  await mailer.send({
                    to: t.address,
                    ...inviteEmail({
                      appUrl: config.APP_URL,
                      who,
                      listName: oneLine(list.name),
                      itemCount: list.itemCount,
                      url: `${config.APP_URL}${invitePath(token)}`,
                    }),
                  });
                  results.push({ ...shown(t), status: 'sent' });
                } catch (error) {
                  await deleteEmailInvite(
                    db,
                    list.id,
                    addressHash(t.address),
                  ).catch(() => {});
                  results.push({
                    ...shown(t),
                    status: 'failed',
                    message:
                      error instanceof SuppressedAddressError
                        ? SUPPRESSED_MESSAGE
                        : 'The email could not be sent',
                  });
                }
              }),
            );
          }
          return c.json({ results }, 200);
        },
      )
      // Sends a pending invite again with a fresh link (the old one stops). Counts against the daily cap.
      .post('/:id/email-invites/:inviteId/resend', async (c) => {
        const userId = c.get('userId');
        const list = await requireList(db, c.req.param('id'), userId, 'edit');
        const owner = await ensureUser(db, userId);
        const row = await pendingInvite(list.id, c.req.param('inviteId'));
        const total = await countHits(db, `invite:${userId}`, 1, DAY);
        if (total > LIMITS.emailInvitesPerDay)
          throw new ApiError(
            429,
            'rate_limited',
            `Limit of ${LIMITS.emailInvitesPerDay} invites a day reached`,
          );
        const token = newInviteCode();
        try {
          await putEmailInvite(
            db,
            list.id,
            row.address,
            token,
            row.byName ? row.name : null,
          );
          await mailer.send({
            to: row.address,
            ...inviteEmail({
              appUrl: config.APP_URL,
              who: oneLine(owner.name ?? owner.email ?? ''),
              listName: oneLine(list.name),
              itemCount: list.itemCount,
              url: `${config.APP_URL}${invitePath(token)}`,
            }),
          });
        } catch (error) {
          if (error instanceof SuppressedAddressError)
            throw new ApiError(422, 'email_failed', SUPPRESSED_MESSAGE);
          throw new ApiError(
            502,
            'email_failed',
            'The email could not be sent',
          );
        }
        return c.json({ ok: true });
      })
      // Cancels a pending invite: its link stops working.
      .delete('/:id/email-invites/:inviteId', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        const row = await pendingInvite(list.id, c.req.param('inviteId'));
        await deleteEmailInvite(db, list.id, row.hash);
        return c.json({ ok: true });
      })
      // People from the owner's other lists, for "Invite people from your other lists".
      .get('/:id/invite-candidates', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        const found = await inviteCandidates(db, config.SESSION_SECRET, list);
        return c.json({
          candidates: found.map(({ id, name, email, listId, listName }) => ({
            id,
            name,
            email,
            listId,
            listName,
          })),
        });
      })
      // Addresses the owner typed before, to suggest in the email box.
      .get('/:id/invite-addresses', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        return c.json({ addresses: await typedAddresses(db, list.ownerId) });
      })
      .post('/:id/items/:itemId/rerank', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        if (!(await getItem(db, list.id, c.req.param('itemId'))))
          throw notFound('Item not found');
        return c.json({
          changed: await rerankItemForEveryone(
            db,
            list.id,
            c.req.param('itemId'),
          ),
        });
      })
  );
}
