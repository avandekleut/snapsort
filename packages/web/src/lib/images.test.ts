import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from 'shared';

/** Just enough of the browser: a canvas that encodes what `supports` lists. */
function browser(supports: string[], size = () => 100) {
  const asked: string[] = [];
  const fills: string[] = [];
  vi.stubGlobal('location', { origin: 'http://localhost' });
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    if ((await file.text()) === 'broken') throw new Error('InvalidStateError');
    return { width: 3000, height: 2000, close: () => {} };
  });
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        set fillStyle(colour: string) {
          fills.push(colour);
        },
        fillRect: () => {},
        drawImage: () => {},
      }),
      toBlob: (done: (blob: Blob) => void, type: string) => {
        asked.push(type);
        // Like Safari: a type it can't encode comes back as PNG.
        const out = supports.includes(type) ? type : 'image/png';
        done(new Blob([new Uint8Array(size())], { type: out }));
      },
    }),
  });
  return { asked, fills };
}

// Fresh each time: what the browser can encode is remembered.
const load = () => {
  vi.resetModules();
  return import('./images');
};
const file = (name: string, type: string, text = 'ok') =>
  new File([text], name, { type });

afterEach(() => vi.unstubAllGlobals());

describe('prepareImage', () => {
  it('encodes WebP where the browser can', async () => {
    const { fills } = browser(['image/webp', 'image/jpeg']);
    const { prepareImage } = await load();
    const out = await prepareImage(file('a.jpg', 'image/jpeg'));
    expect([out.full.type, out.thumb.type]).toEqual([
      'image/webp',
      'image/webp',
    ]);
    expect(fills).toEqual([]);
  });

  it('falls back to JPEG on white, asking for WebP only once', async () => {
    const { asked, fills } = browser(['image/jpeg']);
    const { prepareImage } = await load();
    const out = await prepareImage(file('a.png', 'image/png'));
    await prepareImage(file('b.png', 'image/png'));
    expect([out.full.type, out.thumb.type]).toEqual([
      'image/jpeg',
      'image/jpeg',
    ]);
    expect(asked.filter((t) => t === 'image/webp')).toHaveLength(1);
    expect(fills).toContain('#fff');
  });

  it('says so when no quality gets it small enough', async () => {
    browser(['image/jpeg'], () => LIMITS.imageBytes + 1);
    const { prepareImage } = await load();
    await expect(prepareImage(file('a.jpg', 'image/jpeg'))).rejects.toThrow(
      'too large',
    );
  });

  it('says why a file cannot be opened', async () => {
    browser(['image/webp']);
    const { prepareImage } = await load();
    await expect(
      prepareImage(file('a.jpg', 'image/jpeg', 'broken')),
    ).rejects.toThrow("can't open that file");
    await expect(
      prepareImage(file('IMG_1.HEIC', '', 'broken')),
    ).rejects.toThrow("can't open HEIC photos");
  });

  it('tries HEIC files, with or without a type', async () => {
    browser(['image/webp']);
    const { prepareImage, isImageFile } = await load();
    expect(isImageFile(file('a.heic', 'image/heic'))).toBe(true);
    expect(isImageFile(file('a.HEIF', ''))).toBe(true);
    expect(isImageFile(file('a.csv', 'text/csv'))).toBe(false);
    await expect(
      prepareImage(file('a.heic', 'image/heic')),
    ).resolves.toBeTruthy();
  });
});
