import { describe, expect, it } from 'vitest';
import { answer, question, start, type RankingState } from 'shared';
import { getRankingsForList } from '../src/db/ranking';
import { Browser, deps, sampleItems } from './helpers';

function stateFor(ids: string[], answers = 0): RankingState {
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
}

async function setup(count = 4) {
  const alice = new Browser();
  const { body } = await alice.json('/api/lists', {
    json: { name: 'L', items: sampleItems(count) },
  });
  return {
    alice,
    listId: body.list.id as string,
    ids: body.items.map((i: any) => i.id) as string[],
  };
}

describe('ranking state', () => {
  it('starts empty at version 0 with every item unplaced', async () => {
    const { alice, listId, ids } = await setup();
    const res = await alice.json(`/api/lists/${listId}/ranking`);
    expect(res.status).toBe(200);
    expect(res.body.ranking.version).toBe(0);
    expect(res.body.ranking.state).toBeNull();
    expect([...res.body.ranking.unplacedItemIds].sort()).toEqual(
      [...ids].sort(),
    );
  });

  it('saves the whole state and bumps the version each time', async () => {
    const { alice, listId, ids } = await setup();
    const first = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: stateFor(ids, 1) },
    });
    expect(first.status).toBe(200);
    expect(first.body.version).toBe(1);

    const next = stateFor(ids, 2);
    const second = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 1, state: next },
    });
    expect(second.body.version).toBe(2);

    const read = await alice.json(`/api/lists/${listId}/ranking`);
    expect(read.body.ranking.version).toBe(2);
    expect(read.body.ranking.state).toEqual(next);
    expect(read.body.ranking.unplacedItemIds).toEqual([]);
  });

  it('rejects a stale write from another tab and returns the current state', async () => {
    const { alice, listId, ids } = await setup();
    const tabTwo = new Browser();
    tabTwo.cookies = new Map(alice.cookies); // the same person in another tab or device

    const put = (b: Browser, expectedVersion: number, state: RankingState) =>
      b.json(`/api/lists/${listId}/ranking`, {
        method: 'PUT',
        json: { expectedVersion, state },
      });

    expect((await put(alice, 0, stateFor(ids, 0))).status).toBe(200);
    const winner = stateFor(ids, 3);
    expect((await put(alice, 1, winner)).status).toBe(200);

    // Tab two still thinks the version is 1.
    const stale = await put(tabTwo, 1, stateFor(ids, 1));
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('version_conflict');
    expect(stale.body.current.version).toBe(2);
    expect(stale.body.current.state).toEqual(winner);

    // And a second "first save" is stale too.
    expect((await put(tabTwo, 0, stateFor(ids, 0))).status).toBe(409);

    // After reloading, tab two can save.
    expect((await put(tabTwo, 2, stateFor(ids, 4))).status).toBe(200);
  });

  it('lets only one of two simultaneous saves win', async () => {
    const { alice, listId, ids } = await setup();
    const save = () =>
      alice.json(`/api/lists/${listId}/ranking`, {
        method: 'PUT',
        json: { expectedVersion: 0, state: stateFor(ids, 1) },
      });
    const results = await Promise.all([save(), save(), save()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
  });

  it('rejects states that do not fit the list', async () => {
    const { alice, listId, ids } = await setup();
    const put = (state: unknown) =>
      alice.json(`/api/lists/${listId}/ranking`, {
        method: 'PUT',
        json: { expectedVersion: 0, state },
      });

    const unknown = await put(stateFor([...ids.slice(0, 2), 'not-an-item']));
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('invalid_state');

    const ok = stateFor(ids, 1);
    const dup = await put({
      ...ok,
      notInterested: [ok.sort.sorted[0] ?? ok.sort.pending[0]],
    });
    expect(dup.status).toBe(422);

    const range = await put({ ...ok, sort: { ...ok.sort, hi: 999 } });
    expect(range.status).toBe(422);

    const shape = await put({ sort: 'nope' });
    expect(shape.status).toBe(400);
    expect(
      (await alice.json(`/api/lists/${listId}/ranking`)).body.ranking.version,
    ).toBe(0);
  });

  it('follows item changes: deleted items drop out, new ones are reported unplaced', async () => {
    const { alice, listId, ids } = await setup(4);
    await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: stateFor(ids, 2) },
    });
    await alice.json(`/api/lists/${listId}/items/${ids[0]}`, {
      method: 'DELETE',
    });
    const added = await alice.json(`/api/lists/${listId}/items`, {
      json: { items: [{ label: 'late' }] },
    });

    const { ranking } = (await alice.json(`/api/lists/${listId}/ranking`)).body;
    const placed = [
      ...ranking.state.sort.sorted,
      ...ranking.state.sort.pending,
    ];
    expect(placed).not.toContain(ids[0]);
    expect(placed).toHaveLength(3);
    expect(ranking.unplacedItemIds).toEqual([added.body.items[0].id]);

    // The reconciled state can be saved straight back.
    const save = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: ranking.version, state: ranking.state },
    });
    expect(save.status).toBe(200);
  });

  it('keeps each person’s state separate and readable per list (the seam for rounds)', async () => {
    const { alice, listId, ids } = await setup();
    await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: stateFor(ids, 1) },
    });
    const rows = await getRankingsForList(deps.db, listId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.version).toBe(1);
  });
});

