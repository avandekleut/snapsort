import { zValidator } from '@hono/zod-validator';
import type { Context, ValidationTargets } from 'hono';
import type { ZodType } from 'zod';
import { ApiError } from './errors';

/** zValidator that reports problems in the API's error shape. */
export function validate<
  T extends ZodType,
  Target extends keyof ValidationTargets,
>(target: Target, schema: T) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      const message = result.error.issues
        .map((i) => `${i.path.join('.') || target}: ${i.message}`)
        .join('; ');
      throw new ApiError(400, 'bad_request', message);
    }
  });
}

/**
 * The caller's IP address, for rate limits. In production a CloudFront function
 * on `/api/*` sets `x-viewer-ip` (replacing anything the client sent), and only
 * CloudFront can reach the Lambda. Without it (local development) everyone
 * counts as one caller.
 */
export const clientIp = (c: Context): string =>
  c.req.header('x-viewer-ip') ?? 'unknown';
