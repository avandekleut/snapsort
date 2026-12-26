import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const base = {
  APP_URL: 'http://localhost:5183',
  SESSION_SECRET: 'x'.repeat(32),
  TABLE_NAME: 't',
  IMAGE_BUCKET: 'b',
  MAIL_FROM: 'a@b.test',
};

describe('loadConfig', () => {
  it('uses Secure cookies only on https', () => {
    expect(loadConfig(base).secureCookies).toBe(false);
    expect(
      loadConfig({ ...base, APP_URL: 'https://snap.example' }).secureCookies,
    ).toBe(true);
  });

  it('trusts the request host only for a plain-http (local) site', () => {
    expect(loadConfig(base).allowRequestHost).toBe(true);
    expect(
      loadConfig({ ...base, APP_URL: 'https://snap.example' }).allowRequestHost,
    ).toBe(false);
  });

  it('allows the app origin plus any extra ones', () => {
    const c = loadConfig({
      ...base,
      ALLOWED_ORIGINS: 'https://a.test, https://b.test',
    });
    expect([...c.allowedOrigins]).toEqual([
      'http://localhost:5183',
      'https://a.test',
      'https://b.test',
    ]);
  });

  it('refuses a missing or short secret', () => {
    expect(() => loadConfig({ ...base, SESSION_SECRET: 'short' })).toThrow(
      /SESSION_SECRET/,
    );
    expect(() => loadConfig({ ...base, TABLE_NAME: undefined })).toThrow(
      /TABLE_NAME/,
    );
  });
});
