import { describe, expect, it } from 'vitest';
import { myResultsSchema, ownerResultsSchema, type RankingState } from 'shared';
import {
  getRunData,
  getRunMeta,
  saveRun,
  type DraftMeta,
} from '../src/db/results';
import { computeDraft, type Snapshot } from '../src/draft';
import { Browser, deps, sampleItems, signInAs, uniqueEmail } from './helpers';

const state = (
  sorted: string[],
  pending: string[] = [],
  notInterested: string[] = [],
): RankingState => ({
  sort: {
    sorted,
    pending,
    lo: 0,
    hi: sorted.length,
    answered: 1,
  },
  notInterested,
  triage: null,
  sidebar: null,
  choice: null,
  milestones: [],
  again: null,
  lastAgain: null,
});

async function setup(count = 4, settings: object = {}) {
  const owner = new Browser();
  await signInAs(owner, uniqueEmail());
  const res = await owner.json('/api/lists', {
    json: { name: 'Draft', items: sampleItems(count), settings },
  });
  const listId = res.body.list.id as string;
  const ids = res.body.items.map((i: { id: string }) => i.id) as string[];
  const link = (
    await owner.json(`/api/lists/${listId}/invite-link`, { method: 'POST' })
  ).body.link as { token: string };
  return { owner, listId, ids, link };
}

async function member(
  s: Awaited<ReturnType<typeof setup>>,
  ranking?: RankingState,
) {
  const b = new Browser();
  const joined = await b.json(`/api/join/${s.link.token}`, { method: 'POST' });
  expect(joined.status).toBeLessThan(300);
  if (ranking) await rank(b, s.listId, ranking, 0);
  return { b, id: (await b.me()).id };
}

async function rank(b: Browser, listId: string, st: RankingState, v: number) {
  const res = await b.json(`/api/lists/${listId}/ranking`, {
    method: 'PUT',
    json: { expectedVersion: v, state: st },
  });
  expect(res.status).toBe(200);
}

const run = (s: { owner: Browser; listId: string }) =>
  s.owner.json(`/api/lists/${s.listId}/results/run`, { method: 'POST' });

const setSettings = (s: { owner: Browser; listId: string }, settings: object) =>
  s.owner.json(`/api/lists/${s.listId}`, {
    method: 'PATCH',
    json: { settings },
  });

describe('draft: who counts', () => {
  it('leaves out unfinished and empty rankings, unless asked to include unfinished ones', async () => {
    const s = await setup(4, { ownerRanks: false });
    const [a, b, c, d] = s.ids as [string, string, string, string];
    const done = await member(s, state([a, b, c, d]));
    const partial = await member(s, state([b, a], [c, d]));
    const none = await member(s);

    const first = await run(s);
    expect(first.status).toBe(201);
    const r1 = ownerResultsSchema.parse(first.body);
    expect(r1.run!.people.map((p) => p.userId)).toEqual([done.id]);
    expect(
      Object.fromEntries(r1.run!.leftOut.map((p) => [p.userId, p.reason])),
    ).toEqual({ [partial.id]: 'notFinished', [none.id]: 'nothingPlaced' });
    expect(r1.assignments).toEqual([
      { userId: done.id, itemId: a, rank: 1, unwanted: false },
    ]);

    await setSettings(s, {
      draft: {
        items: 'one',
        max: 3,
        unwanted: 'never',
        sameItemTwice: false,
        includeUnfinished: true,
      },
    });
    const r2 = ownerResultsSchema.parse((await run(s)).body);
    expect(r2.run!.people.map((p) => p.userId).sort()).toEqual(
      [done.id, partial.id].sort(),
    );
    expect(r2.run!.leftOut.map((p) => p.userId)).toEqual([none.id]);
    // The partial ranking's unplaced items count as unwanted: never given.
    const got = Object.fromEntries(r2.assignments.map((x) => [x.userId, x]));
    expect(got[partial.id]!.itemId).toBe(b);
    expect(got[done.id]!.itemId).toBe(a);
  });

  it('counts the owner only when they rank too', async () => {
    const s = await setup(3, { ownerRanks: true });
    const [a, b, c] = s.ids as [string, string, string];
    await rank(s.owner, s.listId, state([c, b, a]), 0);
    await member(s, state([a, b, c]));
    const withOwner = ownerResultsSchema.parse((await run(s)).body);
    expect(withOwner.run!.people).toHaveLength(2);
    await setSettings(s, { ownerRanks: false });
    const without = ownerResultsSchema.parse((await run(s)).body);
    expect(without.run!.people).toHaveLength(1);
  });

  it('refuses to run with nobody to count', async () => {
    const s = await setup(3, { ownerRanks: false });
    await member(s);
    const res = await run(s);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('invalid_state');
  });
});

