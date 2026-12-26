import type { NewItem } from './lists';

/** Images already asked for, kept so they stay in the decoded-image cache. */
const loaded = new Map<string, HTMLImageElement>();
const LIMIT = 12;

/**
 * Load an item's linked image ahead of time and decode it, so it paints at
 * once when its card appears (downloading alone still leaves a decode, which
 * shows up as a stutter on phones).
 */
export function preload(item: NewItem | undefined) {
  const src = item?.image && !item.imageKey ? item.image : null;
  if (!src || loaded.has(src)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  loaded.set(src, img);
  if (loaded.size > LIMIT) loaded.delete(loaded.keys().next().value!);
  img.decode().catch(() => {});
}
