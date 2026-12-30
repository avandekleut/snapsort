import { Hono } from 'hono';
import {
  LIMITS,
  requestLinkSchema,
  verifyCodeSchema,
  verifyLinkSchema,
} from 'shared';
import type { Config } from '../config';
import type { Deps } from '../deps';
import {
  countHit,
  ensureUser,
  getEmailOwner,
  countCodeAttempt,
  getLink,
  getLinkOfBinder,
  type LinkRow,
  getUser,
  putLink,
  useLinkToAttachEmail,
  useLinkToSignIn,
} from '../db/users';
import { mergeAnonymousUser, type MergeResult } from '../db/merge';
import { signInEmail } from '../email/templates';
import { claimEmailInvites } from '../linked-invites';
import {
  SUPPRESSED_MESSAGE,
  SuppressedAddressError,
} from '../mail-suppression';
import { ApiError } from '../errors';
import { validate as http } from '../http';
import { hmac, newCode, newToken, safeEqual, sha256 } from '../ids';
import {
  clearBinder,
  readSessionUserId,
  endSession,
  guestUserId,
  readBinder,
  setBinder,
  startSession,
  type SessionEnv,
} from '../session';

const noMerge: MergeResult = { lists: 0, left: 0 };

const invalidLink = () =>
  new ApiError(
    400,
    'invalid_link',
    'This link is invalid, expired or already used',
  );

const wrongBrowser = () =>
  new ApiError(
    403,
    'wrong_browser',
    'This link only works in the browser where you asked for it. Enter the code from the email there instead',
  );

const invalidCode = () =>
  new ApiError(
    400,
    'invalid_link',
    'That code is wrong, or the link is expired, used or locked. Check the code, or ask for a new link',
  );

/** Too many wrong codes: the link (and its code) are dead. */
const isLocked = (link: LinkRow) =>
  (link.attempts ?? 0) >= LIMITS.linkCodeAttempts;

/** Is this the browser that asked for the link? */
const isRequester = (link: LinkRow, binder: string | undefined) =>
  !!binder && !!link.binderHash && safeEqual(sha256(binder), link.binderHash);

const codeHash = (config: Config, linkHash: string, code: string) =>
  hmac(config.SESSION_SECRET, `${linkHash}:${code}`);

/** Uses a magic link. Signs in the owner of the email, or attaches the email to the requester. */
async function finishLink(
  deps: Deps,
  hash: string,
  link: LinkRow,
  currentUserId: string | null,
  attempt = 0,
): Promise<{ userId: string; email: string; merged?: MergeResult }> {
  const { db } = deps;
  const owner = await getEmailOwner(db, link.email);
  if (owner) {
    // Carry over what this browser's anonymous user made, before the link is
    // used up: if the merge fails the link still works for a retry, and a
    // second run only finishes what the first started.
    const merged = await mergeCurrentUser(deps, currentUserId, owner);
    if (!(await useLinkToSignIn(db, hash))) throw invalidLink();
    return { userId: owner, email: link.email, ...(merged ? { merged } : {}) };
  }

  const requester = await ensureUser(db, link.userId);
  if (requester.email && requester.email !== link.email) throw invalidLink();
  const result = await useLinkToAttachEmail(db, hash, requester.id, link.email);
  if (result === 'attached') return { userId: requester.id, email: link.email };
  // Someone took the address between our read and the write: sign in as them instead.
  if (result === 'email_taken' && attempt < 1)
    return finishLink(deps, hash, link, currentUserId, attempt + 1);
  throw invalidLink();
}

/**
 * Moves the browser's anonymous user's lists to the account it signs in as.
 * Nothing moves if the browser has no user, the same user, or one with an email.
 */
async function mergeCurrentUser(
  deps: Deps,
  currentUserId: string | null,
  ownerId: string,
): Promise<MergeResult | null> {
  if (!currentUserId || currentUserId === ownerId) return null;
  const current = await getUser(deps.db, currentUserId);
  if (!current || current.email) return null;
  return mergeAnonymousUser(deps.db, current.id, ownerId, LIMITS.listsPerUser);
}

/** The link path: only the browser that asked for the link can use it. */
async function consumeLink(
  deps: Deps,
  token: string,
  binder: string | undefined,
  currentUserId: string | null,
) {
  const hash = sha256(token);
  const link = await getLink(deps.db, hash);
  if (!link || isLocked(link)) throw invalidLink();
  if (!isRequester(link, binder)) throw wrongBrowser();
  return finishLink(deps, hash, link, currentUserId);
}

