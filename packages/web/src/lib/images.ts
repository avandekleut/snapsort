import type { Item as ServerItem } from 'shared';
import { api, ApiFailure, failure, request } from './api';

/**
 * Pictures are resized in the browser to two WebP files (a large one for the
 * compare screen, a small one for list rows) and uploaded straight to storage
 * with presigned POSTs, then attached to an item. Nothing is kept in the
 * browser afterwards: the server's copies are shown from /img.
 */

export type ImageSize = 'full' | 'thumb';

/** The two resized files, ready to upload. */
export interface PreparedImage {
  full: Blob;
  thumb: Blob;
}

const SIZES: Record<ImageSize, number> = { full: 1200, thumb: 200 };
const QUALITIES = [0.82, 0.6, 0.4];
/** The server takes at most this per file. */
const MAX_BYTES = 2 * 1024 * 1024;

/** Scale an image down to fit within `max` pixels and encode it as WebP. */
async function resize(bitmap: ImageBitmap, max: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of QUALITIES) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality),
    );
    // A browser that can't encode WebP hands back a PNG instead.
    if (!blob || blob.type !== 'image/webp')
      throw new Error("This browser can't convert pictures to WebP.");
    if (blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('That picture is too large.');
}

/** Resize an image file into the two sizes. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    return {
      full: await resize(bitmap, SIZES.full),
      thumb: await resize(bitmap, SIZES.thumb),
    };
  } finally {
    bitmap.close();
  }
}

/** Object URLs to show a prepared image before it is uploaded. Revoke when done. */
export function previewUrls(image: PreparedImage): Record<ImageSize, string> {
  return {
    full: URL.createObjectURL(image.full),
    thumb: URL.createObjectURL(image.thumb),
  };
}

async function post(
  target: { url: string; fields: Record<string, string> },
  blob: Blob,
) {
  const form = new FormData();
  for (const [key, value] of Object.entries(target.fields))
    form.append(key, value);
  form.append('file', blob, 'image.webp'); // the file must come last
  const res = await request(target.url, { method: 'POST', body: form });
  if (!res.ok)
    throw new ApiFailure(
      'The picture could not be uploaded.',
      res.status,
      null,
    );
}

/** Upload a prepared image and attach it to an item. Returns the updated item. */
export async function uploadImage(
  listId: string,
  itemId: string,
  image: PreparedImage,
): Promise<ServerItem> {
  const ticketRes = await api.lists[':id'].images.$post({
    param: { id: listId },
  });
  if (!ticketRes.ok) throw await failure(ticketRes);
  const ticket = await ticketRes.json();
  await Promise.all([
    post(ticket.full, image.full),
    post(ticket.thumb, image.thumb),
  ]);
  const res = await api.lists[':id'].items[':itemId'].image.$put({
    param: { id: listId, itemId },
    json: { uploadId: ticket.uploadId },
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()).item;
}

/** "IMG_2041 copy.jpeg" becomes "IMG_2041 copy". */
export const nameFromFile = (file: { name: string }) =>
  file.name.replace(/\.[^.]+$/, '') || file.name;

export const isImageFile = (file: File) => file.type.startsWith('image/');
