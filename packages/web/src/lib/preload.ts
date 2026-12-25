import type { NewItem } from './lists';

/** Load an item's linked image ahead of time so it shows at once. */
export function preload(item: NewItem | undefined) {
  if (item?.image && !item.imageKey) new Image().src = item.image;
}
