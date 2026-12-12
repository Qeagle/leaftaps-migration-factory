import type { BaseEnv } from './env-schema';

export type ReportingMode = 'file' | 'remote';

export interface ReporterEngineConfig {
  baseUrl: string;
  username: string;
  password: string;
  projectId: string;
}

export interface DeliveryLimits {
  /** Flush the result buffer after this many results. */
  batchSize: number;
  /** Flush the result buffer after this much time even if batchSize isn't reached. */
  batchIntervalMs: number;
  /** Bounded retry attempts for a single Reporter Engine call before falling back to the outbox. */
  maxRetries: number;
  retryBackoffMs: number;
}

export interface ReportingConfig {
  mode: ReportingMode;
  reporterEngine?: ReporterEngineConfig;
  delivery: DeliveryLimits;
}

const DEFAULT_DELIVERY_LIMITS: DeliveryLimits = {
  batchSize: 20,
  batchIntervalMs: 5_000,
  maxRetries: 3,
  retryBackoffMs: 500,
};

type ReportingEnv = Pick<
  BaseEnv,
  'REPORTING_MODE' | 'REPORTER_ENGINE_BASE_URL' | 'REPORTER_ENGINE_USERNAME' | 'REPORTER_ENGINE_PASSWORD' | 'REPORTER_ENGINE_PROJECT_ID'
>;

/**
 * Resolves reporting mode/credentials/limits from validated env.
 * `env-schema.ts` already enforces remote-required fields; the checks here
 * are a defensive guard against this function being called independently.
 */
export function resolveReportingConfig(raw: ReportingEnv): ReportingConfig {
  if (raw.REPORTING_MODE !== 'remote') {
    return { mode: 'file', delivery: DEFAULT_DELIVERY_LIMITS };
  }

  if (!raw.REPORTER_ENGINE_BASE_URL || !raw.REPORTER_ENGINE_USERNAME || !raw.REPORTER_ENGINE_PASSWORD) {
    throw new Error('REPORTING_MODE=remote requires REPORTER_ENGINE_BASE_URL/USERNAME/PASSWORD.');
  }

  return {
    mode: 'remote',
    reporterEngine: {
      baseUrl: raw.REPORTER_ENGINE_BASE_URL,
      username: raw.REPORTER_ENGINE_USERNAME,
      password: raw.REPORTER_ENGINE_PASSWORD,
      projectId: raw.REPORTER_ENGINE_PROJECT_ID,
    },
    delivery: DEFAULT_DELIVERY_LIMITS,
  };
}
