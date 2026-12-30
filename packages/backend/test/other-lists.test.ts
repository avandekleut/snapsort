import { describe, expect, it } from 'vitest';
import {
  Browser,
  codeFromMail,
  deps,
  sampleItems,
  signInAs,
  uniqueEmail,
  waitForMail,
  waitForMails,
} from './helpers';
import { LIMITS } from 'shared';
import { countHits } from '../src/db/users';

async function owner(name = 'Alex') {
  const b = new Browser();
  await signInAs(b, uniqueEmail());
  await b.json('/api/me', { method: 'PATCH', json: { name } });
  return b;
}

async function list(b: Browser, name: string) {
  const res = await b.json('/api/lists', {
    json: { name, items: sampleItems(3) },
  });
  expect(res.status).toBe(201);
  return res.body.list.id as string;
}

async function linkOf(b: Browser, listId: string) {
  const res = await b.json(`/api/lists/${listId}/invite-link`, {
    method: 'POST',
  });
  return res.body.link.token as string;
}

/** Joins by link and confirms an email (so the person is a candidate). */
async function joinedByLink(token: string, withEmail = true) {
  const p = new Browser();
  expect((await p.json(`/api/join/${token}`, { method: 'POST' })).status).toBe(
    200,
  );
  const email = withEmail ? uniqueEmail() : null;
  if (email) await signInAs(p, email);
  return { p, email, id: (await p.me()).id };
}

const candidates = async (b: Browser, listId: string) => {
  const res = await b.json(`/api/lists/${listId}/invite-candidates`);
  expect(res.status).toBe(200);
  return res.body.candidates as {
    id: string;
    name: string;
    email: string | null;
    listId: string;
    listName: string;
  }[];
};

async function nameOnList(b: Browser, listId: string, userId: string) {
  const res = await b.json(`/api/lists/${listId}/people`);
  return (res.body.members as any[]).find((m) => m.userId === userId)?.name as
    string | undefined;
}

describe('invite candidates', () => {
  it('lists people from other lists, never other addresses', async () => {
    const o = await owner();
    const old = await list(o, 'Old list');
    const target = await list(o, 'New list');
    const token = await linkOf(o, old);
    const byLink = await joinedByLink(token);
    await joinedByLink(token, false); // anonymous: no address
    // Someone the owner invited by typing their address.
    const typed = uniqueEmail();
    await o.json(`/api/lists/${old}/email-invites`, {
      json: { emails: [typed] },
    });
    const mail = await waitForMail(typed);
    const typedToken = mail.text.match(/\/j\/([A-Za-z0-9_-]+)/)![1]!;
    const typedPerson = new Browser();
    await typedPerson.json(`/api/join/${typedToken}`, { method: 'POST' });
    await signInAs(typedPerson, typed, 1);

    const found = await candidates(o, target);
    expect(found).toHaveLength(2);
    const linkName = await nameOnList(o, old, byLink.id);
    const linkOne = found.find((c) => c.name === linkName)!;
    expect(linkOne).toMatchObject({
      listId: old,
      listName: 'Old list',
      email: null,
    });
    const typedOne = found.find((c) => c.email === typed)!;
    expect(typedOne.listName).toBe('Old list');
    // The address of the person who joined by link is nowhere in the response.
    const raw = JSON.stringify(
      (await o.json(`/api/lists/${target}/invite-candidates`)).body,
    );
    expect(raw).not.toContain(byLink.email!);
    expect(raw).not.toContain(byLink.id);
    // Ids are opaque.
    expect(found.every((c) => !c.id.includes('@'))).toBe(true);
  });

  it('is owner only', async () => {
    const o = await owner();
    const target = await list(o, 'Target');
    const other = new Browser();
    expect(
      (await other.json(`/api/lists/${target}/invite-candidates`)).status,
    ).toBe(404);
  });

  it('leaves out the owner, members, pending invites, removed and opted-out people', async () => {
    const o = await owner();
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    const oldToken = await linkOf(o, old);
    const targetToken = await linkOf(o, target);
    const plain = await joinedByLink(oldToken);
    const member = await joinedByLink(oldToken);
    const pending = await joinedByLink(oldToken);
    const removed = await joinedByLink(oldToken);
    const optedOut = await joinedByLink(oldToken);

    // member is already on the target list.
    await member.p.json(`/api/join/${targetToken}`, { method: 'POST' });
    // pending has an invite waiting on the target list.
    await o.json(`/api/lists/${target}/email-invites`, {
      json: { emails: [pending.email] },
    });
    // removed was removed from the target list.
    await removed.p.json(`/api/join/${targetToken}`, { method: 'POST' });
    await o.json(`/api/lists/${target}/members/${removed.id}`, {
      method: 'DELETE',
    });
    // optedOut stopped emails on a different list of the owner's.
    const third = await list(o, 'Third');
    const thirdToken = await linkOf(o, third);
    await optedOut.p.json(`/api/join/${thirdToken}`, { method: 'POST' });
    const { stopToken } = await import('../src/email/stop-token');
    const stop = await o.fetch(
      `/api/mail/stop?t=${stopToken(deps.config, third, optedOut.id)}`,
    );
    expect(stop.status).toBe(200);

    const found = await candidates(o, target);
    const names = found.map((c) => c.name);
    const nameOf = async (x: { id: string }) =>
      (await nameOnList(o, old, x.id))!;
    expect(names).toContain(await nameOf(plain));
    for (const gone of [member, pending, removed, optedOut])
      expect(names).not.toContain(await nameOf(gone));
    // The owner never appears, even though they are on every list.
    expect(found.every((c) => c.name !== 'Alex')).toBe(true);
  });

  it('does not offer people from other owners’ lists', async () => {
    const a = await owner('Ann');
    const b = await owner('Bo');
    const aList = await list(a, 'Ann list');
    await joinedByLink(await linkOf(a, aList));
    const bTarget = await list(b, 'Bo list');
    expect(await candidates(b, bTarget)).toEqual([]);
  });
});