describe('draft: who may run and see it', () => {
  it('only the owner runs it and reads the full results', async () => {
    const s = await setup(3, { ownerRanks: false });
    const m = await member(s, state(s.ids));
    expect((await run({ owner: m.b, listId: s.listId })).status).toBe(403);
    expect((await m.b.json(`/api/lists/${s.listId}/results`)).status).toBe(403);
    const stranger = new Browser();
    expect(
      (await stranger.json(`/api/lists/${s.listId}/my-results`)).status,
    ).toBe(404);
    expect((await run({ owner: stranger, listId: s.listId })).status).toBe(404);
  });

  it('shows participants nothing until shared, then only what is allowed', async () => {
    const s = await setup(4, { ownerRanks: false });
    const [a, b, c, d] = s.ids as [string, string, string, string];
    const one = await member(s, state([a, b, c, d]));
    const two = await member(s, state([a, c, b, d]));
    expect((await run(s)).status).toBe(201);
    const mine = (m: { b: Browser }) =>
      m.b.json(`/api/lists/${s.listId}/my-results`);

    // Private to the owner until shared.
    const before = await mine(one);
    expect(before.status).toBe(200);
    expect(myResultsSchema.parse(before.body)).toEqual({
      shared: false,
      ranAt: null,
      included: false,
      mine: [],
      voting: null,
      everyone: null,
    });

    await setSettings(s, { resultsShared: true });
    const after = myResultsSchema.parse((await mine(one)).body);
    expect(after.shared).toBe(true);
    expect(after.included).toBe(true);
    expect(after.mine).toHaveLength(1);
    expect(after.everyone!.people).toHaveLength(2);
    const items = after.everyone!.people.flatMap((p) =>
      p.items.map((i) => i.itemId),
    );
    expect(new Set(items).size).toBe(2);

    // Show everyone off: only their own.
    await setSettings(s, { showEveryone: false });
    const own = myResultsSchema.parse((await mine(two)).body);
    expect(own.everyone).toBeNull();
    expect(own.mine).toHaveLength(1);
    expect(JSON.stringify(own)).not.toContain(one.id);

    // Turning it off hides it again.
    await setSettings(s, { resultsShared: false });
    expect(myResultsSchema.parse((await mine(one)).body).shared).toBe(false);
    // The settings are the owner's.
    expect(
      (
        await one.b.json(`/api/lists/${s.listId}`, {
          method: 'PATCH',
          json: { settings: { resultsShared: true } },
        })
      ).status,
    ).toBe(403);
  });
});

