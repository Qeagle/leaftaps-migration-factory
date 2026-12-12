import type { TestCase, TestResult, TestStep } from '@playwright/test/reporter';

/**
 * Minimal structural stand-ins for the Playwright reporter objects the
 * reporting code reads, so reporting logic can be tested without a real run.
 */

export interface FakeTestOptions {
  id?: string;
  /** Titles below the root suite; the root (project) title is prepended automatically. */
  titlePath?: string[];
  tags?: string[];
  project?: string;
  file?: string;
}

export function fakeTest(options: FakeTestOptions = {}): TestCase {
  return {
    id: options.id ?? 'test-1',
    tags: options.tags ?? [],
    titlePath: () => ['root', ...(options.titlePath ?? ['suite', 'does a thing'])],
    location: { file: options.file ?? '/repo/web/a.spec.ts', line: 1, column: 1 },
    parent: { project: () => ({ name: options.project ?? 'chrome' }) },
  } as unknown as TestCase;
}

export function fakeResult(overrides: Partial<TestResult> = {}): TestResult {
  return {
    status: 'passed',
    duration: 100,
    retry: 0,
    attachments: [],
    steps: [],
    ...overrides,
  } as unknown as TestResult;
}

export interface FakeStepOptions {
  title: string;
  category?: string;
  duration?: number;
  failed?: boolean;
  location?: { file: string; line: number; column: number };
}

export function fakeStep(options: FakeStepOptions): TestStep {
  return {
    title: options.title,
    category: options.category ?? 'test.step',
    duration: options.duration ?? 10,
    error: options.failed ? { message: `${options.title} failed` } : undefined,
    location: options.location,
    titlePath: () => ['parent step', options.title],
    steps: [],
  } as unknown as TestStep;
}
