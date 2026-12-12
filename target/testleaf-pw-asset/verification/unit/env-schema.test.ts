import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { booleanFlag, createEnvSchema, parseBaseEnv, parseEnv } from '../../src/config/env-schema';

const ProjectSchema = createEnvSchema({
  envNames: ['dev', 'qa'],
  defaultEnv: 'dev',
  extension: {
    APP_BASE_URL: z.url(),
    FEATURE_GATE: booleanFlag(),
  },
});

const VALID_PROJECT_ENV = { APP_BASE_URL: 'https://app.example.com' };

describe('createEnvSchema / parseEnv', () => {
  it('parses a valid project environment and applies shared defaults', () => {
    const result = parseEnv(ProjectSchema, VALID_PROJECT_ENV);
    assert.equal(result.ENV, 'dev');
    assert.equal(result.RUN_CONTEXT, 'local');
    assert.equal(result.REPORTING_MODE, 'file');
    assert.equal(result.AUTH_CACHE, 'memory');
    assert.equal(result.FEATURE_GATE, false);
    assert.equal(result.HEADLESS, undefined);
    assert.equal(result.SLOW_MO, undefined);
  });

  it('rejects an environment name outside the project allowlist', () => {
    assert.throws(() => parseEnv(ProjectSchema, { ...VALID_PROJECT_ENV, ENV: 'prod' }), /ENV/);
  });

  it('throws an aggregated error when required project variables are missing', () => {
    assert.throws(() => parseEnv(ProjectSchema, {}), /Invalid environment configuration:\n {2}- APP_BASE_URL/);
  });

  it('coerces boolean flags and local display settings', () => {
    const result = parseEnv(ProjectSchema, { ...VALID_PROJECT_ENV, FEATURE_GATE: 'TRUE', HEADLESS: 'true', SLOW_MO: '0' });
    assert.equal(result.FEATURE_GATE, true);
    assert.equal(result.HEADLESS, true);
    assert.equal(result.SLOW_MO, 0);
  });

  it('requires Reporter Engine credentials when REPORTING_MODE=remote', () => {
    assert.throws(
      () => parseEnv(ProjectSchema, { ...VALID_PROJECT_ENV, REPORTING_MODE: 'remote' }),
      /REPORTER_ENGINE_BASE_URL is required when REPORTING_MODE=remote/,
    );
  });

  it('accepts REPORTING_MODE=remote when Reporter Engine credentials are present', () => {
    const result = parseEnv(ProjectSchema, {
      ...VALID_PROJECT_ENV,
      REPORTING_MODE: 'remote',
      REPORTER_ENGINE_BASE_URL: 'https://reporter.example.com/api',
      REPORTER_ENGINE_USERNAME: 'admin',
      REPORTER_ENGINE_PASSWORD: 'secret',
    });
    assert.equal(result.REPORTING_MODE, 'remote');
  });
});

describe('parseBaseEnv', () => {
  it('parses only the shared variables and ignores project-specific ones', () => {
    const result = parseBaseEnv({ ENV: 'uat', LOG_LEVEL: 'debug', SOME_APP_URL: 'not validated here' });
    assert.equal(result.ENV, 'uat');
    assert.equal(result.LOG_LEVEL, 'debug');
    assert.equal('SOME_APP_URL' in result, false);
  });
});
