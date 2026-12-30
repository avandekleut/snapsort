import { LIMITS } from 'shared';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  /** The public origin of the site, as people open it (one origin for site, /api and /img). */
  APP_URL: z.url(),
  /** Signs the session cookie. At least 32 random characters. */
  SESSION_SECRET: z.string().min(32),
  TABLE_NAME: z.string().min(1),
  IMAGE_BUCKET: z.string().min(1),
  AWS_REGION: z.string().default('us-east-1'),
  /** Set for DynamoDB Local. */
  DYNAMODB_ENDPOINT: z.string().optional(),
  /** Set for MinIO. */
  S3_ENDPOINT: z.string().optional(),
  /** The S3 address the browser uploads to, if it differs from S3_ENDPOINT. */
  S3_PUBLIC_ENDPOINT: z.string().optional(),
  /**
   * Local dev only: a path on the site (such as /s3) that the dev server
   * proxies to S3_ENDPOINT. Upload URLs become this path, so a phone that
   * can't reach MinIO on localhost can still upload.
   */
  S3_PUBLIC_PATH: z
    .string()
    .regex(/^\/[A-Za-z0-9_-]+$/)
    .optional(),
  S3_FORCE_PATH_STYLE: bool.default(false),
  MAIL_TRANSPORT: z.enum(['smtp', 'ses']).default('ses'),
  MAIL_FROM: z.string().min(3),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().default(1046),
  /** If set, requests must carry it in x-origin-verify (CloudFront adds it). */
  ORIGIN_SECRET: z.string().optional(),
  /** New guest users one IP address may get in an hour. */
  GUESTS_PER_HOUR: z.coerce
    .number()
    .int()
    .positive()
    .default(LIMITS.guestsPerIpHour),
  /** Extra browser origins allowed to make changes, comma separated. */
  ALLOWED_ORIGINS: z.string().default(''),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined>) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Bad configuration: ${problems}`);
  }
  const c = parsed.data;
  const appOrigin = new URL(c.APP_URL).origin;
  const secure = new URL(c.APP_URL).protocol === 'https:';
  return {
    ...c,
    appOrigin,
    /**
     * Cookies are Secure (and `__Host-`) whenever the site is https. A plain
     * http APP_URL means local development, where the browser may use any
     * address (localhost, or a LAN IP on a phone) and cookies must still stick.
     */
    secureCookies: secure,
    /**
     * Local development only (plain-http APP_URL): a change is also accepted
     * when its `Origin` is the address the request itself was made to, so a
     * phone using http://192.168.x.x:5183 works. Never on an https site.
     */
    allowRequestHost: !secure,
    allowedOrigins: new Set([
      appOrigin,
      ...c.ALLOWED_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ]),
  };
}
