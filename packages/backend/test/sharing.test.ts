import { describe, expect, it } from 'vitest';
import {
  answer,
  LIMITS,
  listSummariesSchema,
  peopleSchema,
  question,
  start,
  type RankingState,
} from 'shared';
import { getList } from '../src/db/lists';
import { getRanking } from '../src/db/ranking';
import {
  Browser,
  deps,
  sampleItems,
  signInAs,
  uniqueEmail,
  waitForMail,
} from './helpers';
import { countHits } from '../src/db/users';

const stateFor = (ids: string[], answers = 0): RankingState => {
  let sort = start(ids);
  for (let i = 0; i < answers && question(sort); i++)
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
};

/** Finishes a ranking (always answering "current") and returns its state. */
function finished(ids: string[]): RankingState {
  return stateFor(ids, 1000);
}

async function newList(owner: Browser, name = 'Shared', count = 4) {
  const res = await owner.json('/api/lists', {
    json: { name, items: sampleItems(count) },
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.list.id as string,
    ids: res.body.items.map((i: any) => i.id) as string[],
  };
}

const withEmail = new WeakSet<Browser>();

/** Sharing needs a confirmed email, so owners in these tests sign in first. */
async function confirmEmail(owner: Browser) {
  if (withEmail.has(owner)) return;
  withEmail.add(owner);
  await signInAs(owner, uniqueEmail());
}

async function newLink(owner: Browser, listId: string, json: object = {}) {
  await confirmEmail(owner);
  const res = await owner.json(`/api/lists/${listId}/invite-links`, { json });
  expect(res.status).toBe(201);
  return res.body.link as { id: string; token: string; label: string | null };
}

async function people(owner: Browser, listId: string) {
  const res = await owner.json(`/api/lists/${listId}/people`);
  expect(res.status).toBe(200);
  return peopleSchema.parse(res.body);
}

const join = (b: Browser, token: string) =>
  b.json(`/api/join/${token}`, { method: 'POST' });

async function saveRanking(b: Browser, listId: string, state: RankingState) {
  const current = (await b.json(`/api/lists/${listId}/ranking`)).body.ranking;
  return b.json(`/api/lists/${listId}/ranking`, {
    method: 'PUT',
    json: { expectedVersion: current.version, state },
  });
}

describe('invite links and joining', () => {
  it('lets someone join through a link and rank, but never edit', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const link = await newLink(owner, id, { label: 'family' });

    const guest = new Browser();
    const preview = await guest.json(`/api/join/${link.token}`);
    expect(preview.body).toMatchObject({
      status: 'ok',
      list: { id, name: 'Shared', itemCount: 4 },
      joinMode: 'anyone',
      alreadyMember: false,
      needsEmail: false,
    });
    // Before joining: the list is invisible.
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);

    const joined = await join(guest, link.token);
    expect(joined.status).toBe(200);
    expect(joined.body).toEqual({ listId: id, joined: true });

    expect((await guest.json(`/api/lists/${id}`)).status).toBe(200);
    expect((await saveRanking(guest, id, stateFor(ids))).status).toBe(200);
    // Members never edit.
    expect(
      (
        await guest.json(`/api/lists/${id}`, {
          method: 'PATCH',
          json: { name: 'x' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await guest.json(`/api/lists/${id}/items`, {
          json: { items: [{ label: 'x' }] },
        })
      ).status,
    ).toBe(403);
    expect(
      (await guest.json(`/api/lists/${id}`, { method: 'DELETE' })).status,
    ).toBe(403);
    expect((await guest.json(`/api/lists/${id}/people`)).status).toBe(403);
    expect(
      (await guest.json(`/api/lists/${id}/invite-links`, { json: {} })).status,
    ).toBe(403);
    expect(
      (
        await guest.json(`/api/lists/${id}/items/${ids[0]}/rerank`, {
          method: 'POST',
        })
      ).status,
    ).toBe(403);

    // Joining again is harmless and doesn't use another place.
    expect((await join(guest, link.token)).body).toEqual({
      listId: id,
      joined: false,
    });
    expect((await people(owner, id)).links[0]!.joinCount).toBe(1);
  });

  it('answers 404 to people who are not members, on every list route', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const stranger = new Browser();
    for (const [path, init] of [
      [`/api/lists/${id}`, {}],
      [`/api/lists/${id}/ranking`, {}],
      [`/api/lists/${id}/membership`, {}],
      [
        `/api/lists/${id}/ranking`,
        { method: 'PUT', json: { expectedVersion: 0, state: stateFor(ids) } },
      ],
    ] as const) {
      expect((await stranger.json(path, init as never)).status).toBe(404);
    }
    // And listing/summary don't leak it.
    expect((await stranger.json('/api/lists/summary')).body.shared).toEqual([]);
  });

  it('joins with the account name when there is one and it is free, else a random one', async () => {
    const owner = new Browser();
    await owner.json('/api/me', { method: 'PATCH', json: { name: 'Olga' } });
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const named = new Browser();
    await named.json('/api/me', { method: 'PATCH', json: { name: 'Sam' } });
    const same = new Browser();
    await same.json('/api/me', { method: 'PATCH', json: { name: 'sam' } });
    const likeOwner = new Browser();
    await likeOwner.json('/api/me', {
      method: 'PATCH',
      json: { name: 'Olga' },
    });
    const unnamed = new Browser();
    await join(named, link.token);
    await join(same, link.token);
    await join(likeOwner, link.token);
    await join(unnamed, link.token);

    const names = (await people(owner, id)).members.map((m) => m.name);
    expect(names).toContain('Sam');
    expect(names).not.toContain('sam');
    expect(names).not.toContain('Olga');
    expect(names).toHaveLength(4);
    for (const n of names.filter((n) => n !== 'Sam'))
      expect(n).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+/);
    // The list name is a copy: renaming the account later doesn't move it.
    await named.json('/api/me', {
      method: 'PATCH',
      json: { name: 'Samantha' },
    });
    expect((await people(owner, id)).members.map((m) => m.name)).toContain(
      'Sam',
    );
  });

  it('records where each person came from, with a random name', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const a = await newLink(owner, id, { label: 'family chat' });
    const b = await newLink(owner, id);
    const guest1 = new Browser();
    const guest2 = new Browser();
    await join(guest1, a.token);
    await join(guest2, b.token);

    const p = await people(owner, id);
    expect(p.members).toHaveLength(2);
    const via = p.members.map((m) => m.joinedVia);
    expect(via).toContainEqual({
      type: 'link',
      linkId: a.id,
      label: 'family chat',
    });
    expect(via).toContainEqual({ type: 'link', linkId: b.id, label: null });
    for (const m of p.members) {
      expect(m.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+/);
      expect(m.progress).toMatchObject({
        started: false,
        percent: 0,
        done: false,
      });
    }
    expect(p.links.find((l) => l.id === a.id)!.joinCount).toBe(1);
  });

  it('names, renames and unnames a link, for the people who joined too', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const other = await newLink(owner, id, { label: 'work' });
    const guest = new Browser();
    await join(guest, link.token);
    await join(new Browser(), other.token);

    const name = (label: string | null) =>
      owner.json(`/api/lists/${id}/invite-links/${link.id}`, {
        method: 'PATCH',
        json: { label },
      });
    const seen = async () => {
      const p = await people(owner, id);
      const via = p.members.map((m) => m.joinedVia);
      expect(via).toContainEqual({
        type: 'link',
        linkId: other.id,
        label: 'work',
      });
      return {
        link: p.links.find((l) => l.id === link.id)!.label,
        row: via.find((v) => v.type === 'link' && v.linkId === link.id),
      };
    };
    const both = (label: string | null) => ({
      link: label,
      row: { type: 'link', linkId: link.id, label },
    });

    expect((await name('  family chat ')).status).toBe(200);
    expect(await seen()).toEqual(both('family chat'));
    await name('cousins');
    expect(await seen()).toEqual(both('cousins'));
    await name('');
    expect(await seen()).toEqual(both(null));
    await name('cousins');
    await name(null);
    expect(await seen()).toEqual(both(null));

    // The same limits as when the link is made.
    expect((await name('x'.repeat(LIMITS.linkLabel))).status).toBe(200);
    expect((await name('x'.repeat(LIMITS.linkLabel + 1))).status).toBe(400);
    expect((await name('two\nlines')).status).toBe(400);

    // Deleting the link leaves its last name on the people who used it.
    await name('cousins');
    await owner.json(`/api/lists/${id}/invite-links/${link.id}`, {
      method: 'DELETE',
    });
    expect(
      (await people(owner, id)).members.map((m) => m.joinedVia),
    ).toContainEqual({ type: 'link', linkId: link.id, label: 'cousins' });
  });

  it('rejects invalid tokens clearly', async () => {
    const guest = new Browser();
    const preview = await guest.json(
      '/api/join/not-a-real-token-at-all-xxxxxxxxxx',
    );
    expect(preview.body).toMatchObject({ status: 'invalid', list: null });
    const res = await join(guest, 'not-a-real-token-at-all-xxxxxxxxxx');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('invite_unavailable');
  });

  it('turns links off, and back on', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    await owner.json(`/api/lists/${id}/invite-links/${link.id}`, {
      method: 'PATCH',
      json: { enabled: false },
    });
    const guest = new Browser();
    const preview = await guest.json(`/api/join/${link.token}`);
    // A turned-off link doesn't reveal the list.
    expect(preview.body).toMatchObject({ status: 'disabled', list: null });
    const res = await join(guest, link.token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('invite_unavailable');
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);

    await owner.json(`/api/lists/${id}/invite-links/${link.id}`, {
      method: 'PATCH',
      json: { enabled: true },
    });
    expect((await join(guest, link.token)).status).toBe(200);
  });

  it('expires links', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const soon = await newLink(owner, id, {
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const past = await newLink(owner, id, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const guest = new Browser();
    expect((await guest.json(`/api/join/${past.token}`)).body.status).toBe(
      'expired',
    );
    expect((await join(guest, past.token)).status).toBe(409);
    expect((await guest.json(`/api/join/${soon.token}`)).body.status).toBe(
      'ok',
    );
    expect((await join(guest, soon.token)).status).toBe(200);
    // Clearing the expiry works.
    await owner.json(`/api/lists/${id}/invite-links/${past.id}`, {
      method: 'PATCH',
      json: { expiresAt: null },
    });
    const other = new Browser();
    expect((await join(other, past.token)).status).toBe(200);
  });

  it('stops at the maximum number of uses', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id, { maxUses: 2 });
    const guests = [new Browser(), new Browser(), new Browser()];
    expect((await join(guests[0]!, link.token)).status).toBe(200);
    expect((await join(guests[1]!, link.token)).status).toBe(200);
    expect((await guests[2]!.json(`/api/join/${link.token}`)).body.status).toBe(
      'full',
    );
    const res = await join(guests[2]!, link.token);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/limit/);
    expect((await people(owner, id)).links[0]!.joinCount).toBe(2);
  });

  it('never lets parallel joins beat the maximum', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id, { maxUses: 3 });
    const guests = Array.from({ length: 8 }, () => new Browser());
    const results = await Promise.all(guests.map((g) => join(g, link.token)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect((await people(owner, id)).members).toHaveLength(3);
  });

  it('deletes a link: it stops working, people who joined stay', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id, { label: 'family' });
    const early = new Browser();
    await join(early, link.token);
    const del = await owner.json(`/api/lists/${id}/invite-links/${link.id}`, {
      method: 'DELETE',
    });
    expect(del.status).toBe(200);
    const late = new Browser();
    expect((await late.json(`/api/join/${link.token}`)).body).toMatchObject({
      status: 'invalid',
      list: null,
    });
    expect((await join(late, link.token)).status).toBe(409);
    expect((await early.json(`/api/lists/${id}`)).status).toBe(200);
    const p = await people(owner, id);
    expect(p.links).toHaveLength(0);
    expect(p.members).toHaveLength(1);
    expect(p.members[0]!.joinedVia).toMatchObject({ label: 'family' });
    expect(
      (
        await owner.json(`/api/lists/${id}/invite-links/${link.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404);
  });

  it('keeps links per list: another list’s owner cannot manage them', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const other = new Browser();
    const { id: otherId } = await newList(other, 'Other');
    expect(
      (
        await other.json(`/api/lists/${otherId}/invite-links/${link.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await other.json(`/api/lists/${otherId}/invite-links/${link.id}`, {
          method: 'PATCH',
          json: { enabled: false },
        })
      ).status,
    ).toBe(404);
    expect((await other.json(`/api/lists/${id}/people`)).status).toBe(404);
  });

  it('opening your own link just opens the list', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    expect(
      (await owner.json(`/api/join/${link.token}`)).body.alreadyMember,
    ).toBe(true);
    expect((await join(owner, link.token)).body).toEqual({
      listId: id,
      joined: false,
    });
    expect((await people(owner, id)).members).toEqual([]);
  });
});

