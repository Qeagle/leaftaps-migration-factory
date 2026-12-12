import type { APIResponse } from '@playwright/test';
import { HttpError } from './http-error';

export interface NormalizedResponse<T = unknown> {
  status: number;
  headers: Record<string, string>;
  body: T;
}

/**
 * Reads and JSON-parses a response body without throwing on non-2xx status,
 * so negative-case tests can assert on status/body directly.
 */
export async function readJsonResponse<T = unknown>(response: APIResponse): Promise<NormalizedResponse<T>> {
  const status = response.status();
  const headers = response.headers();
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status, headers, body: body as T };
}

/** Throws a normalized HttpError for non-2xx responses; use readJsonResponse directly for negative cases. */
export async function expectSuccessJson<T = unknown>(response: APIResponse, requestUrl: string, method: string): Promise<T> {
  const normalized = await readJsonResponse<T>(response);
  if (normalized.status < 200 || normalized.status >= 300) {
    throw new HttpError({ status: normalized.status, url: requestUrl, method, body: normalized.body });
  }
  return normalized.body;
}
