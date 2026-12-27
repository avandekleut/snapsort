import { serve } from '@hono/node-server';
import { createApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { smtpMailer } from './mail-smtp';
import { createStorage } from './storage';

// Local entry: the same app on Node. Settings come from packages/backend/.env.
const config = loadConfig(process.env);
const app = createApp({
  config,
  db: createDb({
    table: config.TABLE_NAME,
    region: config.AWS_REGION,
    endpoint: config.DYNAMODB_ENDPOINT,
  }),
  storage: createStorage(config),
  mailer: smtpMailer({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    from: config.MAIL_FROM,
  }),
  serveImages: true,
  // Plain-http APP_URL means local development.
  devTools: !config.secureCookies,
});

const port = Number(process.env.PORT ?? 3183);
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`snapsort backend on http://127.0.0.1:${port}`);
});
