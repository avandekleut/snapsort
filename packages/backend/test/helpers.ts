import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { smtpMailer } from '../src/mail-smtp';
import { createStorage } from '../src/storage';
import { MAILPIT_API, testEnv } from './env';

export function makeDeps(overrides: Record<string, string> = {}) {
  const config = loadConfig({
    ...testEnv,
    TABLE_NAME: process.env.TEST_TABLE_NAME ?? testEnv.TABLE_NAME,
    MAIL_TRANSPORT: 'smtp',
    ...overrides,
  });
  return {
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
    devTools: true,
  };
}

export const deps = makeDeps();
export const app = createApp(deps);

/** A browser: remembers cookies between requests, like a real one. */
export class Browser {
  cookies = new Map<string, string>();
  rawSetCookies: string[] = [];

  constructor(private readonly target = app) {}

  async fetch(
    path: string,
    init: {
      method?: string;
      json?: unknown;
      form?: Record<string, string>;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.cookies.size) {
      headers.set(
        'cookie',
        [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      );
    }
    let body: string | undefined;
    if (init.json !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(init.json);
    } else if (init.form) {
      headers.set('content-type', 'application/x-www-form-urlencoded');
      body = new URLSearchParams(init.form).toString();
    }
    const res = await this.target.request(path, {
      method: init.method ?? (body ? 'POST' : 'GET'),
      headers,
      ...(body ? { body } : {}),
    });
    for (const line of res.headers.getSetCookie()) {
      this.rawSetCookies.push(line);
      const [pair] = line.split(';');
      const eq = pair!.indexOf('=');
      const name = pair!.slice(0, eq);
      const value = pair!.slice(eq + 1);
      if (/max-age=0/i.test(line) || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  async json<T = any>(
    path: string,
    init: Parameters<Browser['fetch']>[1] = {},
  ) {
    const res = await this.fetch(path, init);
    return { status: res.status, body: (await res.json()) as T };
  }

  /** This browser's user, making it a guest first if it is no one yet. */
  async me(): Promise<{ id: string; email: string | null }> {
    const { user } = (await this.json('/api/me')).body;
    if (user) return user;
    await this.json('/api/me', { method: 'PATCH', json: { name: null } });
    return (await this.json('/api/me')).body.user;
  }
}

export const uniqueEmail = () =>
  `person-${Date.now()}-${Math.floor(Math.random() * 1e9)}@example.test`;

/** Waits for a message to an address in Mailpit and returns its text. */
export async function waitForMail(
  to: string,
): Promise<{ subject: string; text: string; html: string }> {
  for (let i = 0; i < 50; i++) {
    const list = (await (
      await fetch(
        `${MAILPIT_API}/search?query=${encodeURIComponent(`to:${to}`)}`,
      )
    ).json()) as { messages: { ID: string; Subject: string }[] };
    const first = list.messages[0];
    if (first) {
      const message = (await (
        await fetch(`${MAILPIT_API}/message/${first.ID}`)
      ).json()) as {
        Text: string;
        HTML: string;
      };
      return { subject: first.Subject, text: message.Text, html: message.HTML };
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No mail arrived for ${to}`);
}

export function tokenFromMail(text: string): string {
  const match = text.match(/token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error('No link in mail');
  return match[1]!;
}

/** The 8-digit code in a sign-in mail, without its space. */
export function codeFromMail(text: string): string {
  const match = text.match(/^(\d{4}) (\d{4})$/m);
  if (!match) throw new Error('No code in mail');
  return match[1]! + match[2]!;
}

export const sampleItems = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ label: `Item ${i + 1}` }));

/** Waits for `count` messages to an address in Mailpit; returns them oldest first. */
export async function waitForMails(
  to: string,
  count: number,
): Promise<{ subject: string; text: string }[]> {
  for (let i = 0; i < 50; i++) {
    const list = (await (
      await fetch(
        `${MAILPIT_API}/search?query=${encodeURIComponent(`to:${to}`)}`,
      )
    ).json()) as { messages: { ID: string; Subject: string }[] };
    if (list.messages.length >= count) {
      const out = [];
      for (const m of [...list.messages].reverse()) {
        const message = (await (
          await fetch(`${MAILPIT_API}/message/${m.ID}`)
        ).json()) as { Text: string };
        out.push({ subject: m.Subject, text: message.Text });
      }
      return out;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Expected ${count} mails for ${to}`);
}

const sentTo = new Map<string, number>();

/** Signs the browser in (confirming the email) with the emailed code. */
/** `alreadyMailed`: mails the address got before (an invite) that aren't sign-in codes. */
export async function signInAs(
  browser: Browser,
  email: string,
  alreadyMailed = 0,
) {
  const asked = await browser.json('/api/auth/email', { json: { email } });
  if (asked.status !== 202) throw new Error(`email request: ${asked.status}`);
  const nth = (sentTo.get(email) ?? alreadyMailed) + 1;
  sentTo.set(email, nth);
  const mail = (await waitForMails(email, nth))[nth - 1]!;
  const res = await browser.json('/api/auth/code', {
    json: { code: codeFromMail(mail.text) },
  });
  if (res.status !== 200) throw new Error(`code: ${res.status}`);
  return res.body;
}
