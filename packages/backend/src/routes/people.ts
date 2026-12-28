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
  progressByUser,
  putEmailInvite,
  removeMember,
  removeMembersOfLink,
  renameMember,
  rerankItemForEveryone,
  resetInviteLink,
} from '../db/members';
import {
  countHits,
  ensureDisplayName,
  ensureUser,
  getUser,
  peekHits,
} from '../db/users';
import { ApiError, notFound } from '../errors';
import { validate } from '../http';
import { newToken } from '../ids';
import type { SessionEnv } from '../session';

const DAY = 24 * 3600;

/** Control characters out of anything that goes into a mail header. */
const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** Times compare as strings in the table, so keep them in one format (UTC, with milliseconds). */
const normalizeTime = (t: string | null | undefined) =>
  t ? new Date(t).toISOString() : undefined;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Managing who is in a list (owner only), plus a member's own name. */
export function peopleRoutes(deps: Deps) {
  const { db, config, mailer } = deps;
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
          emailInvites: invites,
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
          return c.json({ link });
        },
      )
      .post('/:id/invite-links/:linkId/reset', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        return c.json({
          link: await resetInviteLink(db, list.id, c.req.param('linkId')),
        });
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
          // Entries may hold several addresses (a pasted column, commas).
          const wanted = [
            ...new Set(
              c.req
                .valid('json')
                .emails.flatMap((e) => e.split(/[\s,;]+/))
                .map((e) => e.trim().toLowerCase())
                .filter(Boolean),
            ),
          ];
          const results: EmailInviteResult[] = [];
          const valid: string[] = [];
          for (const address of wanted) {
            if (emailSchema.safeParse(address).success) valid.push(address);
            else
              results.push({
                address,
                status: 'invalid',
                message: 'Not an email address',
              });
          }
          if (wanted.length > LIMITS.emailInvitesPerRequest)
            throw new ApiError(
              400,
              'bad_request',
              `At most ${LIMITS.emailInvitesPerRequest} addresses at a time`,
            );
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
          for (const address of valid.slice(allowed))
            results.push({
              address,
              status: 'limit',
              message: `Limit of ${LIMITS.emailInvitesPerDay} invites a day reached`,
            });

          const who = oneLine(owner.name ?? owner.email);
          const items = plural(list.itemCount, 'item');
          const headline = `${who} invited you to rank ${oneLine(list.name)} · ${items}`;
          const toSend = valid.slice(0, allowed);
          for (let i = 0; i < toSend.length; i += 5) {
            await Promise.all(
              toSend.slice(i, i + 5).map(async (address) => {
                const token = newToken();
                try {
                  await putEmailInvite(db, list.id, address, token);
                  await mailer.send({
                    to: address,
                    subject: headline,
                    text: [
                      headline,
                      '',
                      `${config.APP_URL}/join/${token}`,
                      '',
                      'Opening the link doesn’t sign you in or tell anyone your email address; it only shows you the list. If you weren’t expecting this, ignore it.',
                    ].join('\n'),
                  });
                  results.push({ address, status: 'sent' });
                } catch {
                  await deleteEmailInvite(db, list.id, address).catch(() => {});
                  results.push({
                    address,
                    status: 'failed',
                    message: 'The email could not be sent',
                  });
                }
              }),
            );
          }
          return c.json({ results }, 200);
        },
      )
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
