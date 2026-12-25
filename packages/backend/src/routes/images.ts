import { Hono } from 'hono';
import { attachImageSchema } from 'shared';
import { requireList } from '../access';
import type { Deps } from '../deps';
import { countHit } from '../db/users';
import { getItem, setItemImage } from '../db/lists';
import { ApiError, notFound } from '../errors';
import { validate } from '../http';
import type { SessionEnv } from '../session';

const UPLOADS_PER_HOUR = 300;

export function imageRoutes({ db, storage }: Deps) {
  return (
    new Hono<SessionEnv>()
      // Step 1: get two presigned POSTs (full and thumb), which allow one WebP
      // file each, under 2 MB, at a fixed key under tmp/.
      .post('/:id/images', async (c) => {
        const userId = c.get('userId');
        const list = await requireList(db, c.req.param('id'), userId, 'edit');
        if ((await countHit(db, `upload:${userId}`)) > UPLOADS_PER_HOUR) {
          throw new ApiError(
            429,
            'rate_limited',
            'Too many uploads, try again later',
          );
        }
        return c.json(await storage.presignUpload(list.id));
      })
      // Step 2: attach the uploaded pair to an item. This checks the files,
      // moves them out of tmp/ (where they would be deleted in a day) and
      // removes the item's previous image.
      .put(
        '/:id/items/:itemId/image',
        validate('json', attachImageSchema),
        async (c) => {
          const list = await requireList(
            db,
            c.req.param('id'),
            c.get('userId'),
            'edit',
          );
          const itemId = c.req.param('itemId');
          if (!(await getItem(db, list.id, itemId)))
            throw notFound('Item not found');
          const { uploadId, thumbhash } = c.req.valid('json');
          const key = await storage.promote(list.id, uploadId);
          try {
            const { before, after } = await setItemImage(db, list.id, itemId, {
              imageKey: key,
              thumbhash,
            });
            if (before.imageKey)
              await storage.deleteImage(list.id, before.imageKey);
            return c.json({ item: after });
          } catch (error) {
            await storage.deleteImage(list.id, key);
            throw error;
          }
        },
      )
      .delete('/:id/items/:itemId/image', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        const { before, after } = await setItemImage(
          db,
          list.id,
          c.req.param('itemId'),
          null,
        );
        if (before.imageKey)
          await storage.deleteImage(list.id, before.imageKey);
        return c.json({ item: after });
      })
  );
}
