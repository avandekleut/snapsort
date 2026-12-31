import { CopyObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { LIMITS, imagePath } from 'shared';
import { app, Browser, deps, sampleItems } from './helpers';

/** The smallest thing that passes for a WebP: the RIFF/WEBP header and some filler. */
function webp(bytes = 64): Uint8Array {
  const data = new Uint8Array(bytes);
  data.set(new TextEncoder().encode('RIFF'), 0);
  data.set(new TextEncoder().encode('WEBP'), 8);
  return data;
}

/** Likewise for JPEG: its first three bytes. */
function jpeg(bytes = 64): Uint8Array {
  const data = new Uint8Array(bytes);
  data.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return data;
}

type Post = { url: string; fields: Record<string, string> };

async function upload(
  post: Post,
  data: Uint8Array,
  options: { contentType?: string; fields?: Record<string, string> } = {},
) {
  const form = new FormData();
  const fields = { ...post.fields, ...options.fields };
  if (options.contentType) fields['Content-Type'] = options.contentType;
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([data as any]), 'x.webp');
  return fetch(post.url, { method: 'POST', body: form });
}

async function setup() {
  const alice = new Browser();
  const { body } = await alice.json('/api/lists', {
    json: { name: 'L', items: sampleItems(2) },
  });
  const listId = body.list.id as string;
  const itemId = body.items[0].id as string;
  const ticket = (
    await alice.json(`/api/lists/${listId}/images`, {
      method: 'POST',
      json: { contentType: 'image/webp' },
    })
  ).body;
  return { alice, listId, itemId, ticket };
}

const exists = async (key: string) => (await deps.storage.read(key)) !== null;

