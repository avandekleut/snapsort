import { addToList, type Item, type NewItem } from './lists';
import { refreshPeople } from './people';

const tails = new Map<string, Promise<unknown>>();

/**
 * Add items one request at a time per list, so items typed faster than the
 * server answers still land in the order they were typed.
 */
export function queueAdd(listId: string, items: NewItem[]): Promise<Item[]> {
  const added = (tails.get(listId) ?? Promise.resolve()).then(async () => {
    const result = await addToList(listId, items);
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
