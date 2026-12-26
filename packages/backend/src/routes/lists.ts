import { Hono } from 'hono';
import {
  addItemsSchema,
  createListSchema,
  itemPatchSchema,
  LIMITS,
  summarizeList,
  updateListSchema,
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
  listsOwnedBy,
  updateItem,
  updateList,
} from '../db/lists';
import { rankingsBy } from '../db/ranking';
import { ApiError, notFound } from '../errors';
import { validate } from '../http';
import type { SessionEnv } from '../session';

export function listRoutes({ db, storage }: Deps) {
  return (
    new Hono<SessionEnv>()
      .get('/', async (c) => {
        return c.json({ lists: await listsOwnedBy(db, c.get('userId')) });
      })
      // Before '/:id'. What the home page needs for every list, in two index queries.
      .get('/summary', async (c) => {
        const userId = c.get('userId');
        const [lists, rankings] = await Promise.all([
          listsOwnedBy(db, userId),
          rankingsBy(db, userId),
        ]);
        return c.json({
          lists: lists.map((l) => {
            const r = rankings.get(l.id);
            return summarizeList(l, r?.state ?? null, r?.updatedAt ?? null);
          }),
        });
      })
      .post('/', validate('json', createListSchema), async (c) => {
        const userId = c.get('userId');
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
      .get('/:id', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'view',
        );
        return c.json({ list, items: await getItems(db, list.id) });
      })
      .patch('/:id', validate('json', updateListSchema), async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        const body = c.req.valid('json');
        const updated = await updateList(db, list.id, {
          name: body.name,
          settings: body.settings
            ? { ...list.settings, ...body.settings }
            : undefined,
        });
        return c.json({ list: updated });
      })
      .delete('/:id', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        await deleteList(db, list);
        await storage.deleteListImages(list.id);
        return c.json({ ok: true });
      })
      .post('/:id/items', validate('json', addItemsSchema), async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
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
      .patch(
        '/:id/items/:itemId',
        validate('json', itemPatchSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            c.get('userId'),
            'edit',
          );
          const item = await updateItem(
            db,
            list.id,
            c.req.param('itemId'),
            c.req.valid('json'),
          );
          return c.json({ item });
        },
      )
      .delete('/:id/items/:itemId', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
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
