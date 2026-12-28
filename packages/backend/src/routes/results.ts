import { Hono } from 'hono';
import { z } from 'zod';
import {
  LIMITS,
  cutOf,
  draftLockSchema,
  idSchema,
  rankingStateSchema,
  seededPick,
  tieAt,
  tieChoices,
  type DraftLock,
  type DraftSettings,
  type DraftAssignment,
  type GroupRanking,
  type MyResults,
  type OwnerResults,
  type Received,
  type TieResolution,
} from 'shared';
import { requireAccess, requireList } from '../access';
import type { Deps } from '../deps';
import type { Db } from '../db/client';
import { getItems } from '../db/lists';
import { listGone, listMembers } from '../db/members';
import { getRankingsForList, rankingVersions } from '../db/ranking';
import {
  getRunData,
  getRunMeta,
  isVoting,
  saveRun,
  updateRunMeta,
  type DraftMeta,
  type RunMeta,
  type VotingMeta,
} from '../db/results';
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
import {
  MAX_VOTING_ITEMS,
  computeVoting,
  pickVoters,
  type VotingSnapshot,
} from '../voting';
import { ApiError } from '../errors';
import { validate } from '../http';
import { newId } from '../ids';
import type { SessionEnv } from '../session';

interface ResultData {
  assignments: DraftAssignment[];
  items: { id: string; label: string; copies: number; left: number }[];
}

