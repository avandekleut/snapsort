import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  INVITE_CODE_LENGTH,
  LIMITS,
  normalizeInviteCode,
  personProgress,
  rankingStateSchema,
  rerankItem,
  type JoinedVia,
} from 'shared';
import { ApiError } from '../errors';
import { newInviteCode, sha256 } from '../ids';
import { cancellationCodes, isConditionFailure, type Db } from './client';
import {
  goneIndexKeys,
  inviteIndexKeys,
  keys,
  memberIndexKeys,
  prefix,
} from './keys';
import { queryAllRows } from './query';

export interface MemberRow {
  listId: string;
  userId: string;
  name: string;
  joinedAt: string;
  joinedVia: JoinedVia;
  /** The person asked for no more results or reminder emails about this list. */
  mailOptOut: boolean;
  /** When a reminder email was last sent to them for this list. */
  lastReminderAt: string | null;
}

// Rows written when lists had several named links also carry a link id and name.
const toJoinedVia = (via: JoinedVia): JoinedVia =>
  via.type === 'link' ? { type: 'link' } : via;

const toMember = (row: Record<string, unknown>): MemberRow => ({
  listId: row.listId as string,
  userId: row.userId as string,
  name: row.name as string,
  joinedAt: row.joinedAt as string,
  joinedVia: toJoinedVia(row.joinedVia as JoinedVia),
  mailOptOut: row.mailOptOut === true,
  lastReminderAt: (row.lastReminderAt as string | undefined) ?? null,
});

export async function getMember(
  db: Db,
  listId: string,
  userId: string,
): Promise<MemberRow | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.member(listId, userId),
      ConsistentRead: true,
    }),
  );
  return Item ? toMember(Item) : null;
}

/** Everyone who joined a list (access pattern: owner's people list, names taken). */
export async function listMembers(
  db: Db,
  listId: string,
): Promise<MemberRow[]> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.member,
    },
  });
  return rows
    .map(toMember)
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

/** The lists a person was invited to (GSI1 `USER#u` / `MEMBER#`). */
export async function membershipsOf(
  db: Db,
  userId: string,
): Promise<MemberRow[]> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    IndexName: 'GSI1',
    KeyConditionExpression: 'GSI1PK = :p AND begins_with(GSI1SK, :s)',
    ExpressionAttributeValues: {
      ':p': `USER#${userId}`,
      ':s': prefix.member,
    },
  });
  return rows.map(toMember);
}

export async function renameMember(
  db: Db,
  listId: string,
  userId: string,
  name: string,
): Promise<void> {
  try {
    await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.member(listId, userId),
        UpdateExpression: 'SET #n = :n',
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: { '#n': 'name' },
        ExpressionAttributeValues: { ':n': name },
      }),
    );
  } catch (error) {
    if (isConditionFailure(error))
      throw new ApiError(404, 'not_found', 'Person not found');
    throw error;
  }
}

/** Turns results and reminder emails about this list off or on for a member. False if they aren't a member. */
export async function setMailOptOut(
  db: Db,
  listId: string,
  userId: string,
  optOut: boolean,
): Promise<boolean> {
  try {
    await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.member(listId, userId),
        UpdateExpression: 'SET mailOptOut = :o',
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: { ':o': optOut },
      }),
    );
    return true;
  } catch (error) {
    if (isConditionFailure(error)) return false;
    throw error;
  }
}

/**
 * Takes the one reminder a person may get per list per day: a conditional
 * write that succeeds only if none was sent in the last `periodMs`, so two
 * requests at once can't both send.
 */
export async function claimReminder(
  db: Db,
  listId: string,
  userId: string,
  now: Date,
  periodMs: number,
): Promise<boolean> {
  try {
    await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.member(listId, userId),
        UpdateExpression: 'SET lastReminderAt = :now',
        ConditionExpression:
          'attribute_exists(PK) AND (attribute_not_exists(lastReminderAt) OR lastReminderAt < :cutoff)',
        ExpressionAttributeValues: {
          ':now': now.toISOString(),
          ':cutoff': new Date(now.getTime() - periodMs).toISOString(),
        },
      }),
    );
    return true;
  } catch (error) {
    if (isConditionFailure(error)) return false;
    throw error;
  }
}

/** Gives back a claimed reminder when the email could not be sent. */
export async function releaseReminder(
  db: Db,
  listId: string,
  userId: string,
  claimedAt: Date,
): Promise<void> {
  await db.doc
    .send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.member(listId, userId),
        UpdateExpression: 'REMOVE lastReminderAt',
        ConditionExpression: 'lastReminderAt = :at',
        ExpressionAttributeValues: { ':at': claimedAt.toISOString() },
      }),
    )
    .catch(() => {});
}

