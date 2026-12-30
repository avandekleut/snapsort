/** Settings for the integration tests: the local services from docker-compose.yml. */
export const testEnv = {
  APP_URL: 'http://localhost:5183',
  SESSION_SECRET: 'test-session-secret-0123456789-0123456789',
  TABLE_NAME: process.env.TEST_TABLE_NAME ?? 'snapsort-test-table',
  IMAGE_BUCKET: 'snapsort-test',
  AWS_REGION: 'us-east-1',
  DYNAMODB_ENDPOINT: 'http://127.0.0.1:8183',
  S3_ENDPOINT: 'http://127.0.0.1:9030',
  S3_FORCE_PATH_STYLE: 'true',
  MAIL_FROM: 'snapsort <hello@snapsort.local>',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1046',
  // Every test browser shares one address; the limit has its own test.
  GUESTS_PER_HOUR: '100000',
};

export const MAILPIT_API = 'http://127.0.0.1:8046/api/v1';

// MinIO's root keys, for the S3 client.
process.env.AWS_ACCESS_KEY_ID ??= 'snapsort';
process.env.AWS_SECRET_ACCESS_KEY ??= 'snapsort-secret';
