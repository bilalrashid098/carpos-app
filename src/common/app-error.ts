import type { ErrorCode } from '../contract';

/** One error type for the API. `code` is a shared contract code, or null for a generic failure. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode | null;

  constructor(status: number, code: ErrorCode | null, message?: string) {
    super(message ?? code ?? 'Error');
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export function unauthorized(): AppError {
  return new AppError(401, null, 'Unauthorized');
}

export function forbidden(): AppError {
  return new AppError(403, null, 'Forbidden');
}

export function notFound(): AppError {
  return new AppError(404, null, 'Not found');
}