/** Why someone isn't in a list any more. Only 'removed' keeps them out. */
export type GoneHow = 'removed' | 'left';

export async function getGone(
  db: Db,
  listId: string,
  userId: string,
): Promise<GoneHow | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.gone(listId, userId),
      ConsistentRead: true,
    }),
  );
  return (Item?.how as GoneHow | undefined) ?? null;
}

/** Everyone who was removed from or left a list, by user id. */
export async function listGone(
  db: Db,
  listId: string,
): Promise<Map<string, GoneHow>> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.gone,
    },
  });
  return new Map(rows.map((r) => [r.userId as string, r.how as GoneHow]));
}

/** The "removed" and "left" records a person has on any list (GSI1 `USER#u` / `GONE#`). */
export async function goneRecordsOf(db: Db, userId: string) {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    IndexName: 'GSI1',
    KeyConditionExpression: 'GSI1PK = :p AND begins_with(GSI1SK, :s)',
    ExpressionAttributeValues: {
      ':p': `USER#${userId}`,
      ':s': prefix.gone,
    },
  });
  return rows.map((r) => ({
    listId: r.listId as string,
    how: r.how as GoneHow,
    at: r.at as string,
  }));
}

/**
 * The list's member counter (`memberCount` on the META row), which the join
 * cap is checked against. Lists made before the counter existed get it set
 * from their real member rows the first time a join needs it.
 */
async function ensureMemberCount(db: Db, listId: string): Promise<void> {
  const row = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.list(listId),
      ProjectionExpression: 'memberCount',
      ConsistentRead: true,
    }),
  );
  if (!row.Item || row.Item.memberCount !== undefined) return;
  const count = (await listMembers(db, listId)).length;
  try {
    await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.list(listId),
        UpdateExpression: 'SET memberCount = :n',
        ConditionExpression:
          'attribute_exists(PK) AND attribute_not_exists(memberCount)',
        ExpressionAttributeValues: { ':n': count },
      }),
    );
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
  }
}

/** Whether the list has no room for another member (a read: joining checks again). */
export async function listIsFull(
  db: Db,
  listId: string,
  cap: number = LIMITS.membersPerList,
): Promise<boolean> {
  await ensureMemberCount(db, listId);
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.list(listId),
      ProjectionExpression: 'memberCount',
    }),
  );
  return ((Item?.memberCount as number | undefined) ?? 0) >= cap;
}

/** One off the list's member counter, never below zero, and only if the list is still there. */
async function uncountMember(db: Db, listId: string): Promise<void> {
  try {
    await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.list(listId),
        UpdateExpression: 'ADD memberCount :minus',
        ConditionExpression: 'attribute_exists(PK) AND memberCount > :zero',
        ExpressionAttributeValues: { ':minus': -1, ':zero': 0 },
      }),
    );
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
  }
}

/**
 * Takes someone out of a list: their member row and their ranking on it, and
 * one off the list's member counter. False if they weren't a member. Safe to repeat: only the call
 * that deletes the member row counts.
 *
 * `how` leaves a record that the person is gone: 'removed' (by the owner)
 * keeps them from rejoining through a link, 'left' (their own choice) doesn't.
 * Both let a draft run show them as gone. Null leaves nothing (a deleted
 * account, or two accounts merging, which also keeps the ranking so the merge
 * can move it).
 */
export async function dropMember(
  db: Db,
  listId: string,
  userId: string,
  how: GoneHow | null,
  { keepRanking = false }: { keepRanking?: boolean } = {},
): Promise<boolean> {
  const { Attributes } = await db.doc.send(
    new DeleteCommand({
      TableName: db.table,
      Key: keys.member(listId, userId),
      ReturnValues: 'ALL_OLD',
    }),
  );
  if (!keepRanking)
    await db.doc.send(
      new DeleteCommand({
        TableName: db.table,
        Key: keys.ranking(listId, userId),
      }),
    );
  if (!Attributes) return false;
  if (how)
    await db.doc.send(
      new PutCommand({
        TableName: db.table,
        Item: {
          ...keys.gone(listId, userId),
          ...goneIndexKeys(userId, listId),
          listId,
          userId,
          how,
          at: new Date().toISOString(),
        },
      }),
    );
  await uncountMember(db, listId);
  const via = (Attributes as { joinedVia?: JoinedVia }).joinedVia;
  const inviteHash = (Attributes as { inviteHash?: string }).inviteHash;
  // An email invite is for one person: once the owner removes them, its link
  // must not let them straight back in. Inviting the address again does.
  if (via?.type === 'email' && how === 'removed') {
    const hash = inviteHash ?? (via.address ? addressHash(via.address) : null);
    if (hash) await deleteEmailInvite(db, listId, hash);
  }
  return true;
}