describe('inviting people by candidate id', () => {
  it('sends the normal email, counts against the cap and shows the name', async () => {
    const o = await owner('Alex');
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    const person = await joinedByLink(await linkOf(o, old));
    const [c] = await candidates(o, target);
    const before = await o.json(`/api/lists/${target}/people`);
    expect(before.body.emailInvitesLeftToday).toBe(LIMITS.emailInvitesPerDay);

    const res = await o.json(`/api/lists/${target}/email-invites`, {
      json: { people: [c!.id] },
    });
    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { address: null, name: c!.name, status: 'sent' },
    ]);
    const mail = await waitForMail(person.email!);
    expect(mail.subject).toBe('Alex invited you to rank Target · 3 items');

    const p = await o.json(`/api/lists/${target}/people`);
    expect(p.body.emailInvitesLeftToday).toBe(LIMITS.emailInvitesPerDay - 1);
    expect(p.body.emailInvites).toHaveLength(1);
    expect(p.body.emailInvites[0]).toMatchObject({
      address: null,
      name: c!.name,
      joinedAt: null,
    });
    expect(JSON.stringify(p.body)).not.toContain(person.email!);
    // Now pending: no longer a candidate here.
    expect(await candidates(o, target)).toEqual([]);
  });

  it('joins through the link, by name, and keeps the address hidden', async () => {
    const o = await owner();
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    const person = await joinedByLink(await linkOf(o, old));
    const [c] = await candidates(o, target);
    await o.json(`/api/lists/${target}/email-invites`, {
      json: { people: [c!.id] },
    });
    const mail = await waitForMail(person.email!);
    const token = mail.text.match(/\/j\/([A-Za-z0-9_-]+)/)![1]!;
    const stranger = new Browser();
    expect(
      (await stranger.json(`/api/join/${token}`, { method: 'POST' })).status,
    ).toBe(200);
    const p = await o.json(`/api/lists/${target}/people`);
    expect(p.body.members).toHaveLength(1);
    expect(p.body.members[0].joinedVia).toEqual({
      type: 'email',
      address: null,
    });
    expect(JSON.stringify(p.body)).not.toContain(person.email!);
  });

  it('rejects ids that are not candidates of this list', async () => {
    const o = await owner();
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    const other = await list(o, 'Other');
    await joinedByLink(await linkOf(o, old));
    const [c] = await candidates(o, target);
    // An id made for another list doesn't work here, and nor does a made-up one.
    const res = await o.json(`/api/lists/${other}/email-invites`, {
      json: { people: [c!.id, 'x'.repeat(24)] },
    });
    expect(res.body.results.map((r: any) => r.status)).toEqual([
      'invalid',
      'invalid',
    ]);
  });

  it('shares the 50-a-day cap with typed addresses', async () => {
    const o = await owner();
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    const token = await linkOf(o, old);
    await joinedByLink(token);
    await joinedByLink(token);
    const ownerId = (await o.me()).id;
    await countHits(
      deps.db,
      `invite:${ownerId}`,
      LIMITS.emailInvitesPerDay - 1,
      86400,
    );
    const cs = await candidates(o, target);
    const res = await o.json(`/api/lists/${target}/email-invites`, {
      json: { people: cs.map((c) => c.id), emails: [uniqueEmail()] },
    });
    expect(res.body.results.map((r: any) => r.status).sort()).toEqual([
      'limit',
      'limit',
      'sent',
    ]);
  });

  it('needs the owner’s confirmed email', async () => {
    const o = await owner();
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    await joinedByLink(await linkOf(o, old));
    const [c] = await candidates(o, target);
    const other = new Browser();
    expect(
      (
        await other.json(`/api/lists/${target}/email-invites`, {
          json: { people: [c!.id] },
        })
      ).status,
    ).toBe(404);
  });

  it('suggests addresses the owner typed before, not the ones chosen by name', async () => {
    const o = await owner();
    const old = await list(o, 'Old');
    const target = await list(o, 'Target');
    const typed = uniqueEmail();
    await o.json(`/api/lists/${old}/email-invites`, {
      json: { emails: [typed] },
    });
    const person = await joinedByLink(await linkOf(o, old));
    const [c] = await candidates(o, target);
    await o.json(`/api/lists/${target}/email-invites`, {
      json: { people: [c!.id] },
    });
    const res = await o.json(`/api/lists/${target}/invite-addresses`);
    expect(res.status).toBe(200);
    expect(res.body.addresses).toContain(typed);
    expect(res.body.addresses).not.toContain(person.email);
  });
});

