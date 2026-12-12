import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { TestResult } from '@playwright/test/reporter';
import { normalizeArtifacts, normalizeSteps, normalizeTestResult } from '../../src/reporting/normalize-result';
import { fakeResult, fakeStep, fakeTest } from '../support/fake-playwright';

describe('normalizeTestResult', () => {
  it('maps the test identity, drops the project root title and keeps tags, retry and project', () => {
    const normalized = normalizeTestResult(
      fakeTest({ id: 'abc', titlePath: ['web/leads.feature.spec.js', 'Vehicles', 'adds a lead'], tags: ['@web'], project: 'edge' }),
      fakeResult({ duration: 1234, retry: 1 }),
    );
    assert.deepEqual(normalized, {
      testId: 'abc',
      testName: 'web/leads.feature.spec.js > Vehicles > adds a lead',
      status: 'passed',
      originalStatus: 'passed',
      durationMs: 1234,
      error: undefined,
      stackTrace: undefined,
      tags: ['@web'],
      metadata: { retry: 1, project: 'edge' },
    });
  });

  const statuses: Array<[TestResult['status'], string]> = [
    ['passed', 'passed'],
    ['skipped', 'skipped'],
    ['failed', 'failed'],
    ['timedOut', 'failed'],
    ['interrupted', 'failed'],
  ];
  for (const [original, expected] of statuses) {
    it(`normalizes "${original}" to "${expected}" and preserves the original status`, () => {
      const normalized = normalizeTestResult(fakeTest(), fakeResult({ status: original }));
      assert.equal(normalized.status, expected);
      assert.equal(normalized.originalStatus, original);
    });
  }

  it('carries the error message and stack of a failed test', () => {
    const normalized = normalizeTestResult(
      fakeTest(),
      fakeResult({ status: 'failed', error: { message: 'expected 200, got 500', stack: 'Error: expected...\n    at step.ts:12' } }),
    );
    assert.equal(normalized.error, 'expected 200, got 500');
    assert.match(normalized.stackTrace ?? '', /at step\.ts:12/);
  });
});

describe('normalizeSteps', () => {
  it('keeps only test.step entries (Gherkin steps), not hooks, fixtures or expects', () => {
    const steps = normalizeSteps(
      fakeTest({ id: 't', titlePath: ['f.spec.js', 'scenario'] }),
      fakeResult({
        steps: [
          fakeStep({ title: 'Before Hooks', category: 'hook' }),
          fakeStep({ title: 'Given I am logged in', duration: 40, location: { file: 'steps/auth.ts', line: 7, column: 1 } }),
          fakeStep({ title: 'expect.toBeVisible', category: 'expect' }),
          fakeStep({ title: 'Then I see an error', failed: true }),
        ],
      }),
    );
    assert.deepEqual(steps, [
      { testId: 't', testName: 'f.spec.js > scenario', stepName: 'Given I am logged in', status: 'passed', durationMs: 40, description: 'steps/auth.ts:7' },
      { testId: 't', testName: 'f.spec.js > scenario', stepName: 'Then I see an error', status: 'failed', durationMs: 10, description: undefined },
    ]);
  });
});

describe('normalizeArtifacts', () => {
  it('classifies file attachments by name and skips in-memory (body-only) attachments', () => {
    const artifacts = normalizeArtifacts(
      fakeTest({ id: 't' }),
      fakeResult({
        attachments: [
          { name: 'screenshot', contentType: 'image/png', path: '/r/shot.png' },
          { name: 'video', contentType: 'video/webm', path: '/r/video.webm' },
          { name: 'trace', contentType: 'application/zip', path: '/r/trace.zip' },
          { name: 'har', contentType: 'application/json', path: '/r/network.har' },
          { name: 'response-body', contentType: 'application/json', body: Buffer.from('{}') },
        ],
      }),
    );
    assert.deepEqual(artifacts.map(({ type, filePath }) => [type, filePath]), [
      ['screenshot', '/r/shot.png'],
      ['video', '/r/video.webm'],
      ['trace', '/r/trace.zip'],
      ['other', '/r/network.har'],
    ]);
  });
});
