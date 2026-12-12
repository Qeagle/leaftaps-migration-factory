# Changelog

All notable changes to `@testleaf/pw-asset` are documented here. Versions follow semver.

## Unreleased

- Reporter outbox and `replay-reporting`:
  - Fixed: outboxed Reporter Engine events couldn't be attributed to their run. In 1.0.0, outboxed results, steps and run summaries were stored without the run's `executionId`/`reportId` (and steps with `durationMs` instead of `duration`), and `replay-reporting` sent them as-is. Each failed call is now outboxed as its exact request body and replayed unchanged to the endpoint it failed on.
  - A failed result batch is outboxed as one `test-result-batch` entry, replayed to `/tests/batch/results`, instead of one `test-result` entry per result replayed to `/tests/result`.
  - `replay-reporting` skips entries with no run id (outboxes written by 1.0.0) with a warning instead of sending them.
  - Fixed: re-running `replay-reporting` resent every entry, duplicating events already delivered. Each entry Reporter Engine accepts is now removed from the outbox; failed and skipped entries stay for the next attempt.

## 1.0.0 — 2026-09-18

Initial release for the Testleaf FDE program, adapted from a production Playwright BDD framework.

- Core helpers moved unchanged, except for the runtime changes listed below:
  - auth: `WorkerSessionManager`, `LoginContract`
  - http: response helpers, origin allowlist, `HttpError`, safe-GET retry
  - data: ownership ledger, unique IDs, cleanup orchestrator
  - runtime
  - observability: logger, redaction, attachment policy
- Runtime changes:
  - `resolveConcurrencyPolicy` accepts any environment name.
  - New `DEFAULT_ARTIFACTS_DIR` and `runArtifactsDir`.
- Config:
  - Shared env schema with `createEnvSchema`/`parseEnv`/`parseBaseEnv`.
  - `HEADLESS` and `SLOW_MO` are now validated variables.
  - `defineFrameworkConfig` handles reporters (optional Cucumber HTML/JSON), headless/slowMo and capture settings.
  - `buildProjects` matches both `*.spec.ts` and playwright-bdd `*.spec.js` files.
- Fixtures:
  - `createBaseTest` is built on playwright-bdd's `test`, with an optional `prepareContext` hook for app-specific context setup.
  - New `ctx: ScenarioContext` fixture.
  - `cleanup` is torn down before the API request context. Generated BDD tests request fixtures alphabetically; without this ordering, API cleanup ran after the request context was disposed.
- Reporter:
  - Takes options `{ testSuite, artifactsDir, stepReporting }`.
  - Step reporting defaults to every test, so every Gherkin step is reported.
- Tools and CLI:
  - `runPreflight` and `reconcileCleanup` take app-specific inputs through a reconciler registry.
  - New `pw-asset` CLI. `check-test-metadata` and `assert-run-complete` run `bddgen` first.
- Shared `tsconfig.base.json`, `eslint.base.mjs`, and parameterized Azure Pipelines templates (`npmAuthenticate` option, Cucumber report artifacts).
