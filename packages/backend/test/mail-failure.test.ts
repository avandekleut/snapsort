import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { Browser, deps, uniqueEmail } from './helpers';

describe('sign-in email that cannot be sent', () => {
  it('answers 502 email_failed and logs the real cause', async () => {
    const cause = new Error('MessageRejected: Email address is not verified');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = createApp({
      ...deps,
      mailer: {
        send: () => Promise.reject(cause),
      },
    });
    const browser = new Browser(broken);
    const res = await browser.json('/api/auth/email', {
      json: { email: uniqueEmail() },
    });
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({
      code: 'email_failed',
      message: 'We couldn’t send the email. Try again in a bit.',
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), cause);
    log.mockRestore();
  });
});
