import { handle } from 'hono/aws-lambda';
import { createApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { sesMailer } from './mail-ses';
import { createStorage } from './storage';

// Lambda entry (Function URL). Built outside the handler so warm invocations reuse it.
const config = loadConfig(process.env);
const app = createApp({
  config,
  db: createDb({ table: config.TABLE_NAME, region: config.AWS_REGION }),
  storage: createStorage(config),
  mailer: sesMailer({ region: config.AWS_REGION, from: config.MAIL_FROM }),
  serveImages: false, // CloudFront serves /img/* from the bucket
  devTools: false, // never in production
});

export const handler = handle(app);
