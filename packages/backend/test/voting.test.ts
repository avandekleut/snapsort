import { describe, expect, it } from 'vitest';
import {
  cutOf,
  myResultsSchema,
  ownerResultsSchema,
  type RankingState,
} from 'shared';
import { Browser, sampleItems, signInAs, uniqueEmail } from './helpers';

const state = (
  sorted: string[],
  pending: string[] = [],
  notInterested: string[] = [],
  triage: RankingState['triage'] = null,
): RankingState => ({
  sort: { sorted, pending, lo: 0, hi: sorted.length, answered: 1 },
  notInterested,
  triage,
  sidebar: null,
  choice: null,
  milestones: [],
  again: null,
  lastAgain: null,
});

async function setup(count: number, settings: object = {}) {
  const owner = new Browser();
  await signInAs(owner, uniqueEmail());
  const res = await owner.json('/api/lists', {
    json: {
      name: 'Dinner',
      items: sampleItems(count),
      settings: { ownerRanks: false, mode: 'pickOne', ...settings },
    },
  });
  const listId = res.body.list.id as string;
  const ids = res.body.items.map((i: { id: string }) => i.id) as string[];
  const link = (
    await owner.json(`/api/lists/${listId}/invite-link`, { method: 'POST' })
  ).body.link as { token: string };
  return { owner, listId, ids, link };
}
type S = Awaited<ReturnType<typeof setup>>;

async function member(s: S, ranking?: RankingState) {
  const b = new Browser();
  const joined = await b.json(`/api/join/${s.link.token}`, { method: 'POST' });
  expect(joined.status).toBeLessThan(300);
  if (ranking) await rank(b, s, ranking, 0);
  return { b, id: (await b.me()).id as string };
}

async function rank(b: Browser, s: S, st: RankingState, v: number) {
  const res = await b.json(`/api/lists/${s.listId}/ranking`, {
    method: 'PUT',
    json: { expectedVersion: v, state: st },
  });
  expect(res.status).toBe(200);
}

const run = (s: S) =>
  s.owner.json(`/api/lists/${s.listId}/results/run`, { method: 'POST' });
const patch = (s: S, settings: object) =>
  s.owner.json(`/api/lists/${s.listId}`, {
    method: 'PATCH',
    json: { settings },
  });
const tie = (s: S, json: object) =>
  s.owner.json(`/api/lists/${s.listId}/results/tie`, { method: 'PUT', json });
const view = async (s: S) =>
  ownerResultsSchema.parse(
    (await s.owner.json(`/api/lists/${s.listId}/results`)).body,
  );

describe('voting: settings', () => {
  it('stores the mode and N, defaulting to Draft and 3', async () => {
    const s = await setup(3, { mode: undefined });
    const got = await s.owner.json(`/api/lists/${s.listId}`);
    expect(got.body.list.settings).toMatchObject({ mode: 'draft', topN: 3 });
    const res = await patch(s, { mode: 'topN', topN: 2 });
    expect(res.body.list.settings).toMatchObject({ mode: 'topN', topN: 2 });
    expect((await patch(s, { topN: 0 })).status).toBe(400);
  });
});

