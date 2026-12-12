import type { PlaywrightTestConfig, ReporterDescription } from '@playwright/test';
import { defineConfig } from '@playwright/test';
import { cucumberReporter } from 'playwright-bdd';
import type { FrameworkReporterOptions } from '../reporting/reporter-options';
import type { BaseEnv } from './env-schema';
import type { FrameworkProject } from './projects';

export interface CucumberReportOptions {
  /** Default: cucumber-report */
  outputDir?: string;
}

export interface FrameworkConfigOptions {
  /** Validated environment — only the run-context and local display settings are read here. */
  env: Pick<BaseEnv, 'RUN_CONTEXT' | 'HEADLESS' | 'SLOW_MO'>;
  /** For BDD projects, the value returned by playwright-bdd's `defineBddConfig()`. */
  testDir: string;
  projects: FrameworkProject[];
  reporter: FrameworkReporterOptions;
  globalSetup?: string;
  /** Emit Cucumber HTML + JSON reports (playwright-bdd) alongside the Playwright HTML report. */
  cucumberReports?: boolean | CucumberReportOptions;
  /** Default: playwright-report */
  htmlReportDir?: string;
  /** Top-level settings applied last (e.g. workers, fullyParallel, timeout). */
  overrides?: Omit<PlaywrightTestConfig, 'use' | 'reporter' | 'projects' | 'testDir' | 'globalSetup'>;
  /** Shared `use` options merged over the framework defaults. */
  use?: PlaywrightTestConfig['use'];
}

const LOCAL_DEFAULT_SLOW_MO_MS = 500;

/**
 * Builds the Playwright config every consuming project shares: CI-aware
 * headless/slowMo, capture settings, retries, and the reporter set (list,
 * html, framework reporter, blob in CI, optional Cucumber reports). In CI,
 * each parallel job's blob-report is later merged offline by the Finalize
 * pipeline stage (`pw-asset merge-reports`).
 */
export function defineFrameworkConfig(options: FrameworkConfigOptions): PlaywrightTestConfig {
  const isCi = options.env.RUN_CONTEXT === 'ci';

  // Local/demo: browser visible with a readable slowMo unless HEADLESS/SLOW_MO say otherwise.
  const headless = isCi ? true : (options.env.HEADLESS ?? false);
  const slowMo = isCi ? 0 : (options.env.SLOW_MO ?? LOCAL_DEFAULT_SLOW_MO_MS);

  const reporters: ReporterDescription[] = [
    ['list'],
    ['html', { outputFolder: options.htmlReportDir ?? 'playwright-report', open: 'never' }],
    [require.resolve('../reporter'), options.reporter],
  ];
  if (options.cucumberReports) {
    const outputDir = typeof options.cucumberReports === 'object'
      ? (options.cucumberReports.outputDir ?? 'cucumber-report')
      : 'cucumber-report';
    reporters.push(
      cucumberReporter('html', { outputFile: `${outputDir}/index.html` }),
      cucumberReporter('json', { outputFile: `${outputDir}/report.json` }),
    );
  }
  if (isCi) {
    reporters.push(['blob', { outputDir: 'blob-report' }]);
  }

  return defineConfig({
    testDir: options.testDir,
    forbidOnly: isCi,
    retries: isCi ? 2 : 0,
    globalSetup: options.globalSetup,
    reporter: reporters,
    ...options.overrides,
    use: {
      headless,
      launchOptions: {
        slowMo,
      },
      actionTimeout: 20_000,
      navigationTimeout: 45_000,
      screenshot: 'on',
      video: 'on',
      trace: 'on',
      ...options.use,
    },
    projects: options.projects,
  });
}
