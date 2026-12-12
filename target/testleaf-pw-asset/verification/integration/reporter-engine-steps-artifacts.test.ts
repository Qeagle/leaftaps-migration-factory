import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { FullResult, TestCase, TestResult } from '@playwright/test/reporter';
import { createLogger } from '../../src/core/observability';
import { ReporterEngineAdapter } from '../../src/reporting/adapters/reporter-engine.adapter';
import { Outbox } from '../../src/reporting/outbox';
import type { FakeReporterEngineHandle } from '../support/fake-reporter-engine/server';
import { startFakeReporterEngine } from '../support/fake-reporter-engine/server';
import { fakeResult, fakeStep, fakeTest } from '../support/fake-playwright';

interface BatchBody {
  executionId: string;
  results: Array<{ testName: string; status: string; screenshots: string[]; videos: string[]; traces: string[] }>;
}

const workDir = mkdtempSync(path.join(tmpdir(), 'pw-asset-engine-'));
let engine: FakeReporterEngineHandle;
let outbox: Outbox;
let warnings: string[];

function attachmentFile(name: string): string {
  const filePath = path.join(workDir, name);
  writeFileSync(filePath, `fake ${name}`);
  return filePath;
}

function createAdapter(options: { stepReporting?: boolean; batchSize?: number } = {}): ReporterEngineAdapter {
  return new ReporterEngineAdapter({
    config: { baseUrl: engine.baseUrl, username: 'admin@example.com', password: 'admin123', projectId: '1' },
    delivery: { batchSize: options.batchSize ?? 20, batchIntervalMs: 60_000, maxRetries: 2, retryBackoffMs: 1 },
    outbox,
    logger: createLogger('warn'),
    isStepReportingEnabled: () => options.stepReporting ?? false,
  });
}

async function runLifecycle(adapter: ReporterEngineAdapter, tests: Array<[TestCase, TestResult]>): Promise<void> {
  await adapter.onBegin({ testSuite: 'suite', environment: 'dev' });
  for (const [test, result] of tests) {
    await adapter.onTestEnd(test, result);
  }
  await adapter.onEnd({ status: 'passed' } as FullResult);
}

function requestsTo(pathname: string) {
  return engine.requests.filter((request) => request.path === pathname);
}

/** The multipart `type` field of each artifact upload, in upload order. */
function uploadedArtifactTypes(): string[] {
  return requestsTo('/api/tests/artifact').map((request) => /name="type"\r\n\r\n(\w+)/.exec(String(request.body))?.[1] ?? '?');
}

