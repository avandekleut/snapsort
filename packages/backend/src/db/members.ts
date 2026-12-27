import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  personProgress,
  rankingStateSchema,
  rerankItem,
  type InviteLink,
  type JoinedVia,
} from 'shared';
import { ApiError } from '../errors';
import { newId, newToken, sha256 } from '../ids';
import { cancellationCodes, isConditionFailure, type Db } from './client';
import {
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
}

const toMember = (row: Record<string, unknown>): MemberRow => ({
  listId: row.listId as string,
  userId: row.userId as string,
  name: row.name as string,
  joinedAt: row.joinedAt as string,
  joinedVia: row.joinedVia as JoinedVia,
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

/**
 * Takes someone out of a list: their member row and their ranking on it, and
 * one off the join count of the link they came through. False if they weren't
 * a member. Safe to repeat.
 */
export async function removeMember(
  db: Db,
  listId: string,
  userId: string,
): Promise<boolean> {
  const { Attributes } = await db.doc.send(
    new DeleteCommand({
      TableName: db.table,
      Key: keys.member(listId, userId),
      ReturnValues: 'ALL_OLD',
    }),
  );
  await db.doc.send(
    new DeleteCommand({
      TableName: db.table,
      Key: keys.ranking(listId, userId),
    }),
  );
  if (!Attributes) return false;
  const via = (Attributes as { joinedVia?: JoinedVia }).joinedVia;
  if (via?.type === 'link') {
    try {
      await db.doc.send(
        new UpdateCommand({
          TableName: db.table,
          Key: keys.inviteLink(listId, via.linkId),
          UpdateExpression: 'ADD joinCount :minus',
          ConditionExpression: 'attribute_exists(PK) AND joinCount > :zero',
          ExpressionAttributeValues: { ':minus': -1, ':zero': 0 },
        }),
      );
    } catch (error) {
      if (!isConditionFailure(error)) throw error;
    }
  }
  return true;
}

/** "Remove everyone who joined from this link". Returns how many went. */
export async function removeMembersOfLink(
  db: Db,
  listId: string,
  linkId: string,
): Promise<number> {
  let removed = 0;
  for (const m of await listMembers(db, listId)) {
    if (m.joinedVia.type === 'link' && m.joinedVia.linkId === linkId) {
      if (await removeMember(db, listId, m.userId)) removed++;
    }
  }
  return removed;
}

/** Account deletion: leave every list this person was invited to. */
export async function removeMembershipsOf(
  db: Db,
  userId: string,
): Promise<void> {
  for (const m of await membershipsOf(db, userId))
    await removeMember(db, m.listId, userId);
}

// ---- Invite links ----

const toLink = (row: Record<string, unknown>): InviteLink => ({
  id: row.id as string,
  token: row.token as string,
  label: (row.label as string | undefined) ?? null,
  expiresAt: (row.expiresAt as string | undefined) ?? null,
  maxUses: (row.maxUses as number | undefined) ?? null,
  enabled: row.enabled as boolean,
  joinCount: (row.joinCount as number | undefined) ?? 0,
  createdAt: row.createdAt as string,
});

export async function listInviteLinks(
  db: Db,
  listId: string,
): Promise<InviteLink[]> {
  const rows = await queryAllRows(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.inviteLink,
    },
  });
  return rows
    .map(toLink)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function createInviteLink(
  db: Db,
  listId: string,
  input: {
    label?: string | undefined;
    expiresAt?: string | undefined;
    maxUses?: number | undefined;
  },
  maxLinks: number,
): Promise<InviteLink> {
  if ((await listInviteLinks(db, listId)).length >= maxLinks)
    throw new ApiError(
      409,
      'limit_reached',
      `A list can have at most ${maxLinks} invite links`,
    );
  const id = newId();
  const token = newToken();
  const row = {
    ...keys.inviteLink(listId, id),
    ...inviteIndexKeys(sha256(token)),
    listId,
    id,
    token,
    enabled: true,
    joinCount: 0,
    createdAt: new Date().toISOString(),
    ...(input.label ? { label: input.label } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    ...(input.maxUses ? { maxUses: input.maxUses } : {}),
  };
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: row,
      ConditionExpression: 'attribute_not_exists(PK)',
    }),
  );
  return toLink(row);
}

