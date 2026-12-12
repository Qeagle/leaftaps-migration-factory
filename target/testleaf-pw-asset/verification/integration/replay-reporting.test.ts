import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { FullResult } from '@playwright/test/reporter';
import { parseArgs } from '../../src/cli/args';
import { replayReporting } from '../../src/cli/replay-reporting';
import { createLogger } from '../../src/core/observability';
import { ReporterEngineAdapter } from '../../src/reporting/adapters/reporter-engine.adapter';
import { Outbox } from '../../src/reporting/outbox';
import type { OutboxEntry } from '../../src/reporting/outbox';
import type { FakeReporterEngineHandle, RecordedRequest } from '../support/fake-reporter-engine/server';
import { startFakeReporterEngine } from '../support/fake-reporter-engine/server';
import { fakeResult, fakeStep, fakeTest } from '../support/fake-playwright';

const ENV_KEYS = ['REPORTING_MODE', 'REPORTER_ENGINE_BASE_URL', 'REPORTER_ENGINE_USERNAME', 'REPORTER_ENGINE_PASSWORD'] as const;
const RUN_SCOPED_ENDPOINTS = ['/api/tests/batch/results', '/api/tests/step', '/api/tests/complete'];
const artifactsDir = mkdtempSync(path.join(tmpdir(), 'pw-asset-replay-'));

function entry(kind: string, payload: unknown): OutboxEntry {
  return { kind, payload, failedAt: '2026-09-18T00:00:00.000Z', reason: 'Error: fetch failed' };
}

function writeOutbox(runId: string, entries: OutboxEntry[]): void {
  const outbox = new Outbox(path.join(artifactsDir, runId, 'outbox.jsonl'));
  for (const item of entries) {
    outbox.append(item);
  }
}

function withoutLogin(requests: RecordedRequest[]): Array<[string, unknown]> {
  return requests.filter((request) => request.path !== '/api/auth/login').map((request) => [request.path, request.body]);
}

/**
 * Runs the adapter through a run whose results, steps and completion all fail
 * to deliver after onBegin succeeded. Returns the run's outbox and the
 * requests that failed, in order.
 */
async function recordOutage(engine: FakeReporterEngineHandle, runId: string): Promise<{ outbox: Outbox; failed: Array<[string, unknown]> }> {
  const outbox = new Outbox(path.join(artifactsDir, runId, 'outbox.jsonl'));
  const adapter = new ReporterEngineAdapter({
    config: { baseUrl: engine.baseUrl, username: 'admin@example.com', password: 'admin123', projectId: '1' },
    delivery: { batchSize: 20, batchIntervalMs: 60_000, maxRetries: 1, retryBackoffMs: 1 },
    outbox,
    logger: createLogger('error'),
    isStepReportingEnabled: () => true,
  });
  await adapter.onBegin({ testSuite: 'suite', environment: 'dev' });
  for (const endpoint of RUN_SCOPED_ENDPOINTS) {
    engine.setFailure(endpoint, 503);
  }
  engine.requests.length = 0;
  await adapter.onTestEnd(fakeTest({ id: 'a' }), fakeResult({ steps: [fakeStep({ title: 'Given x', duration: 12 })] }));
  await adapter.onTestEnd(fakeTest({ id: 'b' }), fakeResult({ status: 'failed', error: { message: 'boom' } }));
  await adapter.onEnd({ status: 'failed' } as FullResult);

  for (const endpoint of RUN_SCOPED_ENDPOINTS) {
    engine.setFailure(endpoint, undefined);
  }
  const failed = withoutLogin(engine.requests);
  engine.requests.length = 0;
  return { outbox, failed };
}

function replay(runId: string): Promise<number> {
  return replayReporting(parseArgs([runId, '--artifacts-dir', artifactsDir]));
}