interface VotingData {
  ranking: GroupRanking;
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
      kind: null,
      run: null,
      voting: null,
      assignments: [],
      items: [],
      changedSince: 0,
      dropped: [],
    };
  const [versions, gone] = await Promise.all([
    rankingVersions(db, listId),
    listGone(db, listId),
  ]);
  const changedSince = who.filter(
    (p) => (versions.get(p.userId) ?? 0) !== (meta.versions[p.userId] ?? 0),
  ).length;
  if (isVoting(meta)) {
    const [data, snapshot] = await Promise.all([
      getRunData<VotingData>(db, listId, meta, 'a'),
      getRunData<VotingSnapshot>(db, listId, meta, 's'),
    ]);
    const { chunks: _c, versions: _v, kind: _k, ...run } = meta;
    const label = new Map(data.ranking.order.map((o) => [o.id, o.label]));
    return {
      kind: 'voting',
      run: null,
      voting: {
        run: {
          ...run,
          people: markGone(renamed(run.people, who), who, gone, list.ownerId),
          leftOut: markGone(renamed(run.leftOut, who), who, gone, list.ownerId),
        },
        ranking: data.ranking,
        byPerson: byPersonOf(snapshot, who, label),
      },
      assignments: [],
      items: [],
      changedSince,
      dropped: [],
    };
  }
  const data = await getRunData<ResultData>(db, listId, meta, 'a');
  const { chunks: _c, versions: _v, kind: _k, ...run } = meta;
  return {
    kind: 'draft',
    voting: null,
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

/** Each counted person's own order, by name as it is now. */
function byPersonOf(
  snapshot: VotingSnapshot,
  now: { userId: string; name: string }[],
  label: Map<string, string>,
) {
  return renamed(snapshot.people, now)
    .map((p) => ({
      name: p.name,
      items: p.ballot.ranked.flatMap((id) => label.get(id) ?? []),
    }))
    .filter((p) => p.items.length > 0);
}

/** The N of the cut the list's mode makes: 1 for Pick one, N for Pick top N. */
function cutFor(settings: { mode: string; topN: number }): number | null {
  return settings.mode === 'pickOne'
    ? 1
    : settings.mode === 'topN'
      ? settings.topN
      : null;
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

const tieBody = z.object({
  how: z.enum(['picked', 'random', 'all']),
  itemIds: z.array(idSchema).max(100).optional(),
});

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
    if (isVoting(meta))
      throw new ApiError(422, 'invalid_state', 'That is not a draft');
    const snapshot = await getRunData<Snapshot>(db, list.id, meta, 's');
    return { list, meta, snapshot };
  }

  /** Stores the run again with new locks or hand-out: same seed, same snapshot, same time. */
  async function rewrite(
    list: { id: string; ownerId: string; settings: { ownerRanks: boolean } },
    meta: DraftMeta,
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

  /** Pick one and Pick top N: the group ranking of everyone's decided pairs. */
  async function runVoting(
    list: {
      id: string;
      ownerId: string;
      settings: { ownerRanks: boolean; draft: DraftSettings };
    },
    items: { id: string; label: string }[],
    who: { userId: string; name: string }[],
    candidates: Candidate[],
  ) {
    if (items.length > MAX_VOTING_ITEMS)
      throw new ApiError(
        422,
        'invalid_state',
        `Pick one and Pick top N handle up to ${MAX_VOTING_ITEMS} items`,
      );
    const include = list.settings.draft.includeUnfinished;
    const { people, leftOut } = pickVoters(
      candidates,
      new Set(items.map((i) => i.id)),
      include,
    );
    if (people.length < 2)
      throw new ApiError(
        422,
        'invalid_state',
        'Need at least 2 people’s rankings',
      );
    const snapshot: VotingSnapshot = {
      people,
      items: items.map((i) => ({ id: i.id, label: i.label })),
    };
    const out = computeVoting(snapshot);
    const previous = await getRunMeta(db, list.id);
    // A settlement stays while its tie does.
    const resolutions =
      previous && isVoting(previous)
        ? previous.resolutions.filter(
            (r) => cutOf(out.ranking.order, r.cut, [r]).resolution !== null,
          )
        : [];
    const meta = await saveRun(
      db,
      list.id,
      {
        kind: 'voting',
        runId: newId(),
        ranAt: new Date().toISOString(),
        seed: newId(),
        includeUnfinished: include,
        people: people.map((p) => ({ userId: p.userId, name: p.name })),
        leftOut,
        swipeOnly: out.swipeOnly,
        resolutions,
        condorcetWinner: out.condorcetWinner,
        versions: Object.fromEntries(
          candidates.map((p) => [p.userId, p.row?.version ?? 0]),
        ),
      },
      { ranking: out.ranking } satisfies VotingData,
      snapshot,
    );
    return { ...(await ownerView(db, list, meta, who)), dropped: [] };
  }

  /** The votingrun the owner is settling a tie on, and the cut their mode makes. */
  async function settling(listId: string, userId: string) {
    const list = await requireList(db, listId, userId, 'edit');
    const k = cutFor(list.settings);
    const meta = await getRunMeta(db, list.id);
    if (!meta || !isVoting(meta) || k === null)
      throw new ApiError(422, 'invalid_state', 'There is no tie to settle');
    const data = await getRunData<VotingData>(db, list.id, meta, 'a');
    return { list, k, meta, order: data.ranking.order };
  }

  async function saveTie(
    list: { id: string; ownerId: string; settings: { ownerRanks: boolean } },
    meta: VotingMeta,
    resolutions: TieResolution[],
  ) {
    const next: VotingMeta = { ...meta, resolutions };
    if (!(await updateRunMeta(db, list.id, next)))
      throw new ApiError(
        409,
        'conflict',
        'The results just changed. Try again.',
      );
    return ownerView(db, list, next, await candidatesOf(db, list));
  }

  return (
    new Hono<SessionEnv>()
      // Settles a tie at the cut-off of Pick one or Pick top N.
      .put('/:id/results/tie', validate('json', tieBody), async (c) => {
        const { list, k, meta, order } = await settling(
          c.req.param('id'),
          c.get('userId'),
        );
        const tie = tieAt(order, k);
        if (!tie)
          throw new ApiError(422, 'invalid_state', 'There is no tie to settle');
        const body = c.req.valid('json');
        if (body.how === 'all' && list.settings.mode !== 'topN')
          throw new ApiError(
            400,
            'bad_request',
            'Only Pick top N can include all of them',
          );
        const seed = newId();
        const chosen =
          body.how === 'all'
            ? tie.ids
            : body.how === 'random'
              ? seededPick(tie.ids, tie.need, `${meta.seed}:${k}:${seed}`)
              : (body.itemIds ?? []);
        if (!tieChoices(tie, chosen, body.how))
          throw new ApiError(
            400,
            'bad_request',
            `Choose ${tie.need} of the tied items`,
          );
        const owner = (await candidatesOf(db, list)).find(
          (p) => p.userId === list.ownerId,
        );
        const resolution: TieResolution = {
          cut: k,
          tied: tie.ids,
          chosen,
          how: body.how,
          by: owner?.name ?? 'the owner',
          at: new Date().toISOString(),
          ...(body.how === 'random' ? { seed } : {}),
        };
        return c.json(
          await saveTie(list, meta, [
            ...meta.resolutions.filter((r) => r.cut !== k),
            resolution,
          ]),
        );
      })
      .delete('/:id/results/tie', async (c) => {
        const { list, k, meta } = await settling(
          c.req.param('id'),
          c.get('userId'),
        );
        return c.json(
          await saveTie(
            list,
            meta,
            meta.resolutions.filter((r) => r.cut !== k),
          ),
        );
      })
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
        if (list.settings.mode !== 'draft')
          return c.json(await runVoting(list, items, who, candidates), 201);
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
          previous && !isVoting(previous) ? (previous.locks ?? []) : [],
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
          voting: null,
          everyone: null,
        };
        // The owner always sees their own items, shared or not.
        const isOwner = list.ownerId === userId;
        if (!list.settings.resultsShared && !isOwner) return c.json(hidden);
        const meta = await getRunMeta(db, list.id);
        if (!meta) return c.json(hidden);
        const now = await candidatesOf(db, list);
        if (isVoting(meta)) {
          const [vdata, snapshot, gone] = await Promise.all([
            getRunData<VotingData>(db, list.id, meta, 'a'),
            getRunData<VotingSnapshot>(db, list.id, meta, 's'),
            listGone(db, list.id),
          ]);
          const label = new Map(
            vdata.ranking.order.map((o) => [o.id, o.label]),
          );
          const mine = snapshot.people.find((p) => p.userId === userId);
          const top = mine?.ballot.ranked.find((id) => label.has(id));
          const entry = vdata.ranking.order.find((o) => o.id === top);
          const visible = renamed(snapshot.people, now);
          const present = markGone(visible, now, gone, list.ownerId).filter(
            (p) => !p.gone,
          );
          const voting: MyResults = {
            shared: true,
            ranAt: meta.ranAt,
            included: mine !== undefined,
            mine: [],
            voting: {
              run: {
                ranAt: meta.ranAt,
                resolutions: meta.resolutions,
                condorcetWinner: meta.condorcetWinner,
                peopleCount: meta.people.length,
              },
              ranking: vdata.ranking,
              mineTop: entry
                ? { label: entry.label, place: entry.place, tied: entry.tied }
                : null,
              byPerson:
                list.settings.showEveryone &&
                (list.settings.resultsShared || isOwner)
                  ? byPersonOf({ ...snapshot, people: present }, now, label)
                  : null,
            },
            everyone: null,
          };
          return c.json(voting);
        }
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
          voting: null,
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