/** The code path: the requesting browser types the code from the email. */
async function consumeCode(
  deps: Deps,
  code: string,
  binder: string | undefined,
  currentUserId: string | null,
) {
  if (!binder) throw invalidCode();
  const latest = await getLinkOfBinder(deps.db, sha256(binder));
  if (!latest) throw invalidCode();
  // Count the guess first, so parallel guesses can't beat the limit.
  const link = await countCodeAttempt(
    deps.db,
    latest.hash,
    LIMITS.linkCodeAttempts,
  );
  if (!link || !isRequester(link, binder)) throw invalidCode();
  if (!safeEqual(codeHash(deps.config, latest.hash, code), link.codeHash))
    throw invalidCode();
  return finishLink(deps, latest.hash, link, currentUserId);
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
        const found =
          token.length >= 20 ? await getLink(deps.db, sha256(token)) : null;
        const link = found && !isLocked(found) ? found : null;
        // Another browser or device: nothing to click, and nothing is used up.
        // The address isn't shown here, and the code is never on this page.
        if (link && !isRequester(link, readBinder(c, config)))
          return c.body(
            page(
              'Open this in the browser you asked from',
              `<h1>Wrong browser</h1>
<p>This link only works in the browser where you asked for it, and this isn’t it.</p>
<p>Go back to that browser and type the 8-digit code from the email there. If you didn’t ask for a link, ignore the email: nothing has been changed.</p>`,
            ),
            403,
            pageHeaders,
          );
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
        const { userId, merged } = await consumeLink(
          deps,
          c.req.valid('json').token,
          readBinder(c, config),
          await readSessionUserId(c, config),
        );
        await startSession(c, config, userId);
        clearBinder(c, config);
        const user = (await getUser(deps.db, userId))!;
        await claimEmailInvites(deps.db, userId, user.email);
        return c.json({ user, merged: merged ?? noMerge }, 200);
      })
      // The other-device path: the browser that asked types the code from the email.
      .post('/code', http('json', verifyCodeSchema), async (c) => {
        const { userId, merged } = await consumeCode(
          deps,
          c.req.valid('json').code,
          readBinder(c, config),
          await readSessionUserId(c, config),
        );
        await startSession(c, config, userId);
        clearBinder(c, config);
        const user = (await getUser(deps.db, userId))!;
        await claimEmailInvites(deps.db, userId, user.email);
        return c.json({ user, merged: merged ?? noMerge }, 200);
      })
      // The form on the page above.
      .post('/verify-form', async (c) => {
        const form = await c.req.parseBody();
        const token = typeof form.token === 'string' ? form.token : '';
        try {
          const { userId, merged } = await consumeLink(
            deps,
            token,
            readBinder(c, config),
            await readSessionUserId(c, config),
          );
          await startSession(c, config, userId);
          clearBinder(c, config);
          await claimEmailInvites(
            deps.db,
            userId,
            (await getUser(deps.db, userId))?.email,
          );
          const { lists, left } = merged ?? noMerge;
          return c.redirect(
            `${config.APP_URL}/?signed_in=1&merged=${lists}&left=${left}`,
            303,
          );
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          if (error.code === 'wrong_browser')
            return c.body(
              page(
                'Open this in the browser you asked from',
                '<h1>Wrong browser</h1><p>This link only works in the browser where you asked for it. Go back there and type the 8-digit code from the email.</p>',
              ),
              403,
              pageHeaders,
            );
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
      const user = await ensureUser(db, await guestUserId(c, config, db));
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
      const hash = sha256(token);
      const code = newCode();
      // Bind the link to this browser: the cookie stays here, only its hash is stored.
      const binder = setBinder(c, config);
      await putLink(db, hash, {
        userId: user.id,
        email,
        ttl: Math.floor(Date.now() / 1000) + LIMITS.linkMinutes * 60,
        binderHash: sha256(binder),
        codeHash: codeHash(config, hash, code),
      });
      const url = `${config.APP_URL}/api/auth/verify?token=${token}`;
      try {
        await mailer.send({
          to: email,
          ...signInEmail({
            appUrl: config.APP_URL,
            url,
            code,
            minutes: LIMITS.linkMinutes,
          }),
        });
      } catch (error) {
        if (error instanceof SuppressedAddressError)
          throw new ApiError(422, 'email_failed', SUPPRESSED_MESSAGE);
        // The real cause (SES MessageRejected, a bad sender, a network error)
        // goes to the log; the person only learns that the email didn't go.
        console.error('Sign-in email failed to send', error);
        throw new ApiError(
          502,
          'email_failed',
          'We couldn’t send the email. Try again in a bit.',
        );
      }
      // The same answer whether or not the address already has an account.
      return c.json({ sent: true }, 202);
    })
    .post('/signout', (c) => {
      endSession(c, config);
      return c.json({ ok: true });
    });
}
