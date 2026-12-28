import { Hono } from 'hono';
import { z } from 'zod';
import {
  LIMITS,
  draftLockSchema,
  rankingStateSchema,
  type DraftLock,
  type DraftSettings,
  type DraftAssignment,
  type MyResults,
  type OwnerResults,
  type Received,
} from 'shared';
import { requireAccess, requireList } from '../access';
import type { Deps } from '../deps';
import type { Db } from '../db/client';
import { getItems } from '../db/lists';
import { listGone, listMembers } from '../db/members';
import { getRankingsForList, rankingVersions } from '../db/ranking';
import { getRunData, getRunMeta, saveRun, type RunMeta } from '../db/results';
import { countHits, ensureDisplayName } from '../db/users';
import {
  checkLocks,
  computeDraft,
  countRun,
  keepValidLocks,
  pickPeople,
  type Candidate,
  type Snapshot,
} from '../draft';
import { ApiError } from '../errors';
import { validate } from '../http';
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
  const members = await listMembers(db, list.id);
  const ownerName = list.settings.ownerRanks
    ? await ensureDisplayName(
        db,
        list.ownerId,
        new Set(members.map((m) => m.name)),
      )
    : null;
  return [
    ...(list.settings.ownerRanks
      ? [{ userId: list.ownerId, name: ownerName ?? 'The owner' }]
      : []),
    ...members.map((m) => ({ userId: m.userId, name: m.name })),
  ];
}

/** Names as they are now: a rename shows in results without a rerun. */
function renamed<T extends { userId: string; name: string }>(
  people: T[],
  now: { userId: string; name: string }[],
): T[] {
  const name = new Map(now.map((p) => [p.userId, p.name]));
  return people.map((p) => ({ ...p, name: name.get(p.userId) ?? p.name }));
}

/**
 * Marks the people in a stored run who are no longer in the list: removed,
 * left, or an account deleted (shown as left). The owner is never marked, even
 * with "I'm ranking too" off.
 */
function markGone<T extends { userId: string; gone?: 'removed' | 'left' }>(
  people: T[],
  now: { userId: string }[],
  gone: Map<string, 'removed' | 'left'>,
  ownerId: string,
): T[] {
  const here = new Set(now.map((p) => p.userId));
  return people.map((p) =>
    here.has(p.userId) || p.userId === ownerId
      ? p
      : { ...p, gone: gone.get(p.userId) ?? 'left' },
  );
}

async function ownerView(
  db: Db,
  list: { id: string; ownerId: string },
  meta: RunMeta | null,
  who: { userId: string; name: string }[],
): Promise<OwnerResults> {
  const listId = list.id;
  if (!meta)
    return {
      run: null,
      assignments: [],
      items: [],
      changedSince: 0,
      dropped: [],
    };
  const [data, versions, gone] = await Promise.all([
    getRunData<ResultData>(db, listId, meta, 'a'),
    rankingVersions(db, listId),
    listGone(db, listId),
  ]);
  const changedSince = who.filter(
    (p) => (versions.get(p.userId) ?? 0) !== (meta.versions[p.userId] ?? 0),
  ).length;
  const { chunks: _c, versions: _v, ...run } = meta;
  return {
    run: {
      ...run,
      people: markGone(renamed(run.people, who), who, gone, list.ownerId),
      leftOut: markGone(renamed(run.leftOut, who), who, gone, list.ownerId),
      locks: run.locks ?? [],
      handedOut: run.handedOut ?? false,
      canHandOut: run.canHandOut ?? false,
    },
    assignments: data.assignments,
    items: data.items,
    changedSince,
    dropped: [],
  };
}

/** The stored result for a snapshot, with its counts. */
function resultOf(
  snapshot: Snapshot,
  settings: DraftSettings,
  seed: string,
  locks: DraftLock[],
  handOut: boolean,
) {
  const output = computeDraft(snapshot, settings, seed, { locks, handOut });
  const left = new Map(output.leftover.map((l) => [l.itemId, l.copies]));
  const data: ResultData = {
    assignments: output.assignments,
    items: snapshot.items.map((i) => ({ ...i, left: left.get(i.id) ?? 0 })),
  };
  return {
    data,
    counts: countRun(output),
    locks,
    handedOut: handOut,
    canHandOut: output.canHandOut,
  };
}

const locksBody = z.object({
  locks: z.array(draftLockSchema).max(LIMITS.draftLocks),
});

