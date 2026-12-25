import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export interface Db {
  doc: DynamoDBDocumentClient;
  table: string;
}

export function createDb(options: {
  table: string;
  region: string;
  endpoint?: string | undefined;
}): Db {
  const client = new DynamoDBClient({
    region: options.region,
    ...(options.endpoint
      ? {
          endpoint: options.endpoint,
          // DynamoDB Local accepts any credentials.
          credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
        }
      : {}),
  });
  return {
    table: options.table,
    doc: DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    }),
  };
}

export function isConditionFailure(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'ConditionalCheckFailedException' ||
      error.name === 'TransactionCanceledException')
  );
}

/** For a cancelled transaction: the reason codes, one per operation. */
export function cancellationCodes(error: unknown): string[] {
  const reasons = (
    error as { CancellationReasons?: { Code?: string }[] } | undefined
  )?.CancellationReasons;
  return reasons?.map((r) => r.Code ?? 'None') ?? [];
}
