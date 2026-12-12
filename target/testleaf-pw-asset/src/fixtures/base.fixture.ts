import path from 'node:path';
// playwright-bdd's test extends @playwright/test with the BDD fixtures createBdd() requires.
import { test as base } from 'playwright-bdd';
import type { Browser, BrowserContext } from '@playwright/test';
import { parseBaseEnv } from '../config/env-schema';
import type { BaseEnvironmentConfig } from '../config/environment';
import { WorkerSessionManager } from '../core/auth';
import type { LoginContract } from '../core/auth';
import { createFileOwnershipLedger, createCleanupOrchestrator } from '../core/data';
import { createLogger, createFileSink } from '../core/observability';
import { DEFAULT_ARTIFACTS_DIR, createWorkerRunIdentity, createCorrelationId } from '../core/runtime';
import { ScenarioContext } from './scenario-context';
import type { BaseTestFixtures, BaseWorkerFixtures } from './types';

export interface CreateBaseTestOptions<TEnv extends BaseEnvironmentConfig> {
  /** Resolves (and validates) the project's environment once per worker. */
  resolveEnvironment: () => TEnv;
  /** The project's login implementation (real login page + adapter). */
  createLoginContract: (browser: Browser, environment: TEnv) => LoginContract;
  /**
   * Application-specific setup applied to every test's browser context after
   * the worker's authenticated session is loaded (network stubs, init scripts).
   */
  prepareContext?: (context: BrowserContext, environment: TEnv) => Promise<void>;
  /** Default: .artifacts */
  artifactsDir?: string;
  /** Emergency/debug disk session cache location (local only). Default: .auth */
  authCacheDir?: string;
}

/**
 * Builds the project's base `test`: environment config, worker-scoped auth
 * session, per-worker ownership ledger and logger, and per-test API context,
 * cleanup and scenario context. Cleanup always runs at fixture teardown
 * (after `use`), so it fires even when the test body fails.
 */
export function createBaseTest<TEnv extends BaseEnvironmentConfig, TState extends object = Record<string, unknown>>(
  options: CreateBaseTestOptions<TEnv>,
) {
  const artifactsDir = options.artifactsDir ?? DEFAULT_ARTIFACTS_DIR;
  const authCacheDir = options.authCacheDir ?? '.auth';

  return base.extend<BaseTestFixtures<TState>, BaseWorkerFixtures<TEnv>>({
    environment: [
      async ({}, use) => {
        await use(options.resolveEnvironment());
      },
      { scope: 'worker' },
    ],

    workerLogger: [
      async ({}, use, workerInfo) => {
        const rawEnv = parseBaseEnv();
        const identity = createWorkerRunIdentity(workerInfo.workerIndex);
        const sinkPath = path.join(artifactsDir, identity.runId, String(identity.workerIndex), 'worker.log');
        const logger = createLogger(rawEnv.LOG_LEVEL, createFileSink(sinkPath)).child({
          runId: identity.runId,
          workerIndex: identity.workerIndex,
        });
        await use(logger);
      },
      { scope: 'worker' },
    ],

    ledger: [
      async ({}, use, workerInfo) => {
        const identity = createWorkerRunIdentity(workerInfo.workerIndex);
        const ledgerPath = path.join(artifactsDir, identity.runId, String(identity.workerIndex), 'ledger.jsonl');
        await use(createFileOwnershipLedger(ledgerPath));
      },
      { scope: 'worker' },
    ],

    workerSession: [
      async ({ browser, environment }, use) => {
        const rawEnv = parseBaseEnv();
        const sessionManager = new WorkerSessionManager(
          options.createLoginContract(browser, environment),
          environment.appCredentials,
          {
            cacheMode: rawEnv.AUTH_CACHE,
            runContext: rawEnv.RUN_CONTEXT,
            diskCachePath: path.join(authCacheDir, `${environment.name}.session.json`),
          },
        );
        await use(sessionManager);
      },
      { scope: 'worker' },
    ],

    logger: async ({ workerLogger }, use, testInfo) => {
      const testLogger = workerLogger.child({ testId: testInfo.testId, correlationId: createCorrelationId() });
      await use(testLogger);
    },

    // Wraps (not replaces) Playwright's built-in `context` fixture so trace/video
    // wiring stays intact, applying the worker's authenticated session on top.
    // Deliberately NOT overriding `storageState` — that's an eager "option"
    // fixture resolved for every project (including api), which would force a
    // browser launch even for browser-free API-only tests.
    context: async ({ context, workerSession, environment }, use) => {
      const session = await workerSession.getSession();
      await context.setStorageState(session.storageState);
      await options.prepareContext?.(context, environment);
      await use(context);
    },

    // Depends on apiContext purely for teardown order: Playwright tears a fixture
    // down before the fixtures it depends on, so API cleanup tasks always run
    // while the request context is still open — whatever order a test (or a
    // playwright-bdd generated test, which lists fixtures alphabetically)
    // requests its fixtures in.
    cleanup: async ({ logger, apiContext: _apiContext }, use) => {
      const orchestrator = createCleanupOrchestrator(logger);
      await use(orchestrator);
      await orchestrator.runAll();
    },

    apiContext: async ({ request }, use) => {
      await use(request);
    },

    ctx: async ({}, use) => {
      await use(new ScenarioContext<TState>());
    },
  });
}
