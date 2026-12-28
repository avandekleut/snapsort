import {
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  defaultListSettings,
  LIMITS,
  type Item,
  type ItemInput,
  type List,
  type ListSettings,
} from 'shared';
import { ApiError } from '../errors';
import { newId } from '../ids';
import { cancellationCodes, isConditionFailure, type Db } from './client';
import { keys, listIndexKeys, prefix } from './keys';

type Row = Record<string, unknown>;

function toList(row: Row): List {
  return {
    id: row.id as string,
    ownerId: row.ownerId as string,
    name: row.name as string,
    // Rows saved before a setting existed get its default.
    settings: {
      ...defaultListSettings,
      ...(row.settings as Partial<ListSettings>),
    },
    itemCount: row.itemCount as number,
    createdAt: row.createdAt as string,
    updatedAt: row.updatedAt as string,
  };
}

function toItem(row: Row): Item {
  return {
    id: row.id as string,
    label: row.label as string,
    copies: row.copies as number,
    details: row.details as Record<string, string> | undefined,
    image: row.image as string | undefined,
    imageKey: row.imageKey as string | undefined,
    thumbhash: row.thumbhash as string | undefined,
    position: row.position as number,
  };
}

async function queryAll(
  db: Db,
  input: ConstructorParameters<typeof QueryCommand>[0],
): Promise<Row[]> {
  const rows: Row[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await db.doc.send(
      new QueryCommand({ ...input, ExclusiveStartKey: startKey }),
    );
    rows.push(...((page.Items ?? []) as Row[]));
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return rows;
}

export async function getList(db: Db, id: string): Promise<List | null> {
  const { Item } = await db.doc.send(
    new GetCommand({ TableName: db.table, Key: keys.list(id) }),
  );
  return Item ? toList(Item) : null;
}

/** Several lists by id (the META rows), skipping any that are gone. */
export async function getListsByIds(db: Db, ids: string[]): Promise<List[]> {
  const out: List[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    let request: Record<string, unknown>[] = ids
      .slice(i, i + 100)
      .map((id) => keys.list(id));
    while (request.length) {
      const res = await db.doc.send(
        new BatchGetCommand({
          RequestItems: { [db.table]: { Keys: request as never } },
        }),
      );
      out.push(...((res.Responses?.[db.table] ?? []) as Row[]).map(toList));
      request = (res.UnprocessedKeys?.[db.table]?.Keys ?? []) as never;
    }
  }
  return out;
}

export async function listsOwnedBy(db: Db, ownerId: string): Promise<List[]> {
  const rows = await queryAll(db, {
    TableName: db.table,
    IndexName: 'GSI1',
    KeyConditionExpression: 'GSI1PK = :p AND begins_with(GSI1SK, :s)',
    ExpressionAttributeValues: { ':p': `USER#${ownerId}`, ':s': prefix.list },
  });
  return rows
    .map(toList)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function countListsOwnedBy(
  db: Db,
  ownerId: string,
): Promise<number> {
  return (await listsOwnedBy(db, ownerId)).length;
}

export async function createList(
  db: Db,
  ownerId: string,
  name: string,
  settings: Partial<ListSettings> | undefined,
): Promise<List> {
  const now = new Date().toISOString();
  const list: List = {
    id: newId(),
    ownerId,
    name,
    settings: { ...defaultListSettings, ...settings },
    itemCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.doc.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: db.table,
            Item: {
              ...keys.list(list.id),
              ...listIndexKeys(ownerId, list.id),
              ...list,
              // Members who joined, checked against the cap when someone joins.
              memberCount: 0,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      ],
    }),
  );
  return list;
}

