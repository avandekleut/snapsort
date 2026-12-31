import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { start, type RankingState } from 'shared';
import { getList, listsOwnedBy } from '../src/db/lists';
import {
  claimReminder,
  findInvite,
  joinWithInvite,
  listEmailInvites,
  putEmailInvite,
  removeMember,
} from '../src/db/members';
import { mergeAnonymousUser } from '../src/db/merge';
import { getRanking, saveRanking } from '../src/db/ranking';
import { getUser } from '../src/db/users';
import { newInviteCode } from '../src/ids';
import {
  Browser,
  codeFromMail,
  deps,
  sampleItems,
  uniqueEmail,
  waitForMails,
} from './helpers';

const { db } = deps;

const stateFor = (ids: string[]): RankingState => ({
  sort: start(ids),
  notInterested: [],
  triage: null,
  sidebar: null,
  choice: null,
  milestones: [],
  again: null,
  lastAgain: null,
});

/** Signs the browser in with the emailed code; returns the response body. */
async function signIn(browser: Browser, email: string, nth = 1) {
  expect(
    (await browser.json('/api/auth/email', { json: { email } })).status,
  ).toBe(202);
  const mail = (await waitForMails(email, nth))[nth - 1]!;
  return browser.json('/api/auth/code', {
    json: { code: codeFromMail(mail.text) },
  });
}

/** An account with an email and, optionally, some lists. Returns its browser. */
async function account(lists = 0) {
  const browser = new Browser();
  const email = uniqueEmail();
  const me = await browser.me();
  for (let i = 0; i < lists; i++) await makeList(browser, `Account ${i}`);
  expect((await signIn(browser, email)).status).toBe(200);
  return { browser, email, id: me.id };
}

async function makeList(browser: Browser, name: string, items = 3) {
  const { body } = await browser.json('/api/lists', {
    json: { name, items: sampleItems(items) },
  });
  return {
    id: body.list.id as string,
    itemIds: body.items.map((i: any) => i.id) as string[],
  };
}

const names = async (browser: Browser) =>
  ((await browser.json('/api/lists')).body.lists as { name: string }[])
    .map((l) => l.name)
    .sort();

