import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { defaultListSettings, type Item, type List } from 'shared';
import { newId, sha256 } from '../ids';
import { samplePicture, type SampleDef } from '../samples';
import { isConditionFailure, type Db } from './client';
import { keys, listIndexKeys } from './keys';
import { getList } from './lists';

/**
 * One id per person and sample, shaped like any list id. A second create of
 * the same sample hits the existing list instead of making another.
 */
export function sampleListId(ownerId: string, key: SampleDef['key']): string {
  return Buffer.from(sha256(`sample:${key}:${ownerId}`), 'hex')
    .subarray(0, 9)
    .toString('base64url');
}

/**
 * Writes a sample list, its items, and its made-up people with their rankings
 * in one transaction, so it is all there or not at all. Does nothing if this
 * owner already has it.
 *
 * A sample person is a member row and a ranking row marked `sample`: no user
 * row (so no email, and no way to sign in as them) and no index keys (so they
 * belong to the list only, and are deleted with it).
 */
export async function createSampleList(
  db: Db,
  ownerId: string,
  sample: SampleDef,
  now: Date,
): Promise<void> {
  const id = sampleListId(ownerId, sample.key);
  const at = now.toISOString();
  const list: List = {
    id,
    ownerId,
    name: sample.name,
    settings: { ...defaultListSettings, ...sample.settings },
    itemCount: sample.items.length,
    createdAt: at,
    updatedAt: at,
  };
  const items = sample.items.map(([label, picture], i): Item => ({
    id: newId(),
    label,
    copies: 1,
    details: undefined,
    image: samplePicture(picture),
    position: now.getTime() * 1000 + i,
  }));
  const itemId = new Map(
    sample.items.map(([, picture], i) => [picture, items[i]!.id]),
  );
  const rows = [
    ...items.map((item) => ({ ...keys.item(id, item.id), ...item })),
    ...sample.people.flatMap((person) => {
      const sorted = person.ranked.map((picture) => itemId.get(picture)!);
      return [
        {
          ...keys.member(id, person.id),
          listId: id,
          userId: person.id,
          name: person.name,
          joinedAt: at,
          joinedVia: { type: 'link' },
          sample: true,
        },
        {
          ...keys.ranking(id, person.id),
          listId: id,
          userId: person.id,
          sample: true,
          version: 1,
          updatedAt: at,
          state: {
            sort: {
              sorted,
              pending: [],
              lo: 0,
              hi: sorted.length,
              // About what ranking this many items takes.
              answered: sorted.length + 3,
            },
            notInterested: [],
            triage: null,
            sidebar: null,
            choice: 'all',
            milestones: [],
            again: null,
            lastAgain: null,
          },
        },
      ];
    }),
  ];
  try {
    await db.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: db.table,
              Item: {
                ...keys.list(id),
                ...listIndexKeys(ownerId, id),
                ...list,
                memberCount: sample.people.length,
              },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          ...rows.map((Item) => ({ Put: { TableName: db.table, Item } })),
        ],
      }),
    );
  } catch (error) {
    // Already made (a second press, or two at once).
    if (isConditionFailure(error) && (await getList(db, id))) return;
    throw error;
  }
}
