import type { List } from 'shared';

/**
 * Who may do what with a list. Today only the owner can do anything. Rounds
 * will extend these three functions (a list other people rank): members may
 * view and rank, the organiser may edit. Routes never compare owner ids
 * themselves, so this file is the only place that changes.
 */
export function canView(list: List, userId: string): boolean {
  return list.ownerId === userId;
}

export function canEdit(list: List, userId: string): boolean {
  return list.ownerId === userId;
}

export function canRank(list: List, userId: string): boolean {
  return canView(list, userId);
}
