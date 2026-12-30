import type { Db } from './db/client';
import { isSuppressed } from './db/suppression';
import type { Mailer } from './mail';

export const SUPPRESSED_MESSAGE =
  'We can’t email this address: earlier mail to it bounced or was marked as spam.';

/** Thrown instead of sending to an address that bounced or complained. */
export class SuppressedAddressError extends Error {
  constructor() {
    super('The address bounced or complained before');
    this.name = 'SuppressedAddressError';
  }
}

/** Every mail the app sends goes through this check. */
export function suppressingMailer(db: Db, mailer: Mailer): Mailer {
  return {
    async send(message) {
      if (await isSuppressed(db, message.to))
        throw new SuppressedAddressError();
      await mailer.send(message);
    },
  };
}