describe('replay-reporting (against fake reporter-engine)', () => {
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
  let engine: FakeReporterEngineHandle;
  let printed: string;

  before(async () => {
    engine = await startFakeReporterEngine(0);
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    Object.assign(process.env, {
      REPORTING_MODE: 'remote',
      REPORTER_ENGINE_BASE_URL: engine.baseUrl,
      REPORTER_ENGINE_USERNAME: 'admin@example.com',
      REPORTER_ENGINE_PASSWORD: 'admin123',
    });
  });

  after(async () => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    await engine.close();
    rmSync(artifactsDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    engine.requests.length = 0;
    printed = '';
    for (const method of ['log', 'warn', 'error'] as const) {
      mock.method(console, method, (line: string) => {
        printed += `${line}\n`;
      });
    }
  });

  afterEach(() => {
    mock.restoreAll();
    for (const endpoint of RUN_SCOPED_ENDPOINTS) {
      engine.setFailure(endpoint, undefined);
    }
    process.env.REPORTER_ENGINE_PASSWORD = 'admin123';
  });

  it('resends exactly the requests that failed during an outage, attributed to the original run', async () => {
    const { outbox, failed } = await recordOutage(engine, 'outage-run');
    assert.deepEqual(failed.map(([requestPath]) => requestPath), ['/api/tests/step', '/api/tests/batch/results', '/api/tests/complete']);
    assert.deepEqual(outbox.readAll().map((item) => item.kind), ['test-step', 'test-result-batch', 'run-complete']);

    assert.equal(await replay('outage-run'), 0, printed);

    assert.deepEqual(withoutLogin(engine.requests), failed);
    const runIds = new Set(failed.map(([, body]) => {
      const { executionId, reportId } = body as { executionId?: string; reportId?: string };
      return executionId ?? reportId;
    }));
    assert.equal(runIds.size, 1, 'every replayed call belongs to the original run');
    assert.match(printed, /replayed 3\/3 entries \(0 still failing, 0 left in the outbox\)/);
  });

  it('removes delivered entries, so replaying again sends nothing twice', async () => {
    const { outbox } = await recordOutage(engine, 'replayed-twice');
    assert.equal(await replay('replayed-twice'), 0, printed);
    assert.deepEqual(outbox.readAll(), []);

    engine.requests.length = 0;
    assert.equal(await replay('replayed-twice'), 0);
    assert.deepEqual(engine.requests, []);
    assert.match(printed, /outbox is empty/);
  });

  it('keeps only what still fails, then delivers just that once the failure is fixed', async () => {
    const { outbox, failed } = await recordOutage(engine, 'partial-run');
    engine.setFailure('/api/tests/step', 500);

    assert.equal(await replay('partial-run'), 1);
    assert.match(printed, /failed to replay test-step \(originally failed: Error: Reporter Engine POST \/tests\/step failed with status 503\): status 500/);
    assert.match(printed, /replayed 2\/3 entries \(1 still failing, 1 left in the outbox\)/);
    assert.deepEqual(outbox.readAll().map((item) => item.kind), ['test-step']);

    engine.setFailure('/api/tests/step', undefined);
    engine.requests.length = 0;
    assert.equal(await replay('partial-run'), 0, printed);
    assert.deepEqual(withoutLogin(engine.requests), failed.filter(([requestPath]) => requestPath === '/api/tests/step'));
    assert.deepEqual(outbox.readAll(), []);
  });

  it('skips entries it cannot attribute to a run (1.0.0 outboxes) or does not recognize', async () => {
    writeOutbox('legacy-run', [
      entry('test-result', { testName: 'a', status: 'passed' }),
      entry('test-step', { testName: 'a', stepName: 'Given x', durationMs: 3 }),
      entry('run-complete', { total: 1, passed: 1 }),
    ]);

    assert.equal(await replay('legacy-run'), 0);
    assert.deepEqual(withoutLogin(engine.requests), []);
    assert.match(printed, /unknown outbox entry kind "test-result", skipping/);
    assert.match(printed, /test-step entry has no executionId\/reportId .* skipping/);
    assert.match(printed, /run-complete entry has no executionId\/reportId .* skipping/);
    assert.match(printed, /replayed 0\/3 entries \(0 still failing, 3 left in the outbox\)/);
    assert.equal(new Outbox(path.join(artifactsDir, 'legacy-run', 'outbox.jsonl')).readAll().length, 3, 'skipped entries are kept, not dropped');
  });

  it('is a successful no-op when the run has no outbox or an empty one', async () => {
    assert.equal(await replay('never-outboxed'), 0);
    assert.match(printed, /no outbox found for run never-outboxed/);

    mkdirSync(path.join(artifactsDir, 'empty-outbox'), { recursive: true });
    writeFileSync(path.join(artifactsDir, 'empty-outbox', 'outbox.jsonl'), '');
    assert.equal(await replay('empty-outbox'), 0);
    assert.match(printed, /outbox is empty/);
    assert.equal(engine.requests.length, 0, 'no login without anything to replay');
  });

  it('fails loudly on bad Reporter Engine credentials', async () => {
    process.env.REPORTER_ENGINE_PASSWORD = 'wrong';
    writeOutbox('replay-bad-login', [entry('run-complete', { executionId: 'e-1', summary: {} })]);
    await assert.rejects(
      () => replay('replay-bad-login'),
      /Reporter Engine login failed: Invalid credentials/,
    );
  });
});
