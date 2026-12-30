import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { sha256 } from '../ids';
import type { Db } from './client';
import { keys } from './keys';

export type SuppressionReason = 'bounce' | 'complaint';

/** Rows are keyed by a hash, so no address is kept, and outlive accounts. */
const keyFor = (address: string) =>
  keys.suppressed(sha256(address.trim().toLowerCase()));

export async function suppressAddress(
  db: Db,
  address: string,
  reason: SuppressionReason,
): Promise<void> {
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: { ...keyFor(address), reason, at: new Date().toISOString() },
    }),
  );
}

export async function isSuppressed(db: Db, address: string): Promise<boolean> {
  const { Item } = await db.doc.send(
    new GetCommand({
      TableName: db.table,
      Key: keyFor(address),
      ConsistentRead: true,
    }),
  );
  return Item !== undefined;
}
