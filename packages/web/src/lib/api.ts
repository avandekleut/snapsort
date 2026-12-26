import { hc } from 'hono/client';
import type { App } from 'backend';

/**
 * Something the server (or the network) refused or failed at. `unreachable`
 * means no answer at all: the backend is down or the device is offline.
 */
export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly body: unknown = null,
  ) {
    super(message);
  }
  get unreachable() {
    return this.status === 0;
  }
  get notFound() {
    return this.status === 404;
  }
}

const UNREACHABLE = "Can't reach the server. Check your connection.";

/** Plain `fetch`, but a network failure becomes an `ApiFailure` the app can show. */
export const request: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiFailure(UNREACHABLE, 0, null);
  }
};

/** The typed client: `api.api.lists.$get()` etc. (the app mounts everything under /api). */
export const client = hc<App>(
  typeof location === 'undefined' ? 'http://localhost' : location.origin,
  { fetch: request },
);
export const api = client.api;

/** The error for a response that was not OK, read from the API's error shape. */
export async function failure(res: Response): Promise<ApiFailure> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const error = (body as { error?: { code?: string; message?: string } } | null)
    ?.error;
  return new ApiFailure(
    error?.message ??
      (res.status >= 500
        ? 'Something went wrong on the server.'
        : `The server refused that (${res.status}).`),
    res.status,
    error?.code ?? null,
    body,
  );
}

/** Anything thrown becomes a message fit to show someone. */
export function messageOf(error: unknown): string {
  if (error instanceof ApiFailure) return error.message;
  return error instanceof Error ? error.message : 'Something went wrong.';
}
