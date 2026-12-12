import path from 'node:path';
import { config as loadEnvFile } from 'dotenv';
import { defineBddConfig } from 'playwright-bdd';
import { buildProjects, defineFrameworkConfig, loadDotenv } from '@testleaf/pw-asset/config';
import { parseRawEnv } from './config/environment.schema';
import { resolveEnvironmentConfig } from './config/environments';

// Read the .env next to this file, whatever the working directory: the VS Code
// Playwright extension loads this config from the workspace root, where
// loadDotenv() (which reads ./.env) finds nothing. Variables already set win.
loadEnvFile({ path: path.join(__dirname, '.env'), quiet: true });
loadDotenv();

// Fails fast rather than silently defaulting on bad/missing env.
const rawEnv = parseRawEnv();
const environment = resolveEnvironmentConfig(rawEnv);

// Compiles features/**/*.feature into Playwright specs under .features-gen/,
// mirroring the features/{web,api,flows} layer folders the projects select on.
// Run `npx bddgen` (the npm test scripts do) before `playwright test`.
const testDir = defineBddConfig({
  features: 'features/**/*.feature',
  steps: 'steps/**/*.ts',
  // Absolute: playwright-bdd checks featuresRoot against the working directory
  // before resolving it, which fails when the config is loaded from elsewhere.
  featuresRoot: path.join(__dirname, 'features'),
});

// UI & demo execution (local only — CI always runs headless with no slowMo):
// - HEADLESS: false (default) shows the browser; true runs it in the background.
// - SLOW_MO : ms between actions (default 500 for a readable demo; 0 for max speed).
export default defineFrameworkConfig({
  env: rawEnv,
  testDir,
  projects: buildProjects({ baseURL: environment.appBaseUrl }),
  reporter: { testSuite: 'leaftaps-pw-framework' },
  cucumberReports: true,
  overrides: {
    timeout: 120_000,
    fullyParallel: false,
    workers: 1,
  },
});