describe('the people list', () => {
  it('shows progress, renames and removes members', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const link = await newLink(owner, id);
    const g1 = new Browser();
    const g2 = new Browser();
    await join(g1, link.token);
    await join(g2, link.token);
    await saveRanking(g1, id, finished(ids));
    await saveRanking(g2, id, stateFor(ids, 1));

    let p = await people(owner, id);
    const g1Id = (await g1.me()).id;
    const g2Id = (await g2.me()).id;
    const one = p.members.find((m) => m.userId === g1Id)!;
    const two = p.members.find((m) => m.userId === g2Id)!;
    expect(one.progress).toEqual({
      started: true,
      percent: 100,
      done: true,
      placed: true,
      votes: true,
      newItems: 0,
    });
    expect(two.progress.started).toBe(true);
    expect(two.progress.done).toBe(false);
    expect(two.progress.percent).toBeGreaterThan(0);
    expect(two.progress.percent).toBeLessThan(100);

    // Owner renames anyone; members rename themselves.
    expect(
      (
        await owner.json(`/api/lists/${id}/members/${g1Id}`, {
          method: 'PATCH',
          json: { name: 'Grandma' },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await g2.json(`/api/lists/${id}/membership`, {
          method: 'PATCH',
          json: { name: 'Sam' },
        })
      ).body,
    ).toEqual({ name: 'Sam' });
    expect((await g2.json(`/api/lists/${id}/membership`)).body).toEqual({
      role: 'member',
      name: 'Sam',
    });
    expect((await owner.json(`/api/lists/${id}/membership`)).body).toEqual({
      role: 'owner',
      name: null,
    });
    // A member can't rename someone else, nor use a blank or control-character name.
    expect(
      (
        await g2.json(`/api/lists/${id}/members/${g1Id}`, {
          method: 'PATCH',
          json: { name: 'x' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await g2.json(`/api/lists/${id}/membership`, {
          method: 'PATCH',
          json: { name: '  ' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await g2.json(`/api/lists/${id}/membership`, {
          method: 'PATCH',
          json: { name: 'a\nb' },
        })
      ).status,
    ).toBe(400);
    p = await people(owner, id);
    expect(p.members.map((m) => m.name).sort()).toEqual(['Grandma', 'Sam']);

    // Remove: gone from the list, ranking deleted, no more access.
    expect(
      (
        await owner.json(`/api/lists/${id}/members/${g1Id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(200);
    expect((await g1.json(`/api/lists/${id}`)).status).toBe(404);
    expect(await getRanking(deps.db, id, g1Id)).toBeNull();
    expect((await people(owner, id)).members).toHaveLength(1);
    expect((await people(owner, id)).links[0]!.joinCount).toBe(1);
    expect(
      (
        await owner.json(`/api/lists/${id}/members/${g1Id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404);
  });

  it('counts "N new items to place" after items are added', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    await saveRanking(guest, id, finished(ids));
    await saveRanking(owner, id, finished(ids));
    expect(
      (
        await owner.json(`/api/lists/${id}/items`, {
          json: { items: [{ label: 'a' }, { label: 'b' }] },
        })
      ).status,
    ).toBe(201);
    const p = await people(owner, id);
    expect(p.members[0]!.progress).toMatchObject({ done: false, newItems: 2 });
    expect(p.owner.progress).toMatchObject({ done: false, newItems: 2 });
    // The guest's own ranking route says the same.
    const r = (await guest.json(`/api/lists/${id}/ranking`)).body.ranking;
    expect(r.unplacedItemIds).toHaveLength(2);
  });

  it('"I\'m ranking too" off hides the owner as a participant', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    await saveRanking(owner, id, finished(ids));
    expect((await people(owner, id)).owner).toMatchObject({ ranking: true });
    expect((await people(owner, id)).owner.progress).not.toBeNull();
    const res = await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { ownerRanks: false } },
    });
    expect(res.body.list.settings.ownerRanks).toBe(false);
    expect((await people(owner, id)).owner).toMatchObject({
      ranking: false,
      progress: null,
    });
    // Members can't change it.
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    expect(
      (
        await guest.json(`/api/lists/${id}`, {
          method: 'PATCH',
          json: { settings: { ownerRanks: true } },
        })
      ).status,
    ).toBe(403);
  });

  it('removes everyone who joined from one link', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const leaked = await newLink(owner, id, { label: 'leaked' });
    const good = await newLink(owner, id, { label: 'good' });
    const bad = [new Browser(), new Browser()];
    const fine = new Browser();
    for (const b of bad) {
      await join(b, leaked.token);
      await saveRanking(b, id, stateFor(ids));
    }
    await join(fine, good.token);
    const badId = (await bad[0]!.me()).id;
    const res = await owner.json(
      `/api/lists/${id}/invite-links/${leaked.id}/remove-members`,
      { method: 'POST' },
    );
    expect(res.body).toEqual({ removed: 2 });
    for (const b of bad)
      expect((await b.json(`/api/lists/${id}`)).status).toBe(404);
    expect(await getRanking(deps.db, id, badId)).toBeNull();
    expect((await fine.json(`/api/lists/${id}`)).status).toBe(200);
    const p = await people(owner, id);
    expect(p.members).toHaveLength(1);
    expect(p.links.find((l) => l.id === leaked.id)!.joinCount).toBe(0);
    expect(
      (
        await owner.json(`/api/lists/${id}/invite-links/nope/remove-members`, {
          method: 'POST',
        })
      ).status,
    ).toBe(404);
  });
});

describe('sharing needs a confirmed email', () => {
  it('refuses a guest owner a link, allows it after sign-in', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const refused = await owner.json(`/api/lists/${id}/invite-links`, {
      json: {},
    });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('email_required');
    expect((await people(owner, id)).links).toHaveLength(0);

    await signInAs(owner, uniqueEmail());
    const ok = await owner.json(`/api/lists/${id}/invite-links`, { json: {} });
    expect(ok.status).toBe(201);
  });

  it('keeps existing links working for joiners', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    expect((await join(new Browser(), link.token)).status).toBe(200);
  });
});

describe('email-required lists', () => {
  it('asks for a confirmed email before joining', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { joinMode: 'email' } },
    });
    const link = await newLink(owner, id);
    const guest = new Browser();
    const preview = await guest.json(`/api/join/${link.token}`);
    expect(preview.body).toMatchObject({
      status: 'ok',
      joinMode: 'email',
      needsEmail: true,
    });
    const refused = await join(guest, link.token);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('email_required');
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);

    await signInAs(guest, uniqueEmail());
    expect((await guest.json(`/api/join/${link.token}`)).body.needsEmail).toBe(
      false,
    );
    expect((await join(guest, link.token)).status).toBe(200);
  });
});

