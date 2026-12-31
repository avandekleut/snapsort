import { useSyncExternalStore } from 'react';
import { ApiFailure, messageOf } from './api';
import { prepareImage } from './images';
import { getList, hidePicture, setItemImage } from './lists';
import { showError, showToast } from './toast';

/**
 * Pictures on their way to an item, by item id: a preview once resized, null
 * before that. Kept outside the rows so leaving the tab loses nothing.
 */
let attaching: ReadonlyMap<string, string | null> = new Map();
const listeners = new Set<() => void>();

function set(itemId: string, preview: string | null | undefined) {
  const next = new Map(attaching);
  if (preview === undefined) next.delete(itemId);
  else next.set(itemId, preview);
  attaching = next;
  listeners.forEach((l) => l());
}

export function useAttaching(): ReadonlyMap<string, string | null> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => attaching,
  );
}

/** Resize a picked file and make it the item's picture. Failures say why. */
export async function attachPhoto(listId: string, itemId: string, file: File) {
  if (attaching.has(itemId)) return;
  set(itemId, null);
  let preview: string | undefined;
  try {
    const image = await prepareImage(file);
    preview = URL.createObjectURL(image.thumb);
    set(itemId, preview);
    await setItemImage(listId, itemId, image);
  } catch (e) {
    const item = getList(listId)?.items.find((i) => i.id === itemId);
    // Removed in the meantime, here or elsewhere: nothing to report.
    if (item && !(e instanceof ApiFailure && e.code === 'not_found'))
      showError(`Couldn't add a picture to ${item.label}. ${messageOf(e)}`);
  } finally {
    set(itemId, undefined);
    if (preview) URL.revokeObjectURL(preview);
  }
}

/** Take an item's picture off, with Undo. */
export function removePhoto(listId: string, itemId: string) {
  const hidden = hidePicture(listId, itemId);
  if (hidden)
    showToast({
      message: 'Removed photo',
      undo: hidden.undo,
      onDone: () => void hidden.finish(),
    });
}
