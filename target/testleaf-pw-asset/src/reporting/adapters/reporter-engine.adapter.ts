import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { FullResult, TestCase, TestResult } from '@playwright/test/reporter';
import type { DeliveryLimits, ReporterEngineConfig } from '../../config/reporting';
import { defaultAttachmentPolicy } from '../../core/observability';
import type { Logger } from '../../core/observability';
import type { NormalizedArtifact, NormalizedStep } from '../events';
import { normalizeArtifacts, normalizeSteps, normalizeTestResult } from '../normalize-result';
import { redactEvent } from '../redact-event';
import { OUTBOX_ENDPOINTS } from '../outbox';
import type { Outbox, OutboxKind } from '../outbox';
import { retryDelivery } from '../delivery-retry';
import type { ReportingAdapter } from './reporting-adapter';

interface ReporterEngineResultPayload {
  testName: string;
  status: 'passed' | 'failed' | 'skipped';
  duration: number;
  error?: string;
  stackTrace?: string;
  screenshots: string[];
  videos: string[];
  traces: string[];
  metadata: Record<string, unknown>;
}

interface RunningSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
}

export interface ReporterEngineAdapterOptions {
  config: ReporterEngineConfig;
  delivery: DeliveryLimits;
  outbox: Outbox;
  logger: Logger;
  /** Only tests matching this are reported at step granularity (see FrameworkReporterOptions.stepReporting). */
  isStepReportingEnabled: (test: TestCase) => boolean;
}

/**
 * Real integration with the Reporter Engine REST API.
 * Assumption flagged for confirmation once VPN access is available: the
 * `POST /tests/batch/results` payload shape (`{ executionId, results: [...] }`)
 * is inferred from the single-result `/tests/result` shape — the repo's docs
 * don't show the batch schema explicitly.
 */
export class ReporterEngineAdapter implements ReportingAdapter {
  private token: string | undefined;
  private executionId: string | undefined;
  private resultBuffer: ReporterEngineResultPayload[] = [];
  private flushTimer: NodeJS.Timeout | undefined;
  private summary: RunningSummary = { total: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 };

  constructor(private readonly options: ReporterEngineAdapterOptions) {}

  async onBegin(context: { testSuite: string; environment: string }): Promise<void> {
    const body = (await this.callApi('/tests/start', 'POST', {
      projectId: this.options.config.projectId,
      testSuite: context.testSuite,
      environment: context.environment,
      framework: 'Playwright',
    })) as { reportId?: string; data?: { executionId?: string } };

    this.executionId = body.data?.executionId ?? body.reportId;
    if (!this.executionId) {
      throw new Error('Reporter Engine /tests/start response did not include an executionId/reportId.');
    }

    this.flushTimer = setInterval(() => {
      this.flush().catch((error: unknown) => {
        this.options.logger.warn('Periodic batch flush failed', { error: String(error) });
      });
    }, this.options.delivery.batchIntervalMs);
    this.flushTimer.unref();
  }

  async onTestEnd(test: TestCase, result: TestResult): Promise<void> {
    const normalized = normalizeTestResult(test, result);
    const testFailed = normalized.status === 'failed';

    this.summary.total += 1;
    this.summary.durationMs += normalized.durationMs;
    this.summary[normalized.status] += 1;

    const { screenshots, videos, traces } = await this.uploadEligibleArtifacts(
      normalizeArtifacts(test, result),
      testFailed,
    );

    this.resultBuffer.push(
      redactEvent({
        testName: normalized.testName,
        status: normalized.status,
        duration: normalized.durationMs,
        error: normalized.error,
        stackTrace: normalized.stackTrace,
        screenshots,
        videos,
        traces,
        metadata: normalized.metadata,
      }),
    );

    if (this.options.isStepReportingEnabled(test)) {
      for (const step of normalizeSteps(test, result)) {
        await this.reportStep(step);
      }
    }

    if (this.resultBuffer.length >= this.options.delivery.batchSize) {
      await this.flush();
    }
  }

