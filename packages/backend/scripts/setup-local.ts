import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketLifecycleConfigurationCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  CreateTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  UpdateTimeToLiveCommand,
} from '@aws-sdk/client-dynamodb';
import { loadConfig } from '../src/config';
import { TTL_ATTRIBUTE, tableDefinition } from '../src/db/table';

/** Creates the table and bucket in DynamoDB Local and MinIO. Safe to run again. */
const config = loadConfig(process.env);

async function retry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= 30) throw error;
      if (attempt === 1) console.log(`Waiting for ${label}...`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

const dynamo = new DynamoDBClient({
  region: config.AWS_REGION,
  endpoint: config.DYNAMODB_ENDPOINT,
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
});
const exists = await retry('DynamoDB Local', async () => {
  try {
    await dynamo.send(
      new DescribeTableCommand({ TableName: config.TABLE_NAME }),
    );
    return true;
  } catch (error) {
    if ((error as Error).name === 'ResourceNotFoundException') return false;
    throw error;
  }
});
if (!exists) {
  await dynamo.send(new CreateTableCommand(tableDefinition(config.TABLE_NAME)));
  await dynamo.send(
    new UpdateTimeToLiveCommand({
      TableName: config.TABLE_NAME,
      TimeToLiveSpecification: { AttributeName: TTL_ATTRIBUTE, Enabled: true },
    }),
  );
  console.log(`Created table ${config.TABLE_NAME}`);
} else {
  console.log(`Table ${config.TABLE_NAME} exists`);
}

const s3 = new S3Client({
  region: config.AWS_REGION,
  endpoint: config.S3_ENDPOINT,
  forcePathStyle: config.S3_FORCE_PATH_STYLE,
});
await retry('MinIO', async () => {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: config.IMAGE_BUCKET }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: config.IMAGE_BUCKET }));
  }
});
// Same rule as the CDK stack: unattached uploads go after a day.
await s3
  .send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: config.IMAGE_BUCKET,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: 'expire-tmp',
            Status: 'Enabled',
            Filter: { Prefix: 'tmp/' },
            Expiration: { Days: 1 },
          },
        ],
      },
    }),
  )
  .catch((e: Error) => console.log(`(lifecycle rule not set: ${e.message})`));
console.log(`Bucket ${config.IMAGE_BUCKET} ready`);