describe('voting: running', () => {
  it('needs at least 2 counted people', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([a, b, c]));
    await member(s);
    const res = await run(s);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/at least 2 people/);
  });

  it('settles a cycle by Schulze and keeps the snapshot', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    // 2 people A>B>C, 1 B>C>A, 1 C>A>B is not a cycle winner for B; use 3 voters each rotation plus a tiebreaker.
    for (const o of [
      [a, b, c],
      [a, b, c],
      [b, c, a],
      [b, c, a],
      [c, a, b],
    ])
      await member(s, state(o));
    const res = await run(s);
    expect(res.status).toBe(201);
    const r = ownerResultsSchema.parse(res.body);
    expect(r.kind).toBe('voting');
    expect(r.run).toBeNull();
    expect(r.voting!.run.people).toHaveLength(5);
    // A beats B 3-2, B beats C 4-1, C beats A 3-2: a cycle; B's strongest path wins.
    expect(r.voting!.run.condorcetWinner).toBeNull();
    expect(r.voting!.ranking.order).toHaveLength(3);
    expect(r.voting!.ranking.order[0]!.place).toBe(1);
    expect(r.voting!.byPerson).toHaveLength(5);
    expect((await view(s)).voting!.run.runId).toBe(r.voting!.run.runId);
  });

  it('a Condorcet winner wins and says so', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([b, a, c]));
    await member(s, state([b, c, a]));
    await member(s, state([a, b, c]));
    const r = ownerResultsSchema.parse((await run(s)).body);
    expect(r.voting!.run.condorcetWinner).toBe(b);
    expect(r.voting!.ranking.order[0]).toMatchObject({ id: b, beat: 2, of: 2 });
  });

  it('counts only decided pairs: partial rankings, swipe-only people', async () => {
    const s = await setup(4, {
      draft: {
        items: 'one',
        max: 3,
        unwanted: 'never',
        sameItemTwice: false,
        includeUnfinished: true,
      },
    });
    const [a, b, c, d] = s.ids as [string, string, string, string];
    await member(s, state([a, b], [c, d]));
    // Swiped only: kept a, threw out d.
    await member(s, state([], [], [d], { queue: [c], kept: [a, b], log: [] }));
    await member(s, state([], [c, d]));
    const r = ownerResultsSchema.parse((await run(s)).body);
    expect(r.voting!.run.people).toHaveLength(2);
    expect(r.voting!.run.swipeOnly).toBe(1);
    expect(r.voting!.run.leftOut).toHaveLength(1);
    expect(r.voting!.ranking.order[0]!.id).toBe(a);
  });

  it('leaves out unfinished rankings unless asked', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([a, b, c]));
    await member(s, state([b, a, c]));
    await member(s, state([a, b], [c]));
    const first = ownerResultsSchema.parse((await run(s)).body);
    expect(first.voting!.run.people).toHaveLength(2);
    expect(first.voting!.run.leftOut[0]!.reason).toBe('notFinished');
    await patch(s, {
      draft: { ...(await draftOf(s)), includeUnfinished: true },
    });
    const second = ownerResultsSchema.parse((await run(s)).body);
    expect(second.voting!.run.people).toHaveLength(3);
  });

  it('refuses the draft endpoints on a voting run', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([a, b, c]));
    await member(s, state([b, a, c]));
    await run(s);
    const locks = await s.owner.json(`/api/lists/${s.listId}/results/locks`, {
      method: 'PUT',
      json: { locks: [] },
    });
    expect(locks.status).toBe(422);
  });
});

async function draftOf(s: S) {
  const got = await s.owner.json(`/api/lists/${s.listId}`);
  return got.body.list.settings.draft;
}