/** Running the draft and reading its results (see "The Results tab" in DESIGN.md). */
export function resultsRoutes({ db }: Deps) {
  /** The latest run and its snapshot, for an owner who wants to change it. */
  async function editable(listId: string, userId: string) {
    const list = await requireList(db, listId, userId, 'edit');
    if (
      (await countHits(db, `draftedit:${list.id}`, 1, 3600)) >
      LIMITS.draftEditsPerHour
    )
      throw new ApiError(
        429,
        'rate_limited',
        'That is a lot of changes. Try again in a while.',
      );
    const meta = await getRunMeta(db, list.id);
    if (!meta) throw new ApiError(422, 'invalid_state', 'Run the draft first');
    const snapshot = await getRunData<Snapshot>(db, list.id, meta, 's');
    return { list, meta, snapshot };
  }

  /** Stores the run again with new locks or hand-out: same seed, same snapshot, same time. */
  async function rewrite(
    list: { id: string; ownerId: string; settings: { ownerRanks: boolean } },
    meta: RunMeta,
    snapshot: Snapshot,
    locks: DraftLock[],
    handOut: boolean,
  ) {
    const made = resultOf(snapshot, meta.settings, meta.seed, locks, handOut);
    const { chunks: _c, ...rest } = meta;
    const saved = await saveRun(
      db,
      list.id,
      {
        ...rest,
        runId: newId(),
        counts: made.counts,
        locks: made.locks,
        handedOut: made.handedOut,
        canHandOut: made.canHandOut,
      },
      made.data,
      snapshot,
    );
    return ownerView(db, list, saved, await candidatesOf(db, list));
  }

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
        const previous = await getRunMeta(db, list.id);
        const kept = keepValidLocks(
          snapshot,
          settings,
          previous?.locks ?? [],
          new Map(
            [...people, ...leftOut].map((p) => [p.userId, p.name] as const),
          ),
          new Map(snapshot.items.map((i) => [i.id, i.label] as const)),
        );
        const made = resultOf(snapshot, settings, seed, kept.kept, false);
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
            counts: made.counts,
            locks: made.locks,
            handedOut: made.handedOut,
            canHandOut: made.canHandOut,
            versions: Object.fromEntries(
              candidates.map((p) => [p.userId, p.row?.version ?? 0]),
            ),
          },
          made.data,
          snapshot,
        );
        const view = await ownerView(db, list, meta, who);
        return c.json({ ...view, dropped: kept.dropped }, 201);
      })
      // Locks and unlocks: rerun on the stored snapshot with the same seed.
      .put('/:id/results/locks', validate('json', locksBody), async (c) => {
        const { list, meta, snapshot } = await editable(
          c.req.param('id'),
          c.get('userId'),
        );
        const { locks } = c.req.valid('json');
        const problem = checkLocks(snapshot, meta.settings, locks);
        if (problem) throw new ApiError(400, 'bad_request', problem);
        return c.json(
          await rewrite(list, meta, snapshot, locks, meta.handedOut ?? false),
        );
      })
      // Gives the leftovers out as a last resort; earlier rounds don't change.
      .post('/:id/results/hand-out', async (c) => {
        const { list, meta, snapshot } = await editable(
          c.req.param('id'),
          c.get('userId'),
        );
        if (!(meta.canHandOut ?? false))
          throw new ApiError(
            422,
            'invalid_state',
            'There is nothing left that anyone could be given',
          );
        return c.json(
          await rewrite(list, meta, snapshot, meta.locks ?? [], true),
        );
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
        return c.json(await ownerView(db, list, meta, who));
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
        // The owner always sees their own items, shared or not.
        const isOwner = list.ownerId === userId;
        if (!list.settings.resultsShared && !isOwner) return c.json(hidden);
        const meta = await getRunMeta(db, list.id);
        if (!meta) return c.json(hidden);
        const data = await getRunData<ResultData>(db, list.id, meta, 'a');
        const now = await candidatesOf(db, list);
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
          everyone:
            list.settings.showEveryone && list.settings.resultsShared
              ? {
                  // People who have left or were removed don't show to the rest.
                  people: markGone(
                    renamed(meta.people, now),
                    now,
                    await listGone(db, list.id),
                    list.ownerId,
                  )
                    .filter((p) => !p.gone)
                    .map(({ gone: _g, ...p }) => ({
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
