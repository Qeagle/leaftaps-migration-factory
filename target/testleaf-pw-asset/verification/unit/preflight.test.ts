import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { runPreflight } from '../../src/tools';

/**
 * Browser availability is exercised through a channel Playwright rejects
 * immediately, so these tests never launch a real browser.
 */

const ENV_KEYS = ['REPORTING_MODE', 'REPORTER_ENGINE_BASE_URL', 'REPORTER_ENGINE_USERNAME', 'REPORTER_ENGINE_PASSWORD'] as const;

describe('runPreflight', () => {
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
  const server = createServer((_req, res) => res.end('ok'));
  let appUrl: string;
  let printed: string;

  before(async () => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    appUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    printed = '';
    for (const method of ['log', 'warn', 'error'] as const) {
      mock.method(console, method, (line: string) => {
        printed += `${line}\n`;
      });
    }
  });

  afterEach(() => {
    mock.restoreAll();
    delete process.env.REPORTING_MODE;
  });

  it('passes when configuration is valid and the application is reachable', async () => {
    const ok = await runPreflight({ loadConfiguration: () => ({ summary: 'ENV=dev', appBaseUrl: appUrl }), browserChannels: [] });
    assert.equal(ok, true);
    assert.match(printed, /environment configuration OK \(ENV=dev\)/);
    assert.match(printed, /application base URL reachable/);
    assert.match(printed, /all required checks passed/);
  });

  it('fails fast on invalid project configuration without checking browsers', async () => {
    const ok = await runPreflight({
      loadConfiguration: () => {
        throw new Error('DEV_APP_BASE_URL: Invalid URL');
      },
      browserChannels: ['no-such-channel'],
    });
    assert.equal(ok, false);
    assert.match(printed, /environment configuration invalid: DEV_APP_BASE_URL: Invalid URL/);
    assert.doesNotMatch(printed, /browser channel/);
  });

  it('fails when remote reporting is selected without Reporter Engine credentials', async () => {
    process.env.REPORTING_MODE = 'remote';
    const ok = await runPreflight({ loadConfiguration: () => ({ summary: 'ENV=dev' }), browserChannels: [] });
    assert.equal(ok, false);
    assert.match(printed, /environment configuration invalid: .*REPORTER_ENGINE_BASE_URL/s);
  });

  it('fails with an install hint when a browser channel is unavailable', async () => {
    const ok = await runPreflight({ loadConfiguration: () => ({ summary: 'ENV=dev' }), browserChannels: ['no-such-channel'] });
    assert.equal(ok, false);
    assert.match(printed, /browser channel "no-such-channel" is not available .*npx playwright install no-such-channel/);
  });

  it('only warns when the application is unreachable', async () => {
    const unreachable = 'http://127.0.0.1:1';
    const ok = await runPreflight({ loadConfiguration: () => ({ summary: 'ENV=dev', appBaseUrl: unreachable }), browserChannels: [] });
    assert.equal(ok, true);
    assert.match(printed, /WARNINGS:\n {2}- application base URL http:\/\/127\.0\.0\.1:1 is not reachable/);
  });

  it('skips the reachability probe for a local fake app that starts in globalSetup', async () => {
    const ok = await runPreflight({
      loadConfiguration: () => ({ summary: 'ENV=dev', appBaseUrl: 'http://127.0.0.1:1', skipReachability: true }),
      browserChannels: [],
    });
    assert.equal(ok, true);
    assert.doesNotMatch(printed, /reachable|WARNINGS/);
  });
});
