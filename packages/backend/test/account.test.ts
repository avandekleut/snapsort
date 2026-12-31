import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { answer, question, start, type RankingState } from 'shared';
import { createApp } from '../src/app';
import { getEmailOwner } from '../src/db/users';
import { getRanking, saveRanking } from '../src/db/ranking';
import {
  Browser,
  deps,
  sampleItems,
  tokenFromMail,
  uniqueEmail,
  waitForMail,
} from './helpers';

const WEBP = (() => {
  const data = new Uint8Array(64);
  data.set(new TextEncoder().encode('RIFF'), 0);
  data.set(new TextEncoder().encode('WEBP'), 8);
  return data;
})();

function stateFor(ids: string[]): RankingState {
  let sort = start(ids);
  if (question(sort)) sort = answer(sort, 'current');
  return {
    sort,
    notInterested: [],
    triage: null,
    sidebar: null,
    choice: null,
    milestones: [],
    again: null,
    lastAgain: null,
  };
}

async function signIn(browser: Browser) {
  const email = uniqueEmail();
  await browser.json('/api/auth/email', { json: { email } });
  const token = tokenFromMail((await waitForMail(email)).text);
  expect(
    (await browser.json('/api/auth/verify', { json: { token } })).status,
  ).toBe(200);
  return email;
}

/** A user with a list that has a picture, plus their ranking of it. */
async function populated(browser: Browser) {
  const { body } = await browser.json('/api/lists', {
    json: { name: 'Mine', items: sampleItems(3) },
  });
  const listId = body.list.id as string;
  const itemId = body.items[0].id as string;
  const ticket = (
    await browser.json(`/api/lists/${listId}/images`, {
      method: 'POST',
      json: { contentType: 'image/webp' },
    })
  ).body;
  for (const post of [ticket.full, ticket.thumb]) {
    const form = new FormData();
    for (const [k, v] of Object.entries(post.fields))
      form.append(k, v as string);
    form.append('file', new Blob([WEBP as any]), 'x.webp');
    await fetch(post.url, { method: 'POST', body: form });
  }
  const key = (
    await browser.json(`/api/lists/${listId}/items/${itemId}/image`, {
      method: 'PUT',
      json: { uploadId: ticket.uploadId },
    })
  ).body.item.imageKey as string;
  await browser.json(`/api/lists/${listId}/ranking`, {
    method: 'PUT',
    json: {
      expectedVersion: 0,
      state: stateFor(body.items.map((i: any) => i.id)),
    },
  });
  return {
    listId,
    imageKey: key,
    itemIds: body.items.map((i: any) => i.id) as string[],
  };
}

const imageExists = async (listId: string, key: string) =>
  (await deps.storage.read(`img/lists/${listId}/${key}/full`)) !== null;

async function rowsOf(pk: string) {
  const { Items } = await deps.db.doc.send(
    new QueryCommand({
      TableName: deps.db.table,
      KeyConditionExpression: 'PK = :p',
      ExpressionAttributeValues: { ':p': pk },
    }),
  );
  return Items ?? [];
}

describe('delete my account', () => {
  it('removes the user, email, lists, images and rankings, and clears the cookie', async () => {
    const alice = new Browser();
    const email = await signIn(alice);
    const me = await alice.me();
    const mine = await populated(alice);

    // Someone else's list that Alice has a ranking on (rounds will allow this).
    const bob = new Browser();
    const bobs = await populated(bob);
    await saveRanking(deps.db, bobs.listId, me.id, 0, stateFor(bobs.itemIds));

    const res = await alice.json('/api/me', { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(alice.rawSetCookies.at(-1)).toMatch(/^sid=;|Max-Age=0/i);
    expect(alice.cookies.size).toBe(0);

    expect(await rowsOf(`USER#${me.id}`)).toEqual([]);
    expect(await getEmailOwner(deps.db, email.toLowerCase())).toBeNull();
    expect(await rowsOf(`LIST#${mine.listId}`)).toEqual([]);
    expect(await imageExists(mine.listId, mine.imageKey)).toBe(false);
    expect(await getRanking(deps.db, bobs.listId, me.id)).toBeNull();

    // Bob is untouched.
    const read = await bob.json(`/api/lists/${bobs.listId}`);
    expect(read.status).toBe(200);
    expect(read.body.items).toHaveLength(3);
    expect(await imageExists(bobs.listId, bobs.imageKey)).toBe(true);
    expect(
      (await bob.json(`/api/lists/${bobs.listId}/ranking`)).body.ranking
        .version,
    ).toBe(1);

    // The next request is a fresh anonymous user.
    const fresh = await alice.me();
    expect(fresh.id).not.toBe(me.id);
    expect(fresh.email).toBeNull();
  });

  it('works for an anonymous user, and is idempotent', async () => {
    const carol = new Browser();
    const me = await carol.me();
    const mine = await populated(carol);
    const cookies = new Map(carol.cookies);
    expect((await carol.json('/api/me', { method: 'DELETE' })).status).toBe(
      200,
    );
    expect(await rowsOf(`LIST#${mine.listId}`)).toEqual([]);
    // A second request with the old cookie still succeeds and changes nothing.
    carol.cookies = cookies;
    const again = await carol.json('/api/me', { method: 'DELETE' });
    expect(again.status).toBe(200);
    expect(await rowsOf(`USER#${me.id}`)).toEqual([]);
  });

  it('finishes on retry after a failure part-way', async () => {
    let calls = 0;
    const flaky = createApp({
      ...deps,
      storage: {
        ...deps.storage,
        async deleteListImages(listId: string) {
          // The first list goes, then storage fails on the second.
          if (++calls === 2) throw new Error('storage down');
          return deps.storage.deleteListImages(listId);
        },
      },
    });
    const dave = new Browser(flaky);
    const email = await signIn(dave);
    const me = await dave.me();
    const a = await populated(dave);
    const b = await populated(dave);

    const first = await dave.json('/api/me', { method: 'DELETE' });
    expect(first.status).toBe(500);
    // Nothing was thrown away that a retry needs: user, email and the list are still there.
    expect(await rowsOf(`USER#${me.id}`)).not.toEqual([]);
    expect(calls).toBe(2);
    expect(await getEmailOwner(deps.db, email.toLowerCase())).toBe(me.id);

    const retry = await dave.json('/api/me', { method: 'DELETE' });
    expect(retry.status).toBe(200);
    for (const x of [a, b]) {
      expect(await rowsOf(`LIST#${x.listId}`)).toEqual([]);
      expect(await imageExists(x.listId, x.imageKey)).toBe(false);
    }
    expect(await rowsOf(`USER#${me.id}`)).toEqual([]);
    expect(await getEmailOwner(deps.db, email.toLowerCase())).toBeNull();
    expect(dave.cookies.has('sid')).toBe(false);
  });
});
