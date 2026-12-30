import { addToList, type Item, type NewItem } from './lists';
import { refreshPeople } from './people';

const tails = new Map<string, Promise<unknown>>();

/**
 * Add items one request at a time per list, so items typed faster than the
 * server answers still land in the order they were typed. Items that take a
 * while to make (photos being resized) are given as a function: it keeps their
 * place in the queue, and runs once everything ahead of it is on the list.
 */
export function queueAdd(
  listId: string,
  items: NewItem[] | (() => Promise<NewItem[]>),
): Promise<Item[]> {
  const added = (tails.get(listId) ?? Promise.resolve()).then(async () => {
    const ready = typeof items === 'function' ? await items() : items;
    if (ready.length === 0) return [];
    const result = await addToList(listId, ready);
    void refreshPeople(listId);
    return result;
  });
  // One failure must not stop the adds behind it.
  tails.set(
    listId,
    added.catch(() => {}),
  );
  return added;
}