describe('merging an anonymous browser into the account it signs in as', () => {
  it('moves lists and rankings, deletes the anonymous user, leaves others alone', async () => {
    const owner = await account(1);
    const bystander = await account(1);
    const bystanderBefore = await names(bystander.browser);

    const phone = new Browser();
    const anon = await phone.me();
    const a = await makeList(phone, 'Phone A');
    const b = await makeList(phone, 'Phone B');
    expect(
      (
        await phone.json(`/api/lists/${a.id}/ranking`, {
          method: 'PUT',
          json: { expectedVersion: 0, state: stateFor(a.itemIds) },
        })
      ).status,
    ).toBe(200);

    const res = await signIn(phone, owner.email, 2);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: owner.id, email: owner.email });
    expect(res.body.merged).toEqual({ lists: 2, left: 0 });

    expect(await names(phone)).toEqual(['Account 0', 'Phone A', 'Phone B']);
    // Same view from the owner's other browser.
    expect(await names(owner.browser)).toEqual(await names(phone));
    const meta = await getList(db, a.id);
    expect(meta?.ownerId).toBe(owner.id);
    // Ranking row and its index moved.
    expect(await getRanking(db, a.id, anon.id)).toBeNull();
    const moved = await getRanking(db, a.id, owner.id);
    expect(moved?.version).toBe(1);
    expect(
      (await phone.json(`/api/lists/${a.id}/ranking`)).body.ranking.version,
    ).toBe(1);
    expect(await listsOwnedBy(db, anon.id)).toEqual([]);
    expect(await getUser(db, anon.id)).toBeNull();
    expect(await getList(db, b.id)).toMatchObject({ ownerId: owner.id });
    // Others untouched.
    expect(await names(bystander.browser)).toEqual(bystanderBefore);
  });

  it('moves a ranking on a list the anonymous user does not own, unless the account has one', async () => {
    const third = await account();
    const list = await makeList(third.browser, 'Shared');
    const list2 = await makeList(third.browser, 'Shared 2');
    const owner = await account();
    const phone = new Browser();
    const anon = await phone.me();

    await saveRanking(db, list.id, anon.id, 0, stateFor(['anon-list']));
    await saveRanking(db, list2.id, anon.id, 0, stateFor(['anon-list2']));
    await saveRanking(db, list2.id, owner.id, 0, stateFor(['own-list2']));

    const res = await signIn(phone, owner.email, 2);
    expect(res.body.merged).toEqual({ lists: 0, left: 0 });
    expect((await getRanking(db, list.id, owner.id))?.state.sort).toEqual(
      start(['anon-list']),
    );
    // The account's own ranking wins; the anonymous one is gone.
    expect((await getRanking(db, list2.id, owner.id))?.state.sort).toEqual(
      start(['own-list2']),
    );
    expect(await getRanking(db, list.id, anon.id)).toBeNull();
    expect(await getRanking(db, list2.id, anon.id)).toBeNull();
    expect(await getUser(db, anon.id)).toBeNull();
  });

  it('keeps a moved member remindable, and their email invite removable', async () => {
    const owner = await account(1);
    const listId = (await owner.browser.json('/api/lists')).body.lists[0]
      .id as string;
    const address = uniqueEmail();
    const code = newInviteCode();
    await putEmailInvite(db, listId, address, code, 'Sam');
    const invite = (await findInvite(db, code))!;

    const phone = new Browser();
    const anon = await phone.me();
    expect(await joinWithInvite(db, invite, anon.id, 'Sam')).toBe('joined');

    const sam = await account();
    await mergeAnonymousUser(db, anon.id, sam.id, 100);

    expect(await claimReminder(db, listId, sam.id, new Date(), 1000)).toBe(
      true,
    );
    expect(await removeMember(db, listId, sam.id)).toBe(true);
    expect(await listEmailInvites(db, listId)).toEqual([]);
  });

  it('moves what fits under the cap, newest first, and keeps the rest with the anonymous user', async () => {
    const owner = await account(2);
    const phone = new Browser();
    const anon = await phone.me();
    const old = await makeList(phone, 'Old');
    await new Promise((r) => setTimeout(r, 15));
    const mid = await makeList(phone, 'Mid');
    await new Promise((r) => setTimeout(r, 15));
    await makeList(phone, 'New');
    await saveRanking(db, old.id, anon.id, 0, stateFor(old.itemIds));

    // Room for one more list (cap 3, two already owned).
    const result = await mergeAnonymousUser(db, anon.id, owner.id, 3);
    expect(result).toEqual({ lists: 1, left: 2 });
    expect(
      (await listsOwnedBy(db, owner.id)).map((l) => l.name).sort(),
    ).toEqual(['Account 0', 'Account 1', 'New']);
    expect((await listsOwnedBy(db, anon.id)).map((l) => l.name).sort()).toEqual(
      ['Mid', 'Old'],
    );
    // The ranking on a list left behind stays with it, and the user row stays.
    expect(await getRanking(db, old.id, anon.id)).not.toBeNull();
    expect(await getRanking(db, old.id, owner.id)).toBeNull();
    expect(await getUser(db, anon.id)).not.toBeNull();
    expect(mid.id).toBeTruthy();

    // Nothing fits at all: nothing moves, nothing is lost.
    expect(await mergeAnonymousUser(db, anon.id, owner.id, 3)).toEqual({
      lists: 0,
      left: 2,
    });
  });

  it('reports the cap through the sign-in response', async () => {
    const owner = await account();
    const phone = new Browser();
    for (let i = 0; i < 2; i++) await makeList(phone, `P${i}`, 1);
    // Fill the account to the cap through the db, not 100 requests.
    const { createList } = await import('../src/db/lists');
    for (let i = 0; i < 99; i++)
      await createList(db, owner.id, `F${i}`, undefined);
    const res = await signIn(phone, owner.email, 2);
    expect(res.body.merged).toEqual({ lists: 1, left: 1 });
  });

  it('does nothing when the browser is already signed in with an email', async () => {
    const a = await account(1);
    const b = await account(1);
    const before = await names(a.browser);
    const res = await signIn(a.browser, b.email, 2);
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(b.id);
    expect(res.body.merged).toEqual({ lists: 0, left: 0 });
    // a's list stayed with a, and a's user still exists.
    expect(await names(b.browser)).toEqual(['Account 0']);
    expect((await listsOwnedBy(db, a.id)).map((l) => l.name)).toEqual(before);
    expect(await getUser(db, a.id)).not.toBeNull();
  });

  it('does nothing when signing in as the same user', async () => {
    const a = await account(1);
    const res = await signIn(a.browser, a.email, 2);
    expect(res.body.merged).toEqual({ lists: 0, left: 0 });
    expect(await names(a.browser)).toEqual(['Account 0']);
  });

  it('finishes after a failure part way, on the next run', async () => {
    const owner = await account();
    const phone = new Browser();
    const anon = await phone.me();
    const a = await makeList(phone, 'A');
    await makeList(phone, 'B');
    await saveRanking(db, a.id, anon.id, 0, stateFor(a.itemIds));

    // Lists move, then the first ranking transaction fails.
    let failed = false;
    const flaky = {
      ...db,
      doc: {
        send: (command: unknown, ...rest: unknown[]) => {
          if (command instanceof TransactWriteCommand && !failed) {
            failed = true;
            return Promise.reject(new Error('boom'));
          }
          return (db.doc.send as (...a: unknown[]) => unknown)(
            command,
            ...rest,
          );
        },
      },
    } as unknown as typeof db;
    await expect(
      mergeAnonymousUser(flaky, anon.id, owner.id, 100),
    ).rejects.toThrow('boom');
    expect((await listsOwnedBy(db, owner.id)).length).toBe(2);
    expect(await getRanking(db, a.id, anon.id)).not.toBeNull();
    expect(await getUser(db, anon.id)).not.toBeNull();

    // The retry (in the app: the link, still unused, or a new one).
    const result = await mergeAnonymousUser(db, anon.id, owner.id, 100);
    expect(result.left).toBe(0);
    expect(await getRanking(db, a.id, anon.id)).toBeNull();
    expect(await getRanking(db, a.id, owner.id)).not.toBeNull();
    expect(await getUser(db, anon.id)).toBeNull();
    // And running it a third time is harmless.
    expect(await mergeAnonymousUser(db, anon.id, owner.id, 100)).toEqual({
      lists: 0,
      left: 0,
    });
  });

  it('the code still works once, with the merge in it', async () => {
    // The link is used up after the merge (so a failed merge can be retried with it).
    const owner = await account();
    const phone = new Browser();
    await makeList(phone, 'Keep');
    const email = owner.email;
    expect(
      (await phone.json('/api/auth/email', { json: { email } })).status,
    ).toBe(202);
    const mail = (await waitForMails(email, 2))[1]!;
    const code = codeFromMail(mail.text);
    const ok = await phone.json('/api/auth/code', { json: { code } });
    expect(ok.body.merged.lists).toBe(1);
    // Used once only.
    const again = await phone.json('/api/auth/code', { json: { code } });
    expect(again.status).toBe(400);
  });
});
