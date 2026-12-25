export type ImageSize = 'full' | 'thumb';

/** Where an uploaded image is served from (CloudFront, or the local proxy). */
export function imagePath(
  listId: string,
  imageKey: string,
  size: ImageSize,
): string {
  return `/img/lists/${listId}/${imageKey}/${size}`;
}
