import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/core/observability';
import { ReporterEngineAdapter } from '../../src/reporting/adapters/reporter-engine.adapter';
import { Outbox } from '../../src/reporting/outbox';
import { startFakeReporterEngine } from '../support/fake-reporter-engine/server';
import { fakeResult, fakeTest } from '../support/fake-playwright';

describe('ReporterEngineAdapter integration (against fake reporter-engine)', () => {
  it('runs the full onBegin -> onTestEnd -> onEnd lifecycle and delivers results', async () => {
    const engine = await startFakeReporterEngine(4411);
    try {
      const outbox = new Outbox(`.artifacts/test-run-${Date.now()}/outbox.jsonl`);
      const logger = createLogger('error');
      const adapter = new ReporterEngineAdapter({
        config: { baseUrl: engine.baseUrl, username: 'admin@example.com', password: 'admin123', projectId: '1' },
        delivery: { batchSize: 20, batchIntervalMs: 60_000, maxRetries: 2, retryBackoffMs: 1 },
        outbox,
        logger,
        isStepReportingEnabled: () => false,
      });

      await adapter.onBegin({ testSuite: 'integration-suite', environment: 'dev' });
      await adapter.onTestEnd(fakeTest({ id: 'a' }), fakeResult({ status: 'passed' }));
      await adapter.onTestEnd(fakeTest({ id: 'b' }), fakeResult({ status: 'failed', error: { message: 'boom' } }));
      await adapter.onEnd({ status: 'failed' } as never);

      const paths = engine.requests.map((request) => request.path);
      assert.ok(paths.includes('/api/auth/login'));
      assert.ok(paths.includes('/api/tests/start'));
      assert.ok(paths.includes('/api/tests/batch/results'));
      assert.ok(paths.includes('/api/tests/complete'));

      const batchRequest = engine.requests.find((request) => request.path === '/api/tests/batch/results');
      const batchBody = batchRequest?.body as { results: Array<{ status: string }> };
      assert.equal(batchBody.results.length, 2);
      assert.deepEqual(batchBody.results.map((result) => result.status), ['passed', 'failed']);

      const completeRequest = engine.requests.find((request) => request.path === '/api/tests/complete');
      const completeBody = completeRequest?.body as { summary: { total: number; passed: number; failed: number } };
      assert.equal(completeBody.summary.total, 2);
      assert.equal(completeBody.summary.passed, 1);
      assert.equal(completeBody.summary.failed, 1);
    } finally {
      await engine.close();
    }
  });

  it('persists to the outbox instead of throwing when delivery fails mid-run', async () => {
    const engine = await startFakeReporterEngine(4412);
    const outboxPath = `.artifacts/test-run-${Date.now()}/outbox.jsonl`;
    const outbox = new Outbox(outboxPath);
    const logger = createLogger('error');
    const adapter = new ReporterEngineAdapter({
      config: { baseUrl: engine.baseUrl, username: 'admin@example.com', password: 'admin123', projectId: '1' },
      delivery: { batchSize: 1, batchIntervalMs: 60_000, maxRetries: 2, retryBackoffMs: 1 },
      outbox,
      logger,
      isStepReportingEnabled: () => false,
    });

    // Establish a valid executionId while the engine is up, then take it down
    // to simulate a mid-run outage — subsequent calls must degrade to the
    // outbox rather than throwing and crashing the whole test run.
    await adapter.onBegin({ testSuite: 'integration-suite', environment: 'dev' });
    await engine.close();

    await assert.doesNotReject(() => adapter.onTestEnd(fakeTest({ id: 'c' }), fakeResult({ status: 'passed' })));
    await assert.doesNotReject(() => adapter.onEnd({ status: 'passed' } as never));

    const entries = outbox.readAll();
    assert.ok(entries.length >= 2, 'expected both the batched result and the run-complete summary to be outboxed');
    assert.ok(entries.some((entry) => entry.kind === 'test-result-batch'));
    assert.ok(entries.some((entry) => entry.kind === 'run-complete'));
  });

  after(() => {
    // fake reporter engine ports are freed by their own close() calls above.
  });
});
