import { Hono } from 'hono';
import { LIMITS, requestLinkSchema, verifyLinkSchema } from 'shared';
import type { Deps } from '../deps';
import {
  countHit,
  ensureUser,
  getEmailOwner,
  getLink,
  getUser,
  putLink,
  useLinkToAttachEmail,
  useLinkToSignIn,
} from '../db/users';
import { ApiError } from '../errors';
import { validate as http } from '../http';
import { newToken, sha256 } from '../ids';
import { endSession, startSession, type SessionEnv } from '../session';

const invalidLink = () =>
  new ApiError(
    400,
    'invalid_link',
    'This link is invalid, expired or already used',
  );

/** Uses a magic link. Signs in the owner of the email, or attaches the email to the requester. */
async function consumeLink(
  deps: Deps,
  token: string,
  attempt = 0,
): Promise<{ userId: string; email: string }> {
  const { db } = deps;
  const hash = sha256(token);
  const link = await getLink(db, hash);
  if (!link) throw invalidLink();

  const owner = await getEmailOwner(db, link.email);
  if (owner) {
    if (!(await useLinkToSignIn(db, hash))) throw invalidLink();
    return { userId: owner, email: link.email };
  }

  const requester = await ensureUser(db, link.userId);
  if (requester.email && requester.email !== link.email) throw invalidLink();
  const result = await useLinkToAttachEmail(db, hash, requester.id, link.email);
  if (result === 'attached') return { userId: requester.id, email: link.email };
  // Someone took the address between our read and the write: sign in as them instead.
  if (result === 'email_taken' && attempt < 1)
    return consumeLink(deps, token, attempt + 1);
  throw invalidLink();
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<style>body{font:16px system-ui,sans-serif;max-width:26rem;margin:4rem auto;padding:0 1rem}
button{font:inherit;padding:.6rem 1rem;border-radius:.5rem;border:0;background:#111;color:#fff}</style>
${body}</html>`;

const pageHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
};

/** Routes that don't need (or make) an anonymous session: the link itself carries the identity. */
export function linkRoutes(deps: Deps) {
  const { config } = deps;
  return (
    new Hono()
      // Opening the link only shows a button. A mail scanner that fetches the
      // link can't use it up; a person's click on the button does.
      .get('/verify', async (c) => {
        const token = c.req.query('token') ?? '';
        const link =
          token.length >= 20 ? await getLink(deps.db, sha256(token)) : null;
        const html = link
          ? page(
              'Confirm your email',
              `<h1>Continue as ${escape(link.email)}</h1>
<p>This confirms the address and signs this browser in to it.</p>
<form method="post" action="/api/auth/verify-form">
<input type="hidden" name="token" value="${escape(token)}"><button>Continue</button></form>`,
            )
          : page(
              'Link expired',
              '<h1>This link is invalid or has expired</h1><p>Ask for a new one from the app.</p>',
            );
        return c.body(html, link ? 200 : 400, pageHeaders);
      })
      // The same step for the web app to call: signs in and returns the user.
      .post('/verify', http('json', verifyLinkSchema), async (c) => {
        const { userId } = await consumeLink(deps, c.req.valid('json').token);
        await startSession(c, config, userId);
        const user = (await getUser(deps.db, userId))!;
        return c.json({ user }, 200);
      })
      // The form on the page above.
      .post('/verify-form', async (c) => {
        const form = await c.req.parseBody();
        const token = typeof form.token === 'string' ? form.token : '';
        try {
          const { userId } = await consumeLink(deps, token);
          await startSession(c, config, userId);
          return c.redirect(`${config.APP_URL}/?signed_in=1`, 303);
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          return c.body(
            page(
              'Link expired',
              '<h1>This link is invalid, expired or already used</h1><p>Ask for a new one from the app.</p>',
            ),
            400,
            pageHeaders,
          );
        }
      })
  );
}

/** Routes for the current session user. */
export function emailRoutes(deps: Deps) {
  const { db, config, mailer } = deps;
  return new Hono<SessionEnv>()
    .post('/email', http('json', requestLinkSchema), async (c) => {
      const { email } = c.req.valid('json');
      const user = await ensureUser(db, c.get('userId'));
      const owner = await getEmailOwner(db, email);
      if (!owner && user.email && user.email !== email) {
        throw new ApiError(
          409,
          'conflict',
          'This account already has a confirmed email address',
        );
      }
      const tooMany = new ApiError(
        429,
        'rate_limited',
        'Too many links requested, try again later',
      );
      if (
        (await countHit(db, `link-user:${user.id}`)) >
        LIMITS.linkRequestsPerHour
      )
        throw tooMany;
      if (
        (await countHit(db, `link-email:${email}`)) > LIMITS.linkRequestsPerHour
      )
        throw tooMany;

      const token = newToken();
      await putLink(db, sha256(token), {
        userId: user.id,
        email,
        ttl: Math.floor(Date.now() / 1000) + LIMITS.linkMinutes * 60,
      });
      const url = `${config.APP_URL}/api/auth/verify?token=${token}`;
      await mailer.send({
        to: email,
        subject: 'Your snapsort link',
        text: [
          'Open this link to confirm your email address and sign in:',
          '',
          url,
          '',
          `It works once, for ${LIMITS.linkMinutes} minutes. If you didn’t ask for it, ignore this email.`,
        ].join('\n'),
      });
      // The same answer whether or not the address already has an account.
      return c.json({ sent: true }, 202);
    })
    .post('/signout', (c) => {
      endSession(c, config);
      return c.json({ ok: true });
    });
}
