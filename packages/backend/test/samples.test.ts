import { describe, expect, it } from 'vitest';
import { LIMITS, type RankingState } from 'shared';
import { inviteCandidates } from '../src/db/candidates';
import { getList } from '../src/db/lists';
import { listMembers } from '../src/db/members';
import { getRankingsForList } from '../src/db/ranking';
import { getUser } from '../src/db/users';
import { Browser, deps, sampleItems, signInAs, uniqueEmail } from './helpers';

const ranking = (sorted: string[]): RankingState => ({
  sort: { sorted, pending: [], lo: 0, hi: sorted.length, answered: 1 },
  notInterested: [],
  triage: null,
  sidebar: null,
  choice: null,
  milestones: [],
  again: null,
  lastAgain: null,
});

interface Item {
  id: string;
  label: string;
  image?: string;
}

async function trySample(b = new Browser()) {
  const res = await b.json<{ ids: string[] }>('/api/lists/samples', {
    method: 'POST',
  });
  expect(res.status).toBe(201);
  const [lunch, pizza] = res.body.ids as [string, string];
  return { b, lunch, pizza };
}

const open = async (b: Browser, id: string) =>
  (await b.json(`/api/lists/${id}`)).body as {
    list: { name: string; itemCount: number; settings: { mode: string } };
    items: Item[];
  };

const lists = async (b: Browser) =>
  (await b.json('/api/lists')).body.lists as { id: string; name: string }[];

/** The visitor ranks lunch with `labels` best first, then the rest. */
async function rankLunch(b: Browser, id: string, labels: string[]) {
  const { items } = await open(b, id);
  const first = labels.map((l) => items.find((i) => i.label === l)!);
  const order = [...first, ...items.filter((i) => !first.includes(i))];
  const res = await b.json(`/api/lists/${id}/ranking`, {
    method: 'PUT',
    json: { expectedVersion: 0, state: ranking(order.map((i) => i.id)) },
  });
  expect(res.status).toBe(200);
}

const run = (b: Browser, id: string) =>
  b.json(`/api/lists/${id}/results/run`, { method: 'POST' });
const view = async (b: Browser, id: string) =>
  (await b.json(`/api/lists/${id}/results`)).body;

describe('sample lists', () => {
  it('makes a guest two lists of their own, once', async () => {
    const { b, lunch, pizza } = await trySample();
    const again = await trySample(b);
    expect([again.lunch, again.pizza]).toEqual([lunch, pizza]);
    // Pizza toppings was created last, so it is first on the home page.
    expect((await lists(b)).map((l) => l.name)).toEqual([
      'Pizza toppings',
      'Team lunch',
    ]);
    const toppings = await open(b, pizza);
    expect(toppings.items).toHaveLength(8);
    expect(toppings.list.itemCount).toBe(8);
    expect(toppings.items[0]!.image).toBe('/samples/pepperoni.webp');
    expect((await open(b, lunch)).list.settings.mode).toBe('pickOne');

    const other = await trySample();
    expect(other.lunch).not.toBe(lunch);
    expect((await new Browser().fetch(`/api/lists/${lunch}`)).status).not.toBe(
      200,
    );
    expect((await other.b.fetch(`/api/lists/${lunch}`)).status).toBe(404);
  });

  it('two presses at once make one set', async () => {
    const b = new Browser();
    await b.me();
    const [x, y] = await Promise.all([trySample(b), trySample(b)]);
    expect(x.lunch).toBe(y.lunch);
    expect(await lists(b)).toHaveLength(2);
    expect((await open(b, x.lunch)).items).toHaveLength(6);
  });

  it('brings back one that was deleted', async () => {
    const { b, lunch } = await trySample();
    await b.fetch(`/api/lists/${lunch}`, { method: 'DELETE' });
    await trySample(b);
    expect(await lists(b)).toHaveLength(2);
    expect(await listMembers(deps.db, lunch)).toHaveLength(3);
  });

  it('respects the list cap', async () => {
    const b = new Browser();
    for (let i = 0; i < LIMITS.listsPerUser - 1; i++)
      await b.json('/api/lists', { json: { name: `L${i}`, items: [] } });
    const res = await b.json('/api/lists/samples', { method: 'POST' });
    expect(res.status).toBe(409);
    expect(await lists(b)).toHaveLength(LIMITS.listsPerUser - 1);
  });

  it('has three sample people who are not users and go when the list does', async () => {
    const { b, lunch } = await trySample();
    const members = await listMembers(deps.db, lunch);
    expect(members.map((m) => m.name).sort()).toEqual([
      'Jo (sample)',
      'Priya (sample)',
      'Sam (sample)',
    ]);
    for (const m of members) {
      expect(m.sample).toBe(true);
      expect(await getUser(deps.db, m.userId)).toBeNull();
    }
    const people = await b.json(`/api/lists/${lunch}/people`);
    expect(people.status).toBe(200);
    expect(
      people.body.members.map(
        (p: { progress: { done: boolean } }) => p.progress.done,
      ),
    ).toEqual([true, true, true]);

    // They aren't offered as people to invite to another list.
    const target = await b.json('/api/lists', {
      json: { name: 'Mine', items: sampleItems(2) },
    });
    const row = (await getList(deps.db, target.body.list.id))!;
    expect(await inviteCandidates(deps.db, 'secret', row)).toEqual([]);

    expect(
      (await b.fetch(`/api/lists/${lunch}`, { method: 'DELETE' })).status,
    ).toBeLessThan(300);
    expect(await listMembers(deps.db, lunch)).toEqual([]);
    expect(await getRankingsForList(deps.db, lunch)).toEqual([]);
  });

  it('are never emailed, and are not counted in the mail summaries', async () => {
    const owner = new Browser();
    await signInAs(owner, uniqueEmail());
    const { lunch } = await trySample(owner);
    await rankLunch(owner, lunch, ['Ramen']);
    await run(owner, lunch);
    await owner.json(`/api/lists/${lunch}`, {
      method: 'PATCH',
      json: { settings: { resultsShared: true } },
    });
    const nothing = { sent: 0, optedOut: 0, noEmail: 0, finished: 0 };
    for (const path of ['results/email', 'reminders']) {
      const res = await owner.json(`/api/lists/${lunch}/${path}`, {
        method: 'POST',
      });
      expect(res.body).toMatchObject(nothing);
    }
  });

  it('runs Pick one, Pick top N and Draft once the visitor has ranked', async () => {
    const { b, lunch } = await trySample();
    await rankLunch(b, lunch, ['Ramen', 'Sushi']);
    const { items } = await open(b, lunch);
    const label = new Map(items.map((i) => [i.id, i.label]));

    expect((await run(b, lunch)).status).toBe(201);
    const pick = (await view(b, lunch)).voting;
    expect(pick.ranking.order[0]).toMatchObject({ tied: false });
    expect(label.get(pick.ranking.order[0].id)).toBe('Ramen');
    expect(pick.run.people).toHaveLength(4);

    await b.json(`/api/lists/${lunch}`, {
      method: 'PATCH',
      json: { settings: { mode: 'topN' } },
    });
    expect((await view(b, lunch)).voting.ranking.order).toHaveLength(6);

    await b.json(`/api/lists/${lunch}`, {
      method: 'PATCH',
      json: { settings: { mode: 'draft' } },
    });
    const draft = await run(b, lunch);
    expect(draft.status).toBe(201);
    expect(draft.body.kind).toBe('draft');
  });
});