describe('draft: snapshots and seeds', () => {
  it('redoing a run from its stored snapshot and seed gives the stored result', async () => {
    const s = await setup(6, { ownerRanks: false });
    const order = [...s.ids];
    for (let i = 0; i < 5; i++) {
      await member(s, state(order.slice(i % 3).concat(order.slice(0, i % 3))));
    }
    await setSettings(s, {
      draft: {
        items: 'all',
        max: 3,
        unwanted: 'never',
        sameItemTwice: false,
        includeUnfinished: false,
      },
    });
    const result = ownerResultsSchema.parse((await run(s)).body);
    const meta = (await getRunMeta(deps.db, s.listId)) as DraftMeta;
    const snapshot = await getRunData<Snapshot>(deps.db, s.listId, meta, 's');
    expect(snapshot.people).toHaveLength(5);
    const again = computeDraft(snapshot, meta.settings, meta.seed);
    expect(again.assignments).toEqual(result.assignments);
    // A new run draws a new seed.
    const second = ownerResultsSchema.parse((await run(s)).body);
    expect(second.run!.seed).not.toBe(result.run!.seed);
  });

  it('keeps the result when people change their rankings, and says who did', async () => {
    const s = await setup(3, { ownerRanks: false });
    const [a, b, c] = s.ids as [string, string, string];
    const one = await member(s, state([a, b, c]));
    await member(s, state([a, c, b]));
    const first = ownerResultsSchema.parse((await run(s)).body);
    expect(first.changedSince).toBe(0);
    await rank(one.b, s.listId, state([c, b, a]), 1);
    const later = ownerResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
    );
    expect(later.assignments).toEqual(first.assignments);
    expect(later.run!.runId).toBe(first.run!.runId);
    expect(later.changedSince).toBe(1);
  });

  it('does not count a ranking saved again after items are added', async () => {
    const s = await setup(3, { ownerRanks: false });
    const [a, b, c] = s.ids as [string, string, string];
    const one = await member(s, state([a, b, c]));
    const two = await member(s, state([a, c, b]));
    await run(s);
    const view = async () =>
      ownerResultsSchema.parse(
        (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
      );
    const added = await s.owner.json(`/api/lists/${s.listId}/items`, {
      json: { items: sampleItems(2) },
    });
    expect(added.status).toBeLessThan(300);
    const [d] = added.body.items.map((i: { id: string }) => i.id) as [string];
    // The same state again, and the new items waiting to be placed.
    await rank(one.b, s.listId, state([a, b, c]), 1);
    await rank(two.b, s.listId, state([a, c, b], [d]), 1);
    expect((await view()).changedSince).toBe(0);
    // Placing a new item is a change.
    await rank(one.b, s.listId, state([d, a, b, c]), 2);
    expect((await view()).changedSince).toBe(1);
  });

  it('keeps big runs in several rows and reads them back whole', async () => {
    const s = await setup(2, { ownerRanks: false });
    const ids = Array.from(
      { length: 300 },
      (_, i) => `item${String(i).padStart(7, '0')}`,
    );
    const snapshot: Snapshot = {
      items: ids.map((id) => ({ id, label: id, copies: 1 })),
      people: Array.from({ length: 100 }, (_, p) => ({
        userId: `user${String(p).padStart(7, '0')}`,
        name: `Person ${p} 🙂`,
        version: 1,
        updatedAt: new Date().toISOString(),
        ranked: ids,
        unwanted: [],
      })),
    };
    const meta = await saveRun(
      deps.db,
      s.listId,
      {
        runId: 'bigrun',
        ranAt: new Date().toISOString(),
        seed: 'x',
        settings: {
          items: 'one',
          max: 3,
          unwanted: 'never',
          sameItemTwice: false,
          includeUnfinished: false,
        },
        people: [],
        leftOut: [],
        counts: {
          first: 0,
          second: 0,
          later: 0,
          unwanted: 0,
          assigned: 0,
          leftover: 0,
        },
        locks: [],
        canHandOut: false,
        canHandMore: false,
        steps: [],
        versions: {},
      },
      { assignments: [], items: [] },
      snapshot,
    );
    expect(meta.chunks.s).toBeGreaterThan(1);
    expect(await getRunData(deps.db, s.listId, meta, 's')).toEqual(snapshot);
  });
});

type S = Awaited<ReturnType<typeof setup>>;
const putLocks = (s: S, locks: { userId: string; itemId: string }[]) =>
  s.owner.json(`/api/lists/${s.listId}/results/locks`, {
    method: 'PUT',
    json: { locks },
  });
const handOut = (s: S) =>
  s.owner.json(`/api/lists/${s.listId}/results/hand-out`, { method: 'POST' });
