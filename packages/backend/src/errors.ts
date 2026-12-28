import type { ErrorCode } from 'shared';

export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 502,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Not found') =>
  new ApiError(404, 'not_found', what);
export const badRequest = (message: string, code: ErrorCode = 'bad_request') =>
  new ApiError(400, code, message);