export async function updateList(
  db: Db,
  id: string,
  patch: { name?: string | undefined; settings?: ListSettings | undefined },
): Promise<List> {
  const sets = ['updatedAt = :now'];
  const values: Record<string, unknown> = { ':now': new Date().toISOString() };
  const names: Record<string, string> = {};
  if (patch.name !== undefined) {
    sets.push('#name = :name');
    names['#name'] = 'name';
    values[':name'] = patch.name;
  }
  if (patch.settings) {
    sets.push('settings = :settings');
    values[':settings'] = patch.settings;
  }
  try {
    const { Attributes } = await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.list(id),
        UpdateExpression: `SET ${sets.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: values,
        ...(Object.keys(names).length
          ? { ExpressionAttributeNames: names }
          : {}),
        ReturnValues: 'ALL_NEW',
      }),
    );
    return toList(Attributes!);
  } catch (error) {
    if (isConditionFailure(error))
      throw new ApiError(404, 'not_found', 'List not found');
    throw error;
  }
}

/** Deletes the list item first, so the list is gone at once, then everything under it. */
export async function deleteList(db: Db, list: List): Promise<void> {
  await db.doc.send(
    new DeleteCommand({ TableName: db.table, Key: keys.list(list.id) }),
  );
  await deleteRows(db, await listPartitionKeys(db, list.id));
}

/**
 * Deletes everything under a list and its `META` row last, so a run that is
 * cut short leaves the list findable (through the owner's GSI1 entry) and a
 * retry finishes it. Used when deleting an account.
 */
export async function deleteListMetaLast(
  db: Db,
  listId: string,
): Promise<void> {
  const rows = await listPartitionKeys(db, listId);
  const meta = keys.list(listId);
  await deleteRows(
    db,
    rows.filter((r) => r.SK !== meta.SK),
  );
  await db.doc.send(new DeleteCommand({ TableName: db.table, Key: meta }));
}

async function listPartitionKeys(db: Db, listId: string) {
  return queryAll(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p',
    ExpressionAttributeValues: { ':p': keys.listPartition(listId) },
    ProjectionExpression: 'PK, SK',
  });
}

async function deleteRows(db: Db, rows: Row[]): Promise<void> {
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

export async function getItems(db: Db, listId: string): Promise<Item[]> {
  const rows = await queryAll(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.item,
    },
  });
  return rows.map(toItem).sort((a, b) => a.position - b.position);
}

export async function getItemIds(db: Db, listId: string): Promise<Set<string>> {
  const rows = await queryAll(db, {
    TableName: db.table,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
    ExpressionAttributeValues: {
      ':p': keys.listPartition(listId),
      ':s': prefix.item,
    },
    ProjectionExpression: 'id',
  });
  return new Set(rows.map((r) => r.id as string));
}

export async function getItem(
  db: Db,
  listId: string,
  itemId: string,
): Promise<Item | null> {
  const { Item } = await db.doc.send(
    new GetCommand({ TableName: db.table, Key: keys.item(listId, itemId) }),
  );
  return Item ? toItem(Item) : null;
}

const CHUNK = 50;

/** Adds items, 50 per transaction, each with the matching change to the list's count. */
export async function addItems(
  db: Db,
  listId: string,
  inputs: readonly (ItemInput & { copies: number })[],
): Promise<Item[]> {
  const base = Date.now() * 1000;
  const added: Item[] = [];
  for (let i = 0; i < inputs.length; i += CHUNK) {
    const chunk = inputs.slice(i, i + CHUNK).map((input, j): Item => ({
      id: newId(),
      label: input.label,
      copies: input.copies,
      details: input.details,
      image: input.image,
      position: base + i + j,
    }));
    try {
      await db.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            ...chunk.map((item) => ({
              Put: {
                TableName: db.table,
                Item: { ...keys.item(listId, item.id), ...item },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            })),
            {
              Update: {
                TableName: db.table,
                Key: keys.list(listId),
                UpdateExpression: 'ADD itemCount :n SET updatedAt = :now',
                ConditionExpression:
                  'attribute_exists(PK) AND itemCount <= :room',
                ExpressionAttributeValues: {
                  ':n': chunk.length,
                  ':room': LIMITS.itemsPerList - chunk.length,
                  ':now': new Date().toISOString(),
                },
              },
            },
          ],
        }),
      );
    } catch (error) {
      if (isConditionFailure(error)) {
        throw new ApiError(
          409,
          'limit_reached',
          `A list holds at most ${LIMITS.itemsPerList} items`,
        );
      }
      throw error;
    }
    added.push(...chunk);
  }
  return added;
}

export async function updateItem(
  db: Db,
  listId: string,
  itemId: string,
  patch: {
    label?: string | undefined;
    copies?: number | undefined;
    details?: Record<string, string> | null | undefined;
    image?: string | null | undefined;
  },
): Promise<Item> {
  const sets: string[] = [];
  const removes: string[] = [];
  const values: Record<string, unknown> = {};
  const names: Record<string, string> = {};
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    names[`#${field}`] = field;
    if (value === null) removes.push(`#${field}`);
    else {
      sets.push(`#${field} = :${field}`);
      values[`:${field}`] = value;
    }
  }
  const expression = [
    sets.length ? `SET ${sets.join(', ')}` : '',
    removes.length ? `REMOVE ${removes.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (!expression) {
    const item = await getItem(db, listId, itemId);
    if (!item) throw new ApiError(404, 'not_found', 'Item not found');
    return item;
  }
  try {
    const { Attributes } = await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.item(listId, itemId),
        UpdateExpression: expression,
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: names,
        ...(Object.keys(values).length
          ? { ExpressionAttributeValues: values }
          : {}),
        ReturnValues: 'ALL_NEW',
      }),
    );
    return toItem(Attributes!);
  } catch (error) {
    if (isConditionFailure(error))
      throw new ApiError(404, 'not_found', 'Item not found');
    throw error;
  }
}

/** Sets an item's uploaded image (dropping any link), or with null removes its picture, upload and link. Returns the item before and after. */
export async function setItemImage(
  db: Db,
  listId: string,
  itemId: string,
  image: { imageKey: string; thumbhash?: string | undefined } | null,
): Promise<{ before: Item; after: Item }> {
  try {
    const { Attributes } = await db.doc.send(
      new UpdateCommand({
        TableName: db.table,
        Key: keys.item(listId, itemId),
        // An item has one picture: an upload replaces a link, and removing
        // clears both.
        UpdateExpression: !image
          ? 'REMOVE imageKey, thumbhash, image'
          : image.thumbhash
            ? 'SET imageKey = :k, thumbhash = :t REMOVE image'
            : 'SET imageKey = :k REMOVE thumbhash, image',
        ConditionExpression: 'attribute_exists(PK)',
        ...(image
          ? {
              ExpressionAttributeValues: {
                ':k': image.imageKey,
                ...(image.thumbhash ? { ':t': image.thumbhash } : {}),
              },
            }
          : {}),
        ReturnValues: 'ALL_OLD',
      }),
    );
    const before = toItem(Attributes!);
    const after: Item = image
      ? {
          ...before,
          imageKey: image.imageKey,
          thumbhash: image.thumbhash,
          image: undefined,
        }
      : {
          ...before,
          imageKey: undefined,
          thumbhash: undefined,
          image: undefined,
        };
    return { before, after };
  } catch (error) {
    if (isConditionFailure(error))
      throw new ApiError(404, 'not_found', 'Item not found');
    throw error;
  }
}

/**
 * Gives the named items the positions they already hold, in the new order, so
 * items not named keep their place. Only items that move are written.
 */
export async function reorderItems(
  db: Db,
  listId: string,
  order: readonly string[],
): Promise<void> {
  const items = await getItems(db, listId);
  const byId = new Map(items.map((i) => [i.id, i]));
  const ids = [...new Set(order)].filter((id) => byId.has(id));
  const slots = ids.map((id) => byId.get(id)!.position).sort((a, b) => a - b);
  const moves = ids
    .map((id, i) => ({ id, position: slots[i]! }))
    .filter((m) => byId.get(m.id)!.position !== m.position);
  for (let i = 0; i < moves.length; i += 25) {
    await Promise.all(
      moves.slice(i, i + 25).map(async (m) => {
        try {
          await db.doc.send(
            new UpdateCommand({
              TableName: db.table,
              Key: keys.item(listId, m.id),
              UpdateExpression: 'SET #p = :p',
              ConditionExpression: 'attribute_exists(PK)',
              ExpressionAttributeNames: { '#p': 'position' },
              ExpressionAttributeValues: { ':p': m.position },
            }),
          );
        } catch (error) {
          // Deleted meanwhile: nothing to move.
          if (!isConditionFailure(error)) throw error;
        }
      }),
    );
  }
}

export async function deleteItem(
  db: Db,
  listId: string,
  item: Item,
): Promise<void> {
  try {
    await db.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: db.table,
              Key: keys.item(listId, item.id),
              ConditionExpression: 'attribute_exists(PK)',
            },
          },
          {
            Update: {
              TableName: db.table,
              Key: keys.list(listId),
              UpdateExpression: 'ADD itemCount :minus SET updatedAt = :now',
              ExpressionAttributeValues: {
                ':minus': -1,
                ':now': new Date().toISOString(),
              },
            },
          },
        ],
      }),
    );
  } catch (error) {
    if (
      isConditionFailure(error) &&
      cancellationCodes(error)[0] === 'ConditionalCheckFailed'
    )
      throw new ApiError(404, 'not_found', 'Item not found');
    throw error;
  }
}
