import type { TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import type { ArtifactType, NormalizedArtifact, NormalizedStep, NormalizedTestResult, TestOutcome } from './events';

/** 'timedOut'/'interrupted' both normalize to 'failed'; original status is preserved in metadata/originalStatus. */
function mapStatus(status: TestResult['status']): TestOutcome {
  if (status === 'passed') {
    return 'passed';
  }
  if (status === 'skipped') {
    return 'skipped';
  }
  return 'failed';
}

export function normalizeTestResult(test: TestCase, result: TestResult): NormalizedTestResult {
  return {
    testId: test.id,
    testName: test.titlePath().slice(1).join(' > '),
    status: mapStatus(result.status),
    originalStatus: result.status,
    durationMs: result.duration,
    error: result.error?.message,
    stackTrace: result.error?.stack,
    tags: test.tags,
    metadata: {
      retry: result.retry,
      project: test.parent.project()?.name,
    },
  };
}

export function normalizeSteps(test: TestCase, result: TestResult): NormalizedStep[] {
  const testId = test.id;
  const testName = test.titlePath().slice(1).join(' > ');
  return result.steps
    .filter((step: TestStep) => step.category === 'test.step')
    .map((step: TestStep) => ({
      testId,
      testName,
      stepName: step.titlePath().at(-1) ?? 'step',
      status: step.error ? 'failed' : 'passed',
      durationMs: step.duration,
      description: step.location ? `${step.location.file}:${step.location.line}` : undefined,
    }));
}

const ARTIFACT_TYPE_BY_ATTACHMENT_NAME: Record<string, ArtifactType> = {
  screenshot: 'screenshot',
  video: 'video',
  trace: 'trace',
};

export function normalizeArtifacts(test: TestCase, result: TestResult): NormalizedArtifact[] {
  const testId = test.id;
  const testName = test.titlePath().slice(1).join(' > ');
  return result.attachments
    .filter((attachment) => attachment.path !== undefined)
    .map((attachment) => ({
      testId,
      testName,
      type: ARTIFACT_TYPE_BY_ATTACHMENT_NAME[attachment.name] ?? 'other',
      filePath: attachment.path as string,
    }));
}
