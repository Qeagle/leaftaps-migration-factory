import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { describe, it, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { OwnedEntity } from '../../src/core/data';
import { createFileOwnershipLedger } from '../../src/core/data';
import { findLedgerFiles, reconcileCleanup } from '../../src/tools';
import type { EntityReconciler } from '../../src/tools';

const artifactsDir = mkdtempSync(path.join(tmpdir(), 'pw-asset-reconcile-'));

function entity(domain: string, entityId: string): OwnedEntity {
  return { domain, entityType: domain.replace(/s$/, ''), entityId, testId: `test-${entityId}` };
}

/** Writes each worker's entities to `<artifactsDir>/<runId>/<worker>/ledger.jsonl` the way the base fixture does. */
function recordRun(runId: string, workers: OwnedEntity[][]): void {
  workers.forEach((entities, workerIndex) => {
    const ledger = createFileOwnershipLedger(path.join(artifactsDir, runId, String(workerIndex), 'ledger.jsonl'));
    for (const owned of entities) {
      ledger.record(owned);
    }
  });
}

after(() => {
  rmSync(artifactsDir, { recursive: true, force: true });
});

describe('findLedgerFiles', () => {
  it('finds one ledger per worker directory and ignores everything else', () => {
    recordRun('layout-run', [[entity('organizations', 'o1')], [entity('users', 'u1')]]);
    mkdirSync(path.join(artifactsDir, 'layout-run', 'worker-without-ledger'));
    writeFileSync(path.join(artifactsDir, 'layout-run', 'report.jsonl'), '');

    const files = findLedgerFiles(path.join(artifactsDir, 'layout-run')).map((file) => path.relative(artifactsDir, file)).sort();
    assert.deepEqual(files, [path.join('layout-run', '0', 'ledger.jsonl'), path.join('layout-run', '1', 'ledger.jsonl')]);
  });
});

describe('reconcileCleanup', () => {
  let logged: string[];

  beforeEach(() => {
    logged = [];
    mock.method(console, 'log', (line: string) => logged.push(line));
    mock.method(console, 'error', (line: string) => logged.push(line));
  });

  afterEach(() => mock.restoreAll());

  it('fails when the run directory does not exist', async () => {
    const result = await reconcileCleanup({ runId: 'missing', artifactsDir, createReconcilers: async () => assert.fail('must not log in') });
    assert.equal(result, false);
    assert.match(logged.join('\n'), /run directory not found/);
  });

  it('succeeds without logging in when the run owned no entities', async () => {
    mkdirSync(path.join(artifactsDir, 'empty-run', '0'), { recursive: true });
    const result = await reconcileCleanup({ runId: 'empty-run', artifactsDir, createReconcilers: async () => assert.fail('must not log in') });
    assert.equal(result, true);
  });

  it('dispatches every owned entity across all workers to its domain reconciler', async () => {
    recordRun('clean-run', [[entity('organizations', 'o1'), entity('users', 'u1')], [entity('organizations', 'o2')]]);
    const seen: string[] = [];
    const reconciler: EntityReconciler = async (owned) => {
      seen.push(`${owned.domain}/${owned.entityId}`);
      return { outcome: owned.entityId === 'o2' ? 'already-gone' : 'deleted' };
    };

    const result = await reconcileCleanup({
      runId: 'clean-run',
      artifactsDir,
      createReconcilers: async () => ({ reconcilers: { organizations: reconciler, users: reconciler } }),
    });

    assert.equal(result, true);
    assert.deepEqual(seen.sort(), ['organizations/o1', 'organizations/o2', 'users/u1']);
    assert.ok(logged.includes('[reconcile-cleanup] organizations/o2: already-gone'));
  });

  it('skips unknown domains, keeps going after a failure, reports false and always disposes', async () => {
    recordRun('failing-run', [[entity('organizations', 'bad'), entity('leads', 'v1'), entity('organizations', 'good')]]);
    let disposed = false;

    const result = await reconcileCleanup({
      runId: 'failing-run',
      artifactsDir,
      createReconcilers: async () => ({
        reconcilers: {
          organizations: async (owned) => {
            if (owned.entityId === 'bad') {
              throw new Error('DELETE returned 500');
            }
            return { outcome: 'deleted' };
          },
        },
        dispose: async () => {
          disposed = true;
        },
      }),
    });

    assert.equal(result, false);
    assert.equal(disposed, true);
    assert.ok(logged.includes('[reconcile-cleanup] organizations/bad: failed (DELETE returned 500)'));
    assert.ok(logged.includes('[reconcile-cleanup] leads/v1: skipped-unknown-domain'));
    assert.ok(logged.includes('[reconcile-cleanup] organizations/good: deleted'));
  });
});
