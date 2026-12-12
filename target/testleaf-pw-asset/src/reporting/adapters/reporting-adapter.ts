import type { FullResult, TestCase, TestResult } from '@playwright/test/reporter';

/** Playwright-native lifecycle so custom.reporter.ts can stay a thin delegator. */
export interface ReportingAdapter {
  onBegin(context: { testSuite: string; environment: string }): Promise<void>;
  onTestEnd(test: TestCase, result: TestResult): Promise<void>;
  onEnd(result: FullResult): Promise<void>;
}
