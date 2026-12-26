import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { rankingStateSchema, type RankingState } from 'shared';
import { isConditionFailure, type Db } from './client';
import { keys, rankingIndexKeys } from './keys';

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