const draft = (over: object) => ({
  items: 'one',
  max: 3,
  unwanted: 'never',
  sameItemTwice: false,
  includeUnfinished: false,
  ...over,
});
const got = (
  r: { assignments: { userId: string; itemId: string }[] },
  u: string,
) => r.assignments.filter((a) => a.userId === u).map((a) => a.itemId);

describe('draft: locks', () => {
  it('locks rerun on the stored snapshot, and unlocking everything gives back the original', async () => {
    const s = await setup(4, { ownerRanks: false });
    const [a, b, c, d] = s.ids as [string, string, string, string];
    const p1 = await member(s, state([a, b, c, d]));
    const p2 = await member(s, state([a, c, b, d]));
    await member(s, state([a, d, c, b]));
    await setSettings(s, { draft: draft({ items: 'upTo', max: 2 }) });
    const original = ownerResultsSchema.parse((await run(s)).body);
    const winner = original.assignments.find((x) => x.itemId === a)!.userId;
    const loser = [p1.id, p2.id].find((u) => u !== winner) ?? p1.id;

    const locked = await putLocks(s, [{ userId: loser, itemId: a }]);
    expect(locked.status).toBe(200);
    const after = ownerResultsSchema.parse(locked.body);
    expect(after.run!.seed).toBe(original.run!.seed);
    expect(after.run!.ranAt).toBe(original.run!.ranAt);
    expect(after.run!.locks).toEqual([{ userId: loser, itemId: a }]);
    expect(got(after, loser)).toContain(a);
    expect(after.assignments.filter((x) => x.itemId === a)).toEqual([
      expect.objectContaining({ userId: loser, locked: true }),
    ]);
    // The same answer when read back.
    const read = ownerResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
    );
    expect(read.assignments).toEqual(after.assignments);

    const back = ownerResultsSchema.parse((await putLocks(s, [])).body);
    expect(back.assignments).toEqual(original.assignments);
    expect(back.items).toEqual(original.items);
    expect(back.run!.counts).toEqual(original.run!.counts);
    expect(back.run!.locks).toEqual([]);
  });

  it('refuses locks that do not fit, saying why, and only for the owner', async () => {
    const s = await setup(3, { ownerRanks: false });
    const [a, b, c] = s.ids as [string, string, string];
    const p1 = await member(s, state([a, b, c]));
    const p2 = await member(s, state([b, a, c]));
    await setSettings(s, { draft: draft({ items: 'upTo', max: 2 }) });
    ownerResultsSchema.parse((await run(s)).body);

    const tooMany = await putLocks(s, [
      { userId: p1.id, itemId: a },
      { userId: p2.id, itemId: a },
    ]);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.message).toMatch(/all 1 copy of .* locked/);
    const full = await putLocks(s, [
      { userId: p1.id, itemId: a },
      { userId: p1.id, itemId: b },
      { userId: p1.id, itemId: c },
    ]);
    expect(full.status).toBe(400);
    expect(full.body.error.message).toMatch(/all 2 of their items/);
    const stranger = await putLocks(s, [{ userId: 'nobody0000', itemId: a }]);
    expect(stranger.status).toBe(400);
    expect(stranger.body.error.message).toMatch(/not in this draft/);
    const unknownItem = await putLocks(s, [
      { userId: p1.id, itemId: 'nothing0000' },
    ]);
    expect(unknownItem.status).toBe(400);
    // Nothing was stored by the refused ones.
    const still = ownerResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
    );
    expect(still.run!.locks).toEqual([]);

    const mine = await p1.b.json(`/api/lists/${s.listId}/results/locks`, {
      method: 'PUT',
      json: { locks: [] },
    });
    expect(mine.status).toBe(403);
  });

  it('refuses the same item twice only when that is off', async () => {
    const s = await setup(2, { ownerRanks: false });
    const [a, b] = s.ids as [string, string];
    const p = await member(s, state([a, b]));
    await setSettings(s, { draft: draft({ items: 'upTo', max: 2 }) });
    await s.owner.json(`/api/lists/${s.listId}/items/${a}`, {
      method: 'PATCH',
      json: { copies: 2 },
    });
    ownerResultsSchema.parse((await run(s)).body);
    const twice = [
      { userId: p.id, itemId: a },
      { userId: p.id, itemId: a },
    ];
    const no = await putLocks(s, twice);
    expect(no.status).toBe(400);
    expect(no.body.error.message).toMatch(/twice/);
    await setSettings(s, {
      draft: draft({ items: 'upTo', max: 2, sameItemTwice: true }),
    });
    ownerResultsSchema.parse((await run(s)).body);
    expect((await putLocks(s, twice)).status).toBe(200);
  });

  it('counts a lock to an unwanted item at the unwanted rank, and flags it', async () => {
    const s = await setup(3, { ownerRanks: false });
    const [a, b, c] = s.ids as [string, string, string];
    const p = await member(s, state([a, b], [], [c]));
    ownerResultsSchema.parse((await run(s)).body);
    const r = ownerResultsSchema.parse(
      (await putLocks(s, [{ userId: p.id, itemId: c }])).body,
    );
    expect(r.assignments).toEqual([
      expect.objectContaining({
        itemId: c,
        unwanted: true,
        locked: true,
        rank: 3,
      }),
    ]);
    expect(r.run!.counts.unwanted).toBe(1);
  });

  it('keeps valid locks on a rerun and says which it dropped', async () => {
    const s = await setup(3, { ownerRanks: false });
    const [a, b, c] = s.ids as [string, string, string];
    const p = await member(s, state([a, b, c]));
    await setSettings(s, { draft: draft({ items: 'upTo', max: 2 }) });
    ownerResultsSchema.parse((await run(s)).body);
    await putLocks(s, [
      { userId: p.id, itemId: c },
      { userId: p.id, itemId: b },
    ]);
    // Same settings: both stay.
    const same = ownerResultsSchema.parse((await run(s)).body);
    expect(same.dropped).toEqual([]);
    expect(same.run!.locks).toHaveLength(2);
    // One item each: only the first lock fits.
    await setSettings(s, { draft: draft({ items: 'one' }) });
    const fewer = ownerResultsSchema.parse((await run(s)).body);
    expect(fewer.run!.locks).toEqual([{ userId: p.id, itemId: c }]);
    expect(fewer.dropped).toEqual([
      expect.objectContaining({
        label: expect.any(String),
        reason: expect.any(String),
      }),
    ]);
    expect(typeof fewer.dropped[0]!.name).toBe('string');
    expect(got(fewer, p.id)).toEqual([c]);
  });
});