describe('voting: ties at the cut-off', () => {
  async function tied(settings: object = {}) {
    const s = await setup(3, settings);
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([a, b, c]));
    await member(s, state([b, a, c]));
    const r = ownerResultsSchema.parse((await run(s)).body);
    return { s, a, b, c, r };
  }

  it('a tie for first stays open until the owner settles it', async () => {
    const { s, a, b, r } = await tied();
    const order = r.voting!.ranking.order;
    expect(order.slice(0, 2).map((o) => o.place)).toEqual([1, 1]);
    expect(cutOf(order, 1, r.voting!.run.resolutions).tie?.ids.sort()).toEqual(
      [a, b].sort(),
    );
    // Must pick exactly one of the tied.
    expect((await tie(s, { how: 'picked', itemIds: [a, b] })).status).toBe(400);
    expect((await tie(s, { how: 'picked', itemIds: [s.ids[2]] })).status).toBe(
      400,
    );
    // Only Pick top N can include them all.
    expect((await tie(s, { how: 'all' })).status).toBe(400);
    const res = await tie(s, { how: 'picked', itemIds: [b] });
    expect(res.status).toBe(200);
    const done = ownerResultsSchema.parse(res.body);
    const cut = cutOf(
      done.voting!.ranking.order,
      1,
      done.voting!.run.resolutions,
    );
    expect(cut.top).toEqual([b]);
    expect(done.voting!.run.resolutions[0]).toMatchObject({
      how: 'picked',
      cut: 1,
    });
    expect(done.voting!.run.resolutions[0]!.by).toBeTruthy();
  });

  it('breaks it at random with a stored seed, and clearing it reopens the tie', async () => {
    const { s, r } = await tied();
    const res = ownerResultsSchema.parse(
      (await tie(s, { how: 'random' })).body,
    );
    const resolution = res.voting!.run.resolutions[0]!;
    expect(resolution).toMatchObject({ how: 'random' });
    expect(resolution.seed).toBeTruthy();
    expect(resolution.tied.sort()).toEqual(
      r
        .voting!.ranking.order.slice(0, 2)
        .map((o) => o.id)
        .sort(),
    );
    const cleared = ownerResultsSchema.parse(
      (
        await s.owner.json(`/api/lists/${s.listId}/results/tie`, {
          method: 'DELETE',
        })
      ).body,
    );
    expect(cleared.voting!.run.resolutions).toEqual([]);
  });

  it('Pick top N: a tie across the cut needs that many, or include all', async () => {
    const { s, a, b, c } = await tied({ mode: 'topN', topN: 1 });
    // N = 1 sits inside the a/b tie.
    expect((await tie(s, { how: 'picked', itemIds: [a] })).status).toBe(200);
    // Changing N re-cuts the same run: N = 2 has no tie at the cut (c is third).
    const before = (await view(s)).voting!.run.runId;
    await patch(s, { topN: 2 });
    const r2 = await view(s);
    expect(r2.voting!.run.runId).toBe(before);
    expect(
      cutOf(r2.voting!.ranking.order, 2, r2.voting!.run.resolutions).tie,
    ).toBeNull();
    // Back to 1: the earlier settlement still applies.
    await patch(s, { topN: 1 });
    const r1 = await view(s);
    expect(
      cutOf(r1.voting!.ranking.order, 1, r1.voting!.run.resolutions).top,
    ).toEqual([a]);
    // Include all of them makes a longer shortlist.
    const all = ownerResultsSchema.parse((await tie(s, { how: 'all' })).body);
    expect(
      cutOf(
        all.voting!.ranking.order,
        1,
        all.voting!.run.resolutions,
      ).top.sort(),
    ).toEqual([a, b].sort());
    expect(c).toBeTruthy();
  });

  it('switching Pick one and Pick top N keeps the run; Draft replaces it', async () => {
    const { s } = await tied();
    const id = (await view(s)).voting!.run.runId;
    await patch(s, { mode: 'topN' });
    expect((await view(s)).voting!.run.runId).toBe(id);
    await patch(s, { mode: 'pickOne' });
    expect((await view(s)).voting!.run.runId).toBe(id);
    await patch(s, { mode: 'draft' });
    expect((await view(s)).kind).toBeNull();
    // And the other way, once a draft has run.
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([a, b, c]));
    expect((await run(s)).body.kind).toBe('draft');
    await patch(s, { mode: 'pickOne' });
    expect((await view(s)).kind).toBeNull();
  });
});