  async onEnd(_result: FullResult): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
    }
    await this.flush();

    const passRate = this.summary.total > 0 ? Math.round((this.summary.passed / this.summary.total) * 100) : 0;
    await this.deliverOrOutbox(
      'run-complete',
      { executionId: this.executionId, summary: { ...this.summary, passRate } },
      'Run completion reporting failed, persisting to outbox',
    );
  }

  private async uploadEligibleArtifacts(
    artifacts: NormalizedArtifact[],
    testFailed: boolean,
  ): Promise<{ screenshots: string[]; videos: string[]; traces: string[] }> {
    const screenshots: string[] = [];
    const videos: string[] = [];
    const traces: string[] = [];

    for (const artifact of artifacts) {
      const eligible =
        (artifact.type === 'screenshot' && defaultAttachmentPolicy.shouldUploadScreenshot(testFailed))
        || (artifact.type === 'video' && defaultAttachmentPolicy.shouldUploadVideo(testFailed))
        || (artifact.type === 'trace' && defaultAttachmentPolicy.shouldUploadTrace(testFailed));
      if (!eligible) {
        continue;
      }
      try {
        const artifactUrl = await this.uploadArtifact(artifact);
        if (artifact.type === 'screenshot') {
          screenshots.push(artifactUrl);
        } else if (artifact.type === 'video') {
          videos.push(artifactUrl);
        } else if (artifact.type === 'trace') {
          traces.push(artifactUrl);
        }
      } catch (error) {
        this.options.logger.warn('Artifact upload failed', { error: String(error), filePath: artifact.filePath });
      }
    }

    return { screenshots, videos, traces };
  }

  private async uploadArtifact(artifact: NormalizedArtifact): Promise<string> {
    return retryDelivery(async () => {
      const token = await this.authenticate();
      const fileBuffer = readFileSync(artifact.filePath);
      const form = new FormData();
      form.append('file', new Blob([fileBuffer]), basename(artifact.filePath));
      form.append('reportId', this.mustExecutionId());
      form.append('testName', artifact.testName);
      form.append('type', artifact.type);

      const response = await fetch(`${this.options.config.baseUrl}/tests/artifact`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!response.ok) {
        throw new Error(`Artifact upload failed with status ${response.status}`);
      }
      const body = (await response.json()) as { artifactUrl?: string };
      if (!body.artifactUrl) {
        throw new Error('Artifact upload response missing artifactUrl');
      }
      return body.artifactUrl;
    }, { maxAttempts: this.options.delivery.maxRetries, backoffMs: this.options.delivery.retryBackoffMs });
  }

  private async reportStep(step: NormalizedStep): Promise<void> {
    await this.deliverOrOutbox(
      'test-step',
      {
        reportId: this.executionId,
        testName: step.testName,
        stepName: step.stepName,
        status: step.status,
        duration: step.durationMs,
        description: step.description,
      },
      'Step reporting failed, persisting to outbox',
    );
  }

  private async flush(): Promise<void> {
    if (this.resultBuffer.length === 0) {
      return;
    }
    const batch = this.resultBuffer.splice(0, this.resultBuffer.length);
    await this.deliverOrOutbox(
      'test-result-batch',
      { executionId: this.executionId, results: batch },
      'Batch result submission failed, persisting to outbox',
    );
  }

  /**
   * Sends one reporting call; if it still fails after bounded retries, the
   * exact request body (including the run's executionId/reportId) is
   * persisted so `pw-asset replay-reporting` can resend it unchanged.
   */
  private async deliverOrOutbox(kind: OutboxKind, body: object, failureMessage: string): Promise<void> {
    try {
      // Never send a call Reporter Engine can't attribute to this run.
      this.mustExecutionId();
      await this.callApi(OUTBOX_ENDPOINTS[kind], 'POST', body);
    } catch (error) {
      this.options.logger.warn(failureMessage, { error: String(error) });
      this.options.outbox.append({
        kind,
        payload: body,
        failedAt: new Date().toISOString(),
        reason: String(error),
      });
    }
  }

  private async authenticate(): Promise<string> {
    if (this.token) {
      return this.token;
    }
    const response = await fetch(`${this.options.config.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: this.options.config.username, password: this.options.config.password }),
    });
    const body = (await response.json()) as { token?: string; error?: string };
    if (!response.ok || !body.token) {
      throw new Error(`Reporter Engine login failed: ${body.error ?? response.statusText}`);
    }
    this.token = body.token;
    return this.token;
  }

  /** On 401 the token is cleared so the next retryDelivery attempt re-authenticates. */
  private async callApi(path: string, method: string, jsonBody?: unknown): Promise<unknown> {
    return retryDelivery(async () => {
      const token = await this.authenticate();
      const response = await fetch(`${this.options.config.baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: jsonBody !== undefined ? JSON.stringify(jsonBody) : undefined,
      });
      if (response.status === 401) {
        this.token = undefined;
        throw new Error(`Reporter Engine ${method} ${path} unauthorized`);
      }
      if (!response.ok) {
        throw new Error(`Reporter Engine ${method} ${path} failed with status ${response.status}`);
      }
      return response.json();
    }, { maxAttempts: this.options.delivery.maxRetries, backoffMs: this.options.delivery.retryBackoffMs });
  }

  private mustExecutionId(): string {
    if (!this.executionId) {
      throw new Error('Reporter Engine executionId not set — onBegin must run first.');
    }
    return this.executionId;
  }
}
