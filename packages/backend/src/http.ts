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

/**
 * What a per-address limit counts: an IPv4 address as it is, but an IPv6
 * address by its /64, since one connection has that whole block to pick from.
 */
export function ipBucket(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const front = head ? head.split(':') : [];
  const back = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - front.length - back.length;
  const groups = [...front, ...Array(Math.max(zeros, 0)).fill('0'), ...back];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