describe('email invites', () => {
  it('needs the owner to have a confirmed email', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const res = await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: ['a@example.test'] },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('email_required');
    expect((await people(owner, id)).ownerHasEmail).toBe(false);
  });

  it('sends the mail through Mailpit and records how people joined', async () => {
    const owner = new Browser();
    const ownerEmail = uniqueEmail();
    const { id } = await newList(owner, 'Lego night', 3);
    await signInAs(owner, ownerEmail);
    await owner.json('/api/me', { method: 'PATCH', json: { name: 'Alex' } });
    const a = uniqueEmail();
    const b = uniqueEmail();
    const res = await owner.json(`/api/lists/${id}/email-invites`, {
      // A pasted column, with a duplicate, a comma list and a bad entry.
      json: { emails: [`${a}\n${b.toUpperCase()}\n${a}`, 'nonsense'] },
    });
    expect(res.status).toBe(200);
    const byAddress = Object.fromEntries(
      res.body.results.map((r: any) => [r.address, r.status]),
    );
    expect(byAddress).toEqual({
      [a]: 'sent',
      [b]: 'sent',
      nonsense: 'invalid',
    });

    const mail = await waitForMail(a);
    expect(mail.subject).toBe('Alex invited you to rank Lego night · 3 items');
    expect(mail.text).toContain('Alex invited you to rank Lego night');
    expect(mail.text).toContain('3 items to rank');
    expect(mail.html).toContain('Open the list');
    expect(mail.html).toContain('/email-logo.png');
    const token = mail.text.match(/\/j\/([A-Za-z0-9_-]+)/)![1]!;

    const invitee = new Browser();
    const preview = await invitee.json(`/api/join/${token}`);
    expect(preview.body).toMatchObject({
      status: 'ok',
      list: { name: 'Lego night', ownerName: 'Alex' },
    });
    // Opening it doesn't sign the invitee in.
    expect(await invitee.me()).toMatchObject({ email: null });
    expect((await join(invitee, token)).status).toBe(200);

    const p = await people(owner, id);
    expect(p.members[0]!.joinedVia).toEqual({ type: 'email', address: a });
    expect(
      p.emailInvites.map((i) => [i.address, i.joinedAt !== null]).sort(),
    ).toEqual(
      [
        [a, true],
        [b, false],
      ].sort(),
    );

    // The invite is one person's: someone else can't use it.
    const thief = new Browser();
    expect((await thief.json(`/api/join/${token}`)).body.status).toBe('used');
    expect((await join(thief, token)).status).toBe(409);
    // Inviting the address again makes a new link; the old one stops.
    await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [b] },
    });
    expect(
      (await people(owner, id)).emailInvites.filter((i) => i.address === b),
    ).toHaveLength(1);
  });

  it('with an email-required list the invitee still needs a confirmed email', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    await signInAs(owner, uniqueEmail());
    await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { joinMode: 'email' } },
    });
    const a = uniqueEmail();
    await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [a] },
    });
    const token = (await waitForMail(a)).text.match(
      /\/j\/([A-Za-z0-9_-]+)/,
    )![1]!;
    const invitee = new Browser();
    expect((await join(invitee, token)).body.error.code).toBe('email_required');
    await signInAs(invitee, a, 1);
    expect((await join(invitee, token)).status).toBe(200);
  });

  it('caps invites per owner per day', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    await signInAs(owner, uniqueEmail());
    const ownerId = (await owner.me()).id;
    // Use up all but two, without sending 48 mails.
    await countHits(
      deps.db,
      `invite:${ownerId}`,
      LIMITS.emailInvitesPerDay - 2,
      86400,
    );
    expect((await people(owner, id)).emailInvitesLeftToday).toBe(2);
    const addresses = [uniqueEmail(), uniqueEmail(), uniqueEmail()];
    const res = await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: addresses },
    });
    expect(res.body.results.map((r: any) => r.status).sort()).toEqual([
      'limit',
      'sent',
      'sent',
    ]);
    expect((await people(owner, id)).emailInvitesLeftToday).toBe(0);
    const again = await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [uniqueEmail()] },
    });
    expect(again.body.results[0].status).toBe('limit');
  });
});

