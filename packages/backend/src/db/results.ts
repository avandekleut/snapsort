import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { LIMITS, type DraftRun, type DraftStep, type VotingRun } from 'shared';
import { ApiError } from '../errors';
import { isConditionFailure, type Db } from './client';
import { keys } from './keys';
import { queryAllRows } from './query';

/** One stored chunk stays well under DynamoDB's 400 KB item limit. */
const CHUNK = 200_000;

interface Stored {
  /** Chunks of the result (`a`) and of the rankings it used (`s`). */
  chunks: { a: number; s: number };
  /** Each candidate's saved ranking version at run time, to tell who changed since. */
  versions: Record<string, number>;
}

/** A draft run's row (rows from before Pick one and Pick top N have no `kind`). */
export interface DraftMeta
  extends Omit<DraftRun, 'steps' | 'canHandMore'>, Stored {
  kind?: 'draft';
  /** Rows from before hand-outs were steps have neither: see `stepsOf`. */
  steps?: DraftStep[];
  canHandMore?: boolean;
}

/**
 * A draft run's hand-out steps. A run from before steps existed has only the
 * `handedOut` flag, which the old single "Hand them out" set: it reads as one
 * last-resort step (it can be removed like any other; locks made on its items
 * before steps existed can't be told apart and stay).
 */
export function stepsOf(meta: DraftMeta, gave = 0): DraftStep[] {
  if (meta.steps) return meta.steps;
  return meta.handedOut
    ? [{ id: 'earlier', kind: 'lastResort', at: meta.ranAt, gave }]
    : [];
}

/** A Pick one / Pick top N run's row: the cut is made from the list's settings when read. */
export interface VotingMeta extends VotingRun, Stored {
  kind: 'voting';
}

/** The latest run's row: what the run was, plus how to find its data. */
export type RunMeta = DraftMeta | VotingMeta;

export const isVoting = (m: RunMeta): m is VotingMeta => m.kind === 'voting';

/** Splits text into chunks without cutting a surrogate pair. */
function split(text: string): string[] {
  const out: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + CHUNK);
    const code = text.charCodeAt(end - 1);
    if (end < text.length && code >= 0xd800 && code <= 0xdbff) end -= 1;
    out.push(text.slice(at, end));
    at = end;
  }
  return out.length ? out : [''];
}

async function putChunks(
  db: Db,
  listId: string,
  runId: string,
  kind: string,
  chunks: string[],
) {
  for (let i = 0; i < chunks.length; i += 25) {
    await db.doc.send(
      new BatchWriteCommand({
        RequestItems: {
          [db.table]: chunks.slice(i, i + 25).map((data, j) => ({
            PutRequest: {
              Item: { ...keys.resultData(listId, runId, kind, i + j), data },
            },
          })),
        },
      }),
    );
  }
}

/**
 * Stores a run. The data goes first, under the run's own id, and the RESULT
 * row last: it is the pointer, so a run cut short leaves the old result
 * whole. Throws 409 `limit_reached` when the data is too big to keep.
 */
export async function saveRun(
  db: Db,
  listId: string,
  meta: Omit<DraftMeta, 'chunks'> | Omit<VotingMeta, 'chunks'>,
  result: unknown,
  snapshot: unknown,
): Promise<RunMeta> {
  const a = split(JSON.stringify(result));
  const s = split(JSON.stringify(snapshot));
  if ([...a, ...s].reduce((n, c) => n + c.length, 0) > LIMITS.draftBytes)
    throw new ApiError(
      409,
      'limit_reached',
      'That draft is too big to keep. Leave out some people or items.',
    );
  const previous = await getRunMeta(db, listId);
  await putChunks(db, listId, meta.runId, 'a', a);
  await putChunks(db, listId, meta.runId, 's', s);
  const full = { ...meta, chunks: { a: a.length, s: s.length } } as RunMeta;
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: { ...keys.result(listId), ...full },
    }),
  );
  if (previous) await deleteRunData(db, listId, previous.runId).catch(() => {});
  return full;
}

/** Forgets the latest run (switching between Draft and the voting modes replaces it). */
export async function deleteRun(db: Db, listId: string) {
  const previous = await getRunMeta(db, listId);
  if (!previous) return;
  await db.doc.send(
    new DeleteCommand({ TableName: db.table, Key: keys.result(listId) }),
  );
  await deleteRunData(db, listId, previous.runId).catch(() => {});
}

