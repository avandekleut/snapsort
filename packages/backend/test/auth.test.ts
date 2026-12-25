import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { LIMITS } from 'shared';
import { sha256 } from '../src/ids';
import {
  Browser,
  deps,
  sampleItems,
  tokenFromMail,
  uniqueEmail,
  waitForMail,
  waitForMails,
} from './helpers';

async function requestLink(browser: Browser, email: string) {
  const res = await browser.json('/api/auth/email', { json: { email } });
  expect(res.status).toBe(202);
  return tokenFromMail((await waitForMail(email)).text);
}

describe('magic link', () => {
  it('confirms an email for the same anonymous user', async () => {
    const browser = new Browser();
    const before = await browser.me();
    await browser.json('/api/lists', {
      json: { name: 'Mine', items: sampleItems(2) },
    });

    const email = uniqueEmail();
    const mail = await (async () => {
      expect(
        (
          await browser.json('/api/auth/email', {
            json: { email: email.toUpperCase() },
          })
        ).status,
      ).toBe(202);
      return waitForMail(email);
    })();
    expect(mail.subject).toMatch(/snapsort/i);
    expect(mail.text).toContain('http://localhost:5183/api/auth/verify?token=');
    const token = tokenFromMail(mail.text);

    // Not confirmed until the link is used.
    expect((await browser.me()).email).toBeNull();

    // Opening the link only shows a button: it doesn't use the link up.
    const page = await browser.fetch(`/api/auth/verify?token=${token}`);
    expect(page.status).toBe(200);
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    const html = await page.text();
    expect(html).toContain(email);
    expect(html).toContain('/api/auth/verify-form');

    const verified = await browser.json('/api/auth/verify', {
      json: { token },
    });
    expect(verified.status).toBe(200);
    expect(verified.body.user).toMatchObject({ id: before.id, email });
    expect(await browser.me()).toMatchObject({ id: before.id, email });
    // Same user, so the lists are still there.
    expect((await browser.json('/api/lists')).body.lists).toHaveLength(1);
  });

  it('can be used only once', async () => {
    const browser = new Browser();
    const token = await requestLink(browser, uniqueEmail());
    expect(
      (await browser.json('/api/auth/verify', { json: { token } })).status,
    ).toBe(200);
    const again = await browser.json('/api/auth/verify', { json: { token } });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('invalid_link');
    expect(
      (await browser.fetch(`/api/auth/verify?token=${token}`)).status,
    ).toBe(400);
  });

  it('lets only one of two simultaneous clicks win', async () => {
    const browser = new Browser();
    const token = await requestLink(browser, uniqueEmail());
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        new Browser().json('/api/auth/verify', { json: { token } }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400]);
  });

  it('signs the same user in on another device', async () => {
    const laptop = new Browser();
    const me = await laptop.me();
    const { body } = await laptop.json('/api/lists', {
      json: { name: 'Mine', items: sampleItems(1) },
    });
    const email = uniqueEmail();
    await laptop.json('/api/auth/verify', {
      json: { token: await requestLink(laptop, email) },
    });

    const phone = new Browser();
    const anonymous = await phone.me();
    expect(anonymous.id).not.toBe(me.id);
    expect((await phone.json(`/api/lists/${body.list.id}`)).status).toBe(404);

    // Same email, asked for on the phone.
    const token = await requestLink(phone, email);
    const verified = await phone.json('/api/auth/verify', { json: { token } });
    expect(verified.body.user).toMatchObject({ id: me.id, email });
    expect(await phone.me()).toMatchObject({ id: me.id });
    expect((await phone.json(`/api/lists/${body.list.id}`)).status).toBe(200);
  });

  it('works through the page’s form: signs in and redirects to the app', async () => {
    const laptop = new Browser();
    const me = await laptop.me();
    const email = uniqueEmail();
    await laptop.json('/api/auth/verify', {
      json: { token: await requestLink(laptop, email) },
    });

    const phone = new Browser();
    await phone.me();
    const token = await requestLink(phone, email);
    const res = await phone.fetch('/api/auth/verify-form', {
      form: { token },
      headers: { origin: 'http://localhost:5183' },
    });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toContain('http://localhost:5183/');
    expect((await phone.me()).id).toBe(me.id);
  });

  it('gives one address to one user, whoever clicks first', async () => {
    const first = new Browser();
    const second = new Browser();
    const idFirst = (await first.me()).id;
    const idSecond = (await second.me()).id;
    const email = uniqueEmail();
    await first.json('/api/auth/email', { json: { email } });
    await waitForMails(email, 1);
    await second.json('/api/auth/email', { json: { email } });
    const [t1, t2] = (await waitForMails(email, 2)).map((m) =>
      tokenFromMail(m.text),
    );

    const a = await first.json('/api/auth/verify', { json: { token: t1 } });
    expect(a.body.user).toMatchObject({ id: idFirst, email });
    // The address is taken now, so the second link signs that browser in to the first user.
    const b = await second.json('/api/auth/verify', { json: { token: t2 } });
    expect(b.status).toBe(200);
    expect(b.body.user.id).toBe(idFirst);
    expect(idSecond).not.toBe(idFirst);
    expect((await second.me()).id).toBe(idFirst);
  });

  it('rejects bad and expired links', async () => {
    const browser = new Browser();
    expect(
      (
        await browser.json('/api/auth/verify', {
          json: { token: 'x'.repeat(43) },
        })
      ).status,
    ).toBe(400);
    expect(
      (await browser.json('/api/auth/verify', { json: { token: 'short' } }))
        .status,
    ).toBe(400);

    const user = await browser.me();
    const token = 'expired-token-' + 'a'.repeat(30);
    await deps.db.doc.send(
      new PutCommand({
        TableName: deps.db.table,
        Item: {
          PK: `LINK#${sha256(token)}`,
          SK: 'LINK',
          userId: user.id,
          email: uniqueEmail(),
          ttl: Math.floor(Date.now() / 1000) - 60,
        },
      }),
    );
    const res = await browser.json('/api/auth/verify', { json: { token } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_link');
    expect((await browser.me()).email).toBeNull();
  });

  it('validates the address', async () => {
    const browser = new Browser();
    for (const email of [
      '',
      'nope',
      'a@',
      'a b@example.test',
      'x'.repeat(300) + '@example.test',
    ]) {
      expect(
        (await browser.json('/api/auth/email', { json: { email } })).status,
      ).toBe(400);
    }
  });

  it('limits link requests per user and per address', async () => {
    const browser = new Browser();
    const email = uniqueEmail();
    for (let i = 0; i < LIMITS.linkRequestsPerHour; i++) {
      expect(
        (await browser.json('/api/auth/email', { json: { email } })).status,
      ).toBe(202);
    }
    const blocked = await browser.json('/api/auth/email', { json: { email } });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('rate_limited');
    // Another address, same user: still blocked by the per-user limit.
    expect(
      (
        await browser.json('/api/auth/email', {
          json: { email: uniqueEmail() },
        })
      ).status,
    ).toBe(429);
    // Same address, a different user: blocked by the per-address limit.
    expect(
      (await new Browser().json('/api/auth/email', { json: { email } })).status,
    ).toBe(429);
  });

  it('keeps an account to one confirmed address', async () => {
    const browser = new Browser();
    await browser.json('/api/auth/verify', {
      json: { token: await requestLink(browser, uniqueEmail()) },
    });
    const res = await browser.json('/api/auth/email', {
      json: { email: uniqueEmail() },
    });
    expect(res.status).toBe(409);
  });

  it('signs out by dropping the cookie; the next request is a new anonymous user', async () => {
    const browser = new Browser();
    const before = await browser.me();
    expect(
      (await browser.json('/api/auth/signout', { method: 'POST' })).status,
    ).toBe(200);
    expect(browser.cookies.size).toBe(0);
    expect((await browser.me()).id).not.toBe(before.id);
  });
});
