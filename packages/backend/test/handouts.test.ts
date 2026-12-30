import { describe, expect, it } from 'vitest';
import { ownerResultsSchema, type RankingState } from 'shared';
import { getRunMeta, updateRunMeta } from '../src/db/results';
import { Browser, deps, signInAs, uniqueEmail } from './helpers';

const state = (
  sorted: string[],
  notInterested: string[] = [],
): RankingState => ({
  sort: { sorted, pending: [], lo: 0, hi: sorted.length, answered: 1 },
  notInterested,
  triage: null,
  sidebar: null,
  choice: null,
  milestones: [],
  again: null,
  lastAgain: null,
});

const draft = (over: object = {}) => ({
  items: 'one',
  max: 3,
  unwanted: 'never',
  sameItemTwice: false,
  includeUnfinished: false,
  ...over,
});

/** Three items with 4 copies each and three people who rank all of them. */
async function setup(settings: object = {}) {
  const owner = new Browser();
  await signInAs(owner, uniqueEmail());
  const res = await owner.json('/api/lists', {
    json: {
      name: 'Hand-outs',
      items: ['A', 'B', 'C'].map((label) => ({ label, copies: 4 })),
      settings: { ownerRanks: false, draft: draft(), ...settings },
    },
  });
  const listId = res.body.list.id as string;
  const ids = res.body.items.map((i: { id: string }) => i.id) as string[];
  const link = (
    await owner.json(`/api/lists/${listId}/invite-link`, { method: 'POST' })
  ).body.link as { token: string };
  const people: string[] = [];
  const orders = [
    ids,
    [ids[1]!, ids[0]!, ids[2]!],
    [ids[2]!, ids[1]!, ids[0]!],
  ];
  for (const order of orders) {
    const b = new Browser();
    await b.json(`/api/join/${link.token}`, { method: 'POST' });
    const put = await b.json(`/api/lists/${listId}/ranking`, {
      method: 'PUT',
      json: { expectedVersion: 0, state: state(order) },
    });
    expect(put.status).toBe(200);
    people.push((await b.me()).id);
  }
  return { owner, listId, ids, people };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (s: S) => `/api/lists/${s.listId}/results`;
const run = async (s: S) =>
  ownerResultsSchema.parse(
    (await s.owner.json(`${base(s)}/run`, { method: 'POST' })).body,
  );
const more = (s: S, upTo: number | 'all') =>
  s.owner.json(`${base(s)}/hand-out-more`, { method: 'POST', json: { upTo } });
const handOut = (s: S) =>
  s.owner.json(`${base(s)}/hand-out`, { method: 'POST' });
const remove = (s: S, id: string) =>
  s.owner.json(`${base(s)}/steps/${id}`, { method: 'DELETE' });
const putLocks = (s: S, locks: { userId: string; itemId: string }[]) =>
  s.owner.json(`${base(s)}/locks`, { method: 'PUT', json: { locks } });
const parse = (r: { body: unknown }) => ownerResultsSchema.parse(r.body);
const listDraft = async (s: S) =>
  (await s.owner.json(`/api/lists/${s.listId}`)).body.list.settings.draft;

describe('hand out more', () => {
  it('continues the same rounds, keeps what was given, and raises items per person', async () => {
    const s = await setup();
    const before = await run(s);
    expect(before.run!.canHandMore).toBe(true);
    expect(before.run!.counts.leftover).toBe(9);

    const res = await more(s, 2);
    expect(res.status).toBe(200);
    const after = parse(res);
    expect(after.assignments.slice(0, 3)).toEqual(before.assignments);
    expect(after.assignments).toHaveLength(6);
    const [step] = after.run!.steps;
    expect(step).toMatchObject({
      kind: 'more',
      gave: 3,
      from: { items: 'one' },
      to: { items: 'upTo', max: 2 },
    });
    expect(
      after.assignments
        .slice(3)
        .every((a) => a.step === step!.id && !a.handedOut),
    ).toBe(true);
    expect(after.run!.settings).toMatchObject({ items: 'upTo', max: 2 });
    expect(after.run!.handedOut).toBe(false);
    expect(await listDraft(s)).toMatchObject({ items: 'upTo', max: 2 });

    // a rerun with the setting it left behind gives everyone two
    const rerun = await run(s);
    expect(rerun.assignments).toHaveLength(6);
    expect(rerun.run!.steps).toEqual([]);
  });

  it('until gone gives items per person unlimited; a second step stacks on the first', async () => {
    const s = await setup();
    await run(s);
    const two = parse(await more(s, 2));
    const all = parse(await more(s, 'all'));
    expect(all.run!.steps.map((x) => x.kind)).toEqual(['more', 'more']);
    expect(all.assignments.slice(0, two.assignments.length)).toEqual(
      two.assignments,
    );
    // 12 copies of each, one of each per person: 9 items go, 3 copies can't
    expect(all.run!.counts.leftover).toBe(3);
    expect(all.run!.settings.items).toBe('all');
    expect(all.run!.canHandMore).toBe(false);
    expect(await listDraft(s)).toMatchObject({ items: 'all' });
  });

  it('refuses a limit that is not higher, and when nothing is left or wanted', async () => {
    const s = await setup();
    await run(s);
    expect((await more(s, 1 as never)).status).toBe(400);
    const empty = await setup({ draft: draft({ items: 'all' }) });
    await run(empty);
    expect((await more(empty, 5)).status).toBe(422);
    const first = await setup();
    await run(first);
    await more(first, 3);
    // limit is 3 now: 3 is not more than that
    expect((await more(first, 3)).status).toBe(422);
  });

  it('is offered only to the owner', async () => {
    const s = await setup();
    await run(s);
    const other = new Browser();
    await signInAs(other, uniqueEmail());
    expect(
      (
        await other.json(`${base(s)}/hand-out-more`, {
          method: 'POST',
          json: { upTo: 2 },
        })
      ).status,
    ).toBeGreaterThanOrEqual(403);
  });
});

describe('removing the last hand-out', () => {
  it('gives back exactly the result before it, and the setting', async () => {
    const s = await setup();
    const before = await run(s);
    const after = parse(await more(s, 2));
    const res = await remove(s, after.run!.steps[0]!.id);
    expect(res.status).toBe(200);
    const back = parse(res);
    expect(back.assignments).toEqual(before.assignments);
    expect(back.run!.steps).toEqual([]);
    expect(back.run!.counts).toEqual(before.run!.counts);
    expect(back.run!.settings).toMatchObject({ items: 'one' });
    expect(back.run!.canHandMore).toBe(true);
    expect(await listDraft(s)).toMatchObject({ items: 'one' });
    // the hand-out can be redone
    expect((await more(s, 2)).status).toBe(200);
  });

  it('leaves the list setting alone when the owner changed it since', async () => {
    const s = await setup();
    await run(s);
    const after = parse(await more(s, 2));
    await s.owner.json(`/api/lists/${s.listId}`, {
      method: 'PATCH',
      json: { settings: { draft: draft({ items: 'upTo', max: 5 }) } },
    });
    await remove(s, after.run!.steps[0]!.id);
    expect(await listDraft(s)).toMatchObject({ items: 'upTo', max: 5 });
  });

  it('only the newest step can be removed', async () => {
    const s = await setup();
    await run(s);
    const one = parse(await more(s, 2));
    const two = parse(await more(s, 3));
    const [first, second] = two.run!.steps;
    expect((await remove(s, first!.id)).status).toBe(409);
    expect((await remove(s, 'nothing')).status).toBe(409);
    const back = parse(await remove(s, second!.id));
    expect(back.assignments).toEqual(one.assignments);
    expect(back.run!.steps).toHaveLength(1);
    expect(back.run!.settings).toMatchObject({ items: 'upTo', max: 2 });
    expect((await remove(s, 'nothing')).status).toBe(409);
    const gone = parse(await remove(s, first!.id));
    expect(gone.run!.steps).toEqual([]);
    expect((await remove(s, first!.id)).status).toBe(409);
  });

  it('takes the locks on items the step gave with it, and keeps the others', async () => {
    const s = await setup();
    const before = await run(s);
    const after = parse(await more(s, 2));
    const stepId = after.run!.steps[0]!.id;
    const given = after.assignments.find((a) => a.step === stepId)!;
    const baseRow = before.assignments[0]!;
    const locked = parse(
      await putLocks(s, [
        { userId: baseRow.userId, itemId: baseRow.itemId },
        { userId: given.userId, itemId: given.itemId },
      ]),
    );
    expect(locked.run!.locks).toEqual([
      { userId: baseRow.userId, itemId: baseRow.itemId },
      { userId: given.userId, itemId: given.itemId, step: stepId },
    ]);
    // locking again with the same pairs keeps the link to the step
    const again = parse(await putLocks(s, locked.run!.locks));
    expect(again.run!.locks[1]!.step).toBe(stepId);

    const back = parse(await remove(s, stepId));
    expect(back.run!.locks).toEqual([
      { userId: baseRow.userId, itemId: baseRow.itemId },
    ]);
    expect(back.assignments.filter((a) => a.locked)).toHaveLength(1);
    expect(back.assignments).toHaveLength(3);
  });
});

describe('runs from before hand-outs were steps', () => {
  it('reads a past "Hand them out" as one step that can be removed', async () => {
    // Two people throw out C and D; with up to 3 each, C and D are left over.
    const owner = new Browser();
    await signInAs(owner, uniqueEmail());
    const made = await owner.json('/api/lists', {
      json: {
        name: 'Legacy',
        items: ['A', 'B', 'C', 'D'].map((label) => ({ label })),
        settings: {
          ownerRanks: false,
          draft: draft({ items: 'upTo', max: 3 }),
        },
      },
    });
    const listId = made.body.list.id as string;
    const [a, b, c, d] = made.body.items.map(
      (i: { id: string }) => i.id,
    ) as string[];
    const link = (
      await owner.json(`/api/lists/${listId}/invite-link`, { method: 'POST' })
    ).body.link as { token: string };
    for (let k = 0; k < 2; k++) {
      const m = new Browser();
      await m.json(`/api/join/${link.token}`, { method: 'POST' });
      await m.json(`/api/lists/${listId}/ranking`, {
        method: 'PUT',
        json: { expectedVersion: 0, state: state([a!, b!], [c!, d!]) },
      });
    }
    const s = { owner, listId } as S;
    const before = await run(s);
    expect(before.run!.canHandOut).toBe(true);
    const done = parse(await handOut(s));
    expect(done.run!.handedOut).toBe(true);
    expect(done.run!.steps).toEqual([
      expect.objectContaining({ kind: 'lastResort', gave: 2 }),
    ]);
    expect(done.assignments.slice(0, before.assignments.length)).toEqual(
      before.assignments,
    );
    // It is a step: removing it gives back the rounds, and it can be redone.
    const undone = parse(await remove(s, done.run!.steps[0]!.id));
    expect(undone.assignments).toEqual(before.assignments);
    expect(undone.run!.canHandOut).toBe(true);
    expect(parse(await handOut(s)).run!.handedOut).toBe(true);
    // Make it look like a run saved before steps existed.
    const meta = (await getRunMeta(deps.db, listId))!;
    const { steps: _s, ...legacy } = meta as typeof meta & { steps?: unknown };
    expect(await updateRunMeta(deps.db, listId, legacy as never)).toBe(true);

    const read = ownerResultsSchema.parse((await owner.json(base(s))).body);
    expect(read.run!.handedOut).toBe(true);
    expect(read.run!.steps).toEqual([
      expect.objectContaining({ id: 'earlier', kind: 'lastResort', gave: 2 }),
    ]);
    const back = parse(await remove(s, 'earlier'));
    expect(back.assignments).toEqual(before.assignments);
    expect(back.run!.handedOut).toBe(false);
    expect(back.run!.canHandOut).toBe(true);
  });
});
