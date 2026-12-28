import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import {
  answer,
  LIMITS,
  ownerResultsSchema,
  question,
  start,
  type RankingState,
} from 'shared';
import { findInvite, joinWithInvite } from '../src/db/members';
import { getRanking } from '../src/db/ranking';
import { getRunData, getRunMeta } from '../src/db/results';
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

/** Finishes a ranking by always answering "current". */
function finishedRanking(ids: string[]): RankingState {
  let sort = start(ids);
  for (let i = 0; i < 1000 && question(sort); i++)
    sort = answer(sort, 'current');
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

async function putRanking(b: Browser, listId: string, ids: string[]) {
  const res = await b.json(`/api/lists/${listId}/ranking`, {
    method: 'PUT',
    json: { expectedVersion: 0, state: finishedRanking(ids) },
  });
  expect(res.status).toBe(200);
}

describe('a sign-in merge', () => {
  it('rewrites the merged person in a stored draft run, and marks removed members', async () => {
    const owner = await signedInOwner();
    const { id, ids } = await newList(owner, 'Draft', 4);
    await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { ownerRanks: false } },
    });
    const link = await newLink(owner, id);

    const accountEmail = uniqueEmail();
    const account = new Browser();
    await signInAs(account, accountEmail);
    const accountId = (await account.me()).id;

    const guest = new Browser();
    const other = new Browser();
    const removed = new Browser();
    for (const b of [guest, other, removed]) {
      await join(b, link.token);
      await putRanking(b, id, ids);
    }
    const guestAnonId = (await guest.me()).id;
    const otherId = (await other.me()).id;
    const removedId = (await removed.me()).id;

    const first = ownerResultsSchema.parse(
      (await owner.json(`/api/lists/${id}/results/run`, { method: 'POST' }))
        .body,
    );
    expect(first.run!.people.map((p) => p.userId).sort()).toEqual(
      [guestAnonId, otherId, removedId].sort(),
    );
    // A lock on the person who will merge.
    const lockedItem = first.assignments.find((a) => a.userId === guestAnonId)!;
    expect(
      (
        await owner.json(`/api/lists/${id}/results/locks`, {
          method: 'PUT',
          json: { locks: [{ userId: guestAnonId, itemId: lockedItem.itemId }] },
        })
      ).status,
    ).toBe(200);
    await owner.json(`/api/lists/${id}/members/${removedId}`, {
      method: 'DELETE',
    });

    // The guest signs in to the account that already exists.
    await signInAs(guest, accountEmail, 1);
    expect((await guest.me()).id).toBe(accountId);

    const view = ownerResultsSchema.parse(
      (await owner.json(`/api/lists/${id}/results`)).body,
    );
    const byId = Object.fromEntries(view.run!.people.map((p) => [p.userId, p]));
    expect(Object.keys(byId).sort()).toEqual(
      [accountId, otherId, removedId].sort(),
    );
    expect(byId[accountId]!.gone).toBeUndefined();
    expect(byId[otherId]!.gone).toBeUndefined();
    // Removed: still in the old run, shown as removed, not a broken row.
    expect(byId[removedId]!.gone).toBe('removed');
    expect(view.assignments.some((a) => a.userId === guestAnonId)).toBe(false);
    expect(view.assignments.filter((a) => a.userId === accountId)).toHaveLength(
      first.assignments.filter((a) => a.userId === guestAnonId).length,
    );
    expect(view.run!.locks).toEqual([
      { userId: accountId, itemId: lockedItem.itemId },
    ]);
    // The stored snapshot was rewritten too, so lock edits and hand-outs still work.
    const meta = (await getRunMeta(deps.db, id))!;
    const snapshot = await getRunData<{ people: { userId: string }[] }>(
      deps.db,
      id,
      meta,
      's',
    );
    expect(snapshot.people.map((p) => p.userId)).not.toContain(guestAnonId);
    expect(snapshot.people.map((p) => p.userId)).toContain(accountId);
    expect(
      (
        await owner.json(`/api/lists/${id}/results/locks`, {
          method: 'PUT',
          json: { locks: view.run!.locks },
        })
      ).status,
    ).toBe(200);
    // No change since the run: the merged person's ranking version carried over.
    expect(view.changedSince).toBe(0);
  });

  it('takes the dropped membership off the member count and the link count', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    await join(account, link.token);
    const phone = new Browser();
    await join(phone, link.token);
    expect((await metaOf(id)).memberCount).toBe(2);
    expect((await linkOf(id, link.id)).joinCount).toBe(2);

    await signInAs(phone, email, 1);
    // Both were the same person: one membership left.
    expect((await metaOf(id)).memberCount).toBe(1);
    expect((await linkOf(id, link.id)).joinCount).toBe(1);
    const people = await owner.json(`/api/lists/${id}/people`);
    expect(people.body.members).toHaveLength(1);
  });

  it('carries a removal over to the account', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    const phone = new Browser();
    await join(phone, link.token);
    await owner.json(`/api/lists/${id}/members/${(await phone.me()).id}`, {
      method: 'DELETE',
    });
    await signInAs(phone, email, 1);
    expect((await join(phone, link.token)).status).toBe(403);
    expect((await join(account, link.token)).status).toBe(403);
  });
});

