import {
  DeleteCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { isConditionFailure, type Db } from './client';
import {
  goneIndexKeys,
  keys,
  memberIndexKeys,
  prefix,
  rankingIndexKeys,
} from './keys';
import { listsOwnedBy } from './lists';
import { dropMember, goneRecordsOf, membershipsOf } from './members';
import { rewriteRunUser } from './results';
import { queryAllRows } from './query';

export interface MergeResult {
  /** Lists now owned by the account. */
  lists: number;
  /** Lists that did not fit under the per-user cap and stay with the anonymous user. */
  left: number;
}

/**
 * Moves what an anonymous user has made to the account they are signing in as.
 * Safe to run again after an interruption: every step is conditional and
 * re-reads what is left, so a second run finishes the first.
 *
 * Order:
 * 1. Lists, most recently changed first, as many as fit under `cap` (the
 *    account's own lists count). Each is one conditional update of the META row
 *    (`ownerId = from`): ownerId and GSI1PK move to the account.
 * 2. Memberships of the anonymous user move to the account (put `MEMBER#to`
 *    if absent, delete `MEMBER#from`), unless the account owns the list or is
 *    a member already: then the anonymous one is just deleted.
 *    Dropping one takes it off the list's member count and its link's join
 *    count, as removing it would. "Removed" and "left" records move to the
 *    account too, so being removed from a list follows the person.
 * 3. Rankings by the anonymous user, except on lists they still own (a list
 *    that didn't fit keeps its ranking). A ranking moves with a transaction
 *    (put `RANK#to` if absent, delete `RANK#from`). If the account already has
 *    one on that list, theirs is kept and the anonymous one is deleted.
 * 4. Draft runs stored on those lists swap the anonymous id for the account's
 *    (see `rewriteRunUser`), so the person isn't a stranger in an old run.
 * 5. The anonymous user row, only when nothing is left behind and it has no
 *    email.
 *
 * Interrupted after 1: the lists are the account's already, the rankings
 * move on the next run. Nothing is ever in neither place.
 */
export async function mergeAnonymousUser(
  db: Db,
  fromId: string,
  toId: string,
  cap: number,
): Promise<MergeResult> {
  if (fromId === toId) return { lists: 0, left: 0 };

  const mine = await listsOwnedBy(db, fromId);
  const room = Math.max(0, cap - (await listsOwnedBy(db, toId)).length);
  const moving = mine.slice(0, room);
  let left = mine.length - moving.length;
  let moved = 0;
  /** Lists where this person's id may be in a stored draft run. */
  const touched = new Set<string>();
  for (const list of moving) {
    try {
      await db.doc.send(
        new UpdateCommand({
          TableName: db.table,
          Key: keys.list(list.id),
          UpdateExpression: 'SET ownerId = :to, GSI1PK = :toKey',
          ConditionExpression: 'ownerId = :from',
          ExpressionAttributeValues: {
            ':to': toId,
            ':toKey': `USER#${toId}`,
            ':from': fromId,
          },
        }),
      );
      moved++;
      touched.add(list.id);
    } catch (error) {
      // Deleted or already moved by a parallel run: not ours to count.
      if (!isConditionFailure(error)) throw error;
    }
  }

  const stillOwned = new Set(
    (await listsOwnedBy(db, fromId)).map((list) => list.id),
  );
  left = stillOwned.size;

  // Memberships (lists others invited the anonymous user to) move before the
  // rankings on them. If the account owns the list or is a member already, the
  // anonymous membership is just dropped (its ranking follows the usual rule below).
  for (const m of await membershipsOf(db, fromId)) {
    touched.add(m.listId);
    const { PK, SK } = keys.member(m.listId, fromId);
    try {
      await db.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: db.table,
                Item: {
                  ...keys.member(m.listId, toId),
                  ...memberIndexKeys(toId, m.listId),
                  ...m,
                  userId: toId,
                },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            {
              ConditionCheck: {
                TableName: db.table,
                Key: keys.list(m.listId),
                ConditionExpression: 'attribute_exists(PK) AND ownerId <> :to',
                ExpressionAttributeValues: { ':to': toId },
              },
            },
            { Delete: { TableName: db.table, Key: { PK, SK } } },
          ],
        }),
      );
    } catch (error) {
      if (!isConditionFailure(error)) throw error;
      // Not moved: the count of members (and of the link's uses) drops by one.
      // Its ranking stays for the rule below.
      await dropMember(db, m.listId, fromId, null, { keepRanking: true });
    }
  }

  for (const g of await goneRecordsOf(db, fromId)) {
    touched.add(g.listId);
    const { PK, SK } = keys.gone(g.listId, fromId);
    try {
      await db.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: db.table,
                Item: {
                  ...keys.gone(g.listId, toId),
                  ...goneIndexKeys(toId, g.listId),
                  listId: g.listId,
                  userId: toId,
                  how: g.how,
                  at: g.at,
                },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            { Delete: { TableName: db.table, Key: { PK, SK } } },
          ],
        }),
      );
    } catch (error) {
      if (!isConditionFailure(error)) throw error;
      await db.doc.send(
        new DeleteCommand({ TableName: db.table, Key: { PK, SK } }),
      );
    }
  }

  const rankings = await queryAllRows(db, {
    TableName: db.table,
    IndexName: 'GSI1',
    KeyConditionExpression: 'GSI1PK = :p AND begins_with(GSI1SK, :s)',
    ExpressionAttributeValues: {
      ':p': `USER#${fromId}`,
      ':s': prefix.ranking,
    },
  });
  for (const row of rankings) {
    const listId = row.listId as string;
    if (stillOwned.has(listId)) continue;
    touched.add(listId);
    const { PK, SK } = keys.ranking(listId, fromId);
    try {
      await db.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: db.table,
                Item: {
                  ...row,
                  ...keys.ranking(listId, toId),
                  ...rankingIndexKeys(toId, listId),
                  userId: toId,
                },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            { Delete: { TableName: db.table, Key: { PK, SK } } },
          ],
        }),
      );
    } catch (error) {
      if (!isConditionFailure(error)) throw error;
      // The account has its own ranking on this list: keep it, drop ours.
      await db.doc.send(
        new DeleteCommand({ TableName: db.table, Key: { PK, SK } }),
      );
    }
  }

  for (const listId of touched) await rewriteRunUser(db, listId, fromId, toId);

  if (left === 0) {
    try {
      await db.doc.send(
        new DeleteCommand({
          TableName: db.table,
          Key: keys.user(fromId),
          ConditionExpression: 'attribute_not_exists(email)',
        }),
      );
    } catch (error) {
      if (!isConditionFailure(error)) throw error;
    }
  }

  return { lists: moved, left };
}
