import type { List } from 'shared';
import { canEdit, canRank, canView } from './authz';
import type { Db } from './db/client';
import { getList } from './db/lists';
import { getMember } from './db/members';
import { ApiError, notFound } from './errors';

const checks = {
  view: canView,
  edit: (list: List, userId: string) => canEdit(list, userId),
  rank: canRank,
};

/**
 * Loads a list the user may do `action` with. Someone who can't even see it
 * (not the owner, not a member) gets 404, so list ids can't be probed;
 * someone who can see it but not do this (a member editing) gets 403.
 */
export async function requireList(
  db: Db,
  listId: string,
  userId: string,
  action: keyof typeof checks,
): Promise<List> {
  return (await requireAccess(db, listId, userId, action)).list;
}

export async function requireAccess(
  db: Db,
  listId: string,
  userId: string,
  action: keyof typeof checks,
): Promise<{ list: List; role: 'owner' | 'member' }> {
  const list = await getList(db, listId);
  if (!list) throw notFound('List not found');
  const isOwner = list.ownerId === userId;
  const isMember = !isOwner && (await getMember(db, listId, userId)) !== null;
  if (!canView(list, userId, isMember)) throw notFound('List not found');
  if (!checks[action](list, userId, isMember)) {
    throw new ApiError(403, 'forbidden', 'You can’t do that with this list');
  }
  return { list, role: isOwner ? 'owner' : 'member' };
}
