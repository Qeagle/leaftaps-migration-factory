import type { FullResult, TestCase, TestResult } from '@playwright/test/reporter';
import { createFileSink } from '../../core/observability';
import { normalizeTestResult } from '../normalize-result';
import { redactEvent } from '../redact-event';
import type { ReportingAdapter } from './reporting-adapter';

/** Always-available default reporting mode — writes redacted normalized events to disk, no network. */
export class FileReportingAdapter implements ReportingAdapter {
  private readonly writeLine: (line: string) => void;

  constructor(filePath: string) {
    this.writeLine = createFileSink(filePath);
  }

  async onBegin(context: { testSuite: string; environment: string }): Promise<void> {
    this.write('run-begin', context);
  }

  async onTestEnd(test: TestCase, result: TestResult): Promise<void> {
    this.write('test-result', redactEvent(normalizeTestResult(test, result)));
  }

  async onEnd(result: FullResult): Promise<void> {
    this.write('run-end', { status: result.status });
  }

  private write(kind: string, payload: unknown): void {
    this.writeLine(JSON.stringify({ kind, payload, at: new Date().toISOString() }));
  }
}
