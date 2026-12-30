import { api, ApiFailure, failure, messageOf } from './api';
import { forgetHiddenPicture, getList, setListLocal } from './lists';
import { showError } from './toast';

/** A picture link must be https (it is shown straight from its address). */
export function isHttpsLink(text: string): boolean {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'https:' && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Use a link as an item's picture, replacing an upload. Shown at once and
 * put back if the server refuses. The server never fetches the link.
 */
export function setItemLink(listId: string, itemId: string, link: string) {
  const list = getList(listId);
  const before = list?.items.find((i) => i.id === itemId);
  if (!list || !before) return;
  forgetHiddenPicture(itemId);
  const swap = (item: typeof before) =>
    setListLocal(listId, {
      ...getList(listId)!,
      items: getList(listId)!.items.map((i) => (i.id === itemId ? item : i)),
    });
  const { photo: _photo, imageKey: _key, ...rest } = before;
  swap({ ...rest, image: link });
  void (async () => {
    try {
      const res = await api.lists[':id'].items[':itemId'].$patch({
        param: { id: listId, itemId },
        json: { image: link },
      });
      if (!res.ok) throw await failure(res);
    } catch (error) {
      if (error instanceof ApiFailure && error.notFound) return;
      swap(before);
      showError(`Couldn't save the picture: ${messageOf(error)}`);
    }
  })();
}