describe('draft: leftovers and the owner', () => {
  const twoPeople = async () => {
    const s = await setup(4, { ownerRanks: false });
    const [a, b, c, d] = s.ids as [string, string, string, string];
    const p1 = await member(s, state([a, b], [], [c, d]));
    const p2 = await member(s, state([a, b], [], [c, d]));
    return { s, a, b, c, d, p1, p2 };
  };

  it('hands the leftovers out as a last resort without changing the earlier rounds', async () => {
    const { s, c, d } = await twoPeople();
    await setSettings(s, { draft: draft({ items: 'upTo', max: 3 }) });
    const before = ownerResultsSchema.parse((await run(s)).body);
    expect(before.run!.counts.leftover).toBe(2);
    expect(before.run!.canHandOut).toBe(true);
    expect(before.run!.steps).toEqual([]);

    const res = await handOut(s);
    expect(res.status).toBe(200);
    const after = ownerResultsSchema.parse(res.body);
    expect(after.run!.steps.map((x) => x.kind)).toEqual(['lastResort']);
    expect(after.run!.canHandOut).toBe(false);
    expect(after.run!.counts.leftover).toBe(0);
    expect(after.assignments.slice(0, before.assignments.length)).toEqual(
      before.assignments,
    );
    const extra = after.assignments.slice(before.assignments.length);
    expect(extra.map((x) => x.itemId).sort()).toEqual([c, d].sort());
    expect(extra.every((x) => x.unwanted && x.handedOut)).toBe(true);
    // Locks edited afterwards keep the hand-out; a rerun offers it again.
    expect(
      ownerResultsSchema.parse((await putLocks(s, [])).body).run!.steps,
    ).toHaveLength(1);
    const rerun = ownerResultsSchema.parse((await run(s)).body);
    expect(rerun.run!.steps).toEqual([]);
    expect(rerun.run!.canHandOut).toBe(true);
  });

  it('respects items per person: nobody has room, so there is nothing to hand out', async () => {
    const { s } = await twoPeople();
    await setSettings(s, { draft: draft({ items: 'one' }) });
    const r = ownerResultsSchema.parse((await run(s)).body);
    expect(r.run!.counts.leftover).toBe(2);
    expect(r.run!.canHandOut).toBe(false);
    expect((await handOut(s)).status).toBe(422);
  });

  it('does not offer it when unwanted items are already last resort', async () => {
    const { s } = await twoPeople();
    await setSettings(s, {
      draft: draft({ items: 'upTo', max: 3, unwanted: 'lastResort' }),
    });
    const r = ownerResultsSchema.parse((await run(s)).body);
    expect(r.run!.canHandOut).toBe(false);
    expect(r.run!.counts.leftover).toBe(0);
  });

  it('shows the owner their own items, shared or not, when they rank too', async () => {
    const s = await setup(3, { ownerRanks: true });
    const [a, b, c] = s.ids as [string, string, string];
    await rank(s.owner, s.listId, state([a, b, c]), 0);
    const ownerId = (await s.owner.me()).id;
    const none = myResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/my-results`)).body,
    );
    expect(none.shared).toBe(false);
    ownerResultsSchema.parse((await run(s)).body);
    const mine = myResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/my-results`)).body,
    );
    expect(mine.shared).toBe(true);
    expect(mine.included).toBe(true);
    expect(mine.mine.map((m) => m.itemId)).toEqual([a]);
    expect(ownerId).toBeTruthy();
  });
});

