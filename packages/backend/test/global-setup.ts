import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import { tableDefinition } from '../src/db/table';
import { testEnv } from './env';

// One table per run, so runs never see each other's data.
const name = `snapsort-test-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const client = new DynamoDBClient({
  region: testEnv.AWS_REGION,
  endpoint: testEnv.DYNAMODB_ENDPOINT,
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
});

export async function setup() {
  await client.send(new CreateTableCommand(tableDefinition(name)));
  process.env.TEST_TABLE_NAME = name;
}

export async function teardown() {
  await client.send(new DeleteTableCommand({ TableName: name }));
}
