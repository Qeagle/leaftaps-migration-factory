export interface RetryOptions {
  maxAttempts: number;
  backoffMs: number;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
}

/**
 * Bounded retry for idempotent/safe operations only (e.g. GET). Never use
 * this for POST/PATCH/business actions: retrying those can repeat a
 * side effect the application already applied.
 */
export async function retrySafeGet<T>(operation: () => Promise<T>, options: RetryOptions): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const canRetry = options.shouldRetry?.(error, attempt) ?? true;
      if (attempt === options.maxAttempts || !canRetry) {
        throw error;
      }
      await delay(options.backoffMs * attempt);
    }
  }
  throw lastError;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
