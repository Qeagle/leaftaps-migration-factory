import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { FullResult } from '@playwright/test/reporter';
import { parseArgs } from '../../src/cli/args';
import { assertRunComplete } from '../../src/cli/assert-run-complete';
import { benchmark } from '../../src/cli/benchmark';
import { replayReporting } from '../../src/cli/replay-reporting';
import { FileReportingAdapter } from '../../src/reporting/adapters/file.adapter';
import { fakeResult, fakeTest } from '../support/fake-playwright';

/**
 * Argument/precondition handling of the run-inspection commands. The paths
 * that shell out to `playwright test --list` or call Reporter Engine are
 * covered in verification/integration.
 */

const artifactsDir = mkdtempSync(path.join(tmpdir(), 'pw-asset-cli-'));
let output: { log: string[]; error: string[] };

function captureConsole(): void {
  output = { log: [], error: [] };
  mock.method(console, 'log', (line: string) => output.log.push(line));
  mock.method(console, 'error', (line: string) => output.error.push(line));
  mock.method(console, 'warn', () => {});
}

function args(...argv: string[]) {
  return parseArgs([...argv, '--artifacts-dir', artifactsDir]);
}

after(() => {
  rmSync(artifactsDir, { recursive: true, force: true });
});

describe('benchmark', () => {
  beforeEach(captureConsole);
  afterEach(() => mock.restoreAll());

  it('prints usage and fails without a run id', async () => {
    assert.equal(await benchmark(parseArgs([])), 1);
    assert.match(output.error.join('\n'), /usage: pw-asset benchmark <run-id>/);
  });

  it('fails when the run has no file-mode report', async () => {
    assert.equal(await benchmark(args('no-such-run')), 1);
    assert.match(output.error.join('\n'), /no file-mode report found/);
  });

  it('succeeds with a note when the report has no test results', async () => {
    const adapter = new FileReportingAdapter(path.join(artifactsDir, 'empty-run', 'report.jsonl'));
    await adapter.onBegin({ testSuite: 's', environment: 'dev' });
    assert.equal(await benchmark(args('empty-run')), 0);
    assert.match(output.log.join('\n'), /no test-result events found/);
  });

  it('aggregates durations from the report the file adapter writes', async () => {
    const adapter = new FileReportingAdapter(path.join(artifactsDir, 'timed-run', 'report.jsonl'));
    await adapter.onBegin({ testSuite: 's', environment: 'dev' });
    for (const [id, duration] of [['a', 100], ['b', 250], ['c', 30]] as const) {
      await adapter.onTestEnd(fakeTest({ id }), fakeResult({ duration }));
    }
    await adapter.onEnd({ status: 'passed' } as FullResult);

    assert.equal(await benchmark(args('timed-run')), 0);
    const printed = output.log.join('\n');
    assert.match(printed, /run timed-run: 3 test\(s\)/);
    assert.match(printed, /total=380ms avg=126\.7ms min=30ms max=250ms/);
  });
});

describe('assert-run-complete (preconditions)', () => {
  beforeEach(captureConsole);
  afterEach(() => mock.restoreAll());

  it('prints usage and fails without a run id', async () => {
    assert.equal(await assertRunComplete(parseArgs([])), 1);
    assert.match(output.error.join('\n'), /usage: pw-asset assert-run-complete <run-id>/);
  });

  it('fails before listing tests when the run has no file-mode report', async () => {
    assert.equal(await assertRunComplete(args('no-such-run', '--skip-bddgen')), 1);
    assert.match(output.error.join('\n'), /no file-mode report found .*only supported for REPORTING_MODE=file/);
  });
});

describe('replay-reporting (preconditions)', () => {
  const savedMode = process.env.REPORTING_MODE;

  before(() => {
    process.env.REPORTING_MODE = 'file';
  });

  after(() => {
    if (savedMode === undefined) {
      delete process.env.REPORTING_MODE;
    } else {
      process.env.REPORTING_MODE = savedMode;
    }
  });

  beforeEach(captureConsole);
  afterEach(() => mock.restoreAll());

  it('prints usage and fails without a run id', async () => {
    assert.equal(await replayReporting(parseArgs([])), 1);
    assert.match(output.error.join('\n'), /usage: pw-asset replay-reporting <run-id>/);
  });

  it('is a successful no-op outside remote reporting mode, even with a pending outbox', async () => {
    mkdirSync(path.join(artifactsDir, 'outboxed-run'), { recursive: true });
    writeFileSync(path.join(artifactsDir, 'outboxed-run', 'outbox.jsonl'), '{"kind":"test-result-batch","payload":{"executionId":"e-1","results":[]},"failedAt":"x","reason":"y"}\n');
    assert.equal(await replayReporting(args('outboxed-run')), 0);
    assert.match(output.log.join('\n'), /REPORTING_MODE is not "remote"/);
  });
});
