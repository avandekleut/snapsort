import { Hono } from 'hono';
import { attachImageSchema, presignImageSchema } from 'shared';
import { requireList } from '../access';
import type { Deps } from '../deps';
import { countHit } from '../db/users';
import { getItem, setItemImage } from '../db/lists';
import { ApiError, notFound } from '../errors';
import { validate } from '../http';
import { userOf, type SessionEnv } from '../session';

const UPLOADS_PER_HOUR = 300;

export function imageRoutes({ db, storage }: Deps) {
  return (
    new Hono<SessionEnv>()
      // Step 1: get two presigned POSTs (full and thumb), which allow one file
      // each of the named type (WebP or JPEG), under 2 MB, at a fixed key under
      // tmp/.
      .post('/:id/images', validate('json', presignImageSchema), async (c) => {
        const userId = userOf(c);
        const list = await requireList(db, c.req.param('id'), userId, 'edit');
        if ((await countHit(db, `upload:${userId}`)) > UPLOADS_PER_HOUR) {
          throw new ApiError(
            429,
            'rate_limited',
            'Too many uploads, try again later',
          );
        }
        const { contentType } = c.req.valid('json');
        return c.json(await storage.presignUpload(list.id, contentType));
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
            userOf(c),
            'edit',
          );
          const itemId = c.req.param('itemId');
          if (!(await getItem(db, list.id, itemId)))
            throw notFound('Item not found');
          const { uploadId, thumbhash } = c.req.valid('json');
          const key = await storage
            .promote(list.id, uploadId)
            .catch(async (error: unknown) => {
              // Deleting the list or item meanwhile takes the upload with it.
              if (!(await getItem(db, list.id, itemId)))
                throw notFound('Item not found');
              throw error;
            });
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
          userOf(c),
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