describe('image upload', () => {
  it('says not found when the list is deleted while a photo is attached', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    await upload(ticket.full, webp(200));
    await upload(ticket.thumb, webp(100));
    // The delete lands after the upload was checked, before it is moved.
    const send = S3Client.prototype.send as (command: unknown) => unknown;
    let deleted = false;
    const spy = vi
      .spyOn(S3Client.prototype, 'send')
      .mockImplementation(async function (this: S3Client, command: any) {
        if (command instanceof CopyObjectCommand && !deleted) {
          deleted = true;
          await alice.json(`/api/lists/${listId}`, { method: 'DELETE' });
        }
        return send.call(this, command);
      } as any);
    try {
      const res = await alice.json(
        `/api/lists/${listId}/items/${itemId}/image`,
        { method: 'PUT', json: { uploadId: ticket.uploadId } },
      );
      expect(deleted).toBe(true);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    } finally {
      spy.mockRestore();
    }
  });

  it('gives a ticket with the DESIGN.md limits', async () => {
    const { ticket, listId } = await setup();
    expect(ticket.maxBytes).toBe(2 * 1024 * 1024);
    expect(ticket.full.fields.key).toBe(
      `tmp/${listId}/${ticket.uploadId}/full`,
    );
    expect(ticket.thumb.fields.key).toBe(
      `tmp/${listId}/${ticket.uploadId}/thumb`,
    );
    expect(ticket.full.fields.Policy).toBeTruthy();
    const policy = JSON.parse(
      Buffer.from(ticket.full.fields.Policy, 'base64').toString(),
    );
    expect(JSON.stringify(policy.conditions)).toContain(
      `"content-length-range",1,${LIMITS.imageBytes}`,
    );
  });

  it('uploads two files, attaches them to an item, and serves them', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    expect((await upload(ticket.full, webp(200))).status).toBeLessThan(300);
    expect((await upload(ticket.thumb, webp(100))).status).toBeLessThan(300);

    const attached = await alice.json(
      `/api/lists/${listId}/items/${itemId}/image`,
      {
        method: 'PUT',
        json: { uploadId: ticket.uploadId, thumbhash: 'abc123' },
      },
    );
    expect(attached.status).toBe(200);
    const key = attached.body.item.imageKey as string;
    expect(key).toBeTruthy();
    expect(attached.body.item.thumbhash).toBe('abc123');

    // Moved out of tmp/ into the list's folder.
    expect(await exists(`tmp/${listId}/${ticket.uploadId}/full`)).toBe(false);
    expect(await exists(`img/lists/${listId}/${key}/full`)).toBe(true);

    const full = await app.request(imagePath(listId, key, 'full'));
    expect(full.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('image/webp');
    expect(full.headers.get('cache-control')).toContain('immutable');
    expect((await full.arrayBuffer()).byteLength).toBe(200);
    expect((await app.request(imagePath(listId, key, 'thumb'))).status).toBe(
      200,
    );
    expect((await app.request('/img/lists/nope/nope/full')).status).toBe(404);
    expect((await app.request('/img/tmp/whatever')).status).toBe(404);

    const read = await alice.json(`/api/lists/${listId}`);
    expect(read.body.items.find((i: any) => i.id === itemId).imageKey).toBe(
      key,
    );
  });

  it('takes JPEG from a browser that cannot encode WebP, and serves it as JPEG', async () => {
    const { alice, listId, itemId } = await setup();
    const { body: ticket } = await alice.json(`/api/lists/${listId}/images`, {
      json: { contentType: 'image/jpeg' },
    });
    expect(ticket.full.fields['Content-Type']).toBe('image/jpeg');
    expect((await upload(ticket.full, jpeg(200))).status).toBeLessThan(300);
    expect((await upload(ticket.thumb, jpeg(100))).status).toBeLessThan(300);
    const attached = await alice.json(
      `/api/lists/${listId}/items/${itemId}/image`,
      { method: 'PUT', json: { uploadId: ticket.uploadId } },
    );
    expect(attached.status).toBe(200);
    for (const size of ['full', 'thumb'] as const) {
      const served = await app.request(
        imagePath(listId, attached.body.item.imageKey, size),
      );
      expect(served.status).toBe(200);
      expect(served.headers.get('content-type')).toBe('image/jpeg');
      expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    }
  });

  it('allows no type but WebP and JPEG, and only the one asked for', async () => {
    const { alice, listId, itemId } = await setup();
    const presign = (contentType: string) =>
      alice.json(`/api/lists/${listId}/images`, { json: { contentType } });
    for (const type of [
      'image/png',
      'image/heic',
      'image/svg+xml',
      'text/html',
    ])
      expect((await presign(type)).status).toBe(400);

    const { body: ticket } = await presign('image/jpeg');
    const swapped = await upload(ticket.full, webp(), {
      contentType: 'image/webp',
    });
    expect(swapped.status).toBeGreaterThanOrEqual(400);
    // Claims JPEG, holds something else.
    await upload(ticket.full, webp());
    await upload(ticket.thumb, jpeg());
    const fake = await alice.json(
      `/api/lists/${listId}/items/${itemId}/image`,
      { method: 'PUT', json: { uploadId: ticket.uploadId } },
    );
    expect(fake.status).toBe(422);
    expect(fake.body.error.code).toBe('upload_invalid');
  });

  it('replaces an image, deleting the old files, and removes it with the item', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    const attach = async (t: typeof ticket) => {
      await upload(t.full, webp());
      await upload(t.thumb, webp());
      return (
        await alice.json(`/api/lists/${listId}/items/${itemId}/image`, {
          method: 'PUT',
          json: { uploadId: t.uploadId },
        })
      ).body.item.imageKey as string;
    };
    const first = await attach(ticket);
    const second = await attach(
      (
        await alice.json(`/api/lists/${listId}/images`, {
          method: 'POST',
          json: { contentType: 'image/webp' },
        })
      ).body,
    );
    expect(second).not.toBe(first);
    expect(await exists(`img/lists/${listId}/${first}/full`)).toBe(false);
    expect(await exists(`img/lists/${listId}/${second}/full`)).toBe(true);

    await alice.json(`/api/lists/${listId}/items/${itemId}`, {
      method: 'DELETE',
    });
    expect(await exists(`img/lists/${listId}/${second}/full`)).toBe(false);
  });

  it('deletes the list’s images with the list', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    await upload(ticket.full, webp());
    await upload(ticket.thumb, webp());
    const key = (
      await alice.json(`/api/lists/${listId}/items/${itemId}/image`, {
        method: 'PUT',
        json: { uploadId: ticket.uploadId },
      })
    ).body.item.imageKey;
    await alice.json(`/api/lists/${listId}`, { method: 'DELETE' });
    expect(await exists(`img/lists/${listId}/${key}/thumb`)).toBe(false);
  });

  it('removes an image from an item on request', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    await upload(ticket.full, webp());
    await upload(ticket.thumb, webp());
    await alice.json(`/api/lists/${listId}/items/${itemId}/image`, {
      method: 'PUT',
      json: { uploadId: ticket.uploadId },
    });
    const removed = await alice.json(
      `/api/lists/${listId}/items/${itemId}/image`,
      { method: 'DELETE' },
    );
    expect(removed.status).toBe(200);
    expect(removed.body.item.imageKey).toBeUndefined();
  });

  it('keeps one picture: a link replaces an upload and an upload replaces a link', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    const path = `/api/lists/${listId}/items/${itemId}`;
    const link = 'https://example.test/a.png';
    await alice.json(path, { method: 'PATCH', json: { image: link } });

    await upload(ticket.full, webp());
    await upload(ticket.thumb, webp());
    const up = await alice.json(`${path}/image`, {
      method: 'PUT',
      json: { uploadId: ticket.uploadId },
    });
    const key = up.body.item.imageKey as string;
    expect(up.body.item.image).toBeUndefined();
    expect(await exists(`img/lists/${listId}/${key}/full`)).toBe(true);

    const other = 'https://example.test/b.png';
    const patched = await alice.json(path, {
      method: 'PATCH',
      json: { image: other },
    });
    expect(patched.body.item.image).toBe(other);
    expect(patched.body.item.imageKey).toBeUndefined();
    expect(await exists(`img/lists/${listId}/${key}/full`)).toBe(false);

    // Remove picture clears a link too.
    const removed = await alice.json(`${path}/image`, { method: 'DELETE' });
    expect(removed.body.item.image).toBeUndefined();
    const read = await alice.json(`/api/lists/${listId}`);
    const item = read.body.items.find((i: any) => i.id === itemId);
    expect(item.image).toBeUndefined();
    expect(item.imageKey).toBeUndefined();
  });

  it('refuses a link that is not http(s)', async () => {
    const { alice, listId, itemId } = await setup();
    const res = await alice.json(`/api/lists/${listId}/items/${itemId}`, {
      method: 'PATCH',
      json: { image: 'javascript:alert(1)' },
    });
    expect(res.status).toBe(400);
  });

  it('refuses a file over 2 MB at the storage layer', async () => {
    const { ticket } = await setup();
    const res = await upload(ticket.full, webp(LIMITS.imageBytes + 1));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await exists(ticket.full.fields.key!)).toBe(false);
    // Exactly at the limit is fine.
    expect(
      (await upload(ticket.full, webp(LIMITS.imageBytes))).status,
    ).toBeLessThan(300);
  });

  it('refuses other content types, other keys and empty files', async () => {
    const { ticket, listId } = await setup();
    const png = await upload(ticket.full, webp(), { contentType: 'image/png' });
    expect(png.status).toBeGreaterThanOrEqual(400);
    const html = await upload(ticket.full, webp(), {
      contentType: 'text/html',
    });
    expect(html.status).toBeGreaterThanOrEqual(400);
    const otherKey = await upload(ticket.full, webp(), {
      fields: { key: `img/lists/${listId}/forged/full` },
    });
    expect(otherKey.status).toBeGreaterThanOrEqual(400);
    const empty = await upload(ticket.full, new Uint8Array(0));
    expect(empty.status).toBeGreaterThanOrEqual(400);
  });

  it('refuses to attach missing, oversized-by-lie or mislabelled uploads', async () => {
    const { alice, listId, itemId, ticket } = await setup();
    const attach = (uploadId: string) =>
      alice.json(`/api/lists/${listId}/items/${itemId}/image`, {
        method: 'PUT',
        json: { uploadId },
      });

    const missing = await attach(ticket.uploadId);
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('upload_missing');

    // Right content type, but the bytes are HTML.
    await upload(
      ticket.full,
      new TextEncoder().encode('<script>alert(1)</script>'),
    );
    await upload(ticket.thumb, webp());
    const fake = await attach(ticket.uploadId);
    expect(fake.status).toBe(422);
    expect(fake.body.error.code).toBe('upload_invalid');

    // Only one of the two files.
    const half = (
      await alice.json(`/api/lists/${listId}/images`, {
        method: 'POST',
        json: { contentType: 'image/webp' },
      })
    ).body;
    await upload(half.full, webp());
    expect((await attach(half.uploadId)).status).toBe(422);

    const item = (await alice.json(`/api/lists/${listId}`)).body.items.find(
      (i: any) => i.id === itemId,
    );
    expect(item.imageKey).toBeUndefined();
  });

  it('does not let one list use another list’s upload', async () => {
    const { alice, ticket } = await setup();
    const other = (
      await alice.json('/api/lists', {
        json: { name: 'Other', items: sampleItems(1) },
      })
    ).body;
    await upload(ticket.full, webp());
    await upload(ticket.thumb, webp());
    const res = await alice.json(
      `/api/lists/${other.list.id}/items/${other.items[0].id}/image`,
      {
        method: 'PUT',
        json: { uploadId: ticket.uploadId },
      },
    );
    expect(res.status).toBe(422);
  });
});

describe('upload URLs for a phone on the network', () => {
  it('are paths on the site when S3_PUBLIC_PATH is set, and still work with the same fields', async () => {
    const { makeDeps } = await import('./helpers');
    const local = makeDeps({ S3_PUBLIC_PATH: '/s3' });
    const ticket = await local.storage.presignUpload('listx', 'image/webp');
    expect(ticket.full.url).toBe('/s3/snapsort-test');
    expect(ticket.thumb.url).toBe('/s3/snapsort-test');
    expect(ticket.full.fields.key).toBe(`tmp/listx/${ticket.uploadId}/full`);
    // The dev server strips /s3 and forwards to MinIO: do the same here.
    const direct = await upload(
      {
        ...ticket.full,
        url: `http://127.0.0.1:9030${ticket.full.url.slice(3)}`,
      },
      webp(),
    );
    expect(direct.status).toBeLessThan(300);
  });

  it('are full S3 URLs without it', async () => {
    const { ticket } = await setup();
    expect(ticket.full.url).toMatch(/^https?:\/\//);
  });
});
