import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ReporterDescription } from '@playwright/test';
import { defineFrameworkConfig } from '../../src/config/define-config';
import type { FrameworkConfigOptions } from '../../src/config/define-config';

function build(overrides: Partial<FrameworkConfigOptions> = {}) {
  return defineFrameworkConfig({
    env: { RUN_CONTEXT: 'local', HEADLESS: undefined, SLOW_MO: undefined },
    testDir: '.features-gen',
    projects: [{ name: 'api', testMatch: ['api/**/*.spec.js'] }],
    reporter: { testSuite: 'my-project' },
    ...overrides,
  });
}

function reporterNames(reporters: unknown): string[] {
  return (reporters as ReporterDescription[]).map(([name]) => name);
}

describe('defineFrameworkConfig', () => {
  it('runs headed with a readable slowMo and no retries locally', () => {
    const config = build();
    assert.equal(config.use?.headless, false);
    assert.equal(config.use?.launchOptions?.slowMo, 500);
    assert.equal(config.retries, 0);
    assert.equal(config.forbidOnly, false);
  });

  it('honours HEADLESS and SLOW_MO locally, including SLOW_MO=0', () => {
    const config = build({ env: { RUN_CONTEXT: 'local', HEADLESS: true, SLOW_MO: 0 } });
    assert.equal(config.use?.headless, true);
    assert.equal(config.use?.launchOptions?.slowMo, 0);
  });

  it('forces headless, no slowMo, retries, forbidOnly and a blob report in CI', () => {
    const config = build({ env: { RUN_CONTEXT: 'ci', HEADLESS: false, SLOW_MO: 1_000 } });
    assert.equal(config.use?.headless, true);
    assert.equal(config.use?.launchOptions?.slowMo, 0);
    assert.equal(config.retries, 2);
    assert.equal(config.forbidOnly, true);
    assert.deepEqual((config.reporter as ReporterDescription[]).at(-1), ['blob', { outputDir: 'blob-report' }]);
  });

  it('wires list, html and the framework reporter with its options, and no blob report locally', () => {
    const config = build({ reporter: { testSuite: 'my-project', stepReporting: 'none' }, htmlReportDir: 'out/html' });
    const reporters = config.reporter as ReporterDescription[];

    assert.deepEqual(reporters[0], ['list']);
    assert.deepEqual(reporters[1], ['html', { outputFolder: 'out/html', open: 'never' }]);
    const [frameworkReporter, frameworkOptions] = reporters[2] ?? [];
    assert.match(path.basename(frameworkReporter ?? ''), /^reporter\.(ts|js)$/);
    assert.deepEqual(frameworkOptions, { testSuite: 'my-project', stepReporting: 'none' });
    assert.equal(reporterNames(reporters).includes('blob'), false);
  });

  it('adds Cucumber HTML + JSON reports only when requested', () => {
    assert.equal(reporterNames(build().reporter).filter((name) => name.includes('cucumber')).length, 0);

    const defaults = (build({ cucumberReports: true }).reporter as ReporterDescription[]).slice(3);
    assert.deepEqual(defaults.map(([, options]) => (options as { outputFile: string }).outputFile), [
      'cucumber-report/index.html',
      'cucumber-report/report.json',
    ]);

    const custom = (build({ cucumberReports: { outputDir: 'reports/cucumber' } }).reporter as ReporterDescription[]).slice(3);
    assert.deepEqual(custom.map(([, options]) => (options as { outputFile: string }).outputFile), [
      'reports/cucumber/index.html',
      'reports/cucumber/report.json',
    ]);
  });

  it('applies top-level overrides and merges `use` over the capture defaults', () => {
    const config = build({ overrides: { workers: 1, retries: 5 }, use: { trace: 'retain-on-failure', baseURL: 'https://x' } });
    assert.equal(config.workers, 1);
    assert.equal(config.retries, 5);
    assert.equal(config.use?.trace, 'retain-on-failure');
    assert.equal(config.use?.baseURL, 'https://x');
    assert.equal(config.use?.video, 'on');
    assert.equal(config.use?.screenshot, 'on');
    assert.equal(config.use?.actionTimeout, 20_000);
  });

  it('passes testDir, globalSetup and projects through unchanged', () => {
    const projects = [{ name: 'chrome' }, { name: 'api' }];
    const config = build({ testDir: 'tests', globalSetup: './global-setup.ts', projects });
    assert.equal(config.testDir, 'tests');
    assert.equal(config.globalSetup, './global-setup.ts');
    assert.deepEqual(config.projects, projects);
  });
});
