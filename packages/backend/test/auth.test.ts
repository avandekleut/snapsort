import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { LIMITS } from 'shared';
import { sha256 } from '../src/ids';
import {
  Browser,
  codeFromMail,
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
    // Three tabs of the requesting browser (they share its cookies).
    const results = await Promise.all(
      [1, 2, 3].map(() => {
        const tab = new Browser();
        tab.cookies = new Map(browser.cookies);
        return tab.json('/api/auth/verify', { json: { token } });
      }),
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

  it('signs out by dropping the cookie; the browser is then no one', async () => {
    const browser = new Browser();
    const before = await browser.me();
    expect(
      (await browser.json('/api/auth/signout', { method: 'POST' })).status,
    ).toBe(200);
    expect(browser.cookies.size).toBe(0);
    expect((await browser.json('/api/me')).body).toEqual({ user: null });
    expect((await browser.me()).id).not.toBe(before.id);
  });

  it('sets a short-lived httpOnly binding cookie, and stores only hashes', async () => {
    const browser = new Browser();
    const email = uniqueEmail();
    await browser.json('/api/auth/email', { json: { email } });
    const mail = await waitForMail(email);
    const cookie = browser.rawSetCookies.find((l) => l.startsWith('lb='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=900/i);
    expect(cookie).toMatch(/Path=\/api\/auth/);
    const binder = browser.cookies.get('lb')!;
    const code = codeFromMail(mail.text);
    const { Item } = await deps.db.doc.send(
      new GetCommand({
        TableName: deps.db.table,
        Key: {
          PK: `LINK#${sha256(tokenFromMail(mail.text))}`,
          SK: 'LINK',
        },
      }),
    );
    expect(Item!.binderHash).toBe(sha256(binder));
    const stored = JSON.stringify(Item);
    expect(stored).not.toContain(binder);
    expect(stored).not.toContain(code);
    expect(Item!.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('magic link: bound to the requesting browser', () => {
  async function ask(browser: Browser, email: string, nth = 1) {
    expect(
      (await browser.json('/api/auth/email', { json: { email } })).status,
    ).toBe(202);
    const mail = (await waitForMails(email, nth))[nth - 1]!;
    return {
      token: tokenFromMail(mail.text),
      code: codeFromMail(mail.text),
      text: mail.text,
    };
  }
  const wrongCode = (code: string) =>
    code === '00000000' ? '11111111' : '00000000';

  it('mails an 8-digit code next to the link', async () => {
    const { text, code } = await ask(new Browser(), uniqueEmail());
    expect(code).toMatch(/^\d{8}$/);
    expect(text).toMatch(/same browser/i);
    expect(text).toMatch(/^\d{4} \d{4}$/m);
  });

  it('shows the Continue button only in the requesting browser', async () => {
    const browser = new Browser();
    const email = uniqueEmail();
    const { token } = await ask(browser, email);
    const mine = await browser.fetch(`/api/auth/verify?token=${token}`);
    expect(mine.status).toBe(200);
    expect(await mine.text()).toContain('/api/auth/verify-form');
  });

  it('in another browser: no sign-in, no attach, and a page that says where to go', async () => {
    const requester = new Browser();
    const email = uniqueEmail();
    const { token, code } = await ask(requester, email);

    const other = new Browser();
    const otherUser = await other.me();
    const page = await other.fetch(`/api/auth/verify?token=${token}`);
    expect(page.status).toBe(403);
    const html = await page.text();
    expect(html).toMatch(/wrong browser/i);
    expect(html).toMatch(/8-digit code/);
    expect(html).not.toContain('verify-form');
    expect(html).not.toContain(code);
    expect(html).not.toContain(email);

    const json = await other.json('/api/auth/verify', { json: { token } });
    expect(json.status).toBe(403);
    expect(json.body.error.code).toBe('wrong_browser');
    const form = await other.fetch('/api/auth/verify-form', {
      form: { token },
      headers: { origin: 'http://localhost:5183' },
    });
    expect(form.status).toBe(403);
    expect(await form.text()).toMatch(/wrong browser/i);
    // The code is no use there either: it has to come from the requesting browser.
    expect(
      (await other.json('/api/auth/code', { json: { code } })).status,
    ).toBe(400);

    expect(await other.me()).toMatchObject({ id: otherUser.id, email: null });
    expect((await requester.me()).email).toBeNull();
    // Nothing was used up: the requesting browser can still finish.
    const done = await requester.json('/api/auth/verify', { json: { token } });
    expect(done.status).toBe(200);
    expect(done.body.user.email).toBe(email);
  });

  it('a code typed in the requesting browser signs in (and attaches), once', async () => {
    const requester = new Browser();
    const me = await requester.me();
    const email = uniqueEmail();
    const { token, code } = await ask(requester, email);

    // Spaces and dashes in the code are fine.
    const spaced = `${code.slice(0, 4)} ${code.slice(4)}`;
    const res = await requester.json('/api/auth/code', {
      json: { code: spaced },
    });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: me.id, email });
    expect(await requester.me()).toMatchObject({ id: me.id, email });
    expect(requester.cookies.has('lb')).toBe(false);

    // Single use: the code, and the link it came with.
    const again = await requester.json('/api/auth/code', { json: { code } });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('invalid_link');
    expect(
      (await requester.json('/api/auth/verify', { json: { token } })).status,
    ).toBe(400);
  });

  it('the code works for the cross-device flow of an existing user', async () => {
    const laptop = new Browser();
    const me = await laptop.me();
    const email = uniqueEmail();
    await laptop.json('/api/auth/verify', {
      json: { token: (await ask(laptop, email)).token },
    });

    // The phone asks; the mail is opened on the laptop (wrong browser), so the phone types the code.
    const phone = new Browser();
    const anonymous = await phone.me();
    const { token, code } = await ask(phone, email, 2);
    expect((await laptop.fetch(`/api/auth/verify?token=${token}`)).status).toBe(
      403,
    );
    const res = await phone.json('/api/auth/code', { json: { code } });
    expect(res.body.user).toMatchObject({ id: me.id, email });
    expect(anonymous.id).not.toBe(me.id);
    expect((await phone.me()).id).toBe(me.id);
  });

  it('a wrong-code limit locks the link, even for the right code and the link itself', async () => {
    const browser = new Browser();
    const email = uniqueEmail();
    const { token, code } = await ask(browser, email);
    for (let i = 0; i < LIMITS.linkCodeAttempts; i++) {
      const res = await browser.json('/api/auth/code', {
        json: { code: wrongCode(code) },
      });
      expect(res.status).toBe(400);
    }
    expect(
      (await browser.json('/api/auth/code', { json: { code } })).status,
    ).toBe(400);
    expect(
      (await browser.json('/api/auth/verify', { json: { token } })).status,
    ).toBe(400);
    expect(
      (await browser.fetch(`/api/auth/verify?token=${token}`)).status,
    ).toBe(400);
    expect((await browser.me()).email).toBeNull();

    // A new link works again.
    const fresh = await ask(browser, email, 2);
    expect(
      (await browser.json('/api/auth/code', { json: { code: fresh.code } }))
        .status,
    ).toBe(200);
  });

  it('parallel guesses cannot beat the limit', async () => {
    const browser = new Browser();
    const { code } = await ask(browser, uniqueEmail());
    const tabs = Array.from({ length: 12 }, () => {
      const tab = new Browser();
      tab.cookies = new Map(browser.cookies);
      return tab;
    });
    const results = await Promise.all(
      tabs.map((tab, i) =>
        // Eleven wrong guesses and the right one somewhere in the middle.
        tab.json('/api/auth/code', {
          json: { code: i === 6 ? code : wrongCode(code) },
        }),
      ),
    );
    // At most the allowed number of guesses were compared, whatever the order.
    expect(results.filter((r) => r.status === 200).length).toBeLessThanOrEqual(
      1,
    );
    const { Item } = await deps.db.doc.send(
      new GetCommand({
        TableName: deps.db.table,
        Key: {
          PK: `LINKBIND#${sha256(browser.cookies.get('lb')!)}`,
          SK: 'LINKBIND',
        },
      }),
    );
    const link = await deps.db.doc.send(
      new GetCommand({
        TableName: deps.db.table,
        Key: { PK: `LINK#${Item!.linkHash}`, SK: 'LINK' },
      }),
    );
    if (link.Item)
      expect(link.Item.attempts).toBeLessThanOrEqual(LIMITS.linkCodeAttempts);
  });

  it('an expired link and its code stop working', async () => {
    const browser = new Browser();
    const { token, code } = await ask(browser, uniqueEmail());
    await deps.db.doc.send(
      new UpdateCommand({
        TableName: deps.db.table,
        Key: { PK: `LINK#${sha256(token)}`, SK: 'LINK' },
        UpdateExpression: 'SET #ttl = :past',
        ExpressionAttributeNames: { '#ttl': 'ttl' },
        ExpressionAttributeValues: {
          ':past': Math.floor(Date.now() / 1000) - 5,
        },
      }),
    );
    expect(
      (await browser.json('/api/auth/code', { json: { code } })).status,
    ).toBe(400);
    expect(
      (await browser.json('/api/auth/verify', { json: { token } })).status,
    ).toBe(400);
    expect((await browser.me()).email).toBeNull();
  });

  it('a code from an older request is replaced by the latest one', async () => {
    const browser = new Browser();
    const email = uniqueEmail();
    const first = await ask(browser, email);
    await browser.json('/api/auth/email', { json: { email } });
    const second = codeFromMail((await waitForMails(email, 2))[1]!.text);
    expect(second).not.toBe(first.code);
    expect(
      (await browser.json('/api/auth/code', { json: { code: first.code } }))
        .status,
    ).toBe(400);
    // Both links still work in this browser (the cookie value is kept between requests).
    expect(
      (await browser.json('/api/auth/verify', { json: { token: first.token } }))
        .status,
    ).toBe(200);
  });

  it('rejects malformed codes and a code with no binding cookie', async () => {
    const browser = new Browser();
    for (const code of ['', '1234', 'abcdefgh', '123456789']) {
      expect(
        (await browser.json('/api/auth/code', { json: { code } })).status,
      ).toBe(400);
    }
    const res = await new Browser().json('/api/auth/code', {
      json: { code: '12345678' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_link');
  });

  it('attack: an attacker asks for the victim’s address and the victim clicks', async () => {
    const attacker = new Browser();
    const attackerUser = await attacker.me();
    const victim = new Browser();
    const victimUser = await victim.me();
    await victim.json('/api/lists', {
      json: { name: 'Victim list', items: sampleItems(1) },
    });
    const email = uniqueEmail();

    // Unowned address: the victim opens the link and clicks anything they can.
    const { token } = await ask(attacker, email);
    expect((await victim.fetch(`/api/auth/verify?token=${token}`)).status).toBe(
      403,
    );
    expect(
      (await victim.json('/api/auth/verify', { json: { token } })).status,
    ).toBe(403);
    expect(
      (
        await victim.fetch('/api/auth/verify-form', {
          form: { token },
          headers: { origin: 'http://localhost:5183' },
        })
      ).status,
    ).toBe(403);
    expect(await victim.me()).toMatchObject({ id: victimUser.id, email: null });
    expect((await attacker.me()).email).toBeNull();
    // The address wasn't attached to the attacker's account.
    expect(
      (await attacker.json('/api/auth/code', { json: { code: '12345678' } }))
        .status,
    ).toBe(400);
    expect((await attacker.me()).email).toBeNull();

    // Owned address: the victim confirms it for real, then the attacker tries again.
    const real = await ask(victim, email, 2);
    await victim.json('/api/auth/verify', { json: { token: real.token } });
    expect(await victim.me()).toMatchObject({ id: victimUser.id, email });

    const second = await ask(attacker, email, 3);
    expect(
      (await victim.json('/api/auth/verify', { json: { token: second.token } }))
        .status,
    ).toBe(403);
    expect((await victim.me()).id).toBe(victimUser.id);
    expect((await attacker.me()).id).toBe(attackerUser.id);
    expect((await attacker.me()).email).toBeNull();
  });
});
