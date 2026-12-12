# @testleaf/pw-asset

The reusable **asset** half of the Playwright automation framework: every
application-agnostic piece, released as a versioned npm package. Each
**consumption** project (e.g. `leaftaps-pw-framework`) installs a pinned
version and adds only its own features, steps, domains and environment config.

Scenarios are written in Gherkin and run on the Playwright Test runner through
[playwright-bdd](https://vitalets.github.io/playwright-bdd/). That keeps
Playwright fixtures, projects, trace/video, retries and blob merging.

## What's inside

| Import | Contents |
| --- | --- |
| `@testleaf/pw-asset` | Core helpers: `WorkerSessionManager`/`LoginContract`, `expectSuccessJson`/`readJsonResponse`/`HttpError`, `createOriginAllowlist`, `retrySafeGet`, `generateUniqueName`, `createFileOwnershipLedger`, `createCleanupOrchestrator`, `ensureRunId`, `createLogger`/`redact` |
| `@testleaf/pw-asset/config` | `createEnvSchema`/`parseEnv`/`parseBaseEnv`/`booleanFlag`, `loadDotenv`, `buildProjects`, `defineFrameworkConfig`, `resolveReportingConfig`, `BaseEnvironmentConfig` |
| `@testleaf/pw-asset/fixtures` | `createBaseTest`, `ScenarioContext`, fixture types |
| `@testleaf/pw-asset/reporter` | Playwright reporter: file mode, or Reporter Engine with batching, retries and outbox |
| `@testleaf/pw-asset/reporting` | Adapters, `Outbox`, normalized events (for tooling) |
| `@testleaf/pw-asset/tools` | `runPreflight`, `reconcileCleanup` |
| `@testleaf/pw-asset/eslint` | `createBaseConfig({ tsconfigRootDir })` shared flat config |
| `@testleaf/pw-asset/tsconfig.base.json` | Shared strict compiler options |
| `pw-asset` (bin) | `check-test-metadata`, `assert-run-complete`, `merge-reports`, `replay-reporting`, `benchmark` |
| `pipelines/templates/*.yml` | Azure Pipelines job templates, referenced as `...yml@asset` |

## Using it in a consumption project

```bash
npm install @testleaf/pw-asset@1.0.0 @playwright/test playwright-bdd zod
```

`@playwright/test` and `playwright-bdd` are **peer dependencies**. The project
installs them once and the asset uses those copies. Two copies of
`@playwright/test` break Playwright, so never consume the asset through
`npm link` or a `file:` directory symlink; install the packed tarball or the
published version instead.

**1. Environment:** extend the shared variables with your application's own.

```ts
// config/environment.schema.ts
export const RawEnvSchema = createEnvSchema({
  envNames: ['dev', 'qa', 'uat'],
  defaultEnv: 'dev',
  extension: { DEV_APP_BASE_URL: z.url(), /* ... */ FEATURE_GATE: booleanFlag() },
});
export const parseRawEnv = (source = process.env) => parseEnv(RawEnvSchema, source);
```

The shared variables are `ENV`, `RUN_CONTEXT`, `AUTH_CACHE`, `REPORTING_MODE`,
`REPORTER_ENGINE_*`, `LOG_LEVEL`, `HEADLESS` and `SLOW_MO`.

**2. Base fixtures:** wire in your environment, login and context setup.

```ts
// src/fixtures/base.fixture.ts
export const test = createBaseTest<EnvironmentConfig, ScenarioState>({
  resolveEnvironment: () => resolveEnvironmentConfig(parseRawEnv()),
  createLoginContract: (browser, env) => new ApplicationLoginAdapter(browser, env.appBaseUrl),
  prepareContext: (context) => prepareAppContext(context), // optional: stubs, init scripts
});
```

- **Worker fixtures:** `environment`, `workerSession`, `ledger`, `workerLogger`.
- **Test fixtures:** `logger`, `cleanup` (LIFO, runs even on failure, before the request context closes), `apiContext`, `ctx` (typed per-scenario state).
- **`context`:** carries the worker's authenticated session.
- **Browser-free API scenarios:** a scenario that doesn't request `page`/`context` launches no browser.

**3. Steps:** `steps/bdd.ts` must re-export the test so playwright-bdd can find it.

```ts
import { createBdd } from 'playwright-bdd';
import { test } from '@fixtures/application.fixture';
export { test };
export const { Given, When, Then, Before, After } = createBdd(test);
```

**4. Playwright config**

```ts
const testDir = defineBddConfig({ features: 'features/**/*.feature', steps: 'steps/**/*.ts', featuresRoot: 'features' });
export default defineFrameworkConfig({
  env: rawEnv,
  testDir,
  projects: buildProjects({ baseURL: environment.appBaseUrl }), // chrome + edge for web/flows, api for api
  reporter: { testSuite: 'my-project' },                        // stepReporting defaults to 'all'
  cucumberReports: true,
  overrides: { workers: 1 },
});
```

**5. Tooling:** wire tsconfig, ESLint and package scripts.

- tsconfig: `"extends": "@testleaf/pw-asset/tsconfig.base.json"`.
- ESLint: `...createBaseConfig({ tsconfigRootDir: import.meta.dirname })`, followed by the project's boundary rules.
- Scripts: `"test": "bddgen && playwright test"` and `"check-test-metadata": "pw-asset check-test-metadata"`.

## Developing the asset

```bash
npm install
npm run verify          # lint, typecheck, unit + integration tests
npm run build           # dist/ (CommonJS + .d.ts)
npm pack --dry-run      # check what ships
npm run pack:consumer   # write the tarball into ../leaftaps-pw-framework/vendor
```

The asset is imported as compiled `dist/`, so source files use **relative
imports only**; tsc does not rewrite path aliases. `src/core` never imports
config, fixtures or reporting.

## Versioning and release

- **Versioning:** semver.
  - Patch: fixes.
  - Minor: backward-compatible additions.
  - Major: any change a consumption project must adapt to, such as renamed exports, fixture or env-variable changes, or template parameters.
- **Release steps:**
  1. Update `CHANGELOG.md` and `version` in `package.json`.
  2. Merge to `main`.
  3. Tag `vX.Y.Z`. The tag pipeline runs `verify` and then `npm publish` to the Azure Artifacts feed (TODO(confirm): feed URL in `.npmrc` and `publishConfig`).
- **Consumption projects:** pin the exact version and the matching `ref: refs/tags/vX.Y.Z` for the pipeline templates.
