import { Hono } from 'hono';
import {
  LIMITS,
  rankingStateSchema,
  type DraftAssignment,
  type MyResults,
  type OwnerResults,
  type Received,
} from 'shared';
import { requireAccess, requireList } from '../access';
import type { Deps } from '../deps';
import type { Db } from '../db/client';
import { getItems } from '../db/lists';
import { listMembers } from '../db/members';
import { getRankingsForList, rankingVersions } from '../db/ranking';
import { getRunData, getRunMeta, saveRun, type RunMeta } from '../db/results';
import { countHits, getUser } from '../db/users';
import {
  computeDraft,
  countRun,
  pickPeople,
  type Candidate,
  type Snapshot,
} from '../draft';
import { ApiError } from '../errors';
import { newId } from '../ids';
import type { SessionEnv } from '../session';

interface ResultData {
  assignments: DraftAssignment[];
  items: { id: string; label: string; copies: number; left: number }[];
}

/** Everyone whose ranking could count: the members, and the owner when they rank too. */
async function candidatesOf(
  db: Db,
  list: { id: string; ownerId: string; settings: { ownerRanks: boolean } },
): Promise<Omit<Candidate, 'row'>[]> {
  const [owner, members] = await Promise.all([
    list.settings.ownerRanks ? getUser(db, list.ownerId) : null,
    listMembers(db, list.id),
  ]);
  return [
    ...(list.settings.ownerRanks
      ? [{ userId: list.ownerId, name: owner?.name ?? 'The owner' }]
      : []),
    ...members.map((m) => ({ userId: m.userId, name: m.name })),
  ];
}

async function ownerView(
  db: Db,
  listId: string,
  meta: RunMeta | null,
  who: { userId: string }[],
): Promise<OwnerResults> {
  if (!meta) return { run: null, assignments: [], items: [], changedSince: 0 };
  const [data, versions] = await Promise.all([
    getRunData<ResultData>(db, listId, meta, 'a'),
    rankingVersions(db, listId),
  ]);
  const changedSince = who.filter(
    (p) => (versions.get(p.userId) ?? 0) !== (meta.versions[p.userId] ?? 0),
  ).length;
  const { chunks: _c, versions: _v, ...run } = meta;
  return {
    run,
    assignments: data.assignments,
    items: data.items,
    changedSince,
  };
}

/** Running the draft and reading its results (see "The Results tab" in DESIGN.md). */
export function resultsRoutes({ db }: Deps) {
  return (
    new Hono<SessionEnv>()
      .post('/:id/results/run', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        if (
          (await countHits(db, `draft:${list.id}`, 1, 3600)) >
          LIMITS.draftRunsPerHour
        )
          throw new ApiError(
            429,
            'rate_limited',
            'That is a lot of runs. Try again in a while.',
          );
        const [items, who, rows] = await Promise.all([
          getItems(db, list.id),
          candidatesOf(db, list),
          getRankingsForList(db, list.id),
        ]);
        if (items.length === 0)
          throw new ApiError(422, 'invalid_state', 'Add some items first');
        const byUser = new Map(rows.map((r) => [r.userId, r]));
        const candidates: Candidate[] = who.map((p) => {
          const r = byUser.get(p.userId);
          return {
            ...p,
            row: r
              ? {
                  version: r.version,
                  state: rankingStateSchema.parse(r.state),
                  updatedAt: r.updatedAt,
                }
              : null,
          };
        });
        const settings = list.settings.draft;
        const { people, leftOut } = pickPeople(
          candidates,
          new Set(items.map((i) => i.id)),
          settings.includeUnfinished,
        );
        if (people.length === 0)
          throw new ApiError(
            422,
            'invalid_state',
            settings.includeUnfinished
              ? 'Nobody has placed anything yet'
              : 'Nobody has finished ranking yet',
          );
        const snapshot: Snapshot = {
          people,
          items: items.map((i) => ({
            id: i.id,
            label: i.label,
            copies: i.copies,
          })),
        };
        const seed = newId();
        const output = computeDraft(snapshot, settings, seed);
        const left = new Map(output.leftover.map((l) => [l.itemId, l.copies]));
        const data: ResultData = {
          assignments: output.assignments,
          items: snapshot.items.map((i) => ({
            ...i,
            left: left.get(i.id) ?? 0,
          })),
        };
        const meta = await saveRun(
          db,
          list.id,
          {
            runId: newId(),
            ranAt: new Date().toISOString(),
            seed,
            settings,
            people: people.map((p) => ({ userId: p.userId, name: p.name })),
            leftOut,
            counts: countRun(output),
            versions: Object.fromEntries(
              candidates.map((p) => [p.userId, p.row?.version ?? 0]),
            ),
          },
          data,
          snapshot,
        );
        return c.json(await ownerView(db, list.id, meta, who), 201);
      })
      // Everything about the latest run: the owner only.
      .get('/:id/results', async (c) => {
        const list = await requireList(
          db,
          c.req.param('id'),
          c.get('userId'),
          'edit',
        );
        const [meta, who] = await Promise.all([
          getRunMeta(db, list.id),
          candidatesOf(db, list),
        ]);
        return c.json(await ownerView(db, list.id, meta, who));
      })
      // What this person may see: nothing until the owner shares, then their own
      // items, and everyone's only when the owner allows it.
      .get('/:id/my-results', async (c) => {
        const userId = c.get('userId');
        const { list } = await requireAccess(
          db,
          c.req.param('id'),
          userId,
          'view',
        );
        const hidden: MyResults = {
          shared: false,
          ranAt: null,
          included: false,
          mine: [],
          everyone: null,
        };
        if (!list.settings.resultsShared) return c.json(hidden);
        const meta = await getRunMeta(db, list.id);
        if (!meta) return c.json(hidden);
        const data = await getRunData<ResultData>(db, list.id, meta, 'a');
        const label = new Map(data.items.map((i) => [i.id, i.label]));
        const received = (a: DraftAssignment): Received => ({
          itemId: a.itemId,
          label: label.get(a.itemId) ?? 'Item',
          rank: a.rank,
          unwanted: a.unwanted,
        });
        const body: MyResults = {
          shared: true,
          ranAt: meta.ranAt,
          included: meta.people.some((p) => p.userId === userId),
          mine: data.assignments
            .filter((a) => a.userId === userId)
            .map(received),
          everyone: list.settings.showEveryone
            ? {
                people: meta.people.map((p) => ({
                  ...p,
                  items: data.assignments
                    .filter((a) => a.userId === p.userId)
                    .map(received),
                })),
                leftover: meta.counts.leftover,
              }
            : null,
        };
        return c.json(body);
      })
  );
}
