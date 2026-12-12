import { randomUUID } from 'node:crypto';

/**
 * Unique suffix safe across parallel workers. Domain builders MUST use this
 * (or generateUniqueName) for any created-entity name to avoid cross-worker
 * data collisions.
 */
export function generateUniqueSuffix(): string {
  return randomUUID().replace(/-/g, '').slice(0, 12);
}

export function generateUniqueName(prefix: string): string {
  return `${prefix}-${generateUniqueSuffix()}`;
}
