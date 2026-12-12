export interface ConcurrencyPolicy {
  workers: number | undefined;
  fullyParallel: boolean;
  retries: number;
  forbidOnly: boolean;
}

export interface ConcurrencyPolicyOptions {
  /** Environments allowed unrestricted parallelism; every other environment is capped at `sharedEnvironmentWorkers`. */
  unrestrictedEnvironments?: readonly string[];
  sharedEnvironmentWorkers?: number;
}

/**
 * TODO(confirm): no team-approved concurrency policy exists yet. Proposed
 * default — unrestricted parallelism in dev, capped in shared qa/uat so
 * automation doesn't overload those environments.
 */
export function resolveConcurrencyPolicy(
  envName: string,
  isCi: boolean,
  options: ConcurrencyPolicyOptions = {},
): ConcurrencyPolicy {
  const unrestricted = options.unrestrictedEnvironments ?? ['dev'];
  return {
    workers: unrestricted.includes(envName) ? undefined : (options.sharedEnvironmentWorkers ?? 4),
    fullyParallel: true,
    retries: isCi ? 2 : 0,
    forbidOnly: isCi,
  };
}
