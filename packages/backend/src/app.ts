import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Config } from './config';
import type { Deps } from './deps';
import { ApiError } from './errors';
import { getUser } from './db/users';
import { suppressingMailer } from './mail-suppression';
import { emailRoutes, linkRoutes } from './routes/auth';
import { devRoutes } from './routes/dev';
import { imageRoutes } from './routes/images';
import { joinRoutes } from './routes/join';
import { peopleRoutes } from './routes/people';
import { mailingRoutes, stopRoutes } from './routes/mailing';
import { listRoutes } from './routes/lists';
import { meRoutes } from './routes/me';
import { rankingRoutes } from './routes/ranking';
import { resultsRoutes } from './routes/results';
import { endSession, sessionMiddleware, type SessionEnv } from './session';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The app's own origins, plus (local development only) the host the request was made to. */
export function originAllowed(
  config: Config,
  origin: string,
  host: string | undefined,
): boolean {
  if (config.allowedOrigins.has(origin)) return true;
  if (!config.allowRequestHost || !host) return false;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && url.host === host;
  } catch {
    return false;
  }
}

export function createApp(given: Deps) {
  // No route can email an address that bounced or complained.
  const deps = { ...given, mailer: suppressingMailer(given.db, given.mailer) };
  const { config } = deps;
  const session = sessionMiddleware(config);

  // Reading never makes a user: a guest appears on the first write that needs one.
  const authed = new Hono<SessionEnv>()
    .use('*', session)
    .get('/me', async (c) => {
      const id = c.get('sessionUserId');
      const user = id ? await getUser(deps.db, id) : null;
      // A cookie whose account was deleted: forget it rather than bring the
      // account back empty. The next write makes a fresh guest.
      if (id && !user) endSession(c, config);
      return c.json({ user });
    })
    .route('/me', meRoutes(deps))
    .route('/auth', emailRoutes(deps))
    .route('/lists', listRoutes(deps))
    .route('/lists', rankingRoutes(deps))
    .route('/lists', imageRoutes(deps))
    .route('/lists', peopleRoutes(deps))
    .route('/lists', resultsRoutes(deps))
    .route('/lists', mailingRoutes(deps))
    .route('/join', joinRoutes(deps));
  // Made-up test data: not mounted at all (so a plain 404) unless the entry asks for it.
  if (deps.devTools) authed.route('/lists', devRoutes(deps));

  const app = new Hono()
    .use('*', async (c, next) => {
      // Only CloudFront should reach the Lambda URL: it adds this secret header.
      if (config.ORIGIN_SECRET) {
        const given = Buffer.from(c.req.header('x-origin-verify') ?? '');
        const want = Buffer.from(config.ORIGIN_SECRET);
        if (given.length !== want.length || !timingSafeEqual(given, want)) {
          throw new ApiError(403, 'forbidden', 'Forbidden');
        }
      }
      await next();
    })
    .use('/api/*', async (c, next) => {
      // Changes only from our own pages (the cookie is SameSite=Lax as well).
      const origin = c.req.header('origin');
      if (
        !SAFE_METHODS.has(c.req.method) &&
        origin &&
        !originAllowed(
          config,
          origin,
          // Behind the dev proxy the Host is rewritten; it passes the original on.
          (config.allowRequestHost && c.req.header('x-forwarded-host')) ||
            c.req.header('host'),
        )
      ) {
        throw new ApiError(403, 'forbidden', 'Cross-site request refused');
      }
      await next();
      c.header('Cache-Control', 'no-store');
      c.header('X-Content-Type-Options', 'nosniff');
    })
    .get('/api/health', (c) => c.json({ ok: true }))
    .route('/api/auth', linkRoutes(deps))
    .route('/api/mail', stopRoutes(deps))
    .route('/api', authed);

  if (deps.serveImages) {
    app.get('/img/*', async (c) => {
      const key = c.req.path.slice(1);
      if (!key.startsWith('img/lists/') || key.includes('..'))
        return c.notFound();
      const object = await deps.storage.read(key);
      if (!object) return c.notFound();
      return c.body(object.body, 200, {
        'Content-Type': object.contentType ?? 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        ...(object.length !== undefined
          ? { 'Content-Length': String(object.length) }
          : {}),
      });
    });
  }

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json(
        { error: { code: error.code, message: error.message } },
        error.status,
      );
    }
    if (error instanceof HTTPException) return error.getResponse();
    console.error(error);
    return c.json(
      { error: { code: 'bad_request', message: 'Something went wrong' } },
      500,
    );
  });
  return app;
}

export type App = ReturnType<typeof createApp>;
