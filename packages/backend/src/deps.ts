import type { Config } from './config';
import type { Db } from './db/client';
import type { Mailer } from './mail';
import type { Storage } from './storage';

/** Everything the app needs from outside, so tests and entries can wire their own. */
export interface Deps {
  config: Config;
  db: Db;
  storage: Storage;
  mailer: Mailer;
  /** Serve /img/* from storage (local only: CloudFront does it in production). */
  serveImages: boolean;
}
