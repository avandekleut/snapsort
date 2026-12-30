import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ipBucket } from '../src/http';
import {
  app,
  Browser,
  deps,
  makeDeps,
  sampleItems,
  signInAs,
  uniqueEmail,
} from './helpers';

/** How many user rows there are (test files share the table, so compare ids). */
async function userKeys() {
  const keys = new Set<string>();
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await deps.db.doc.send(
      new ScanCommand({
        TableName: deps.db.table,
        ProjectionExpression: 'PK, SK',
        FilterExpression: 'SK = :s',
        ExpressionAttributeValues: { ':s': 'PROFILE' },
        ExclusiveStartKey: startKey,
        ConsistentRead: true,
      }),
    );
    for (const row of page.Items ?? []) keys.add(row.PK as string);
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return keys;
}

const write = (browser: Browser, headers: Record<string, string> = {}) =>
  browser.fetch('/api/lists', { json: { name: 'x' }, headers });

describe('anonymous identity', () => {
  it('reading makes no user and sets no cookie', async () => {
    const browser = new Browser();
    expect((await browser.json('/api/me')).body).toEqual({ user: null });
    expect((await browser.json('/api/lists')).body).toEqual({ lists: [] });
    expect((await browser.json('/api/lists/summary')).body).toEqual({
      lists: [],
      shared: [],
    });
    expect((await browser.fetch('/api/lists/nothing')).status).toBe(404);
    expect((await browser.fetch('/api/lists/nothing/ranking')).status).toBe(
      404,
    );
    expect((await browser.fetch('/api/join/nothing')).status).toBe(200);
    expect(browser.rawSetCookies).toEqual([]);
  });

  it('writes that can’t go ahead make no user either', async () => {
    const browser = new Browser();
    const refused = [
      await browser.fetch('/api/lists/nothing/items', {
        json: { items: [{ label: 'a' }] },
      }),
      await browser.fetch('/api/join/nothing', { method: 'POST' }),
      await browser.fetch('/api/lists', { json: {} }),
    ];
    expect(refused.map((r) => r.status)).toEqual([404, 409, 400]);
    expect((await browser.fetch('/api/me', { method: 'DELETE' })).status).toBe(
      200,
    );
    expect(browser.cookies.size).toBe(0);
  });

  it('the first write makes one guest, and the browser keeps it', async () => {
    const browser = new Browser();
    await browser.fetch('/api/me');
    const before = await userKeys();
    expect((await write(browser)).status).toBe(201);
    const first = (await browser.me()).id;
    expect(before.has(`USER#${first}`)).toBe(false);
    expect((await userKeys()).has(`USER#${first}`)).toBe(true);
    expect((await write(browser)).status).toBe(201);
    expect((await browser.me()).id).toBe(first);
    expect((await browser.json('/api/lists')).body.lists).toHaveLength(2);
  });

  it('a cookie for a deleted account is forgotten, not brought back empty', async () => {
    const browser = new Browser();
    expect((await write(browser)).status).toBe(201);
    const old = (await browser.me()).id;
    const stale = new Map(browser.cookies);
    expect((await browser.fetch('/api/me', { method: 'DELETE' })).status).toBe(
      200,
    );
    browser.cookies = stale; // e.g. another tab, or a copy of the cookie
    expect((await browser.json('/api/me')).body).toEqual({ user: null });
    expect((await userKeys()).has(`USER#${old}`)).toBe(false);
    expect(browser.cookies.size).toBe(0);
    expect((await write(browser)).status).toBe(201);
    expect((await browser.me()).id).not.toBe(old);
  });

  it('asking to sign in is a write too', async () => {
    const browser = new Browser();
    await browser.json('/api/auth/email', { json: { email: uniqueEmail() } });
    expect((await browser.json('/api/me')).body.user).not.toBeNull();
  });

  it('joining makes a guest only when the join goes ahead', async () => {
    const owner = new Browser();
    await signInAs(owner, uniqueEmail());
    const made = await owner.json('/api/lists', {
      json: { name: 'Shared', items: sampleItems(2) },
    });
    const listId = made.body.list.id as string;
    const links = `/api/lists/${listId}/invite-link`;
    const token = (await owner.json(links, { method: 'POST' })).body.link.token;

    await owner.json(`/api/lists/${listId}`, {
      method: 'PATCH',
      json: { settings: { joinMode: 'email' } },
    });
    const visitor = new Browser();
    expect((await visitor.json(`/api/join/${token}`)).body).toMatchObject({
      status: 'ok',
      alreadyMember: false,
      needsEmail: true,
    });
    const refused = await visitor.json(`/api/join/${token}`, {
      method: 'POST',
    });
    expect(refused.body.error.code).toBe('email_required');
    expect(visitor.cookies.size).toBe(0);

    await owner.json(`/api/lists/${listId}`, {
      method: 'PATCH',
      json: { settings: { joinMode: 'anyone' } },
    });
    const joined = await visitor.json(`/api/join/${token}`, { method: 'POST' });
    expect(joined.body).toEqual({ listId, joined: true });
    expect((await visitor.json('/api/me')).body.user.email).toBeNull();
    expect((await visitor.fetch(`/api/lists/${listId}`)).status).toBe(200);
  });

  it('limits new guests per address, not the ones already made', async () => {
    const limited = createApp(makeDeps({ GUESTS_PER_HOUR: '3' }));
    const from = { 'x-viewer-ip': `198.51.100.${Date.now() % 250}` };
    const first = new Browser(limited);
    expect((await write(first, from)).status).toBe(201);
    for (let i = 0; i < 2; i++)
      expect((await write(new Browser(limited), from)).status).toBe(201);
    const refused = new Browser(limited);
    const res = await write(refused, from);
    expect(res.status).toBe(429);
    expect(((await res.json()) as any).error).toEqual({
      code: 'rate_limited',
      message: 'Too many new visitors from your network. Try again in an hour.',
    });
    expect(refused.cookies.size).toBe(0);
    expect((await write(first, from)).status).toBe(201);
    expect(
      (await write(new Browser(limited), { 'x-viewer-ip': '203.0.113.7' }))
        .status,
    ).toBe(201);
  });

  it('counts an IPv6 address by its /64', () => {
    expect(ipBucket('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(
      '2001:db8:1:2::/64',
    );
    expect(ipBucket('2001:0DB8:0001:0002::1')).toBe('2001:db8:1:2::/64');
    expect(ipBucket('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(ipBucket('192.0.2.1')).toBe('192.0.2.1');
    expect(ipBucket('unknown')).toBe('unknown');
  });

  it('sets httpOnly, SameSite=Lax and, on localhost, no Secure', async () => {
    const browser = new Browser();
    await browser.me();
    const cookie = browser.rawSetCookies[0]!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(cookie).toMatch(/^sid=/);
  });

  it('is Secure with the __Host- prefix when the site is on https', async () => {
    const secure = createApp(makeDeps({ APP_URL: 'https://snapsort.example' }));
    const browser = new Browser(secure);
    await browser.me();
    const cookie = browser.rawSetCookies[0]!;
    expect(cookie).toMatch(/^__Host-sid=/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\//);
    expect(await browser.me()).toMatchObject({ email: null });
  });

  it('ignores a tampered or forged cookie and makes a new user', async () => {
    const a = new Browser();
    const original = await a.me();
    const forged = new Browser();
    // Same user id, signature of nothing.
    forged.cookies.set(
      'sid',
      `${original.id}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%3D`,
    );
    const other = await forged.me();
    expect(other.id).not.toBe(original.id);
    // A plain, unsigned id is no good either.
    const plain = new Browser();
    plain.cookies.set('sid', original.id);
    expect((await plain.me()).id).not.toBe(original.id);
  });

  it('does not make a user for the health check', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('refuses changes from other origins but allows its own', async () => {
    const browser = new Browser();
    const bad = await browser.fetch('/api/lists', {
      json: { name: 'x' },
      headers: { origin: 'https://evil.example' },
    });
    expect(bad.status).toBe(403);
    const ok = await browser.fetch('/api/lists', {
      json: { name: 'x' },
      headers: { origin: 'http://localhost:5183' },
    });
    expect(ok.status).toBe(201);
  });

  it('can be limited to requests that come through CloudFront', async () => {
    const guarded = createApp(
      makeDeps({ ORIGIN_SECRET: 'origin-secret-value' }),
    );
    expect((await guarded.request('/api/health')).status).toBe(403);
    const ok = await guarded.request('/api/health', {
      headers: { 'x-origin-verify': 'origin-secret-value' },
    });
    expect(ok.status).toBe(200);
  });
});

describe('local development from another device on the network', () => {
  const lan = 'http://192.168.1.20:5183';

  it('sets a cookie that works over plain http from a LAN address', async () => {
    const browser = new Browser();
    const res = await browser.fetch('/api/lists', {
      json: { name: 'x' },
      headers: { host: '192.168.1.20:5183' },
    });
    expect(res.status).toBe(201);
    const cookie = browser.rawSetCookies[0]!;
    expect(cookie).toMatch(/^sid=/);
    expect(cookie).not.toMatch(/Secure/i);
    expect(cookie).not.toMatch(/Domain=/i);
    expect(await browser.me()).toMatchObject({ email: null });
  });

  it("accepts a change whose Origin is the request's own Host", async () => {
    const browser = new Browser();
    const res = await browser.fetch('/api/lists', {
      json: { name: 'From a phone', items: [] },
      headers: { host: '192.168.1.20:5183', origin: lan },
    });
    expect(res.status).toBe(201);
  });

  it('uses X-Forwarded-Host (the dev proxy rewrites Host), but never on https', async () => {
    const browser = new Browser();
    const res = await browser.fetch('/api/lists', {
      json: { name: 'Via proxy', items: [] },
      headers: {
        host: '127.0.0.1:3183',
        'x-forwarded-host': '192.168.1.20:5183',
        origin: lan,
      },
    });
    expect(res.status).toBe(201);
    const secure = new Browser(
      createApp(makeDeps({ APP_URL: 'https://snapsort.example' })),
    );
    const bad = await secure.fetch('/api/lists', {
      json: { name: 'x', items: [] },
      headers: {
        host: 'snapsort.example',
        'x-forwarded-host': 'evil.example',
        origin: 'http://evil.example',
      },
    });
    expect(bad.status).toBe(403);
  });

  it('still refuses a foreign Origin, and one that is not the Host', async () => {
    const browser = new Browser();
    for (const [host, origin] of [
      ['192.168.1.20:5183', 'https://evil.example'],
      ['192.168.1.20:5183', 'http://192.168.1.21:5183'],
      ['192.168.1.20:5183', 'http://192.168.1.20:9999'],
      ['192.168.1.20:5183', 'https://192.168.1.20:5183'],
    ] as const) {
      const res = await browser.fetch('/api/lists', {
        json: { name: 'x', items: [] },
        headers: { host, origin },
      });
      expect(res.status, origin).toBe(403);
    }
  });

  it('never trusts the Host on an https site', async () => {
    const secure = createApp(makeDeps({ APP_URL: 'https://snapsort.example' }));
    const browser = new Browser(secure);
    const res = await browser.fetch('/api/lists', {
      json: { name: 'x', items: [] },
      headers: { host: 'evil.example', origin: 'http://evil.example' },
    });
    expect(res.status).toBe(403);
    const same = await browser.fetch('/api/lists', {
      json: { name: 'x', items: [] },
      headers: {
        host: 'snapsort.example',
        origin: 'https://snapsort.example',
      },
    });
    expect(same.status).toBe(201);
  });
});
