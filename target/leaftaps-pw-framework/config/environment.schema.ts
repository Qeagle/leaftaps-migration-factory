import { z } from 'zod';
import { createEnvSchema, parseEnv } from '@testleaf/pw-asset/config';

const requiredNonEmpty = z.string().min(1, 'must not be empty');

/**
 * LeafTaps environment: the asset's shared variables (RUN_CONTEXT, AUTH_CACHE,
 * REPORTING_MODE/REPORTER_ENGINE_*, LOG_LEVEL, HEADLESS, SLOW_MO) plus the
 * application's URL and credentials. Add more names to `envNames` (and a
 * matching block of variables) when a second environment appears.
 */
export const RawEnvSchema = createEnvSchema({
  envNames: ['demo'],
  defaultEnv: 'demo',
  extension: {
    DEMO_APP_BASE_URL: z.url(),
    DEMO_APP_USERNAME: requiredNonEmpty,
    DEMO_APP_PASSWORD: requiredNonEmpty,
  },
});

export type RawEnv = z.infer<typeof RawEnvSchema>;
export type EnvName = RawEnv['ENV'];

/** Parses and validates process.env; throws an aggregated message on any bad/missing variable. */
export function parseRawEnv(source: NodeJS.ProcessEnv = process.env): RawEnv {
  return parseEnv(RawEnvSchema, source);
}
