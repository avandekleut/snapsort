import { api, failure, messageOf } from './api';
import { getList, type Item } from './lists';
import { listKey, queryClient } from './query';
import { showError } from './toast';

/** Item ids sorted by name: case and accents ignored, "Set 2" before "Set 10". */
export function sortedAZ(items: readonly Pick<Item, 'id' | 'label'>[]) {
  return [...items]
    .sort((a, b) =>
      a.label.localeCompare(b.label, undefined, {
        numeric: true,
        sensitivity: 'base',
      }),
    )
    .map((i) => i.id);
}

/** Item ids in random order (Fisher-Yates). */
export function shuffled(
  items: readonly Pick<Item, 'id'>[],
  random: () => number = Math.random,
) {
  const ids = items.map((i) => i.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  return ids;
}

/** `items` in the order of `ids`; items not named keep their relative place after. */
export function inOrder<T extends { id: string }>(
  items: readonly T[],
  ids: readonly string[],
): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const named = ids.flatMap((id) => {
    const item = byId.get(id);
    byId.delete(id);
    return item ? [item] : [];
  });
  return [...named, ...items.filter((i) => byId.has(i.id))];
}

/** Saves go one at a time per list, so the last order shown is the last one stored. */
const saving = new Map<string, Promise<void>>();

/**
 * Put the items in a new order: shown at once, saved as one request. It never
 * touches anyone's ranking. If the server refuses, the old order comes back.
 * Returns the order it replaced (for Undo), or null if nothing changed.
 */
export function reorderItems(
  listId: string,
  ids: readonly string[],
): string[] | null {
  const list = getList(listId);
  if (!list) return null;
  const before = list.items.map((i) => i.id);
  const items = inOrder(list.items, ids);
  if (items.every((item, i) => item.id === before[i])) return null;
  queryClient.setQueryData(listKey(listId), { ...list, items });
  const after = items.map((i) => i.id);
  const run = async () => {
    try {
      const res = await api.lists[':id']['items-order'].$put({
        param: { id: listId },
        json: { order: after },
      });
      if (!res.ok) throw await failure(res);
    } catch (error) {
      const now = getList(listId);
      if (now)
        queryClient.setQueryData(listKey(listId), {
          ...now,
          items: inOrder(now.items, before),
        });
      showError(`Couldn't save the new order: ${messageOf(error)}`);
    }
  };
  saving.set(listId, (saving.get(listId) ?? Promise.resolve()).then(run));
  return before;
}