describe('draft: names', () => {
  it('gives an owner who ranks a random name, keeps it, and follows a change in results', async () => {
    const s = await setup(3, { ownerRanks: true });
    const [a, b, c] = s.ids as [string, string, string];
    await rank(s.owner, s.listId, state([a, b, c]), 0);
    const ran = ownerResultsSchema.parse((await run(s)).body);
    const ownerId = (await s.owner.me()).id;
    const first = ran.run!.people.find((p) => p.userId === ownerId)!.name;
    expect(first).toMatch(/^\S+ \S+/);
    expect(first).not.toBe('The owner');
    // The same name next time, and the people screen agrees.
    const people = (await s.owner.json(`/api/lists/${s.listId}/people`)).body;
    expect(people.owner.name).toBe(first);
    // Changing the account name shows up without running again.
    expect(
      (
        await s.owner.json('/api/me', {
          method: 'PATCH',
          json: { name: 'Sam Owner' },
        })
      ).status,
    ).toBe(200);
    const read = ownerResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
    );
    expect(read.run!.people.find((p) => p.userId === ownerId)!.name).toBe(
      'Sam Owner',
    );
    expect(read.run!.runId).toBe(ran.run!.runId);
  });

  it('shows a renamed member in results and in what others see, on the next read', async () => {
    const s = await setup(3, { ownerRanks: false });
    const [a, b, c] = s.ids as [string, string, string];
    const p = await member(s, state([a, b, c]));
    await member(s, state([b, a, c]));
    ownerResultsSchema.parse((await run(s)).body);
    const renameRes = await s.owner.json(
      `/api/lists/${s.listId}/members/${p.id}`,
      { method: 'PATCH', json: { name: 'Pat Renamed' } },
    );
    expect(renameRes.status).toBe(200);
    const read = ownerResultsSchema.parse(
      (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
    );
    expect(read.run!.people.map((x) => x.name)).toContain('Pat Renamed');
    await setSettings(s, { resultsShared: true });
    const seen = myResultsSchema.parse(
      (await p.b.json(`/api/lists/${s.listId}/my-results`)).body,
    );
    expect(seen.everyone!.people.map((x) => x.name)).toContain('Pat Renamed');
  });
});