describe('voting: rerun and what people see', () => {
  it('reruns with the latest rankings and keeps a settlement that still holds', async () => {
    const s = await setup(4);
    const [a, b, c, d] = s.ids as [string, string, string, string];
    const p1 = await member(s, state([a, b, c, d]));
    await member(s, state([b, a, c, d]));
    await run(s);
    await tie(s, { how: 'picked', itemIds: [a] });
    // p1 swaps their last two: a and b are still level on everything.
    await rank(p1.b, s, state([a, b, d, c]), 1);
    expect((await view(s)).changedSince).toBe(1);
    const again = ownerResultsSchema.parse((await run(s)).body);
    expect(again.changedSince).toBe(0);
    expect(again.voting!.run.resolutions).toHaveLength(1);
  });

  it('drops a settlement when a rerun leaves the record to break the tie', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    const p1 = await member(s, state([a, b, c]));
    await member(s, state([b, a, c]));
    await run(s);
    await tie(s, { how: 'picked', itemIds: [b] });
    // a and b still split, but now only a beats c.
    await rank(p1.b, s, state([a, c, b]), 1);
    const again = ownerResultsSchema.parse((await run(s)).body);
    expect(again.voting!.run.resolutions).toEqual([]);
    expect(
      again.voting!.ranking.order.map((o) => [o.id, o.place, o.beat, o.losses]),
    ).toEqual([
      [a, 1, 1, 0],
      [b, 2, 0, 0],
      [c, 3, 0, 1],
    ]);
    expect((await tie(s, { how: 'random' })).status).toBe(422);
  });

  it('does not count a ranking saved again after items are added', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    const one = await member(s, state([a, b, c]));
    const two = await member(s, state([b, a, c]));
    await run(s);
    const added = await s.owner.json(`/api/lists/${s.listId}/items`, {
      json: { items: sampleItems(2) },
    });
    expect(added.status).toBeLessThan(300);
    const [d] = added.body.items.map((i: { id: string }) => i.id) as [string];
    await rank(one.b, s, state([a, b, c]), 1);
    await rank(two.b, s, state([b, a, c], [d]), 1);
    expect((await view(s)).changedSince).toBe(0);
    await rank(one.b, s, state([d, a, b, c]), 2);
    expect((await view(s)).changedSince).toBe(1);
  });

  it('stops sharing when a change of mode deletes the run', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    await member(s, state([a, b, c]));
    await member(s, state([b, a, c]));
    await run(s);
    await patch(s, { resultsShared: true });
    // Between the voting modes the run stays, shared.
    const topN = await patch(s, { mode: 'topN', topN: 2 });
    expect(topN.body.list.settings.resultsShared).toBe(true);
    // Draft deletes it, even when the same request asks to keep sharing.
    const draft = await patch(s, { mode: 'draft', resultsShared: true });
    expect(draft.body.list.settings).toMatchObject({
      mode: 'draft',
      resultsShared: false,
    });
    expect((await view(s)).kind).toBeNull();
    await run(s);
    await patch(s, { resultsShared: true });
    const back = await patch(s, { mode: 'pickOne' });
    expect(back.body.list.settings.resultsShared).toBe(false);
  });

  it('hides results until shared, then shows the group ranking and the person their own pick', async () => {
    const s = await setup(3);
    const [a, b, c] = s.ids as [string, string, string];
    const p1 = await member(s, state([a, b, c]));
    await member(s, state([a, c, b]));
    await run(s);
    const mine = async () =>
      myResultsSchema.parse(
        (await p1.b.json(`/api/lists/${s.listId}/my-results`)).body,
      );
    expect((await mine()).shared).toBe(false);
    await patch(s, { resultsShared: true });
    const shared = await mine();
    expect(shared.shared).toBe(true);
    expect(shared.included).toBe(true);
    expect(shared.voting!.ranking.order[0]!.id).toBe(a);
    expect(shared.voting!.mineTop).toMatchObject({ place: 1, tied: false });
    // Everyone's rankings appear only with "Show everyone's".
    expect(shared.voting!.byPerson).toHaveLength(2);
    await patch(s, { showEveryone: false });
    const quiet = await mine();
    expect(quiet.voting!.byPerson).toBeNull();
    expect(quiet.voting!.ranking.order).toHaveLength(3);
  });

  it('refuses too many items', async () => {
    const s = await setup(301);
    const all = s.ids;
    await member(s, state(all));
    await member(s, state([...all].reverse()));
    const res = await run(s);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/up to 300/);
  });
});
