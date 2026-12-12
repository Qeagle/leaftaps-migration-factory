import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync, rmSync } from 'node:fs';
import { createFileOwnershipLedger } from '../../src/core/data';

describe('per-worker ledger file isolation', () => {
  it('keeps concurrent workers writing to separate files without interleaving', async () => {
    const runDir = path.join('.artifacts', `test-run-${Date.now()}`);
    const workerCount = 5;
    const entriesPerWorker = 20;

    await Promise.all(
      Array.from({ length: workerCount }, (_unused, workerIndex) => {
        const ledger = createFileOwnershipLedger(path.join(runDir, String(workerIndex), 'ledger.jsonl'));
        for (let i = 0; i < entriesPerWorker; i += 1) {
          ledger.record({
            domain: 'organizations',
            entityType: 'organization',
            entityId: `worker-${workerIndex}-entity-${i}`,
            testId: `test-${workerIndex}-${i}`,
          });
        }
        return Promise.resolve();
      }),
    );

    for (let workerIndex = 0; workerIndex < workerCount; workerIndex += 1) {
      const lines = readFileSync(path.join(runDir, String(workerIndex), 'ledger.jsonl'), 'utf8')
        .split('\n')
        .filter((line) => line.trim().length > 0);
      assert.equal(lines.length, entriesPerWorker);
      for (const line of lines) {
        const entry = JSON.parse(line) as { entityId: string };
        assert.ok(entry.entityId.startsWith(`worker-${workerIndex}-`), 'entries must not leak across worker ledger files');
      }
    }

    rmSync(runDir, { recursive: true, force: true });
  });
});
