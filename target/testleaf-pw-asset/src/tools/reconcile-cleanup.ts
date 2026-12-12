import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { OwnedEntity } from '../core/data';
import { DEFAULT_ARTIFACTS_DIR } from '../core/runtime';

export type ReconcileOutcome = 'deleted' | 'already-gone' | 'skipped-unknown-domain' | 'failed';

export interface ReconcileResult {
  entity: OwnedEntity;
  outcome: ReconcileOutcome;
  detail?: string;
}

/** Deletes (or confirms gone) one owned entity of a single domain. */
export type EntityReconciler = (entity: OwnedEntity) => Promise<Omit<ReconcileResult, 'entity'>>;

export interface ReconcilerSet {
  /** Keyed by OwnedEntity.domain (e.g. 'organizations'). */
  reconcilers: Record<string, EntityReconciler>;
  dispose?: () => Promise<void>;
}

export interface ReconcileCleanupOptions {
  runId: string;
  artifactsDir?: string;
  /** Called only when the run recorded owned entities (so no login happens for an empty ledger). */
  createReconcilers: () => Promise<ReconcilerSet>;
}

export function findLedgerFiles(runDir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(runDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const ledgerPath = path.join(runDir, entry.name, 'ledger.jsonl');
    if (existsSync(ledgerPath)) {
      files.push(ledgerPath);
    }
  }
  return files;
}

export function readLedgerEntities(ledgerPath: string): OwnedEntity[] {
  return readFileSync(ledgerPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as OwnedEntity);
}

/**
 * Retries cleanup only for explicitly owned entities recorded in the
 * per-worker ledgers of a given run (`.artifacts/<run-id>/<job>/ledger.jsonl`).
 * Never guesses at entities it didn't create a record for. Resolves true when
 * no entity failed to reconcile.
 */
export async function reconcileCleanup(options: ReconcileCleanupOptions): Promise<boolean> {
  const runDir = path.join(options.artifactsDir ?? DEFAULT_ARTIFACTS_DIR, options.runId);
  if (!existsSync(runDir)) {
    console.error(`[reconcile-cleanup] run directory not found: ${runDir}`);
    return false;
  }

  const entities = findLedgerFiles(runDir).flatMap(readLedgerEntities);
  if (entities.length === 0) {
    console.log('[reconcile-cleanup] no owned entities recorded for this run');
    return true;
  }

  const { reconcilers, dispose } = await options.createReconcilers();
  const results: ReconcileResult[] = [];
  try {
    for (const entity of entities) {
      const reconciler = reconcilers[entity.domain];
      if (!reconciler) {
        results.push({ entity, outcome: 'skipped-unknown-domain' });
        continue;
      }
      try {
        results.push({ entity, ...(await reconciler(entity)) });
      } catch (error) {
        results.push({ entity, outcome: 'failed', detail: error instanceof Error ? error.message : String(error) });
      }
    }
  } finally {
    await dispose?.();
  }

  for (const result of results) {
    const detail = result.detail ? ` (${result.detail})` : '';
    console.log(`[reconcile-cleanup] ${result.entity.domain}/${result.entity.entityId}: ${result.outcome}${detail}`);
  }

  return !results.some((result) => result.outcome === 'failed');
}