describe('ReporterEngineAdapter steps, artifacts and auth (against fake reporter-engine)', () => {
  before(async () => {
    engine = await startFakeReporterEngine(0);
  });

  after(async () => {
    await engine.close();
    rmSync(workDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    engine.requests.length = 0;
    outbox = new Outbox(path.join(mkdtempSync(path.join(workDir, 'run-')), 'outbox.jsonl'));
    warnings = [];
    mock.method(console, 'log', (line: string) => warnings.push(line));
  });

  afterEach(() => {
    mock.restoreAll();
    for (const endpoint of ['/api/tests/step', '/api/tests/artifact']) {
      engine.setFailure(endpoint, undefined);
    }
  });

  it('reports each Gherkin step against the run when step reporting is enabled for the test', async () => {
    await runLifecycle(createAdapter({ stepReporting: true }), [[
      fakeTest({ titlePath: ['f.spec.js', 'scenario'] }),
      fakeResult({
        steps: [
          fakeStep({ title: 'Before Hooks', category: 'hook' }),
          fakeStep({ title: 'Given I am logged in', duration: 40, location: { file: 'steps/auth.ts', line: 7, column: 1 } }),
          fakeStep({ title: 'Then I see an error', failed: true }),
        ],
      }),
    ]]);

    const executionId = (requestsTo('/api/tests/batch/results')[0]?.body as BatchBody).executionId;
    assert.deepEqual(requestsTo('/api/tests/step').map((request) => request.body), [
      { reportId: executionId, testName: 'f.spec.js > scenario', stepName: 'Given I am logged in', status: 'passed', duration: 40, description: 'steps/auth.ts:7' },
      { reportId: executionId, testName: 'f.spec.js > scenario', stepName: 'Then I see an error', status: 'failed', duration: 10 },
    ]);
  });

  it('sends no step calls when step reporting is disabled for the test', async () => {
    await runLifecycle(createAdapter({ stepReporting: false }), [[fakeTest(), fakeResult({ steps: [fakeStep({ title: 'Given x' })] })]]);
    assert.equal(requestsTo('/api/tests/step').length, 0);
  });

  it('outboxes a step that cannot be delivered and still delivers the result', async () => {
    engine.setFailure('/api/tests/step', 503);
    await runLifecycle(createAdapter({ stepReporting: true }), [[fakeTest(), fakeResult({ steps: [fakeStep({ title: 'Given x' })] })]]);

    assert.equal(requestsTo('/api/tests/step').length, 2, 'retried up to maxRetries');
    assert.deepEqual(outbox.readAll().map((entry) => entry.kind), ['test-step']);
    assert.equal((requestsTo('/api/tests/batch/results')[0]?.body as BatchBody).results.length, 1);
    assert.match(warnings.join('\n'), /Step reporting failed, persisting to outbox/);
  });

  it('uploads screenshot, video and trace for a failed test and links them to its result', async () => {
    const attachments = [
      { name: 'screenshot', contentType: 'image/png', path: attachmentFile('shot.png') },
      { name: 'video', contentType: 'video/webm', path: attachmentFile('video.webm') },
      { name: 'trace', contentType: 'application/zip', path: attachmentFile('trace.zip') },
      { name: 'har', contentType: 'application/json', path: attachmentFile('network.har') },
    ];
    await runLifecycle(createAdapter(), [[fakeTest(), fakeResult({ status: 'failed', error: { message: 'boom' }, attachments })]]);

    assert.deepEqual(uploadedArtifactTypes(), ['screenshot', 'video', 'trace']);
    const [result] = (requestsTo('/api/tests/batch/results')[0]?.body as BatchBody).results;
    assert.equal(result?.screenshots.length, 1);
    assert.equal(result?.videos.length, 1);
    assert.equal(result?.traces.length, 1);
    for (const url of [...(result?.screenshots ?? []), ...(result?.videos ?? []), ...(result?.traces ?? [])]) {
      assert.match(url, /^\/api\/tests\/artifacts\//);
    }
  });

  it('uploads only the trace for a passed test', async () => {
    const attachments = [
      { name: 'screenshot', contentType: 'image/png', path: attachmentFile('pass-shot.png') },
      { name: 'video', contentType: 'video/webm', path: attachmentFile('pass-video.webm') },
      { name: 'trace', contentType: 'application/zip', path: attachmentFile('pass-trace.zip') },
    ];
    await runLifecycle(createAdapter(), [[fakeTest(), fakeResult({ status: 'passed', attachments })]]);
    assert.deepEqual(uploadedArtifactTypes(), ['trace']);
  });

  it('treats a failed artifact upload as non-fatal and still delivers the result', async () => {
    engine.setFailure('/api/tests/artifact', 500);
    const attachments = [{ name: 'trace', contentType: 'application/zip', path: attachmentFile('unlucky-trace.zip') }];
    await runLifecycle(createAdapter(), [[fakeTest(), fakeResult({ status: 'failed', attachments })]]);

    assert.equal(requestsTo('/api/tests/artifact').length, 2, 'retried up to maxRetries');
    const [result] = (requestsTo('/api/tests/batch/results')[0]?.body as BatchBody).results;
    assert.deepEqual(result?.traces, []);
    assert.equal(result?.status, 'failed');
    assert.match(warnings.join('\n'), /Artifact upload failed/);
  });

  it('re-authenticates and retries when the token expires mid-run', async () => {
    const adapter = createAdapter({ batchSize: 1 });
    await adapter.onBegin({ testSuite: 'suite', environment: 'dev' });
    engine.revokeTokens();
    await adapter.onTestEnd(fakeTest(), fakeResult());
    await adapter.onEnd({ status: 'passed' } as FullResult);

    assert.equal(requestsTo('/api/auth/login').length, 2);
    assert.deepEqual(outbox.readAll(), []);
    assert.equal(requestsTo('/api/tests/complete').length, 1);
  });

  it('flushes a batch as soon as batchSize results are buffered', async () => {
    const adapter = createAdapter({ batchSize: 2 });
    await adapter.onBegin({ testSuite: 'suite', environment: 'dev' });
    await adapter.onTestEnd(fakeTest({ id: 'a' }), fakeResult());
    assert.equal(requestsTo('/api/tests/batch/results').length, 0);
    await adapter.onTestEnd(fakeTest({ id: 'b' }), fakeResult());
    assert.equal(requestsTo('/api/tests/batch/results').length, 1);
    await adapter.onTestEnd(fakeTest({ id: 'c' }), fakeResult({ status: 'skipped' }));
    await adapter.onEnd({ status: 'passed' } as FullResult);

    assert.deepEqual(requestsTo('/api/tests/batch/results').map((request) => (request.body as BatchBody).results.length), [2, 1]);
    const complete = requestsTo('/api/tests/complete')[0]?.body as { summary: Record<string, number> };
    assert.deepEqual(complete.summary, { total: 3, passed: 2, failed: 0, skipped: 1, durationMs: 300, passRate: 67 });
  });
});