export async function patchInviteLink(
  db: Db,
  listId: string,
  linkId: string,
  patch: {
    label?: string | null | undefined;
    enabled?: boolean | undefined;
    expiresAt?: string | null | undefined;
    maxUses?: number | null | undefined;
  },
): Promise<InviteLink> {
  const sets: string[] = [];
  const removes: string[] = [];
  const values: Record<string, unknown> = {};
  const set = (field: string, value: unknown) => {
    sets.push(`${field} = :${field}`);
    values[`:${field}`] = value;
  };
  if (patch.enabled !== undefined) set('enabled', patch.enabled);
  for (const field of ['label', 'expiresAt', 'maxUses'] as const) {
    const value = patch[field];
    if (value === undefined) continue;
    if (value === null || value === '') removes.push(field);
    else set(field, value);
  }
  const expression = [
    sets.length ? `SET ${sets.join(', ')}` : '',
    removes.length ? `REMOVE ${removes.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  try {
    if (!expression) {
      const link = await getInviteLink(db, listId, linkId);
      if (!link) throw new ApiError(404, 'not_found', 'Invite link not found');
      return link;
    }
    const { Attributes } = await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.inviteLink(listId, linkId),
        UpdateExpression: expression,
        ConditionExpression: 'attribute_exists(PK)',
        ...(Object.keys(values).length
          ? { ExpressionAttributeValues: values }
          : {}),
        ReturnValues: 'ALL_NEW',
      }),
    );
    return toLink(Attributes!);
  } catch (error) {
    if (isConditionFailure(error))
      throw new ApiError(404, 'not_found', 'Invite link not found');
    throw error;
  }
}

export async function getInviteLink(
  db: Db,
  listId: string,
  linkId: string,
): Promise<InviteLink | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.inviteLink(listId, linkId),
      ConsistentRead: true,
    }),
  );
  return Item ? toLink(Item) : null;
}

/** A new token: the old link stops working at once; people already in stay in. */
export async function resetInviteLink(
  db: Db,
  listId: string,
  linkId: string,
): Promise<InviteLink> {
  const token = newToken();
  try {
    const { Attributes } = await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.inviteLink(listId, linkId),
        UpdateExpression: 'SET #t = :t, GSI1PK = :k',
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: { '#t': 'token' },
        ExpressionAttributeValues: {
          ':t': token,
          ':k': inviteIndexKeys(sha256(token)).GSI1PK,
        },
        ReturnValues: 'ALL_NEW',
      }),
    );
    return toLink(Attributes!);
  } catch (error) {
    if (isConditionFailure(error))
      throw new ApiError(404, 'not_found', 'Invite link not found');
    throw error;
  }
}

// ---- Email invites ----

export interface EmailInviteRow {
  address: string;
  sentAt: string;
  joinedAt: string | null;
}

const addressHash = (address: string) => sha256(address).slice(0, 24);

/** One invite per address: inviting again replaces the token (the old link stops working). */
export async function putEmailInvite(
  db: Db,
  listId: string,
  address: string,
  token: string,
): Promise<void> {
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: {
        ...keys.emailInvite(listId, addressHash(address)),
        ...inviteIndexKeys(sha256(token)),
        listId,
        address,
        sentAt: new Date().toISOString(),
      },
    }),
  );
}

export async function deleteEmailInvite(
  db: Db,
  listId: string,
  address: string,
): Promise<void> {
  await db.doc.send(
    new DeleteCommand({
      TableName: db.table,
      Key: keys.emailInvite(listId, addressHash(address)),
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
      address: r.address as string,
      sentAt: r.sentAt as string,
      joinedAt: (r.joinedAt as string | undefined) ?? null,
    }))
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

// ---- Joining ----

export type Invite =
  | { kind: 'link'; listId: string; link: InviteLink }
  | {
      kind: 'email';
      listId: string;
      address: string;
      hashKey: string;
      joinedBy: string | null;
    };

/** Finds the invite a token belongs to (GSI1 `JOIN#<hash>`). */
export async function findInvite(
  db: Db,
  token: string,
): Promise<Invite | null> {
  if (token.length < 20 || token.length > 100) return null;
  const hashKey = inviteIndexKeys(sha256(token)).GSI1PK;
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
  if ((row.SK as string).startsWith(prefix.inviteLink))
    return { kind: 'link', listId: row.listId as string, link: toLink(row) };
  return {
    kind: 'email',
    listId: row.listId as string,
    address: row.address as string,
    hashKey,
    joinedBy: (row.joinedBy as string | undefined) ?? null,
  };
}

export type InviteStatus = 'ok' | 'disabled' | 'expired' | 'full' | 'used';

/** Whether an invite can be used now by this person (a read, not a promise: joining checks again). */
export function inviteStatus(
  invite: Invite,
  userId: string,
  now = new Date(),
): InviteStatus {
  if (invite.kind === 'email')
    return invite.joinedBy && invite.joinedBy !== userId ? 'used' : 'ok';
  const l = invite.link;
  if (!l.enabled) return 'disabled';
  if (l.expiresAt && new Date(l.expiresAt) <= now) return 'expired';
  if (l.maxUses !== null && l.joinCount >= l.maxUses) return 'full';
  return 'ok';
}

/**
 * Adds a member through an invite, in one transaction: the member row (if
 * absent), the invite's own conditions and count, and the list still existing.
 * Returns 'already' if they were a member, or the status that stopped it.
 */
export async function joinWithInvite(
  db: Db,
  invite: Invite,
  userId: string,
  name: string,
): Promise<'joined' | 'already' | InviteStatus> {
  const now = new Date().toISOString();
  const via: JoinedVia =
    invite.kind === 'link'
      ? {
          type: 'link',
          linkId: invite.link.id,
          label: invite.link.label,
        }
      : { type: 'email', address: invite.address };
  const member = {
    ...keys.member(invite.listId, userId),
    ...memberIndexKeys(userId, invite.listId),
    listId: invite.listId,
    userId,
    name,
    joinedAt: now,
    joinedVia: via,
  };
  const inviteUpdate =
    invite.kind === 'link'
      ? {
          Update: {
            TableName: db.table,
            Key: keys.inviteLink(invite.listId, invite.link.id),
            UpdateExpression: 'ADD joinCount :one',
            ConditionExpression:
              '#t = :token AND enabled = :yes AND (attribute_not_exists(maxUses) OR attribute_not_exists(joinCount) OR joinCount < maxUses) AND (attribute_not_exists(expiresAt) OR expiresAt > :now)',
            ExpressionAttributeNames: { '#t': 'token' },
            ExpressionAttributeValues: {
              ':one': 1,
              ':token': invite.link.token,
              ':yes': true,
              ':now': now,
            },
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
            ConditionCheck: {
              TableName: db.table,
              Key: keys.list(invite.listId),
              ConditionExpression: 'attribute_exists(PK)',
            },
          },
        ],
      }),
    );
    return 'joined';
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    const [memberCode, inviteCode] = cancellationCodes(error);
    if (memberCode === 'ConditionalCheckFailed') return 'already';
    if (inviteCode === 'ConditionalCheckFailed') {
      if (invite.kind === 'email') return 'used';
      const now = await getInviteLink(db, invite.listId, invite.link.id);
      if (!now || now.token !== invite.link.token) return 'disabled';
      const status = inviteStatus({ ...invite, link: now }, userId);
      return status === 'ok' ? 'disabled' : status;
    }
    // The list is gone.
    return 'disabled';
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
            UpdateExpression:
              'SET #s = :s, version = :next, updatedAt = :now',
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
