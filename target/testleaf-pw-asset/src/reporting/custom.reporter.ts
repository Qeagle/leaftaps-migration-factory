import path from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { parseBaseEnv } from '../config/env-schema';
import { resolveReportingConfig } from '../config/reporting';
import { DEFAULT_ARTIFACTS_DIR, ensureRunId } from '../core/runtime';
import { createLogger } from '../core/observability';
import { FileReportingAdapter } from './adapters/file.adapter';
import { ReporterEngineAdapter } from './adapters/reporter-engine.adapter';
import type { ReportingAdapter } from './adapters/reporting-adapter';
import { Outbox } from './outbox';
import type { FrameworkReporterOptions } from './reporter-options';

export function createStepReportingFilter(
  stepReporting: FrameworkReporterOptions['stepReporting'] = 'all',
): (test: TestCase) => boolean {
  if (stepReporting === 'all') {
    return () => true;
  }
  if (stepReporting === 'none') {
    return () => false;
  }
  return (test) => {
    const segments = test.location.file.split(path.sep);
    return stepReporting.some((folder) => segments.includes(folder));
  };
}

/**
 * Thin Playwright Reporter delegating to the configured adapter (file or
 * Reporter Engine). Playwright does NOT await `onTestEnd` — only `onEnd`'s
 * return value is awaited — so every onTestEnd operation is tracked here and
 * flushed in `onEnd`, or its async work (artifact uploads, batched results)
 * could be silently dropped when the run finishes.
 */
export default class CustomReporter implements Reporter {
  private adapter: ReportingAdapter | undefined;
  private initPromise: Promise<void> | undefined;
  private pendingTestEndOperations: Promise<void>[] = [];

  constructor(private readonly options: FrameworkReporterOptions) {
    if (!options?.testSuite) {
      throw new Error('The pw-asset reporter requires a "testSuite" option (use defineFrameworkConfig, or pass it in the reporter tuple).');
    }
  }

  onBegin(_config: FullConfig, _suite: Suite): void {
    this.initPromise = this.initialize();
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.pendingTestEndOperations.push(this.handleTestEnd(test, result));
  }

  async onEnd(result: FullResult): Promise<void> {
    await this.initPromise;
    await Promise.all(this.pendingTestEndOperations);
    await this.adapter?.onEnd(result);
  }

  private async initialize(): Promise<void> {
    const rawEnv = parseBaseEnv();
    const reportingConfig = resolveReportingConfig(rawEnv);
    const runId = ensureRunId();
    const runDir = path.join(this.options.artifactsDir ?? DEFAULT_ARTIFACTS_DIR, runId);
    const logger = createLogger(rawEnv.LOG_LEVEL).child({ runId });

    if (reportingConfig.mode === 'remote' && reportingConfig.reporterEngine) {
      const outbox = new Outbox(path.join(runDir, 'outbox.jsonl'));
      this.adapter = new ReporterEngineAdapter({
        config: reportingConfig.reporterEngine,
        delivery: reportingConfig.delivery,
        outbox,
        logger,
        isStepReportingEnabled: createStepReportingFilter(this.options.stepReporting),
      });
    } else {
      this.adapter = new FileReportingAdapter(path.join(runDir, 'report.jsonl'));
    }

    await this.adapter.onBegin({ testSuite: this.options.testSuite, environment: rawEnv.ENV });
  }

  private async handleTestEnd(test: TestCase, result: TestResult): Promise<void> {
    await this.initPromise;
    await this.adapter?.onTestEnd(test, result);
  }
}
