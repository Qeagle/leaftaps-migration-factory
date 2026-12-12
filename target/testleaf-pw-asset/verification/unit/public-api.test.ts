import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as root from '../../src/index';
import * as config from '../../src/config';
import * as fixtures from '../../src/fixtures';
import * as reporting from '../../src/reporting';
import * as tools from '../../src/tools';
import * as reporter from '../../src/reporter';

/**
 * Removing or renaming any of these is a breaking change for consumption
 * projects (semver major, see README "Versioning and release"). Adding
 * exports is fine and doesn't need this list updated.
 */
const PUBLIC_EXPORTS: Array<[string, object, string[]]> = [
  ['@testleaf/pw-asset', root, [
    'WorkerSessionManager', 'findCookie',
    'expectSuccessJson', 'readJsonResponse', 'HttpError', 'isHttpError', 'createOriginAllowlist', 'retrySafeGet',
    'generateUniqueName', 'generateUniqueSuffix', 'createFileOwnershipLedger', 'createCleanupOrchestrator',
    'ensureRunId', 'createWorkerRunIdentity', 'createCorrelationId', 'resolveExecutionMetadata', 'resolveConcurrencyPolicy',
    'isCiRunContext', 'RUN_CONTEXTS', 'DEFAULT_ARTIFACTS_DIR', 'runArtifactsDir',
    'createLogger', 'Logger', 'redact', 'createFileSink', 'defaultAttachmentPolicy',
  ]],
  ['@testleaf/pw-asset/config', config, [
    'createEnvSchema', 'parseEnv', 'parseBaseEnv', 'booleanFlag', 'BaseEnvSchema', 'RunContextSchema', 'baseEnvShape',
    'loadDotenv', 'buildProjects', 'DEFAULT_BROWSERS', 'DEFAULT_SPEC_FILE_GLOBS', 'defineFrameworkConfig', 'resolveReportingConfig',
  ]],
  ['@testleaf/pw-asset/fixtures', fixtures, ['createBaseTest', 'ScenarioContext', 'expect']],
  ['@testleaf/pw-asset/reporting', reporting, [
    'normalizeTestResult', 'normalizeSteps', 'normalizeArtifacts', 'redactEvent', 'Outbox',
    'FileReportingAdapter', 'ReporterEngineAdapter', 'createStepReportingFilter',
  ]],
  ['@testleaf/pw-asset/tools', tools, ['runPreflight', 'reconcileCleanup', 'findLedgerFiles', 'readLedgerEntities']],
  ['@testleaf/pw-asset/reporter', reporter, ['default']],
];

describe('public API', () => {
  for (const [entryPoint, moduleExports, names] of PUBLIC_EXPORTS) {
    it(`${entryPoint} still exports ${names.length} documented name(s)`, () => {
      const missing = names.filter((name) => (moduleExports as Record<string, unknown>)[name] === undefined);
      assert.deepEqual(missing, []);
    });
  }

  it('exposes the reporter as a constructible Playwright reporter class', () => {
    assert.equal(typeof reporter.default, 'function');
    assert.equal(typeof reporter.default.prototype.onEnd, 'function');
  });
});
