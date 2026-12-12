export interface DeliveryRetryOptions {
  maxAttempts: number;
  backoffMs: number;
}

/**
 * Bounded retry for reporting delivery calls. Deliberately separate from
 * core/http's retrySafeGet (that one is documented GET-only) — reporting
 * telemetry delivery is a different concern from application business
 * actions (see docs/07-web-api-design.md).
 */
export async function retryDelivery<T>(operation: () => Promise<T>, options: DeliveryRetryOptions): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === options.maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, options.backoffMs * attempt);
      });
    }
  }
  throw lastError;
}
