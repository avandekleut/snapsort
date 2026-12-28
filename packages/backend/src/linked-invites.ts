import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { LIMITS } from 'shared';
import type { Db } from './db/client';
import { keys } from './db/keys';
import { getList } from './db/lists';
import {
  addressHash,
  dropAddressInvite,
  getMember,
  joinWithInvite,
  listMembers,
  type Invite,
} from './db/members';
import { queryAllRows } from './db/query';
import { getUser } from './db/users';
import { randomName } from './names';

/**
 * The name someone gets on a list they join: the preferred one (an invite
 * chosen by name carries the name the owner knows them by, else their account
 * name) when nobody on the list (owner included) already goes by it, otherwise
 * a random "Colour Animal". It is a copy: renaming on the list doesn't touch
 * the account.
 */
export function joinName(
  preferred: string | null | undefined,
  taken: ReadonlySet<string>,
): string {
  const lower = new Set([...taken].map((n) => n.toLowerCase()));
  if (preferred && !lower.has(preferred.toLowerCase())) return preferred;
  return randomName(taken);
}

/** Names already used on a list, the owner's included. */
export async function takenNames(
  db: Db,
  listId: string,
  ownerId: string,
): Promise<Set<string>> {
  const taken = new Set((await listMembers(db, listId)).map((m) => m.name));
  const ownerName = (await getUser(db, ownerId))?.name;
  if (ownerName) taken.add(ownerName);
  return taken;
}

/**
 * Email invites sent to this account's address join it: the account has them
 * waiting the next time it loads its lists or signs in, with no extra step.
 * An invite already used, deleted, or whose list is gone is skipped (and its
 * pointer cleaned up). Never throws: it must not break the page it rides on.
 * Returns how many lists were joined.
 */
export async function claimEmailInvites(
  db: Db,
  userId: string,
  email: string | null | undefined,
): Promise<number> {
  if (!email) return 0;
  const hash = addressHash(email.toLowerCase());
  let joined = 0;
  try {
    const pointers = await queryAllRows(db, {
      TableName: db.table,
      KeyConditionExpression: 'PK = :p',
      ExpressionAttributeValues: {
        ':p': keys.addressInvitePartition(hash),
      },
    });
    for (const pointer of pointers) {
      const listId = pointer.listId as string;
      const { Item: row } = await db.doc.send(
        new GetCommand({
          TableName: db.table,
          Key: keys.emailInvite(listId, hash),
          ConsistentRead: true,
        }),
      );
      const list = await getList(db, listId);
      if (!row || !list || row.joinedBy) {
        await dropAddressInvite(db, listId, hash);
        continue;
      }
      if (list.ownerId === userId || (await getMember(db, listId, userId))) {
        continue;
      }
      const invite: Invite = {
        kind: 'email',
        listId,
        address: row.address as string,
        hashKey: row.GSI1PK as string,
        joinedBy: null,
        byName: row.byName === true ? ((row.name as string) ?? '') : null,
      };
      const user = await getUser(db, userId);
      const name = joinName(
        invite.byName || user?.name,
        await takenNames(db, listId, list.ownerId),
      );
      const result = await joinWithInvite(
        db,
        invite,
        userId,
        name,
        LIMITS.membersPerList,
      );
      if (result === 'joined') joined++;
    }
  } catch (error) {
    console.error('Claiming email invites failed', error);
  }
  return joined;
}