async function deleteRunData(db: Db, listId: string, runId: string) {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': `RESULTDATA#${runId}#`,
    },
    ProjectionExpression: 'PK, SK',
  });
  for (let i = 0; i < rows.length; i += 25) {
    await db.doc.send(
      new BatchWriteCommand({
        RequestItems: {
          [db.table]: rows
            .slice(i, i + 25)
            .map((r) => ({ DeleteRequest: { Key: { PK: r.PK, SK: r.SK } } })),
        },
      }),
    );
  }
}

/** Rewrites the run's row (its data stays), only if it is still the run the caller read. */
export async function updateRunMeta(
  db: Db,
  listId: string,
  meta: RunMeta,
): Promise<boolean> {
  try {
    await db.doc.send(
      new PutCommand({
        TableName: db.table,
        Item: { ...keys.result(listId), ...meta },
        ConditionExpression: 'runId = :r',
        ExpressionAttributeValues: { ':r': meta.runId },
      }),
    );
    return true;
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    return false;
  }
}

export async function getRunMeta(
  db: Db,
  listId: string,
): Promise<RunMeta | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.result(listId),
      ConsistentRead: true,
    }),
  );
  if (!Item) return null;
  const { PK: _pk, SK: _sk, ...meta } = Item;
  return meta as RunMeta;
}

/** The result (`a`) or the rankings it used (`s`) of a run, read back from its chunks. */
export async function getRunData<T>(
  db: Db,
  listId: string,
  meta: RunMeta,
  kind: 'a' | 's',
): Promise<T> {
  const rows: Record<string, unknown>[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await db.doc.send(
      new QueryCommand({
        TableName: db.table,
        KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
        ExpressionAttributeValues: {
          ':p': keys.listPartition(listId),
          ':s': `RESULTDATA#${meta.runId}#${kind}#`,
        },
        ConsistentRead: true,
        ExclusiveStartKey: startKey,
      }),
    );
    rows.push(...((page.Items ?? []) as Record<string, unknown>[]));
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return JSON.parse(rows.map((r) => r.data as string).join('')) as T;
}

/**
 * Puts one person's new id in the latest run (their sign-in merged with an
 * account): the run row's people, left-out people, locks and ranking versions,
 * and the stored result and snapshot. Nothing changes if the run doesn't hold
 * them, or already holds the new id (then the run keeps the old id and shows
 * the person as gone until rerun). Returns whether it rewrote the run.
 */
export async function rewriteRunUser(
  db: Db,
  listId: string,
  from: string,
  to: string,
): Promise<boolean> {
  const meta = await getRunMeta(db, listId);
  if (!meta) return false;
  const holds = (id: string) =>
    meta.people.some((p) => p.userId === id) ||
    meta.leftOut.some((p) => p.userId === id);
  if (!holds(from) || holds(to)) return false;
  const swap = <T extends { userId: string }>(x: T): T =>
    x.userId === from ? { ...x, userId: to } : x;
  const result = await getRunData<{ assignments?: { userId: string }[] }>(
    db,
    listId,
    meta,
    'a',
  );
  const snapshot = await getRunData<{ people: { userId: string }[] }>(
    db,
    listId,
    meta,
    's',
  );
  const a = split(
    JSON.stringify(
      result.assignments
        ? { ...result, assignments: result.assignments.map(swap) }
        : result,
    ),
  );
  const sn = split(
    JSON.stringify({ ...snapshot, people: snapshot.people.map(swap) }),
  );
  await putChunks(db, listId, meta.runId, 'a', a);
  await putChunks(db, listId, meta.runId, 's', sn);
  const versions = { ...meta.versions };
  if (from in versions) {
    versions[to] = versions[from]!;
    delete versions[from];
  }
  const next = {
    ...meta,
    people: meta.people.map(swap),
    leftOut: meta.leftOut.map(swap),
    ...(isVoting(meta) ? {} : { locks: (meta.locks ?? []).map(swap) }),
    versions,
    chunks: { a: a.length, s: sn.length },
  } as RunMeta;
  try {
    await db.doc.send(
      new PutCommand({
        TableName: db.table,
        Item: { ...keys.result(listId), ...next },
        // A rerun that replaced this run meanwhile used the current ids.
        ConditionExpression: 'runId = :r',
        ExpressionAttributeValues: { ':r': meta.runId },
      }),
    );
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    return false;
  }
  return true;
}
