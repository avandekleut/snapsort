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
  S3_FORCE_PATH_STYLE: bool.default(false),
  MAIL_TRANSPORT: z.enum(['smtp', 'ses']).default('ses'),
  MAIL_FROM: z.string().min(3),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().default(1046),
  /** If set, requests must carry it in x-origin-verify (CloudFront adds it). */
  ORIGIN_SECRET: z.string().optional(),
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
  return {
    ...c,
    appOrigin,
    /** Cookies are Secure everywhere except plain-http (localhost). */
    secureCookies: new URL(c.APP_URL).protocol === 'https:',
    allowedOrigins: new Set([
      appOrigin,
      ...c.ALLOWED_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ]),
  };
}
