import { randomUUID } from 'node:crypto';

/**
 * Generates the run id once in the main process (before workers spawn) and
 * caches it on process.env so forked worker processes inherit the same value.
 * CI may pre-set RUN_ID to correlate with its own build id.
 */
export function ensureRunId(): string {
  const existing = process.env.RUN_ID;
  if (existing) {
    return existing;
  }
  const generated = `run-${Date.now()}-${randomUUID().slice(0, 8)}`;
  process.env.RUN_ID = generated;
  return generated;
}

export interface WorkerRunIdentity {
  runId: string;
  workerIndex: number;
}

export function createWorkerRunIdentity(workerIndex: number): WorkerRunIdentity {
  return { runId: ensureRunId(), workerIndex };
}

/** Fresh identifier for correlating a single test/request's logs across systems. */
export function createCorrelationId(): string {
  return randomUUID();
}
