import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findMetadataProblems } from '../../src/cli/check-test-metadata';
import type { JsonSpec } from '../../src/cli/playwright-list';

function spec(file: string, tags: string[], projects: string[]): JsonSpec[] {
  // Playwright's JSON report repeats each spec once per project.
  return projects.map((projectName) => ({ title: 'scenario', file, tags, tests: [{ projectName }] }));
}

describe('findMetadataProblems', () => {
  it('accepts a correctly tagged BDD scenario scheduled on every browser', () => {
    const { problems, testCount } = findMetadataProblems(
      spec('web/leads/add-lead.feature.spec.js', ['@web', '@regression', '@tc-1'], ['chrome', 'edge']),
    );
    assert.deepEqual(problems, []);
    assert.equal(testCount, 1);
  });

  it('reports a missing classification tag and a missing project', () => {
    const { problems } = findMetadataProblems(spec('flows/org.feature.spec.js', ['@flow'], ['chrome']));
    assert.equal(problems.length, 2);
    assert.match(problems[0] ?? '', /missing a classification tag/);
    assert.match(problems[1] ?? '', /not scheduled on expected project\(s\): edge/);
  });

  it('reports a layer tag that does not match its folder', () => {
    const { problems } = findMetadataProblems(spec('api/org.feature.spec.js', ['@web', '@smoke'], ['api']));
    assert.match(problems[0] ?? '', /don't match its folder \("api"\)/);
  });
});
