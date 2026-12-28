import { describe, expect, it } from 'vitest';
import {
  isDone,
  peopleSchema,
  rankingStateSchema,
  validateRankingState,
} from 'shared';
import { createApp } from '../src/app';
import { getRankingsForList } from '../src/db/ranking';
import { Browser, deps, sampleItems, signInAs, uniqueEmail } from './helpers';

async function newList(owner: Browser, count = 20, settings = {}) {
  const res = await owner.json('/api/lists', {
    json: { name: 'Dev', items: sampleItems(count), settings },
  });
  expect(res.status).toBe(201);
  return res.body.list.id as string;
}

const post = (b: Browser, listId: string) =>
  b.json(`/api/lists/${listId}/dev/test-people`, { method: 'POST' });

describe('dev: add test people', () => {
  it('adds a mixed batch of valid rankings through a link', async () => {
    const owner = new Browser();
    const listId = await newList(owner);
    const res = await post(owner, listId);
    expect(res.status).toBe(201);
    expect(res.body.added).toHaveLength(8);

    const people = peopleSchema.parse(
      (await owner.json(`/api/lists/${listId}/people`)).body,
    );
    expect(people.members).toHaveLength(8);
    expect(people.links.map((l) => l.label)).toEqual(['Test link']);
    expect(people.links[0]!.joinCount).toBe(8);
    expect(new Set(people.members.map((m) => m.name)).size).toBe(8);
    const done = people.members.filter((m) => m.progress.done).length;
    // 3 finished, plus the one who threw some items out.
    expect(done).toBe(4);
    expect(people.members.filter((m) => !m.progress.started)).toHaveLength(1);

    const itemIds = new Set<string>(
      (await owner.json(`/api/lists/${listId}`)).body.items.map(
        (i: { id: string }) => i.id,
      ),
    );
    const rows = await getRankingsForList(deps.db, listId);
    expect(rows).toHaveLength(7);
    for (const r of rows) {
      const state = rankingStateSchema.parse(r.state);
      expect(validateRankingState(state, itemIds)).toBeNull();
    }
    const finished = rows.filter((r) => isDone(r.state.sort));
    expect(finished).toHaveLength(4);
    expect(rows.some((r) => !isDone(r.state.sort))).toBe(true);
    expect(rows.some((r) => r.state.notInterested.length > 0)).toBe(true);
  });

  it('reuses an existing link, adds a triage state for narrow-down lists, and adds again', async () => {
    const owner = new Browser();
    const listId = await newList(owner, 20, { offerNarrowDown: true });
    await signInAs(owner, uniqueEmail());
    const link = (
      await owner.json(`/api/lists/${listId}/invite-links`, {
        json: { label: 'Mine' },
      })
    ).body.link;
    await post(owner, listId);
    await post(owner, listId);
    const people = peopleSchema.parse(
      (await owner.json(`/api/lists/${listId}/people`)).body,
    );
    expect(people.members).toHaveLength(16);
    expect(people.links).toHaveLength(1);
    expect(people.links[0]!.id).toBe(link.id);
    expect(people.links[0]!.joinCount).toBe(16);
    const rows = await getRankingsForList(deps.db, listId);
    expect(rows.some((r) => r.state.triage?.queue.length)).toBe(true);
  });

  it('is owner-only', async () => {
    const owner = new Browser();
    const listId = await newList(owner);
    expect((await post(new Browser(), listId)).status).toBe(404);
    await signInAs(owner, uniqueEmail());
    const link = (
      await owner.json(`/api/lists/${listId}/invite-links`, { json: {} })
    ).body.link;
    const member = new Browser();
    await member.json(`/api/join/${link.token}`, { method: 'POST' });
    expect((await post(member, listId)).status).toBe(403);
  });

  it('does not exist in production (devTools off)', async () => {
    const prod = new Browser(createApp({ ...deps, devTools: false }));
    const listId = await newList(prod);
    const res = await prod.fetch(`/api/lists/${listId}/dev/test-people`, {
      method: 'POST',
    });
    expect(res.status).toBe(404);
  });
});

describe('dev: renaming test people', () => {
  it('lets the owner rename a test person, and results use the new name', async () => {
    const owner = new Browser();
    const listId = await newList(owner, 10, { ownerRanks: false });
    const added = (await post(owner, listId)).body.added as {
      userId: string;
      kind: string;
    }[];
    const who = added.find((p) => p.kind === 'finished')!;
    const res = await owner.json(`/api/lists/${listId}/members/${who.userId}`, {
      method: 'PATCH',
      json: { name: 'Renamed Tester' },
    });
    expect(res.status).toBe(200);
    const people = peopleSchema.parse(
      (await owner.json(`/api/lists/${listId}/people`)).body,
    );
    expect(people.members.find((m) => m.userId === who.userId)!.name).toBe(
      'Renamed Tester',
    );
    const ran = await owner.json(`/api/lists/${listId}/results/run`, {
      method: 'POST',
    });
    expect(ran.status).toBe(201);
    expect(ran.body.run.people.map((p: { name: string }) => p.name)).toContain(
      'Renamed Tester',
    );
  });
});
