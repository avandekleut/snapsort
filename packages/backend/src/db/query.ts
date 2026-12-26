import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { Db } from './client';

/** Every row of a query, following its pages. */
export async function queryAllRows(
  db: Db,
  input: ConstructorParameters<typeof QueryCommand>[0],
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await db.doc.send(
      new QueryCommand({ ...input, ExclusiveStartKey: startKey }),
    );
    rows.push(...((page.Items ?? []) as Record<string, unknown>[]));
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return rows;
}
