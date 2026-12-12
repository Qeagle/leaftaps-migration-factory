import type { APIRequestContext } from '@playwright/test';
import type { WorkerSessionManager } from '../core/auth';
import type { OwnershipLedger, CleanupOrchestrator } from '../core/data';
import type { Logger } from '../core/observability';
import type { BaseEnvironmentConfig } from '../config/environment';
import type { ScenarioContext } from './scenario-context';

/** Fixtures created once per worker process and reused across that worker's tests. */
export interface BaseWorkerFixtures<TEnv extends BaseEnvironmentConfig = BaseEnvironmentConfig> {
  environment: TEnv;
  workerSession: WorkerSessionManager;
  ledger: OwnershipLedger;
  workerLogger: Logger;
}

/** Fixtures created fresh for each test. */
export interface BaseTestFixtures<TState extends object = Record<string, unknown>> {
  logger: Logger;
  cleanup: CleanupOrchestrator;
  apiContext: APIRequestContext;
  /** Per-scenario state shared between BDD steps. */
  ctx: ScenarioContext<TState>;
}
