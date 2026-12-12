import path from 'node:path';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FixtureProject } from '../support/fixture-project';
import { ASSET_ROOT, createFixtureProject } from '../support/fixture-project';

/**
 * Runs a real Playwright run whose tests use createBaseTest, to prove the
 * fixture guarantees consumption projects rely on: API-only tests launch no
 * browser, cleanup runs LIFO with a live request context even when the test
 * fails, and ledger/log/scenario state is wired per worker and per test.
 */

const RUN_ID = 'fixture-run';

const PLAYWRIGHT_CONFIG = `
module.exports = {
  testDir: '.',
  workers: 1,
  reporter: [['json', { outputFile: 'results.json' }]],
  projects: [{
    name: 'api',
    // Any browser launch would fail loudly instead of passing silently.
    use: { launchOptions: { executablePath: '/nonexistent/browser' } },
  }],
};
`;

const SPEC = `
import { createBaseTest, expect } from ${JSON.stringify(path.join(ASSET_ROOT, 'src', 'fixtures'))};

const server = process.env.FIXTURE_SERVER_URL as string;

const test = createBaseTest<
  { name: string; appBaseUrl: string; appCredentials: { username: string; password: string } },
  { organizationId: string }
>({
  resolveEnvironment: () => ({ name: 'qa', appBaseUrl: server, appCredentials: { username: 'u', password: 'p' } }),
  createLoginContract: () => {
    throw new Error('an API-only test must never log in through a browser');
  },
  artifactsDir: process.env.FIXTURE_ARTIFACTS_DIR,
});

test('resolves the environment once per worker', async ({ environment }) => {
  expect(environment.name).toBe('qa');
});

test('runs cleanup LIFO while the request context is still open', async ({ cleanup, apiContext }) => {
  cleanup.register(async () => {
    await apiContext.get(server + '/cleanup/registered-first');
  });
  cleanup.register(async () => {
    await apiContext.get(server + '/cleanup/registered-second');
  });
  expect((await apiContext.get(server + '/body')).ok()).toBe(true);
});

test('records owned entities and logs to per-worker files', async ({ ledger, logger, ctx }) => {
  ledger.record({ domain: 'organizations', entityType: 'organization', entityId: 'org-42', testId: 'ledger-test' });
  logger.info('hello from a test', { password: 'must-not-leak' });
  ctx.set('organizationId', 'org-42');
});

test('starts every test with fresh scenario state', async ({ ctx }) => {
  expect(ctx.has('organizationId')).toBe(false);
});

// Last: a failure restarts the worker, which would change the worker index for later tests.
test('still cleans up when the test body fails', async ({ apiContext, cleanup }) => {
  cleanup.register(async () => {
    await apiContext.get(server + '/cleanup/after-failure');
  });
  throw new Error('intentional failure');
});
`;

interface JsonTestResult {
  title: string;
  status: string;
  errors: Array<{ message?: string }>;
}

function collectResults(suite: { specs?: Array<{ title: string; tests: Array<{ results: Array<{ status: string; errors: Array<{ message?: string }> }> }> }>; suites?: unknown[] }): JsonTestResult[] {
  const own = (suite.specs ?? []).flatMap((spec) => spec.tests.flatMap((test) => test.results.map((result) => ({ title: spec.title, ...result }))));
  return [...own, ...(suite.suites ?? []).flatMap((nested) => collectResults(nested as typeof suite))];
}

describe('createBaseTest in a real Playwright run', () => {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(req.url ?? '');
    res.setHeader('Content-Type', 'application/json');
    res.end('{"ok":true}');
  });
  let project: FixtureProject;
  let results: JsonTestResult[];
  let stderr: string;

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    project = createFixtureProject({ 'playwright.config.js': PLAYWRIGHT_CONFIG, 'fixtures.spec.ts': SPEC });

    // Async on purpose: a blocking spawn would stall this process's HTTP server the tests call.
    stderr = await new Promise<string>((resolve) => {
      execFile(
        process.execPath,
        [path.join(ASSET_ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test'],
        {
          cwd: project.dir,
          env: {
            ...process.env,
            RUN_ID,
            ENV: 'qa',
            LOG_LEVEL: 'info',
            REPORTING_MODE: 'file',
            FIXTURE_SERVER_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
            FIXTURE_ARTIFACTS_DIR: path.join(project.dir, '.artifacts'),
          },
        },
        (_error, _stdout, err) => resolve(err),
      );
    });
    const report = JSON.parse(readFileSync(path.join(project.dir, 'results.json'), 'utf8')) as { suites: unknown[] };
    results = report.suites.flatMap((suite) => collectResults(suite as Parameters<typeof collectResults>[0]));
  });

  after(async () => {
    project.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('runs every API-only test without launching a browser or logging in', () => {
    const unexpected = results.filter((result) => result.status !== 'passed' && result.title !== 'still cleans up when the test body fails');
    assert.deepEqual(unexpected.map((result) => `${result.title}: ${result.errors.map((error) => error.message).join('; ')}`), [], stderr);
    assert.equal(results.length, 5);
  });

  it('fails the failing test for its own error, not a fixture error', () => {
    const failed = results.find((result) => result.title === 'still cleans up when the test body fails');
    assert.equal(failed?.status, 'failed');
    assert.match(failed?.errors[0]?.message ?? '', /intentional failure/);
  });

  it('runs cleanup in LIFO order through the still-open request context, including after a failure', () => {
    assert.deepEqual(hits.filter((hit) => hit.startsWith('/cleanup/')), [
      '/cleanup/registered-second',
      '/cleanup/registered-first',
      '/cleanup/after-failure',
    ]);
  });

  it('writes the per-worker ledger and a redacted per-worker log under <artifacts>/<run-id>/<worker>/', () => {
    const workerDir = path.join(project.dir, '.artifacts', RUN_ID, '0');
    const ledger = readFileSync(path.join(workerDir, 'ledger.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0]?.entityId, 'org-42');

    const log = readFileSync(path.join(workerDir, 'worker.log'), 'utf8');
    const entry = log.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>).find((line) => line.message === 'hello from a test');
    assert.equal(entry?.runId, RUN_ID);
    assert.equal(entry?.workerIndex, 0);
    assert.equal(typeof entry?.testId, 'string');
    assert.equal(typeof entry?.correlationId, 'string');
    assert.equal(entry?.password, '[REDACTED]');
    assert.doesNotMatch(log, /must-not-leak/);
  });
});
