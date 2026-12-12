import { createBaseTest } from '@testleaf/pw-asset/fixtures';
import { parseRawEnv } from '@config/environment.schema';
import { resolveEnvironmentConfig } from '@config/environments';
import type { EnvironmentConfig } from '@config/environments';
import { ApplicationLoginAdapter } from '@domains/authentication';
import type { ScenarioState } from './scenario-state';

/**
 * LeafTaps' base `test`: the asset's generic fixtures (environment, worker
 * session, ledger, loggers, cleanup, apiContext, ctx) wired to this
 * application's environment resolution, login adapter and context setup.
 * Domain fixtures extend this.
 */
export const test = createBaseTest<EnvironmentConfig, ScenarioState>({
  resolveEnvironment: () => resolveEnvironmentConfig(parseRawEnv()),
  createLoginContract: (browser, environment) => new ApplicationLoginAdapter(browser, environment.appBaseUrl),
});

export { expect } from '@playwright/test';
