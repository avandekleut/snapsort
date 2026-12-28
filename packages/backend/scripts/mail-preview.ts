/**
 * Sends one of each email, with made-up data, to Mailpit so they can be looked
 * at (http://localhost:8046). Local only: it always uses the SMTP transport and
 * a test address.
 */
import { smtpMailer } from '../src/mail-smtp';
import {
  inviteEmail,
  reminderEmail,
  resultsEmail,
  signInEmail,
  type ResultsFor,
} from '../src/email/templates';

const appUrl = process.env.APP_URL ?? 'http://localhost:5183';
const to = process.argv[2] ?? 'preview@example.test';
if (!to.endsWith('.test')) throw new Error('Preview only to *.test addresses');

const mailer = smtpMailer({
  host: process.env.SMTP_HOST ?? '127.0.0.1',
  port: Number(process.env.SMTP_PORT ?? 1046),
  from: process.env.MAIL_FROM ?? 'snapsort <hello@example.test>',
});

const base = {
  appUrl,
  listName: 'Lego night',
  owner: 'Alex',
  url: `${appUrl}/lists/abc123/results`,
  stopUrl: `${appUrl}/api/mail/stop?t=abc123.def456.0123456789abcdef`,
};
const stopHeaders = {
  'List-Unsubscribe': `<${base.stopUrl}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
};
const results = (result: ResultsFor) => resultsEmail({ ...base, result });

const emails = [
  {
    ...signInEmail({
      appUrl,
      url: `${appUrl}/api/auth/verify?token=Zk3vQ1x8n2Lw9sTq7YbHc4RpA6eUj0MfDgNoXiVtKaE`,
      code: '48201937',
      minutes: 15,
    }),
  },
  {
    ...inviteEmail({
      appUrl,
      who: 'Alex',
      listName: 'Lego night',
      itemCount: 12,
      url: `${appUrl}/join/Zk3vQ1x8n2Lw9sTq7YbHc4RpA6eUj0MfDgNoXiVtKaE`,
    }),
  },
  {
    ...results({
      kind: 'draft',
      got: [{ label: 'Medieval castle', rank: 1 }],
    }),
    headers: stopHeaders,
  },
  {
    ...results({ kind: 'pick', label: 'Pizza and a movie' }),
    headers: stopHeaders,
  },
  {
    ...reminderEmail({
      ...base,
      url: `${appUrl}/lists/abc123/rank`,
      percent: 40,
    }),
    headers: stopHeaders,
  },
];

for (const e of emails) {
  await mailer.send({ to, ...e });
  console.log(`sent: ${e.subject}`);
}
