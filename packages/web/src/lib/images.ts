import { LIMITS, type ImageContentType, type Item as ServerItem } from 'shared';
import { api, ApiFailure, failure, request } from './api';

/**
 * Pictures are resized in the browser to two files (a large one for the
 * compare screen, a small one for list rows), WebP where the browser can
 * encode it and JPEG where it can't, and uploaded straight to storage with
 * presigned POSTs, then attached to an item. Nothing is kept in the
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

function toBlob(
  canvas: HTMLCanvasElement,
  type: ImageContentType,
  quality: number,
) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, quality),
  );
}

let format: Promise<ImageContentType> | undefined;

/**
 * What this browser encodes to, found out once. One that can't encode WebP
 * (Safari) hands back a PNG instead of failing.
 */
function outputType(): Promise<ImageContentType> {
  return (format ??= (async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    canvas.getContext('2d');
    const blob = await toBlob(canvas, 'image/webp', 0.8);
    return blob?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  })());
}

/** Scale an image down to fit within `max` pixels and encode it. */
async function resize(bitmap: ImageBitmap, max: number): Promise<Blob> {
  const type = await outputType();
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  if (type === 'image/jpeg') {
    // JPEG has no transparency: without this, clear areas come out black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of QUALITIES) {
    const blob = await toBlob(canvas, type, quality);
    if (blob?.type !== type)
      throw new Error("This browser couldn't convert that picture.");
    if (blob.size <= LIMITS.imageBytes) return blob;
  }
  throw new Error('That picture is too large, even after shrinking it.');
}

const isHeic = (file: File) =>
  /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

/** Let the browser try to open the file, whatever type it says it is. */
async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(
      isHeic(file)
        ? "This browser can't open HEIC photos. Save it as a JPEG first."
        : "This browser can't open that file. It may be damaged, or a format it doesn't support.",
    );
  }
}

/** Resize an image file into the two sizes. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const bitmap = await decode(file);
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
  form.append('file', blob, 'image'); // the file must come last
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
    // Both files come from the same encoder.
    json: { contentType: image.full.type as ImageContentType },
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

/** Whether a dropped or pasted file is worth trying. Some browsers give HEIC no type. */
export const isImageFile = (file: File) =>
  file.type.startsWith('image/') || isHeic(file);