describe('pending email invites', () => {
  it('resends with a fresh link, cancels, and counts resends against the cap', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    await signInAs(owner, uniqueEmail());
    const a = uniqueEmail();
    const b = uniqueEmail();
    await owner.json(`/api/lists/${id}/email-invites`, {
      json: { emails: [a, b] },
    });
    const oldToken = (await waitForMail(a)).text.match(
      /\/j\/([A-Za-z0-9_-]+)/,
    )![1]!;
    const before = await people(owner, id);
    const inviteA = before.emailInvites.find((i) => i.address === a)!;
    const inviteB = before.emailInvites.find((i) => i.address === b)!;

    const resent = await owner.json(
      `/api/lists/${id}/email-invites/${inviteA.id}/resend`,
      { json: {} },
    );
    expect(resent.status).toBe(200);
    const after = await people(owner, id);
    expect(after.emailInvitesLeftToday).toBe(before.emailInvitesLeftToday - 1);
    expect(
      (await new Browser().json(`/api/join/${oldToken}`)).body.status,
    ).not.toBe('ok');

    const cancelled = await owner.json(
      `/api/lists/${id}/email-invites/${inviteB.id}`,
      { method: 'DELETE' },
    );
    expect(cancelled.status).toBe(200);
    expect(
      (await people(owner, id)).emailInvites.map((i) => i.address),
    ).toEqual([a]);
    expect(
      (
        await owner.json(`/api/lists/${id}/email-invites/${inviteB.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404);

    // Joined invites can't be resent or cancelled; strangers can't touch them.
    const stranger = new Browser();
    await signInAs(stranger, uniqueEmail());
    expect(
      (
        await stranger.json(
          `/api/lists/${id}/email-invites/${inviteA.id}/resend`,
          { json: {} },
        )
      ).status,
    ).toBe(404);

    await countHits(
      deps.db,
      `invite:${(await owner.me()).id}`,
      LIMITS.emailInvitesPerDay,
      86400,
    );
    expect(
      (
        await owner.json(
          `/api/lists/${id}/email-invites/${inviteA.id}/resend`,
          { json: {} },
        )
      ).status,
    ).toBe(429);
  });
});

describe('shared lists on the home page', () => {
  it('includes shared lists with the member’s own progress', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner, 'Theirs', 5);
    await owner.json('/api/me', { method: 'PATCH', json: { name: 'Olive' } });
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    await saveRanking(guest, id, stateFor(ids, 1));
    const own = await guest.json('/api/lists', {
      json: { name: 'Mine', items: sampleItems(2) },
    });
    expect(own.status).toBe(201);

    const res = await guest.json('/api/lists/summary');
    const parsed = listSummariesSchema.parse(res.body);
    expect(parsed.lists.map((l) => l.name)).toEqual(['Mine']);
    expect(parsed.shared).toHaveLength(1);
    expect(parsed.shared[0]).toMatchObject({
      id,
      name: 'Theirs',
      itemCount: 5,
      ownerName: 'Olive',
      done: false,
    });
    expect(parsed.shared[0]!.rankedAt).not.toBeNull();
    expect(parsed.shared[0]!.progress).toBeGreaterThan(0);
    // The owner's own list isn't "shared with" the owner.
    expect(
      listSummariesSchema.parse((await owner.json('/api/lists/summary')).body)
        .shared,
    ).toEqual([]);
  });
});

describe('ask everyone to re-rank an item', () => {
  it('puts the item back to waiting for everyone and bumps their versions', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner, 'Rerank', 4);
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    await saveRanking(guest, id, finished(ids));
    await saveRanking(owner, id, finished(ids));
    const before = (await guest.json(`/api/lists/${id}/ranking`)).body.ranking;
    const target = before.state.sort.sorted[1] as string;

    const res = await owner.json(`/api/lists/${id}/items/${target}/rerank`, {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    expect(res.body.changed).toBe(2);

    for (const who of [guest, owner]) {
      const r = (await who.json(`/api/lists/${id}/ranking`)).body.ranking;
      expect(r.version).toBeGreaterThan(before.version - 1);
      expect(r.state.sort.sorted).not.toContain(target);
      expect(r.state.sort.pending).toContain(target);
    }
    const after = (await guest.json(`/api/lists/${id}/ranking`)).body.ranking;
    expect(after.version).toBe(before.version + 1);
    // A stale tab's save now conflicts and gets the new state.
    const stale = await guest.json(`/api/lists/${id}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: before.version, state: before.state },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.current.state.sort.pending).toContain(target);
    expect((await people(owner, id)).members[0]!.progress.done).toBe(false);
    // Unknown item.
    expect(
      (
        await owner.json(`/api/lists/${id}/items/nope/rerank`, {
          method: 'POST',
        })
      ).status,
    ).toBe(404);
  });
});

