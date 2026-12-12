import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveReportingConfig } from '../../src/config/reporting';

const REMOTE = {
  REPORTING_MODE: 'remote',
  REPORTER_ENGINE_BASE_URL: 'https://reporter.example.com/api',
  REPORTER_ENGINE_USERNAME: 'admin',
  REPORTER_ENGINE_PASSWORD: 'secret',
  REPORTER_ENGINE_PROJECT_ID: '7',
} as const;

describe('resolveReportingConfig', () => {
  it('defaults to file mode without Reporter Engine credentials', () => {
    const config = resolveReportingConfig({ ...REMOTE, REPORTING_MODE: 'file' });
    assert.equal(config.mode, 'file');
    assert.equal(config.reporterEngine, undefined);
    assert.deepEqual(config.delivery, { batchSize: 20, batchIntervalMs: 5_000, maxRetries: 3, retryBackoffMs: 500 });
  });

  it('resolves Reporter Engine credentials in remote mode', () => {
    const config = resolveReportingConfig(REMOTE);
    assert.equal(config.mode, 'remote');
    assert.deepEqual(config.reporterEngine, {
      baseUrl: 'https://reporter.example.com/api',
      username: 'admin',
      password: 'secret',
      projectId: '7',
    });
  });

  for (const missing of ['REPORTER_ENGINE_BASE_URL', 'REPORTER_ENGINE_USERNAME', 'REPORTER_ENGINE_PASSWORD'] as const) {
    it(`refuses remote mode when ${missing} is missing, even if env-schema was bypassed`, () => {
      assert.throws(() => resolveReportingConfig({ ...REMOTE, [missing]: undefined }), /REPORTING_MODE=remote requires/);
    });
  }
});
