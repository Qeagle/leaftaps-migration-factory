import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface OwnedEntity {
  domain: string;
  entityType: string;
  entityId: string;
  testId: string;
  cleanupHint?: string;
}

export interface OwnershipLedger {
  record(entity: OwnedEntity): void;
}

/**
 * Appends one JSON line per owned entity to a per-worker ledger file at
 * `.artifacts/<run>/<job>/ledger.jsonl`. Never a single shared mutable file
 * across workers — each worker process
 * gets its own ledger instance bound to its own file path.
 */
export function createFileOwnershipLedger(ledgerFilePath: string): OwnershipLedger {
  mkdirSync(dirname(ledgerFilePath), { recursive: true });
  return {
    record(entity: OwnedEntity): void {
      const line = JSON.stringify({ ...entity, createdAt: new Date().toISOString() });
      appendFileSync(ledgerFilePath, `${line}\n`, 'utf8');
    },
  };
}
