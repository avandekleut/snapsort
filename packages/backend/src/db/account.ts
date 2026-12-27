import { DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { Db } from './client';
import { keys, prefix } from './keys';
import { deleteListMetaLast, listsOwnedBy } from './lists';
import { removeMembershipsOf } from './members';
import { getUser } from './users';
import type { Storage } from '../storage';

/** Rows of this person's own rankings, on any list (GSI1 `USER#u` / `RANK#`). */
async function rankingRowKeys(db: Db, userId: string) {
  const rows: { PK: string; SK: string }[] = [];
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
        ProjectionExpression: 'PK, SK',
        ExclusiveStartKey: startKey,
      }),
    );
    rows.push(...(page.Items as { PK: string; SK: string }[]));
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return rows;
}

/**
 * Deletes an account and everything of its own. Safe to repeat: each step
 * only removes what is still there, and the later steps don't depend on the
 * earlier ones having been seen. The order keeps an interrupted run findable:
 *
 * 1. each owned list: its images, then its rows, then its `META` row last (so
 *    the list stays in the owner's GSI1 until it is really gone);
 * 2. the person's rankings on other people's lists, then their memberships
 *    there (a run cut between the two just finds memberships to remove);
 * 3. the email-ownership row (only if it still points at this user);
 * 4. the user row last. While it exists, the account is still "there" and a
 *    retry reads the email from it.
 *
 * Magic links and rate counters carry a TTL and expire by themselves.
 */
export async function deleteAccount(
  db: Db,
  storage: Storage,
  userId: string,
): Promise<void> {
  for (const list of await listsOwnedBy(db, userId)) {
    await storage.deleteListImages(list.id);
    await deleteListMetaLast(db, list.id);
  }
  for (const row of await rankingRowKeys(db, userId)) {
    await db.doc.send(new DeleteCommand({ TableName: db.table, Key: row }));
  }
  await removeMembershipsOf(db, userId);
  const user = await getUser(db, userId);
  if (user?.email) {
    await db.doc.send(
      new DeleteCommand({
        TableName: db.table,
        Key: keys.email(user.email),
        ConditionExpression: 'attribute_not_exists(PK) OR userId = :u',
        ExpressionAttributeValues: { ':u': userId },
      }),
    );
  }
  await db.doc.send(
    new DeleteCommand({ TableName: db.table, Key: keys.user(userId) }),
  );
}
