import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { rankingStateSchema, type RankingState } from 'shared';
import { isConditionFailure, type Db } from './client';
import { keys, prefix, rankingIndexKeys } from './keys';

export interface RankingRow {
  version: number;
  state: RankingState;
  updatedAt: string;
}

export async function getRanking(
  db: Db,
  listId: string,
  userId: string,
): Promise<RankingRow | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.ranking(listId, userId),
      ConsistentRead: true,
    }),
  );
  return Item
    ? {
        version: Item.version as number,
        // Parsing fills in fields that rows saved earlier don't have.
        state: rankingStateSchema.parse(Item.state),
        updatedAt: Item.updatedAt as string,
      }
    : null;
}

/**
 * Saves the whole state if the stored version is still `expectedVersion`
 * (0 meaning nothing is stored). Returns the new row, or null when the
 * stored version has moved on.
 */
export async function saveRanking(
  db: Db,
  listId: string,
  userId: string,
  expectedVersion: number,
  state: RankingState,
): Promise<RankingRow | null> {
  const row: RankingRow = {
    version: expectedVersion + 1,
    state,
    updatedAt: new Date().toISOString(),
  };
  try {
    await db.doc.send(
      new PutCommand({
        TableName: db.table,
        Item: {
          ...keys.ranking(listId, userId),
          ...rankingIndexKeys(userId, listId),
          listId,
          userId,
          ...row,
        },
        ConditionExpression:
          expectedVersion === 0
            ? 'attribute_not_exists(PK)'
            : 'version = :expected',
        ...(expectedVersion === 0
          ? {}
          : { ExpressionAttributeValues: { ':expected': expectedVersion } }),
      }),
    );
    return row;
  } catch (error) {
    if (isConditionFailure(error)) return null;
    throw error;
  }
}

/** Every person's state for a list (the input of a round). Not used by routes yet. */
export async function getRankingsForList(
  db: Db,
  listId: string,
): Promise<(RankingRow & { userId: string })[]> {
  const { Items } = await db.doc.send(
    new QueryCommand({
      TableName: db.table,
      KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
      ExpressionAttributeValues: {
        ':p': keys.listPartition(listId),
        ':s': 'RANK#',
      },
    }),
  );
  return (Items ?? []).map((i) => ({
    userId: i.userId as string,
    version: i.version as number,
    state: i.state as RankingState,
    updatedAt: i.updatedAt as string,
  }));
}

/** One person's states for every list they have ranked, by list id (one index query). */
export async function rankingsBy(
  db: Db,
  userId: string,
): Promise<Map<string, RankingRow>> {
  const out = new Map<string, RankingRow>();
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await db.doc.send(
      new QueryCommand({
        TableName: db.table,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :p AND begins_with(GSI1SK, :s)',
        ExpressionAttributeValues: {
          ':p': `USER#${userId}`,
          ':s': prefix.ranking,
        },
        ExclusiveStartKey: startKey,
      }),
    );
    for (const i of page.Items ?? []) {
      out.set(i.listId as string, {
        version: i.version as number,
        state: rankingStateSchema.parse(i.state),
        updatedAt: i.updatedAt as string,
      });
    }
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return out;
}

/** Each saved ranking's version for a list (no states), by person. */
export async function rankingVersions(
  db: Db,
  listId: string,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await db.doc.send(
      new QueryCommand({
        TableName: db.table,
        KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
        ExpressionAttributeValues: {
          ':p': keys.listPartition(listId),
          ':s': prefix.ranking,
        },
        ProjectionExpression: 'userId, version',
        ExclusiveStartKey: startKey,
      }),
    );
    for (const i of page.Items ?? [])
      out.set(i.userId as string, i.version as number);
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return out;
}
