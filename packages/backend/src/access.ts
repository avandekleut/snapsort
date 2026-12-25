import type { List } from 'shared';
import { canEdit, canRank, canView } from './authz';
import type { Db } from './db/client';
import { getList } from './db/lists';
import { ApiError, notFound } from './errors';

const checks = { view: canView, edit: canEdit, rank: canRank };

/**
 * Loads a list the user may do `action` with. Someone who can't even see it
 * gets 404 (so list ids can't be probed); someone who can see it but not do
 * this gets 403.
 */
export async function requireList(
  db: Db,
  listId: string,
  userId: string,
  action: keyof typeof checks,
): Promise<List> {
  const list = await getList(db, listId);
  if (!list || !canView(list, userId)) throw notFound('List not found');
  if (!checks[action](list, userId)) {
    throw new ApiError(403, 'forbidden', 'You can’t do that with this list');
  }
  return list;
}
