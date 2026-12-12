import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { TestCase } from '@playwright/test/reporter';
import { createStepReportingFilter } from '../../src/reporting/custom.reporter';

function testAt(...segments: string[]): TestCase {
  return { location: { file: path.join(path.sep, 'repo', ...segments), line: 1, column: 1 } } as unknown as TestCase;
}

describe('createStepReportingFilter', () => {
  it('reports steps for every test by default (each Gherkin step is a test.step)', () => {
    const filter = createStepReportingFilter();
    assert.equal(filter(testAt('.features-gen', 'web', 'a.feature.spec.js')), true);
  });

  it('reports no steps when disabled', () => {
    assert.equal(createStepReportingFilter('none')(testAt('flows', 'a.spec.ts')), false);
  });

  it('limits step reporting to the listed folders', () => {
    const filter = createStepReportingFilter(['flows']);
    assert.equal(filter(testAt('.features-gen', 'flows', 'a.feature.spec.js')), true);
    assert.equal(filter(testAt('.features-gen', 'web', 'a.feature.spec.js')), false);
  });
});