describe('accounts with memberships', () => {
  it('deletes memberships (and rankings) when a member deletes their account', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    await saveRanking(guest, id, stateFor(ids));
    const guestId = (await guest.me()).id;
    expect((await guest.json('/api/me', { method: 'DELETE' })).status).toBe(
      200,
    );
    expect(await getRanking(deps.db, id, guestId)).toBeNull();
    const p = await people(owner, id);
    expect(p.members).toEqual([]);
    expect(p.links[0]!.joinCount).toBe(0);
    // Repeating is fine.
    expect((await guest.json('/api/me', { method: 'DELETE' })).status).toBe(
      200,
    );
  });

  it('deletes members’ rows when the owner deletes their account', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    expect((await owner.json('/api/me', { method: 'DELETE' })).status).toBe(
      200,
    );
    expect(await getList(deps.db, id)).toBeNull();
    expect((await guest.json(`/api/lists/${id}`)).status).toBe(404);
    expect((await guest.json('/api/lists/summary')).body.shared).toEqual([]);
    expect((await guest.json(`/api/join/${link.token}`)).body.status).toBe(
      'invalid',
    );
  });

  it('moves an anonymous member’s membership to the account on sign-in', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const link = await newLink(owner, id);

    // An account that already exists (another device), and an anonymous browser that joined.
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    const anon = new Browser();
    await join(anon, link.token);
    await saveRanking(anon, id, finished(ids));
    const anonId = (await anon.me()).id;
    await signInAs(anon, email);
    const accountId = (await account.me()).id;
    expect((await anon.me()).id).toBe(accountId);

    const p = await people(owner, id);
    expect(p.members.map((m) => m.userId)).toEqual([accountId]);
    expect(p.members[0]!.progress.done).toBe(true);
    expect((await anon.json(`/api/lists/${id}`)).status).toBe(200);
    expect(await getRanking(deps.db, id, anonId)).toBeNull();
    expect((await account.json('/api/lists/summary')).body.shared).toHaveLength(
      1,
    );
  });

  it('keeps the account’s own membership when both had joined', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const email = uniqueEmail();
    const account = new Browser();
    await signInAs(account, email);
    await join(account, link.token);
    await owner.json(`/api/lists/${id}/members/${(await account.me()).id}`, {
      method: 'PATCH',
      json: { name: 'Kept' },
    });
    const anon = new Browser();
    await join(anon, link.token);
    await signInAs(anon, email);
    const p = await people(owner, id);
    expect(p.members).toHaveLength(1);
    expect(p.members[0]!.name).toBe('Kept');
  });

  it('drops the membership when the account owns the list', async () => {
    const email = uniqueEmail();
    const owner = new Browser();
    const { id } = await newList(owner);
    await signInAs(owner, email);
    withEmail.add(owner);
    const link = await newLink(owner, id);
    const anon = new Browser();
    await join(anon, link.token);
    await signInAs(anon, email);
    expect((await people(owner, id)).members).toEqual([]);
    expect((await anon.json(`/api/lists/${id}/people`)).status).toBe(200);
  });
});

