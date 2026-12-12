import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseRawEnv } from '@config/environment.schema';
import { resolveEnvironmentConfig } from '@config/environments';

const VALID_ENV = {
  DEMO_APP_BASE_URL: 'https://leaftaps.com',
  DEMO_APP_USERNAME: 'u',
  DEMO_APP_PASSWORD: 'p',
};

describe('parseRawEnv (LeafTaps)', () => {
  it('parses a valid environment and applies defaults', () => {
    const result = parseRawEnv(VALID_ENV);
    assert.equal(result.ENV, 'demo');
    assert.equal(result.RUN_CONTEXT, 'local');
    assert.equal(result.REPORTING_MODE, 'file');
  });

  it('throws an aggregated error when required variables are missing', () => {
    assert.throws(() => parseRawEnv({ ENV: 'demo' }), /Invalid environment configuration/);
  });

  it('only accepts the demo environment', () => {
    assert.throws(() => parseRawEnv({ ...VALID_ENV, ENV: 'prod' }), /ENV/);
  });

  it('requires Reporter Engine credentials when REPORTING_MODE=remote', () => {
    assert.throws(
      () => parseRawEnv({ ...VALID_ENV, REPORTING_MODE: 'remote' }),
      /REPORTER_ENGINE_BASE_URL is required when REPORTING_MODE=remote/,
    );
  });
});

describe('resolveEnvironmentConfig', () => {
  it('returns the URL and credentials of the demo environment', () => {
    const environment = resolveEnvironmentConfig(parseRawEnv(VALID_ENV));
    assert.equal(environment.name, 'demo');
    assert.equal(environment.appBaseUrl, 'https://leaftaps.com');
    assert.deepEqual(environment.appCredentials, { username: 'u', password: 'p' });
  });
});
