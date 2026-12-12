/** Normalized HTTP error preserving status/body so negative cases can assert on them. */
export class HttpError extends Error {
  readonly status: number;
  readonly url: string;
  readonly method: string;
  readonly body: unknown;

  constructor(params: { status: number; url: string; method: string; body: unknown; message?: string }) {
    super(params.message ?? `HTTP ${params.status} ${params.method} ${params.url}`);
    this.name = 'HttpError';
    this.status = params.status;
    this.url = params.url;
    this.method = params.method;
    this.body = params.body;
  }
}

export function isHttpError(error: unknown): error is HttpError {
  return error instanceof HttpError;
}
