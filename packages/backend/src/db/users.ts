import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { User } from 'shared';
import { cancellationCodes, isConditionFailure, type Db } from './client';
import { keys } from './keys';
import { newId } from '../ids';

interface UserRow {
  id: string;
  email?: string;
  createdAt: string;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email ?? null,
  createdAt: row.createdAt,
});

export async function createUser(db: Db, id = newId()): Promise<User> {
  const row: UserRow = { id, createdAt: new Date().toISOString() };
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: { ...keys.user(id), ...row },
      ConditionExpression: 'attribute_not_exists(PK)',
    }),
  );
  return toUser(row);
}

export async function getUser(db: Db, id: string): Promise<User | null> {
  const { Item } = await db.doc.send(
    new GetCommand({ TableName: db.table, Key: keys.user(id) }),
  );
  return Item ? toUser(Item as UserRow) : null;
}

/** The user, created with this id if it is missing (a valid cookie outliving its data). */
export async function ensureUser(db: Db, id: string): Promise<User> {
  const existing = await getUser(db, id);
  if (existing) return existing;
  try {
    return await createUser(db, id);
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    return (await getUser(db, id))!;
  }
}

export async function getEmailOwner(
  db: Db,
  email: string,
): Promise<string | null> {
  const { Item } = await db.doc.send(
    new GetCommand({ TableName: db.table, Key: keys.email(email) }),
  );
  return (Item?.userId as string | undefined) ?? null;
}

export interface LinkRow {
  userId: string;
  email: string;
  ttl: number;
  /** SHA-256 of the binding cookie of the browser that asked for the link. */
  binderHash: string;
  /** HMAC of the emailed code (keyed by the link's hash, so equal codes differ). */
  codeHash: string;
  /** Wrong codes so far. */
  attempts?: number;
}

export async function putLink(
  db: Db,
  hash: string,
  link: LinkRow,
): Promise<void> {
  await db.doc.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: db.table,
            Item: {
              ...keys.link(hash),
              ...link,
              createdAt: new Date().toISOString(),
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          // The browser's latest link is the one its code entry applies to.
          Put: {
            TableName: db.table,
            Item: {
              ...keys.linkBinding(link.binderHash),
              linkHash: hash,
              ttl: link.ttl,
            },
          },
        },
      ],
    }),
  );
}

/** The latest link asked for by the browser with this binding hash, with its hash. */
export async function getLinkOfBinder(
  db: Db,
  binderHash: string,
): Promise<{ hash: string; link: LinkRow } | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.linkBinding(binderHash),
      ConsistentRead: true,
    }),
  );
  if (!Item || (Item.ttl as number) * 1000 < Date.now()) return null;
  const hash = Item.linkHash as string;
  const link = await getLink(db, hash);
  return link ? { hash, link } : null;
}

/**
 * Counts one code guess against the link, before the guess is compared, so
 * parallel guesses can't beat the limit. Returns the link as it was after the
 * count, or null if the link is gone, expired or locked.
 */
export async function countCodeAttempt(
  db: Db,
  hash: string,
  maxAttempts: number,
): Promise<LinkRow | null> {
  try {
    const { Attributes } = await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.link(hash),
        UpdateExpression: 'ADD attempts :one',
        ConditionExpression:
          'attribute_exists(PK) AND #ttl > :now AND (attribute_not_exists(attempts) OR attempts < :max)',
        ExpressionAttributeNames: { '#ttl': 'ttl' },
        ExpressionAttributeValues: {
          ':one': 1,
          ':max': maxAttempts,
          ':now': Math.floor(Date.now() / 1000),
        },
        ReturnValues: 'ALL_NEW',
      }),
    );
    return Attributes as unknown as LinkRow;
  } catch (error) {
    if (isConditionFailure(error)) return null;
    throw error;
  }
}

export async function getLink(db: Db, hash: string): Promise<LinkRow | null> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keys.link(hash),
      ConsistentRead: true,
    }),
  );
  if (!Item || (Item.ttl as number) * 1000 < Date.now()) return null;
  return Item as unknown as LinkRow;
}

/** Deletes the link, once. False if it was already used. */
export async function useLinkToSignIn(db: Db, hash: string): Promise<boolean> {
  try {
    await db.doc.send(
      new DeleteCommand({
        TableName: db.table,
        Key: keys.link(hash),
        ConditionExpression: 'attribute_exists(PK)',
      }),
    );
    return true;
  } catch (error) {
    if (isConditionFailure(error)) return false;
    throw error;
  }
}

export type AttachResult = 'attached' | 'link_used' | 'email_taken';

/** Uses the link and attaches its email to the user, in one transaction. */
export async function useLinkToAttachEmail(
  db: Db,
  hash: string,
  userId: string,
  email: string,
): Promise<AttachResult> {
  try {
    await db.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: db.table,
              Key: keys.link(hash),
              ConditionExpression: 'attribute_exists(PK)',
            },
          },
          {
            Put: {
              TableName: db.table,
              Item: { ...keys.email(email), userId },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          {
            Update: {
              TableName: db.table,
              Key: keys.user(userId),
              UpdateExpression: 'SET email = :e, emailConfirmedAt = :now',
              ConditionExpression:
                'attribute_exists(PK) AND attribute_not_exists(email)',
              ExpressionAttributeValues: {
                ':e': email,
                ':now': new Date().toISOString(),
              },
            },
          },
        ],
      }),
    );
    return 'attached';
  } catch (error) {
    if (!isConditionFailure(error)) throw error;
    const [link, taken] = cancellationCodes(error);
    if (link === 'ConditionalCheckFailed') return 'link_used';
    if (taken === 'ConditionalCheckFailed') return 'email_taken';
    return 'link_used';
  }
}

/** Counts one use of a limited action, and returns how many there have been this hour. */
export async function countHit(db: Db, scope: string): Promise<number> {
  const hour = Math.floor(Date.now() / 3_600_000);
  const { Attributes } = await db.doc.send(
    new UpdateCommand({
      TableName: db.table,
      Key: keys.rate(`${scope}:${hour}`),
      UpdateExpression: 'ADD hits :one SET #ttl = :ttl',
      ExpressionAttributeNames: { '#ttl': 'ttl' },
      ExpressionAttributeValues: {
        ':one': 1,
        ':ttl': (hour + 2) * 3600,
      },
      ReturnValues: 'UPDATED_NEW',
    }),
  );
  return Attributes?.hits as number;
}