/** The owner removes a person: they can't rejoin through a link. */
export const removeMember = (db: Db, listId: string, userId: string) =>
  dropMember(db, listId, userId, 'removed');

/** A member leaves: nothing stops them rejoining. */
export const leaveList = (db: Db, listId: string, userId: string) =>
  dropMember(db, listId, userId, 'left');

/** Account deletion: leave every list this person was invited to. */
export async function removeMembershipsOf(
  db: Db,
  userId: string,
): Promise<void> {
  for (const m of await membershipsOf(db, userId))
    await dropMember(db, m.listId, userId, null);
  // Records of having been removed or having left go with the account.
  for (const g of await goneRecordsOf(db, userId))
    await db.doc.send(
      new DeleteCommand({
        TableName: db.table,
        Key: keys.gone(g.listId, userId),
      }),
    );
}

// ---- The invite link ----

/** A list's one link: its row and the code in it. */
export interface LinkRow {
  id: string;
  /** The secret in the link (`/j/<code>`): a 10-character code, or an older long token. */
  token: string;
}

/** The link's row id. Lists shared before there was one link each have rows with random ids. */
const CURRENT = 'current';

/**
 * Whether a row from the several-links days can still be the list's link: not
 * one that was turned off, nor one with an expiry or a use limit (there are no
 * limits now, and dropping one would let in more people than the owner meant).
 */
const plain = (row: Record<string, unknown>) =>
  row.enabled !== false &&
  row.expiresAt === undefined &&
  row.maxUses === undefined;

/**
 * The list's link, or null if it has none. Never writes. Without a `current`
 * row, the newest plain older link is it; every other row is dead.
 */
export async function currentLink(
  db: Db,
  listId: string,
): Promise<LinkRow | null> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.inviteLink,
    },
    ConsistentRead: true,
  });
  const row =
    rows.find((r) => r.id === CURRENT) ??
    rows
      .filter(plain)
      .sort((a, b) =>
        (b.createdAt as string).localeCompare(a.createdAt as string),
      )[0];
  return row ? { id: row.id as string, token: row.token as string } : null;
}

async function putLink(
  db: Db,
  listId: string,
  onlyIfNone: boolean,
): Promise<LinkRow> {
  const token = newInviteCode();
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: {
        ...keys.inviteLink(listId, CURRENT),
        ...inviteIndexKeys(sha256(token)),
        listId,
        id: CURRENT,
        token,
        createdAt: new Date().toISOString(),
      },
      ...(onlyIfNone
        ? { ConditionExpression: 'attribute_not_exists(PK)' }
        : {}),
    }),
  );
  return { id: CURRENT, token };
}

/** The list's link, made if there is none. Calls at the same moment get the same one. */
export async function ensureLink(db: Db, listId: string): Promise<LinkRow> {
  const found = await currentLink(db, listId);
  if (found) return found;
  try {
    return await putLink(db, listId, true);
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    return (await currentLink(db, listId))!;
  }
}

/**
 * A new link in place of the old one, which stops at once: its code is
 * overwritten, or (an older row) is no longer the list's link.
 */
export const replaceLink = (db: Db, listId: string) =>
  putLink(db, listId, false);

// ---- Email invites ----

export interface EmailInviteRow {
  /** Hash of the address: the row's key, never shown. */
  hash: string;
  address: string;
  /** Chosen by name from another list: the address is never shown to the owner. */
  byName: boolean;
  name: string | null;
  sentAt: string;
  joinedAt: string | null;
}

export const addressHash = (address: string) => sha256(address).slice(0, 24);

/** One invite per address: inviting again replaces the token (the old link stops working). */
export async function putEmailInvite(
  db: Db,
  listId: string,
  address: string,
  token: string,
  /** Set when the owner picked the person by name from another list. */
  byName: string | null = null,
): Promise<void> {
  const hash = addressHash(address);
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: {
        ...keys.emailInvite(listId, hash),
        ...inviteIndexKeys(sha256(token)),
        listId,
        address,
        sentAt: new Date().toISOString(),
        ...(byName ? { byName: true, name: byName } : {}),
      },
    }),
  );
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: { ...keys.addressInvite(hash, listId), listId },
    }),
  );
}

