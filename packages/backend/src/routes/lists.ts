import { Hono } from 'hono';
import {
  addItemsSchema,
  createListSchema,
  itemPatchSchema,
  LIMITS,
  reorderItemsSchema,
  summarizeList,
  updateListSchema,
  type List,
} from 'shared';
import { requireList } from '../access';
import type { Deps } from '../deps';
import {
  addItems,
  countListsOwnedBy,
  createList,
  deleteItem,
  deleteList,
  getItem,
  getItems,
  getListsByIds,
  listsOwnedBy,
  reorderItems,
  setItemImage,
  updateItem,
  updateList,
} from '../db/lists';
import { membershipsOf } from '../db/members';
import { rankingsBy } from '../db/ranking';
import { deleteRun, getRunMeta, isVoting } from '../db/results';
import { createSampleList, sampleListId } from '../db/samples';
import { getUser } from '../db/users';
import { claimEmailInvites } from '../linked-invites';
import { ApiError, notFound } from '../errors';
import { SAMPLE_LISTS } from '../samples';
import { validate } from '../http';
import { guestUserId, userOf, type SessionEnv } from '../session';

export function listRoutes({ db, storage, config }: Deps) {
  return (
    new Hono<SessionEnv>()
      .get('/', async (c) => {
        const userId = c.get('sessionUserId');
        return c.json({
          lists: userId ? await listsOwnedBy(db, userId) : [],
        });
      })
      // Before '/:id'. What the home page needs for every list, in two index queries.
      .get('/summary', async (c) => {
        const userId = c.get('sessionUserId');
        if (!userId) return c.json({ lists: [], shared: [] });
        // Email invites to this account's address join it here, with no extra step.
        await claimEmailInvites(db, userId, (await getUser(db, userId))?.email);
        const [lists, rankings, memberships] = await Promise.all([
          listsOwnedBy(db, userId),
          rankingsBy(db, userId),
          membershipsOf(db, userId),
        ]);
        const summary = (l: List) => {
          const r = rankings.get(l.id);
          return summarizeList(l, r?.state ?? null, r?.updatedAt ?? null);
        };
        // Lists others invited this person to: the list rows by id, then the owners' names.
        const shared = (
          await getListsByIds(
            db,
            memberships.map((m) => m.listId),
          )
        ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const owners = new Map(
          await Promise.all(
            [...new Set(shared.map((l) => l.ownerId))].map(
              async (id) =>
                [id, (await getUser(db, id))?.name ?? null] as const,
            ),
          ),
        );
        return c.json({
          lists: lists.map(summary),
          shared: shared.map((l) => ({
            ...summary(l),
            ownerName: owners.get(l.ownerId) ?? null,
          })),
        });
      })
      .post('/', validate('json', createListSchema), async (c) => {
        const userId = await guestUserId(c, config, db);
        const body = c.req.valid('json');
        if ((await countListsOwnedBy(db, userId)) >= LIMITS.listsPerUser) {
          throw new ApiError(
            409,
            'limit_reached',
            `You can have at most ${LIMITS.listsPerUser} lists`,
          );
        }
        const list = await createList(db, userId, body.name, body.settings);
        const items = await addItems(db, list.id, body.items);
        return c.json(
          { list: { ...list, itemCount: items.length }, items },
          201,
        );
      })
      // The sample lists a new visitor can try (samples.ts). Asking again
      // makes nothing new: it returns the same ids.
      .post('/samples', async (c) => {
        const userId = await guestUserId(c, config, db);
        const owned = new Set(
          (await listsOwnedBy(db, userId)).map((l) => l.id),
        );
        const missing = SAMPLE_LISTS.filter(
          (s) => !owned.has(sampleListId(userId, s.key)),
        );
        if (owned.size + missing.length > LIMITS.listsPerUser) {
          throw new ApiError(
            409,
            'limit_reached',
            `You can have at most ${LIMITS.listsPerUser} lists`,
          );
        }
        const now = Date.now();
        for (const [i, sample] of missing.entries())
          await createSampleList(db, userId, sample, new Date(now + i));
        return c.json(
          { ids: SAMPLE_LISTS.map((s) => sampleListId(userId, s.key)) },
          201,
        );
      })
      .get('/:id', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          userOf(c),
          'view',
        );
        return c.json({ list, items: await getItems(db, list.id) });
      })
      .patch('/:id', validate('json', updateListSchema), async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          userOf(c),
          'edit',
        );
        const body = c.req.valid('json');
        // Switching between Draft and the voting modes replaces the results.
        const mode = body.settings?.mode;
        let replaced = false;
        if (mode && (mode === 'draft') !== (list.settings.mode === 'draft')) {
          const run = await getRunMeta(db, list.id);
          if (run && isVoting(run) !== (mode !== 'draft')) {
            await deleteRun(db, list.id);
            replaced = true;
          }
        }
        const updated = await updateList(db, list.id, {
          name: body.name,
          settings: body.settings
            ? {
                ...list.settings,
                ...body.settings,
                // The next run is for the owner to see before anyone else.
                ...(replaced && { resultsShared: false }),
              }
            : undefined,
        });
        return c.json({ list: updated });
      })
      .delete('/:id', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          userOf(c),
          'edit',
        );
        // Rows go last (META last of all), so a failure part way leaves the
        // list findable and the owner can retry the delete.
        await storage.deleteListImages(list.id);
        await deleteList(db, list.id);
        return c.json({ ok: true });
      })
      .post('/:id/items', validate('json', addItemsSchema), async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          userOf(c),
          'edit',
        );
        const items = await addItems(
          db,
          list.id,
          c.req
            .valid('json')
            .items.map((i) => ({ ...i, copies: i.copies ?? 1 })),
        );
        return c.json({ items }, 201);
      })
      // Before '/:id/items/:itemId' so "order" isn't read as an item id.
      .put(
        '/:id/items-order',
        validate('json', reorderItemsSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            userOf(c),
            'edit',
          );
          await reorderItems(db, list.id, c.req.valid('json').order);
          return c.json({ items: await getItems(db, list.id) });
        },
      )
      .patch(
        '/:id/items/:itemId',
        validate('json', itemPatchSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            userOf(c),
            'edit',
          );
          const patch = c.req.valid('json');
          const itemId = c.req.param('itemId');
          // An item has one picture: a new link replaces an upload.
          if (typeof patch.image === 'string') {
            const old = await getItem(db, list.id, itemId);
            if (old?.imageKey) {
              await setItemImage(db, list.id, itemId, null);
              await storage.deleteImage(list.id, old.imageKey);
            }
          }
          const item = await updateItem(db, list.id, itemId, patch);
          return c.json({ item });
        },
      )
      .delete('/:id/items/:itemId', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          userOf(c),
          'edit',
        );
        const item = await getItem(db, list.id, c.req.param('itemId'));
        if (!item) throw notFound('Item not found');
        await deleteItem(db, list.id, item);
        if (item.imageKey) await storage.deleteImage(list.id, item.imageKey);
        return c.json({ ok: true });
      })
  );
}