describe('ranking state: choice, milestones and rank again', () => {
  it('saves and returns them, and fills them in for states saved without', async () => {
    const { alice, listId, ids } = await setup(4);
    const base = stateFor(ids);
    const sorted = [...base.sort.sorted, ...base.sort.pending];
    const done = { sorted, pending: [], lo: 0, hi: sorted.length, answered: 3 };
    const state: RankingState = {
      ...base,
      sort: done,
      choice: 'all',
      milestones: [50],
      again: {
        ids: [sorted[0]!],
        before: {
          sort: done,
          milestones: [50],
          notInterested: [],
          lastAgain: null,
        },
      },
      lastAgain: { ids: [sorted[1]!] },
    };
    const saved = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state },
    });
    expect(saved.status).toBe(200);
    const read = await alice.json(`/api/lists/${listId}/ranking`);
    expect(read.body.ranking.state).toEqual(state);

    // A state sent without the new fields (an older client) gets their defaults.
    const { choice, milestones, again, lastAgain, ...old } = stateFor(ids);
    void [choice, milestones, again, lastAgain];
    const second = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 1, state: old },
    });
    expect(second.status).toBe(200);
    expect(
      (await alice.json(`/api/lists/${listId}/ranking`)).body.ranking.state,
    ).toMatchObject({
      choice: null,
      milestones: [],
      again: null,
      lastAgain: null,
    });
  });

  it('refuses a run that names items outside the list, and bad milestones', async () => {
    const { alice, listId, ids } = await setup(3);
    const base = stateFor(ids);
    const bad = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: {
        expectedVersion: 0,
        state: { ...base, lastAgain: { ids: ['nope'] } },
      },
    });
    expect(bad.status).toBe(422);
    const range = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: { ...base, milestones: [500] } },
    });
    expect(range.status).toBe(400);
  });
});

describe('order yourself', () => {
  const order = (b: Browser, listId: string, expectedVersion = 0) =>
    b.json(`/api/lists/${listId}/ranking/order-yourself`, {
      method: 'POST',
      json: { expectedVersion },
    });

  it('saves a finished ranking in the list order', async () => {
    const { alice, listId, ids } = await setup(4);
    const res = await order(alice, listId);
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);
    expect(res.body.state.sort.sorted).toEqual(ids);
    const { ranking } = (await alice.json(`/api/lists/${listId}/ranking`)).body;
    expect(ranking.state.sort).toMatchObject({ sorted: ids, pending: [] });
    expect(ranking.unplacedItemIds).toEqual([]);
  });

  it('is on by default and refused once the owner turns it off', async () => {
    const { alice, listId } = await setup(3);
    const list = (await alice.json(`/api/lists/${listId}`)).body.list;
    expect(list.settings.dragToOrder).toBe(true);
    const off = await alice.json(`/api/lists/${listId}`, {
      method: 'PATCH',
      json: { settings: { dragToOrder: false } },
    });
    expect(off.body.list.settings.dragToOrder).toBe(false);
    expect((await order(alice, listId)).status).toBe(403);
    expect(
      (await alice.json(`/api/lists/${listId}/ranking`)).body.ranking.state,
    ).toBeNull();
  });

  it('still saves comparison rankings when it is off', async () => {
    const { alice, listId, ids } = await setup(3);
    await alice.json(`/api/lists/${listId}`, {
      method: 'PATCH',
      json: { settings: { dragToOrder: false } },
    });
    const res = await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: stateFor(ids, 1000) },
    });
    expect(res.status).toBe(200);
  });

  it('refuses once ranking has started', async () => {
    const { alice, listId, ids } = await setup(3);
    await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: stateFor(ids, 1) },
    });
    expect((await order(alice, listId, 1)).status).toBe(409);
    const again = await order(alice, listId, 0);
    expect(again.body.error.code).toBe('conflict');
  });

  it('counts a list with only thrown-out items as started', async () => {
    const { alice, listId, ids } = await setup(4);
    await alice.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: {
        expectedVersion: 0,
        state: {
          ...stateFor([]),
          notInterested: [ids[1]],
        },
      },
    });
    expect((await order(alice, listId, 1)).status).toBe(409);
  });
});
