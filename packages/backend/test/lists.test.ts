import { BatchWriteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { LIMITS } from 'shared';
import { deleteList, getList } from '../src/db/lists';
import { Browser, deps, sampleItems } from './helpers';

async function newList(
  browser: Browser,
  body: object = { name: 'Lego', items: sampleItems(3) },
) {
  const res = await browser.json('/api/lists', { json: body });
  expect(res.status).toBe(201);
  return res.body;
}

describe('lists', () => {
  it('creates a list with items and reads it back', async () => {
    const alice = new Browser();
    const { list, items } = await newList(alice, {
      name: 'Lego',
      items: [
        {
          label: 'Castle',
          copies: 3,
          details: [
            ['Set', '10'],
            ['Category', 'Icons'],
          ],
        },
        { label: 'Ship', image: 'https://example.test/ship.png' },
      ],
      settings: { offerNarrowDown: true },
    });
    expect(list.itemCount).toBe(2);
    expect(list.settings).toMatchObject({
      sidebar: true,
      offerNarrowDown: true,
    });
    expect(items.map((i: any) => [i.label, i.copies])).toEqual([
      ['Castle', 3],
      ['Ship', 1],
    ]);

    const read = await alice.json(`/api/lists/${list.id}`);
    expect(read.status).toBe(200);
    expect(read.body.list.name).toBe('Lego');
    expect(read.body.items.map((i: any) => i.label)).toEqual([
      'Castle',
      'Ship',
    ]);
    expect(read.body.items[0].details).toEqual([
      ['Set', '10'],
      ['Category', 'Icons'],
    ]);

    const all = await alice.json('/api/lists');
    expect(all.body.lists.map((l: any) => l.id)).toContain(list.id);
  });

  it('updates name and settings, and deletes', async () => {
    const alice = new Browser();
    const { list } = await newList(alice);
    const patched = await alice.json(`/api/lists/${list.id}`, {
      method: 'PATCH',
      json: { name: 'Bricks', settings: { sidebar: false } },
    });
    expect(patched.body.list).toMatchObject({
      name: 'Bricks',
      settings: { sidebar: false, offerNarrowDown: false },
    });
    const del = await alice.json(`/api/lists/${list.id}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect((await alice.json(`/api/lists/${list.id}`)).status).toBe(404);
    expect(
      (await alice.json('/api/lists')).body.lists.map((l: any) => l.id),
    ).not.toContain(list.id);
  });

  it('finishes a delete that failed part way when it is retried', async () => {
    const alice = new Browser();
    const { list } = await newList(alice, {
      name: 'Big',
      items: sampleItems(60),
    });
    // The second batch of deletes fails, as if the function died mid-way.
    let batches = 0;
    const flaky = {
      table: deps.db.table,
      doc: {
        send: (command: any) => {
          if (command instanceof BatchWriteCommand && ++batches === 2)
            throw new Error('boom');
          return deps.db.doc.send(command);
        },
      },
    } as unknown as typeof deps.db;
    await expect(deleteList(flaky, list.id)).rejects.toThrow('boom');

    // The list is still there, so the owner can retry.
    expect(await getList(deps.db, list.id)).not.toBeNull();
    expect(
      (await alice.json('/api/lists')).body.lists.map((l: any) => l.id),
    ).toContain(list.id);

    const del = await alice.json(`/api/lists/${list.id}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect(await getList(deps.db, list.id)).toBeNull();
    const { Items } = await deps.db.doc.send(
      new QueryCommand({
        TableName: deps.db.table,
        KeyConditionExpression: 'PK = :p',
        ExpressionAttributeValues: { ':p': `LIST#${list.id}` },
      }),
    );
    expect(Items).toEqual([]);
  });

  it('adds, edits and removes single items and keeps the count', async () => {
    const alice = new Browser();
    const { list } = await newList(alice);
    const added = await alice.json(`/api/lists/${list.id}/items`, {
      json: { items: [{ label: 'New', copies: 2 }] },
    });
    expect(added.status).toBe(201);
    const id = added.body.items[0].id;

    const edit = await alice.json(`/api/lists/${list.id}/items/${id}`, {
      method: 'PATCH',
      json: { label: 'Renamed', copies: 5, details: [['a', 'hi']] },
    });
    expect(edit.body.item).toMatchObject({
      label: 'Renamed',
      copies: 5,
      details: [['a', 'hi']],
    });
    const cleared = await alice.json(`/api/lists/${list.id}/items/${id}`, {
      method: 'PATCH',
      json: { details: null },
    });
    expect(cleared.body.item.details).toBeUndefined();

    expect(
      (await alice.json(`/api/lists/${list.id}`)).body.list.itemCount,
    ).toBe(4);
    expect(
      (
        await alice.json(`/api/lists/${list.id}/items/${id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(200);
    const after = await alice.json(`/api/lists/${list.id}`);
    expect(after.body.list.itemCount).toBe(3);
    expect(after.body.items).toHaveLength(3);
    expect(
      (
        await alice.json(`/api/lists/${list.id}/items/${id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await alice.json(`/api/lists/${list.id}/items/nope`, {
          method: 'PATCH',
          json: { label: 'x' },
        })
      ).status,
    ).toBe(404);
  });

  it('validates input', async () => {
    const alice = new Browser();
    for (const body of [
      {},
      { name: '' },
      { name: 'x'.repeat(LIMITS.listName + 1) },
      { name: 'ok', items: [{ label: '' }] },
      { name: 'ok', items: [{ label: 'a', copies: 0 }] },
      { name: 'ok', items: [{ label: 'a', image: 'javascript:alert(1)' }] },
    ]) {
      const res = await alice.json('/api/lists', { json: body });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('bad_request');
    }
  });

  it('reorders items, leaving unnamed ones in place', async () => {
    const alice = new Browser();
    const { list, items } = await newList(alice, {
      name: 'Order',
      items: sampleItems(4),
    });
    const [a, b, c, d] = items.map((i: any) => i.id as string);
    const put = (order: string[]) =>
      alice.json(`/api/lists/${list.id}/items-order`, {
        method: 'PUT',
        json: { order },
      });
    const labels = async () =>
      (await alice.json(`/api/lists/${list.id}`)).body.items.map(
        (i: any) => i.id,
      );

    expect((await put([d, c, b, a])).status).toBe(200);
    expect(await labels()).toEqual([d, c, b, a]);

    // Only b and d named: they swap places, a and c stay.
    await put([a, b, c, d]);
    await put([d, b]);
    expect(await labels()).toEqual([a, d, c, b]);

    // Unknown ids are ignored; someone else can't reorder.
    expect((await put(['nope', a])).status).toBe(200);
    expect(await labels()).toEqual([a, d, c, b]);
    const bob = new Browser();
    const res = await bob.json(`/api/lists/${list.id}/items-order`, {
      method: 'PUT',
      json: { order: [b, a] },
    });
    expect(res.status).toBe(404);
  });

  it('holds at most 2000 items per list', async () => {
    const alice = new Browser();
    const { list } = await newList(alice, {
      name: 'Big',
      items: sampleItems(500),
    });
    for (let i = 0; i < 3; i++) {
      const res = await alice.json(`/api/lists/${list.id}/items`, {
        json: { items: sampleItems(500) },
      });
      expect(res.status).toBe(201);
    }
    const full = await alice.json(`/api/lists/${list.id}`);
    expect(full.body.list.itemCount).toBe(2000);
    expect(full.body.items).toHaveLength(2000);
    const over = await alice.json(`/api/lists/${list.id}/items`, {
      json: { items: sampleItems(1) },
    });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('limit_reached');
    expect(
      (await alice.json(`/api/lists/${list.id}`)).body.list.itemCount,
    ).toBe(2000);
  });
});

describe('authorisation', () => {
  it('keeps other people out of a list, with 404 so ids can’t be probed', async () => {
    const alice = new Browser();
    const mallory = new Browser();
    const { list, items } = await newList(alice);
    const itemId = items[0].id;

    const attempts: [string, string, object?][] = [
      ['GET', `/api/lists/${list.id}`],
      ['PATCH', `/api/lists/${list.id}`, { name: 'mine now' }],
      ['DELETE', `/api/lists/${list.id}`],
      ['POST', `/api/lists/${list.id}/items`, { items: [{ label: 'x' }] }],
      ['PATCH', `/api/lists/${list.id}/items/${itemId}`, { label: 'x' }],
      ['DELETE', `/api/lists/${list.id}/items/${itemId}`],
      ['GET', `/api/lists/${list.id}/ranking`],
      ['POST', `/api/lists/${list.id}/images`, { contentType: 'image/webp' }],
    ];
    for (const [method, path, json] of attempts) {
      const res = await mallory.json(path, {
        method,
        ...(json ? { json } : {}),
      });
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    expect((await mallory.json('/api/lists')).body.lists).toEqual([]);
    // Nothing changed.
    const read = await alice.json(`/api/lists/${list.id}`);
    expect(read.body.list.name).toBe('Lego');
    expect(read.body.items).toHaveLength(3);
  });

  it('gives each browser its own lists until they sign in as the same user', async () => {
    const a = new Browser();
    const b = new Browser();
    await newList(a);
    expect((await b.json('/api/lists')).body.lists).toHaveLength(0);
    expect((await a.json('/api/lists')).body.lists).toHaveLength(1);
  });
});
