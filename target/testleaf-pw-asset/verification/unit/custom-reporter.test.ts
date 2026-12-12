import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FullConfig, FullResult, Suite } from '@playwright/test/reporter';
import CustomReporter from '../../src/reporting/custom.reporter';
import type { FrameworkReporterOptions } from '../../src/reporting/reporter-options';
import { fakeResult, fakeTest } from '../support/fake-playwright';

const ENV_KEYS = ['RUN_ID', 'ENV', 'REPORTING_MODE', 'LOG_LEVEL'] as const;

function readEvents(filePath: string): Array<{ kind: string; payload: Record<string, unknown>; at: string }> {
  return readFileSync(filePath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as { kind: string; payload: Record<string, unknown>; at: string });
}

describe('CustomReporter (file mode)', () => {
  const artifactsDir = mkdtempSync(path.join(tmpdir(), 'pw-asset-reporter-'));
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

  before(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    Object.assign(process.env, { RUN_ID: 'run-reporter-test', ENV: 'qa', REPORTING_MODE: 'file', LOG_LEVEL: 'error' });
  });

  after(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    rmSync(artifactsDir, { recursive: true, force: true });
  });

  it('requires a testSuite option', () => {
    assert.throws(() => new CustomReporter({} as FrameworkReporterOptions), /requires a "testSuite" option/);
    assert.throws(() => new CustomReporter(undefined as unknown as FrameworkReporterOptions), /requires a "testSuite" option/);
  });

  it('records every result even though Playwright does not await onTestEnd', async () => {
    const reporter = new CustomReporter({ testSuite: 'my-project', artifactsDir });

    // Mirrors Playwright: onBegin/onTestEnd are fire-and-forget; only onEnd is awaited.
    reporter.onBegin({} as FullConfig, {} as Suite);
    reporter.onTestEnd(fakeTest({ id: 'a', titlePath: ['api/x.spec.js', 'creates'] }), fakeResult({ status: 'passed', duration: 30 }));
    reporter.onTestEnd(fakeTest({ id: 'b', titlePath: ['api/x.spec.js', 'rejects'] }), fakeResult({ status: 'timedOut', duration: 70 }));
    await reporter.onEnd({ status: 'failed' } as FullResult);

    const events = readEvents(path.join(artifactsDir, 'run-reporter-test', 'report.jsonl'));
    assert.deepEqual(events.map((event) => event.kind), ['run-begin', 'test-result', 'test-result', 'run-end']);
    assert.deepEqual(events[0]?.payload, { testSuite: 'my-project', environment: 'qa' });
    assert.deepEqual(events.slice(1, 3).map((event) => [event.payload.testId, event.payload.status, event.payload.durationMs]), [
      ['a', 'passed', 30],
      ['b', 'failed', 70],
    ]);
    assert.equal(events[2]?.payload.originalStatus, 'timedOut');
    assert.deepEqual(events[3]?.payload, { status: 'failed' });
    for (const event of events) {
      assert.ok(!Number.isNaN(Date.parse(event.at)));
    }
  });
});
