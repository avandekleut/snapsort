import type { List } from 'shared';

/**
 * Who may do what with a list. The owner can do everything. Members (people
 * who joined through an invite) can view and rank, never edit. Everyone else
 * can't even see it (routes answer 404). Routes never compare owner ids
 * themselves, so this file is the only place that changes.
 */
export function canView(
  list: List,
  userId: string,
  isMember: boolean,
): boolean {
  return list.ownerId === userId || isMember;
}

export function canEdit(list: List, userId: string): boolean {
  return list.ownerId === userId;
}

export function canRank(
  list: List,
  userId: string,
  isMember: boolean,
): boolean {
  return canView(list, userId, isMember);
}
