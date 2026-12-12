import path from 'node:path';
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { FullResult } from '@playwright/test/reporter';
import { parseArgs } from '../../src/cli/args';
import { assertRunComplete } from '../../src/cli/assert-run-complete';
import { checkTestMetadata } from '../../src/cli/check-test-metadata';
import { FileReportingAdapter } from '../../src/reporting/adapters/file.adapter';
import type { FixtureProject } from '../support/fixture-project';
import { createFixtureProject } from '../support/fixture-project';
import { fakeResult, fakeTest } from '../support/fake-playwright';

/**
 * Drives the inventory-based CLI commands against real `playwright test
 * --list` output, so a change in Playwright's JSON report shape fails here
 * rather than silently in a consumption project's pipeline.
 */

const PLAYWRIGHT_CONFIG = `
module.exports = {
  testDir: '.',
  projects: [
    { name: 'chrome', testMatch: ['web/**/*.spec.js', 'flows/**/*.spec.js'] },
    { name: 'edge', testMatch: ['web/**/*.spec.js', 'flows/**/*.spec.js'] },
    { name: 'api', testMatch: ['api/**/*.spec.js'] },
  ],
};
`;

function spec(...tests: Array<[string, string[]]>): string {
  return [
    "const { test } = require('@playwright/test');",
    ...tests.map(([title, tags]) => `test(${JSON.stringify(title)}, { tag: ${JSON.stringify(tags)} }, async () => {});`),
  ].join('\n');
}

// 2 web tests x (chrome + edge) + 1 api test x api = 5 expected test runs.
const EXPECTED_TEST_RUNS = 5;

describe('CLI commands over a real Playwright test inventory', () => {
  const originalCwd = process.cwd();
  let project: FixtureProject;
  let printed: string;

  before(() => {
    project = createFixtureProject({
      'playwright.config.js': PLAYWRIGHT_CONFIG,
      'web/login.spec.js': spec(['logs in', ['@web', '@smoke']], ['logs out', ['@web', '@regression']]),
      'api/organizations.spec.js': spec(['creates an organization', ['@api', '@regression']]),
    });
    process.chdir(project.dir);
  });

  after(() => {
    process.chdir(originalCwd);
    project.dispose();
  });

  beforeEach(() => {
    printed = '';
    for (const method of ['log', 'error'] as const) {
      mock.method(console, method, (line: string) => {
        printed += `${line}\n`;
      });
    }
  });

  afterEach(() => mock.restoreAll());

  describe('check-test-metadata', () => {
    it('passes a correctly tagged and scheduled inventory', async () => {
      assert.equal(await checkTestMetadata(parseArgs(['--skip-bddgen'])), 0, printed);
      assert.match(printed, /all 3 test\(s\) have valid layer\/classification tags/);
    });

    it('fails on a test missing its classification tag or scheduled outside its layer', async () => {
      project.write('api/untagged.spec.js', spec(['lists organizations', ['@api']]));
      project.write('web/api-tagged.spec.js', spec(['mis-layered', ['@api', '@smoke']]));
      try {
        assert.equal(await checkTestMetadata(parseArgs(['--skip-bddgen'])), 1);
        assert.match(printed, /api\/untagged\.spec\.js > lists organizations: missing a classification tag/);
        assert.match(printed, /web\/api-tagged\.spec\.js > mis-layered: layer tag\(s\) \[api\] don't match its folder \("web"\)/);
      } finally {
        project.remove('api/untagged.spec.js');
        project.remove('web/api-tagged.spec.js');
      }
    });

    it('honours custom classification tags', async () => {
      assert.equal(await checkTestMetadata(parseArgs(['--skip-bddgen', '--classification-tags', 'nightly'])), 1);
      assert.match(printed, /missing a classification tag \(@nightly\)/);
    });
  });

  describe('assert-run-complete', () => {
    async function recordRun(runId: string, resultCount: number): Promise<void> {
      const adapter = new FileReportingAdapter(path.join(project.dir, '.artifacts', runId, 'report.jsonl'));
      await adapter.onBegin({ testSuite: 'fixture', environment: 'dev' });
      for (let index = 0; index < resultCount; index += 1) {
        await adapter.onTestEnd(fakeTest({ id: `t-${index}` }), fakeResult());
      }
      await adapter.onEnd({ status: 'passed' } as FullResult);
    }

    it('passes when every expected test run has a recorded result', async () => {
      await recordRun('complete-run', EXPECTED_TEST_RUNS);
      assert.equal(await assertRunComplete(parseArgs(['complete-run', '--skip-bddgen'])), 0, printed);
      assert.match(printed, /run complete: 5\/5 test result\(s\) recorded/);
    });

    it('fails when the run was interrupted before every test reported', async () => {
      await recordRun('interrupted-run', EXPECTED_TEST_RUNS - 1);
      assert.equal(await assertRunComplete(parseArgs(['interrupted-run', '--skip-bddgen'])), 1);
      assert.match(printed, /incomplete run: expected 5 test result\(s\), found 4/);
    });
  });
});