describe('leaving a list', () => {
  it('takes a member out with their ranking, and they can come back through a link', async () => {
    const owner = await signedInOwner();
    const { id, ids } = await newList(owner, 'Leavable', 4);
    const link = await newLink(owner, id);
    const guest = new Browser();
    const stayer = new Browser();
    await join(guest, link.token);
    await join(stayer, link.token);
    await putRanking(guest, id, ids);
    const guestId = (await guest.me()).id;
    expect((await metaOf(id)).memberCount).toBe(2);

    const left = await guest.json(`/api/lists/${id}/membership`, {
      method: 'DELETE',
    });
    expect(left.status).toBe(200);
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);
    expect(await getRanking(deps.db, id, guestId)).toBeNull();
    expect((await metaOf(id)).memberCount).toBe(1);
    expect((await linkOf(id, link.id)).joinCount).toBe(1);
    const people = await owner.json(`/api/lists/${id}/people`);
    expect(people.body.members).toHaveLength(1);
    // Leaving twice: they aren't in the list any more.
    expect(
      (await guest.json(`/api/lists/${id}/membership`, { method: 'DELETE' }))
        .status,
    ).toBe(404);

    // Unlike a removal, leaving doesn't block the link.
    expect((await guest.json(`/api/join/${link.token}`)).body.status).toBe(
      'ok',
    );
    expect((await join(guest, link.token)).status).toBe(200);
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(200);
    expect((await metaOf(id)).memberCount).toBe(2);
  });

  it('is refused for the owner, who deletes the list instead', async () => {
    const owner = await signedInOwner();
    const { id } = await newList(owner);
    const res = await owner.json(`/api/lists/${id}/membership`, {
      method: 'DELETE',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Delete it instead/);
    expect((await owner.json(`/api/lists/${id}`)).status).toBe(200);
    // And a stranger can't tell the list exists.
    expect(
      (
        await new Browser().json(`/api/lists/${id}/membership`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404);
  });

  it('leaves them in an old draft run, shown as left', async () => {
    const owner = await signedInOwner();
    const { id, ids } = await newList(owner, 'Draft', 4);
    await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { ownerRanks: false } },
    });
    const link = await newLink(owner, id);
    const a = new Browser();
    const b = new Browser();
    for (const x of [a, b]) {
      await join(x, link.token);
      await putRanking(x, id, ids);
    }
    const aId = (await a.me()).id;
    const bId = (await b.me()).id;
    await owner.json(`/api/lists/${id}/results/run`, { method: 'POST' });
    await a.json(`/api/lists/${id}/membership`, { method: 'DELETE' });

    const view = ownerResultsSchema.parse(
      (await owner.json(`/api/lists/${id}/results`)).body,
    );
    const byId = Object.fromEntries(view.run!.people.map((p) => [p.userId, p]));
    expect(byId[aId]!.gone).toBe('left');
    expect(byId[bId]!.gone).toBeUndefined();
    // Others sharing results don't see them.
    await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { resultsShared: true, showEveryone: true } },
    });
    const mine = (await b.json(`/api/lists/${id}/my-results`)).body;
    expect(mine.everyone.people.map((p: any) => p.userId)).toEqual([bId]);
  });
});
