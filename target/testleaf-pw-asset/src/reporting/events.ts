export type TestOutcome = 'passed' | 'failed' | 'skipped';

export interface NormalizedTestResult {
  testId: string;
  testName: string;
  status: TestOutcome;
  /** Playwright's original status ('timedOut'/'interrupted' both normalize to 'failed' above). */
  originalStatus: string;
  durationMs: number;
  error?: string;
  stackTrace?: string;
  tags: string[];
  metadata: Record<string, unknown>;
}

export interface NormalizedStep {
  testId: string;
  testName: string;
  stepName: string;
  status: TestOutcome;
  durationMs: number;
  description?: string;
}

export type ArtifactType = 'screenshot' | 'video' | 'trace' | 'log' | 'other';

export interface NormalizedArtifact {
  testId: string;
  testName: string;
  type: ArtifactType;
  filePath: string;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  passRate: number;
}
