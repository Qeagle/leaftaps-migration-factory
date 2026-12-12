const SENSITIVE_KEY_PATTERN = /(password|secret|token|authorization|apikey|api_key|cookie)/i;

/**
 * Recursively masks values of object keys that look sensitive. Used before
 * anything is logged or persisted/transmitted.
 */
export function redact<T>(value: T): T {
  return redactValue(value) as T;
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : redactValue(entryValue);
    }
    return result;
  }
  return value;
}
