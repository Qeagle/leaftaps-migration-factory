import { redact } from '../core/observability';

/** Redacts a reporting event/payload before it is persisted or transmitted. */
export function redactEvent<T extends object>(event: T): T {
  return redact(event);
}
