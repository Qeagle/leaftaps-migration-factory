import path from 'node:path';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ARTIFACTS_DIR,
  createCorrelationId,
  createWorkerRunIdentity,
  ensureRunId,
  isCiRunContext,
  resolveConcurrencyPolicy,
  resolveExecutionMetadata,
  runArtifactsDir,
} from '../../src/core/runtime';

describe('ensureRunId', () => {
  let originalRunId: string | undefined;

  beforeEach(() => {
    originalRunId = process.env.RUN_ID;
    delete process.env.RUN_ID;
  });

  afterEach(() => {
    if (originalRunId === undefined) {
      delete process.env.RUN_ID;
    } else {
      process.env.RUN_ID = originalRunId;
    }
  });

  it('uses a RUN_ID pre-set by CI', () => {
    process.env.RUN_ID = 'azure-build-123';
    assert.equal(ensureRunId(), 'azure-build-123');
  });

  it('generates one id and caches it on process.env so forked workers inherit it', () => {
    const generated = ensureRunId();
    assert.match(generated, /^run-\d+-[0-9a-f]{8}$/);
    assert.equal(process.env.RUN_ID, generated);
    assert.equal(ensureRunId(), generated);
    assert.deepEqual(createWorkerRunIdentity(3), { runId: generated, workerIndex: 3 });
  });
});

describe('createCorrelationId', () => {
  it('returns a fresh UUID each time', () => {
    const first = createCorrelationId();
    assert.match(first, /^[0-9a-f-]{36}$/);
    assert.notEqual(createCorrelationId(), first);
  });
});

describe('resolveExecutionMetadata', () => {
  it('reads Azure Pipelines predefined variables', () => {
    assert.deepEqual(
      resolveExecutionMetadata({
        BUILD_SOURCEBRANCHNAME: 'main',
        BUILD_SOURCEVERSION: 'abc123',
        BUILD_REQUESTEDFOR: 'Build Service',
        BUILD_BUILDID: '987',
        USER: 'ignored',
      }),
      { branch: 'main', commit: 'abc123', triggeredBy: 'Build Service', ciBuildId: '987' },
    );
  });

  it('falls back to local defaults instead of throwing outside CI', () => {
    assert.deepEqual(resolveExecutionMetadata({ USER: 'dev' }), { branch: 'local', commit: 'local', triggeredBy: 'dev', ciBuildId: undefined });
    assert.equal(resolveExecutionMetadata({}).triggeredBy, 'unknown');
  });
});

describe('resolveConcurrencyPolicy', () => {
  it('leaves dev unrestricted and caps shared environments at 4 workers', () => {
    assert.equal(resolveConcurrencyPolicy('dev', false).workers, undefined);
    assert.equal(resolveConcurrencyPolicy('qa', false).workers, 4);
    assert.equal(resolveConcurrencyPolicy('any-custom-env', false).workers, 4);
  });

  it('accepts a project-specific allowlist and cap', () => {
    const options = { unrestrictedEnvironments: ['sandbox'], sharedEnvironmentWorkers: 2 };
    assert.equal(resolveConcurrencyPolicy('sandbox', false, options).workers, undefined);
    assert.equal(resolveConcurrencyPolicy('dev', false, options).workers, 2);
  });

  it('enables retries and forbidOnly only in CI', () => {
    assert.deepEqual(resolveConcurrencyPolicy('qa', true), { workers: 4, fullyParallel: true, retries: 2, forbidOnly: true });
    assert.deepEqual(resolveConcurrencyPolicy('qa', false), { workers: 4, fullyParallel: true, retries: 0, forbidOnly: false });
  });
});

describe('run context and artifacts layout', () => {
  it('recognizes only "ci" as a CI run context', () => {
    assert.equal(isCiRunContext('ci'), true);
    assert.equal(isCiRunContext('local'), false);
  });

  it('places run artifacts under .artifacts/<run-id> by default', () => {
    assert.equal(runArtifactsDir('run-1'), path.join(DEFAULT_ARTIFACTS_DIR, 'run-1'));
    assert.equal(runArtifactsDir('run-1', 'out'), path.join('out', 'run-1'));
  });
});