describe('narrow-down setting', () => {
  it('stores Auto / On / Off and fills in defaults', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const got = (await owner.json(`/api/lists/${id}`)).body.list.settings;
    expect(got).toMatchObject({
      narrowDown: 'auto',
      joinMode: 'anyone',
      ownerRanks: true,
      dragToOrder: true,
    });
    const res = await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { narrowDown: 'on', offerNarrowDown: true } },
    });
    expect(res.body.list.settings).toMatchObject({
      narrowDown: 'on',
      offerNarrowDown: true,
    });
    expect(
      (
        await owner.json(`/api/lists/${id}`, {
          method: 'PATCH',
          json: { settings: { narrowDown: 'maybe' } },
        })
      ).status,
    ).toBe(400);
  });
});

describe('order yourself for members', () => {
  const order = (b: Browser, listId: string) =>
    b.json(`/api/lists/${listId}/ranking/order-yourself`, {
      method: 'POST',
      json: { expectedVersion: 0 },
    });

  it('lets a member use it while on; only the owner can change it', async () => {
    const owner = new Browser();
    const { id, ids } = await newList(owner);
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);

    const mine = await order(guest, id);
    expect(mine.status).toBe(200);
    expect(mine.body.state.sort.sorted).toEqual(ids);

    const patch = await guest.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { dragToOrder: false } },
    });
    expect(patch.status).toBe(403);
    expect(
      (await owner.json(`/api/lists/${id}`)).body.list.settings.dragToOrder,
    ).toBe(true);
  });

  it('refuses a member once the owner turns it off', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    const link = await newLink(owner, id);
    const guest = new Browser();
    await join(guest, link.token);
    await owner.json(`/api/lists/${id}`, {
      method: 'PATCH',
      json: { settings: { dragToOrder: false } },
    });
    expect((await order(guest, id)).status).toBe(403);
    // The owner is bound by it too.
    expect((await order(owner, id)).status).toBe(403);
  });

  it('refuses someone outside the list', async () => {
    const owner = new Browser();
    const { id } = await newList(owner);
    expect((await order(new Browser(), id)).status).toBe(404);
  });
});
