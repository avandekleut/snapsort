import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { app, Browser, makeDeps } from './helpers';

describe('anonymous identity', () => {
  it('creates a user and a cookie on the first request, then keeps it', async () => {
    const browser = new Browser();
    const res = await browser.fetch('/api/me');
    expect(res.status).toBe(200);
    const first = ((await res.json()) as any).user;
    expect(first.email).toBeNull();
    expect(browser.cookies.size).toBe(1);

    const second = await browser.me();
    expect(second.id).toBe(first.id);
  });

  it('sets httpOnly, SameSite=Lax and, on localhost, no Secure', async () => {
    const browser = new Browser();
    await browser.fetch('/api/me');
    const cookie = browser.rawSetCookies[0]!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(cookie).toMatch(/^sid=/);
  });

  it('is Secure with the __Host- prefix when the site is on https', async () => {
    const secure = createApp(makeDeps({ APP_URL: 'https://snapsort.example' }));
    const browser = new Browser(secure);
    await browser.fetch('/api/me');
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