/** Deletes an invite by its address hash (and what finds it from the address). */
export async function deleteEmailInvite(
  db: Db,
  listId: string,
  hash: string,
): Promise<void> {
  await db.doc.send(
    new DeleteCommand({
      TableName: db.table,
      Key: keys.emailInvite(listId, hash),
    }),
  );
  await dropAddressInvite(db, listId, hash);
}

export async function dropAddressInvite(
  db: Db,
  listId: string,
  hash: string,
): Promise<void> {
  await db.doc.send(
    new DeleteCommand({
      TableName: db.table,
      Key: keys.addressInvite(hash, listId),
    }),
  );
}

export async function listEmailInvites(
  db: Db,
  listId: string,
): Promise<EmailInviteRow[]> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.emailInvite,
    },
  });
  return rows
    .map((r) => ({
      hash: (r.SK as string).slice(prefix.emailInvite.length),
      address: r.address as string,
      byName: r.byName === true,
      name: (r.name as string | undefined) ?? null,
      sentAt: r.sentAt as string,
      joinedAt: (r.joinedAt as string | undefined) ?? null,
    }))
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

// ---- Joining ----

export type Invite =
  | { kind: 'link'; listId: string; link: LinkRow }
  | {
      kind: 'email';
      listId: string;
      address: string;
      hashKey: string;
      joinedBy: string | null;
      /** Chosen by name from another list: the name to show, and no address shown. */
      byName: string | null;
    };

/**
 * Finds the invite a code or old token belongs to (GSI1 `JOIN#<hash>`). Codes
 * match however they are typed (see `normalizeInviteCode`).
 */
export async function findInvite(
  db: Db,
  token: string,
): Promise<Invite | null> {
  const code = normalizeInviteCode(token);
  if (code.length < INVITE_CODE_LENGTH || code.length > 100) return null;
  const hashKey = inviteIndexKeys(sha256(code)).GSI1PK;
  const { Items } = await db.doc.send(
    new QueryCommand({
      TableName: db.table,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :p AND GSI1SK = :s',
      ExpressionAttributeValues: { ':p': hashKey, ':s': 'JOIN' },
      Limit: 1,
    }),
  );
  const row = Items?.[0];
  if (!row) return null;
  if ((row.SK as string).startsWith(prefix.inviteLink)) {
    // A replaced link is as unknown as a code that never existed.
    const listId = row.listId as string;
    const link = await currentLink(db, listId);
    return link && link.token === row.token
      ? { kind: 'link', listId, link }
      : null;
  }
  return {
    kind: 'email',
    listId: row.listId as string,
    address: row.address as string,
    hashKey,
    joinedBy: (row.joinedBy as string | undefined) ?? null,
    byName:
      row.byName === true ? ((row.name as string | undefined) ?? '') : null,
  };
}

export type InviteStatus = 'ok' | 'used' | 'invalid';

/** Whether an invite can be used now by this person (a read, not a promise: joining checks again). */
export function inviteStatus(invite: Invite, userId: string): InviteStatus {
  // A link that was found is the list's current one.
  if (invite.kind === 'link') return 'ok';
  return invite.joinedBy && invite.joinedBy !== userId ? 'used' : 'ok';
}

/**
 * Adds a member through an invite, in one transaction: the member row (if
 * absent), the invite's own conditions, the list's member counter
 * (refused at `cap`, so two people can't take the last place together), and,
 * for a link, that the person wasn't removed from the list. An email invite
 * skips that last check: only the owner can send one, so it is the owner
 * letting them back in.
 * Returns 'already' if they were a member, or what stopped it: the invite's
 * status, 'listFull' or 'removed'.
 */
