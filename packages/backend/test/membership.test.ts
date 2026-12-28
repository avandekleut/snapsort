import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { LIMITS } from 'shared';
import { findInvite, joinWithInvite } from '../src/db/members';
import { createUser } from '../src/db/users';
import {
  Browser,
  deps,
  sampleItems,
  signInAs,
  uniqueEmail,
  waitForMails,
} from './helpers';

async function newList(owner: Browser, name = 'Shared', count = 3) {
  const res = await owner.json('/api/lists', {
    json: { name, items: sampleItems(count) },
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.list.id as string,
    ids: res.body.items.map((i: any) => i.id) as string[],
  };
}

async function signedInOwner() {
  const owner = new Browser();
  await signInAs(owner, uniqueEmail());
  return owner;
}

async function newLink(owner: Browser, listId: string, json: object = {}) {
  const res = await owner.json(`/api/lists/${listId}/invite-links`, { json });
  expect(res.status).toBe(201);
  return res.body.link as { id: string; token: string };
}

const join = (b: Browser, token: string) =>
  b.json(`/api/join/${token}`, { method: 'POST' });

async function metaOf(listId: string) {
  const { Item } = await deps.db.doc.send(
    new GetCommand({
      TableName: deps.db.table,
      Key: { PK: `LIST#${listId}`, SK: 'META' },
    }),
  );
  return Item!;
}

async function linkOf(listId: string, linkId: string) {
  const { Item } = await deps.db.doc.send(
    new GetCommand({
      TableName: deps.db.table,
      Key: { PK: `LIST#${listId}`, SK: `INVITE#${linkId}` },
    }),
  );
  return Item!;
}

describe('removed members', () => {
  it('cannot rejoin through a link, with a clear message', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const guest = new Browser();
    expect((await join(guest, link.token)).status).toBe(200);
    const guestId = (await guest.me()).id;

    expect(
      (
        await owner.json(`/api/lists/${id}/members/${guestId}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(200);

    const preview = await guest.json(`/api/join/${link.token}`);
    expect(preview.body).toMatchObject({ status: 'removed', list: null });
    const again = await join(guest, link.token);
    expect(again.status).toBe(403);
    expect(again.body.error.message).toBe(
      'The list owner removed you from this list.',
    );
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);

    // Someone else still joins through the same link.
    expect((await join(new Browser(), link.token)).status).toBe(200);
  });

  it('are also kept out by a new link, and by "remove everyone from this link"', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const leaked = await newLink(owner, id);
    const fresh = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, leaked.token);
    await owner.json(
      `/api/lists/${id}/invite-links/${leaked.id}/remove-members`,
      { method: 'POST' },
    );
    expect((await join(guest, fresh.token)).status).toBe(403);
  });

  it('are let back in by an email invite from the owner', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const address = uniqueEmail();
    await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [address] },
    });
    const first = (await waitForMails(address, 1))[0]!;
    const oldToken = first.text.match(/\/join\/([A-Za-z0-9_-]+)/)![1]!;
    const guest = new Browser();
    expect((await join(guest, oldToken)).status).toBe(200);
    const guestId = (await guest.me()).id;
    await owner.json(`/api/lists/${id}/members/${guestId}`, {
      method: 'DELETE',
    });

    // The invite they used doesn't let them straight back in, and neither does the link.
    expect((await join(guest, oldToken)).status).toBe(409);
    expect((await join(guest, link.token)).status).toBe(403);

    await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [address] },
    });
    const second = (await waitForMails(address, 2))[1]!;
    const newToken = second.text.match(/\/join\/([A-Za-z0-9_-]+)/)![1]!;
    expect((await guest.json(`/api/join/${newToken}`)).body.status).toBe('ok');
    expect((await join(guest, newToken)).status).toBe(200);
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(200);
    // The removal is lifted for links too.
    await owner.json(`/api/lists/${id}/members/${guestId}`, {
      method: 'DELETE',
    });
    expect((await join(guest, link.token)).status).toBe(403);
  });
});

describe('the members-per-list cap', () => {
  it('counts joins and removals on the list', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const a = new Browser();
    const b = new Browser();
    await join(a, link.token);
    await join(b, link.token);
    expect((await metaOf(id)).memberCount).toBe(2);
    await owner.json(`/api/lists/${id}/members/${(await a.me()).id}`, {
      method: 'DELETE',
    });
    expect((await metaOf(id)).memberCount).toBe(1);
    expect((await linkOf(id, link.id)).joinCount).toBe(1);
  });

  it('refuses a join when the list is full, with a friendly message', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    await deps.db.doc.send(
      new UpdateCommand({
        TableName: deps.db.table,
        Key: { PK: `LIST#${id}`, SK: 'META' },
        UpdateExpression: 'SET memberCount = :n',
        ExpressionAttributeValues: { ':n': LIMITS.membersPerList },
      }),
    );
    const guest = new Browser();
    expect((await guest.json(`/api/join/${link.token}`)).body.status).toBe(
      'listFull',
    );
    const res = await join(guest, link.token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('limit_reached');
    expect(res.body.error.message).toMatch(/full/);
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);
    // The link's own count didn't move.
    expect((await linkOf(id, link.id)).joinCount).toBe(0);
  });

  it('lets only as many join as there is room for, even all at once', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const invite = (await findInvite(deps.db, link.token))!;
    const users = await Promise.all(
      Array.from({ length: 6 }, () => createUser(deps.db)),
    );
    const results = await Promise.all(
      users.map((u, i) => joinWithInvite(deps.db, invite, u.id, `P${i}`, 3)),
    );
    expect(results.filter((r) => r === 'joined')).toHaveLength(3);
    expect(results.filter((r) => r === 'listFull')).toHaveLength(3);
    expect((await metaOf(id)).memberCount).toBe(3);
    expect((await linkOf(id, link.id)).joinCount).toBe(3);
  });

  it('starts the counter from the real members on a list made before it existed', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    await join(new Browser(), link.token);
    await deps.db.doc.send(
      new UpdateCommand({
        TableName: deps.db.table,
        Key: { PK: `LIST#${id}`, SK: 'META' },
        UpdateExpression: 'REMOVE memberCount',
      }),
    );
    await join(new Browser(), link.token);
    expect((await metaOf(id)).memberCount).toBe(2);
  });
});
