import { useEffect, useState } from 'react';
import { newId } from './id';
/**
 * Uploaded images, resized in the browser and kept in IndexedDB until the
 * backend exists. Each image is stored twice: a large one for the compare
 * screen and a small one for list rows. Items refer to an image by its key.
 */

export type ImageSize = 'full' | 'thumb';

const SIZES: Record<ImageSize, number> = { full: 1200, thumb: 200 };
const QUALITY = 0.82;
const DB_NAME = 'snapsort';
const STORE = 'images';

let db: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return db;
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const store = (await open()).transaction(STORE, mode).objectStore(STORE);
  return new Promise((resolve, reject) => {
    const request = action(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const storageKey = (key: string, size: ImageSize) => `${key}/${size}`;

/** Scale an image down to fit within `max` pixels and encode it as WebP. */
async function resize(bitmap: ImageBitmap, max: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('Could not encode image.')),
      'image/webp',
      QUALITY,
    ),
  );
}

/** Resize and store an image file. Returns its key. */
export async function saveImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    const key = newId();
    for (const size of Object.keys(SIZES) as ImageSize[]) {
      const blob = await resize(bitmap, SIZES[size]);
      await run('readwrite', (store) => store.put(blob, storageKey(key, size)));
    }
    return key;
  } finally {
    bitmap.close();
  }
}

export async function deleteImages(keys: Iterable<string>) {
  for (const key of keys) {
    for (const size of Object.keys(SIZES) as ImageSize[]) {
      await run('readwrite', (store) => store.delete(storageKey(key, size)));
    }
  }
}

/** Delete stored images that no item uses, such as ones from an abandoned new list. */
export async function deleteUnusedImages(used: Set<string>) {
  const stored = (await run('readonly', (store) =>
    store.getAllKeys(),
  )) as string[];
  const unused = new Set(
    stored.map((k) => k.split('/')[0]!).filter((key) => !used.has(key)),
  );
  await deleteImages(unused);
}

/** "IMG_2041 copy.jpeg" becomes "IMG_2041 copy". */
export const nameFromFile = (file: { name: string }) =>
  file.name.replace(/\.[^.]+$/, '') || file.name;

export const isImageFile = (file: File) => file.type.startsWith('image/');

/** An object URL for a stored image, revoked when no longer shown. */
export function useStoredImage(key: string | undefined, size: ImageSize) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    void run<Blob | undefined>('readonly', (store) =>
      store.get(storageKey(key, size)),
    ).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [key, size]);
  return url;
}
