import { describe, expect, it } from 'vitest';
import {
  answer,
  LIMITS,
  listSummariesSchema,
  question,
  start,
  type RankingState,
} from 'shared';
import { Browser, sampleItems } from './helpers';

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

async function newList(b: Browser, name: string, count: number, extra = {}) {
  const res = await b.json('/api/lists', {
    json: { name, items: sampleItems(count), ...extra },
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.list.id as string,
    ids: res.body.items.map((i: any) => i.id) as string[],
  };
}

async function summary(b: Browser) {
  const res = await b.json('/api/lists/summary');
  expect(res.status).toBe(200);
  return listSummariesSchema.parse(res.body).lists;
}

describe('list summaries', () => {
  it('is empty for a new person', async () => {
    expect(await summary(new Browser())).toEqual([]);
  });

  it('covers a list with no ranking yet as all unplaced', async () => {
    const alice = new Browser();
    const { id } = await newList(alice, 'Fresh', 5);
    const [s] = await summary(alice);
    expect(s).toMatchObject({
      id,
      name: 'Fresh',
      itemCount: 5,
      notInterestedCount: 0,
      placedCount: 1,
      done: false,
      inPass: false,
      progress: 0,
      rankedAt: null,
    });
    expect(s!.questionsLeft).toBeGreaterThan(0);
  });

  it('sends the narrow-down pass for an unranked list that offers one', async () => {
    const alice = new Browser();
    await newList(alice, 'Pass', 4, { settings: { offerNarrowDown: true } });
    const [s] = await summary(alice);
    expect(s).toMatchObject({ inPass: true, done: false });
  });

  it('shows progress from the saved state, then done', async () => {
    const alice = new Browser();
    const { id, ids } = await newList(alice, 'Ranked', 6);
    const put = (state: RankingState, expectedVersion: number) =>
      alice.json(`/api/lists/${id}/ranking`, {
        method: 'PUT',
        json: { expectedVersion, state },
      });
    expect((await put(stateFor(ids, 3), 0)).status).toBe(200);
    const [mid] = await summary(alice);
    expect(mid!.done).toBe(false);
    expect(mid!.progress).toBeGreaterThan(0);
    expect(mid!.progress).toBeLessThan(1);
    expect(mid!.rankedAt).not.toBeNull();

    expect((await put(stateFor(ids, 100), 1)).status).toBe(200);
    const [end] = await summary(alice);
    expect(end).toMatchObject({
      done: true,
      progress: 1,
      questionsLeft: 0,
      placedCount: 6,
    });
  });

  it('counts not-interested items and items added after the save', async () => {
    const alice = new Browser();
    const { id, ids } = await newList(alice, 'Mixed', 4);
    const state = stateFor([ids[0]!, ids[1]!], 100);
    state.notInterested = [ids[2]!];
    // ids[3] is mentioned nowhere: added since.
    const saved = await alice.json(`/api/lists/${id}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state },
    });
    expect(saved.status).toBe(200);
    const [s] = await summary(alice);
    expect(s).toMatchObject({
      itemCount: 4,
      notInterestedCount: 1,
      done: false,
    });
  });

  it('is the same one request for many lists, newest first, only mine', async () => {
    const alice = new Browser();
    const bob = new Browser();
    const made: string[] = [];
    for (let i = 0; i < 12; i++) {
      const { id, ids } = await newList(alice, `L${i}`, 3);
      made.push(id);
      if (i % 2 === 0) {
        await alice.json(`/api/lists/${id}/ranking`, {
          method: 'PUT',
          json: { expectedVersion: 0, state: stateFor(ids, 100) },
        });
      }
    }
    await newList(bob, 'Bobs', 2);
    const rows = await summary(alice);
    expect(rows.map((r) => r.id)).toEqual([...made].reverse());
    expect(rows.filter((r) => r.done).map((r) => r.name)).toEqual([
      'L10',
      'L8',
      'L6',
      'L4',
      'L2',
      'L0',
    ]);
    expect(rows.every((r) => r.name !== 'Bobs')).toBe(true);
    expect((await summary(bob)).map((r) => r.name)).toEqual(['Bobs']);
  });

  it('works up to the per-user list cap', async () => {
    const alice = new Browser();
    for (let i = 0; i < LIMITS.listsPerUser; i++) {
      const res = await alice.json('/api/lists', {
        json: { name: `n${i}`, items: sampleItems(1) },
      });
      expect(res.status).toBe(201);
    }
    expect(await summary(alice)).toHaveLength(LIMITS.listsPerUser);
  }, 120_000);

  it('is not shadowed by /lists/:id', async () => {
    const res = await new Browser().json('/api/lists/summary');
    expect(res.status).toBe(200);
  });
});