export async function joinWithInvite(
  db: Db,
  invite: Invite,
  userId: string,
  name: string,
  cap: number = LIMITS.membersPerList,
): Promise<'joined' | 'already' | 'listFull' | 'removed' | InviteStatus> {
  await ensureMemberCount(db, invite.listId);
  const now = new Date().toISOString();
  const via: JoinedVia =
    invite.kind === 'link'
      ? { type: 'link' }
      : {
          type: 'email',
          address: invite.byName === null ? invite.address : null,
        };
  const member = {
    ...keys.member(invite.listId, userId),
    ...memberIndexKeys(userId, invite.listId),
    listId: invite.listId,
    userId,
    name,
    joinedAt: now,
    joinedVia: via,
    ...(invite.kind === 'email'
      ? { inviteHash: addressHash(invite.address) }
      : {}),
  };
  const inviteUpdate =
    invite.kind === 'link'
      ? {
          // Still the same code: it may have just been replaced.
          ConditionCheck: {
            TableName: db.table,
            Key: keys.inviteLink(invite.listId, invite.link.id),
            ConditionExpression: '#t = :token',
            ExpressionAttributeNames: { '#t': 'token' },
            ExpressionAttributeValues: { ':token': invite.link.token },
          },
        }
      : {
          Update: {
            TableName: db.table,
            Key: keys.emailInvite(invite.listId, addressHash(invite.address)),
            UpdateExpression: 'SET joinedBy = :u, joinedAt = :now',
            ConditionExpression:
              'GSI1PK = :k AND (attribute_not_exists(joinedBy) OR joinedBy = :u)',
            ExpressionAttributeValues: {
              ':u': userId,
              ':now': now,
              ':k': invite.hashKey,
            },
          },
        };
  try {
    await db.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: db.table,
              Item: member,
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          inviteUpdate,
          {
            Update: {
              TableName: db.table,
              Key: keys.list(invite.listId),
              UpdateExpression: 'ADD memberCount :one',
              ConditionExpression:
                'attribute_exists(PK) AND (attribute_not_exists(memberCount) OR memberCount < :cap)',
              ExpressionAttributeValues: { ':one': 1, ':cap': cap },
            },
          },
          ...(invite.kind === 'link'
            ? [
                {
                  ConditionCheck: {
                    TableName: db.table,
                    Key: keys.gone(invite.listId, userId),
                    ConditionExpression:
                      'attribute_not_exists(PK) OR how <> :removed',
                    ExpressionAttributeValues: { ':removed': 'removed' },
                  },
                },
              ]
            : []),
        ],
      }),
    );
    // Coming back after leaving (or after an email invite lifted a removal).
    await db.doc.send(
      new DeleteCommand({
        TableName: db.table,
        Key: keys.gone(invite.listId, userId),
      }),
    );
    if (invite.kind === 'email')
      await dropAddressInvite(db, invite.listId, addressHash(invite.address));
    return 'joined';
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    const [memberCode, inviteCode, listCode, goneCode] =
      cancellationCodes(error);
    if (memberCode === 'ConditionalCheckFailed') return 'already';
    if (inviteCode === 'ConditionalCheckFailed')
      return invite.kind === 'email' ? 'used' : 'invalid';
    if (goneCode === 'ConditionalCheckFailed') return 'removed';
    if (listCode === 'ConditionalCheckFailed') {
      const { Item } = await db.doc.send(
        new GetCommand({
          TableName: db.table,
          Key: keys.list(invite.listId),
          ProjectionExpression: 'PK',
        }),
      );
      return Item ? 'listFull' : 'invalid';
    }
    // The list is gone.
    return 'invalid';
  }
}

// ---- Re-rank one item for everyone ----

/**
 * Puts an item back to waiting in every stored ranking on the list. Each row
 * is rewritten with its version bumped, so open tabs reload through the usual
 * 409. Returns how many people's rankings changed.
 */
export async function rerankItemForEveryone(
  db: Db,
  listId: string,
  itemId: string,
): Promise<number> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.ranking,
    },
  });
  let changed = 0;
  for (const row of rows) {
    let current: Record<string, unknown> | undefined = row;
    for (let attempt = 0; current && attempt < 5; attempt++) {
      const state = rankingStateSchema.parse(current.state);
      const next = rerankItem(state, itemId);
      if (next === state) break;
      try {
        await db.doc.send(
          new UpdateCommand({
            TableName: db.table,
            Key: { PK: current.PK, SK: current.SK },
            UpdateExpression: 'SET #s = :s, version = :next, updatedAt = :now',
            ConditionExpression: 'version = :v',
            ExpressionAttributeNames: { '#s': 'state' },
            ExpressionAttributeValues: {
              ':s': next,
              ':next': (current.version as number) + 1,
              ':v': current.version,
              ':now': new Date().toISOString(),
            },
          }),
        );
        changed++;
        break;
      } catch (error) {
        if (!isConditionFailure(error)) throw error;
        // Saved by its owner meanwhile: read it again and retry.
        const { Item } = await db.doc.send(
          new GetCommand({
            TableName: db.table,
            Key: { PK: row.PK, SK: row.SK },
            ConsistentRead: true,
          }),
        );
        current = Item;
      }
    }
  }
  return changed;
}

/** Progress of every ranking on a list, by user id. */
export async function progressByUser(
  db: Db,
  listId: string,
  itemIds: ReadonlySet<string>,
) {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.ranking,
    },
  });
  const out = new Map<string, ReturnType<typeof personProgress>>();
  for (const r of rows)
    out.set(
      r.userId as string,
      personProgress(itemIds, rankingStateSchema.parse(r.state)),
    );
  return out;
}