describe('invites to an address that already has an account', () => {
  async function invited() {
    const o = await owner();
    const id = await list(o, 'Shared');
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    await account.json('/api/me', { method: 'PATCH', json: { name: 'Pat' } });
    await o.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [email] },
    });
    const mail = await waitForMail(email);
    const token = mail.text.match(/\/j\/([A-Za-z0-9_-]+)/)![1]!;
    return { o, id, email, account, token };
  }

  it('joins the account when it next loads its lists', async () => {
    const { o, id, account } = await invited();
    const summary = await account.json('/api/lists/summary');
    expect(summary.body.shared.map((l: any) => l.id)).toEqual([id]);
    const p = await o.json(`/api/lists/${id}/people`);
    expect(p.body.members).toHaveLength(1);
    expect(p.body.members[0].name).toBe('Pat');
    expect(p.body.emailInvites[0].joinedAt).not.toBeNull();
  });

  it('joins when that person signs in later with the address', async () => {
    const o = await owner();
    const id = await list(o, 'Shared');
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    await o.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [email] },
    });
    // A fresh browser signs in as that account.
    const laptop = new Browser();
    await laptop.json('/api/auth/email', { json: { email } });
    const mail = (await waitForMails(email, 3))[2]!;
    expect(
      (
        await laptop.json('/api/auth/code', {
          json: { code: codeFromMail(mail.text) },
        })
      ).status,
    ).toBe(200);
    expect((await laptop.json(`/api/lists/${id}/ranking`)).status).toBe(200);
    expect((await o.json(`/api/lists/${id}/people`)).body.members).toHaveLength(
      1,
    );
  });

  it('opening the link in an anonymous browser joins that account, not the browser', async () => {
    const { o, id, token, account } = await invited();
    const anon = new Browser();
    const preview = await anon.json(`/api/join/${token}`);
    expect(preview.body.status).toBe('ok');
    expect(preview.body.signInRequired).toBe(true);
    const res = await anon.json(`/api/join/${token}`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ listId: id, signInRequired: true });
    expect((await anon.json(`/api/lists/${id}`)).status).toBe(404);
    const members = (await o.json(`/api/lists/${id}/people`)).body.members;
    expect(members).toHaveLength(1);
    expect(members[0].userId).toBe((await account.me()).id);
  });

  it('opening it signed in as that account just joins', async () => {
    const { token, account, id } = await invited();
    const res = await account.json(`/api/join/${token}`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect((await account.json(`/api/lists/${id}`)).status).toBe(200);
  });

  it('is still single use for someone else signed in', async () => {
    const { o, id, token } = await invited();
    const other = new Browser();
    await signInAs(other, uniqueEmail());
    const res = await other.json(`/api/join/${token}`, { method: 'POST' });
    // The invite belongs to the address's account, which is claimed by now or here.
    expect([200, 409]).toContain(res.status);
    expect(
      (await o.json(`/api/lists/${id}/people`)).body.members.length,
    ).toBeLessThanOrEqual(1);
  });

  it('an owner invite lifts a removal for the account', async () => {
    const o = await owner();
    const id = await list(o, 'Shared');
    const link = await linkOf(o, id);
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    await account.json(`/api/join/${link}`, { method: 'POST' });
    const accountId = (await account.me()).id;
    await o.json(`/api/lists/${id}/members/${accountId}`, { method: 'DELETE' });
    expect(
      (await account.json(`/api/join/${link}`, { method: 'POST' })).status,
    ).toBe(403);
    await o.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [email] },
    });
    expect(
      (await account.json('/api/lists/summary')).body.shared.map(
        (l: any) => l.id,
      ),
    ).toEqual([id]);
  });

  it('ignores an invite whose list is gone', async () => {
    const { o, id, account } = await invited();
    // The list is deleted before the account looks.
    await o.json(`/api/lists/${id}`, { method: 'DELETE' });
    expect((await account.json('/api/lists/summary')).body.shared).toEqual([]);
  });
});
