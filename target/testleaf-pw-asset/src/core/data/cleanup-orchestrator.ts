export type CleanupTask = () => Promise<void>;

export interface CleanupOrchestrator {
  register(task: CleanupTask): void;
  runAll(): Promise<void>;
}

export interface CleanupLogger {
  warn(message: string, fields?: Record<string, unknown>): void;
}

/**
 * Runs registered cleanup tasks in reverse-registration order (LIFO),
 * continuing through individual failures and aggregating them into one thrown
 * error so teardown always attempts every owned resource instead of stopping
 * at the first failure.
 */
export function createCleanupOrchestrator(logger?: CleanupLogger): CleanupOrchestrator {
  const tasks: CleanupTask[] = [];

  return {
    register(task: CleanupTask): void {
      tasks.push(task);
    },
    async runAll(): Promise<void> {
      const errors: unknown[] = [];
      for (const task of tasks.slice().reverse()) {
        try {
          await task();
        } catch (error) {
          logger?.warn('Cleanup task failed', { error: error instanceof Error ? error.message : String(error) });
          errors.push(error);
        }
      }
      tasks.length = 0;
      if (errors.length > 0) {
        throw new AggregateError(errors, `${errors.length} cleanup task(s) failed`);
      }
    },
  };
}
