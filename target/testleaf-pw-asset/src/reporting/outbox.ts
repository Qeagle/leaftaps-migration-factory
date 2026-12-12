import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Reporter Engine endpoint each outbox kind was originally sent to. The
 * payload is that request's exact body, so replay resends it unchanged.
 */
export const OUTBOX_ENDPOINTS = {
  'test-result-batch': '/tests/batch/results',
  'test-step': '/tests/step',
  'run-complete': '/tests/complete',
} as const;

export type OutboxKind = keyof typeof OUTBOX_ENDPOINTS;

export interface OutboxEntry {
  /** An OutboxKind; typed as string because entries are read back from disk. */
  kind: string;
  payload: unknown;
  failedAt: string;
  reason: string;
}

/**
 * Single per-run file (Playwright's Reporter runs once in the main process,
 * unlike the per-worker data ledger) at `.artifacts/<run>/outbox.jsonl`.
 * Holds reporting events that couldn't be delivered after bounded retries so
 * `pw-asset replay-reporting` can resubmit them later — never silently dropped.
 */
export class Outbox {
  constructor(private readonly filePath: string) {
    mkdirSync(dirname(filePath), { recursive: true });
  }

  append(entry: OutboxEntry): void {
    appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8');
  }

  readAll(): OutboxEntry[] {
    if (!existsSync(this.filePath)) {
      return [];
    }
    return readFileSync(this.filePath, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as OutboxEntry);
  }

  /**
   * Atomically replaces the contents (write, then rename), e.g. to drop entries
   * replay has delivered. Only safe once the run writing this outbox has ended.
   */
  replaceAll(entries: OutboxEntry[]): void {
    const tempPath = `${this.filePath}.tmp`;
    writeFileSync(tempPath, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''), 'utf8');
    renameSync(tempPath, this.filePath);
  }
}
