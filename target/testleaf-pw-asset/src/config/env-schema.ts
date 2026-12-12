import { z } from 'zod';
import { RUN_CONTEXTS } from '../core/runtime/run-context';

export const RunContextSchema = z.enum(RUN_CONTEXTS);

/** Parses "true"/"false"-style flags; anything other than "true" (case-insensitive) is false. */
export function booleanFlag(defaultValue: 'true' | 'false' = 'false') {
  return z
    .string()
    .default(defaultValue)
    .transform((value) => value.trim().toLowerCase() === 'true');
}

/**
 * Variables every consuming project shares, independent of the application
 * under test. Projects add their own (base URLs, credentials, feature gates)
 * through `createEnvSchema({ extension })`.
 */
export const baseEnvShape = {
  RUN_CONTEXT: RunContextSchema.default('local'),

  // memory is the only mode honored in CI regardless of this value (see core/auth).
  AUTH_CACHE: z.enum(['memory', 'disk']).default('memory'),

  REPORTING_MODE: z.enum(['file', 'remote']).default('file'),
  REPORTER_ENGINE_BASE_URL: z.url().optional(),
  REPORTER_ENGINE_USERNAME: z.string().min(1).optional(),
  REPORTER_ENGINE_PASSWORD: z.string().min(1).optional(),
  REPORTER_ENGINE_PROJECT_ID: z.string().default('1'),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // Local/demo execution only — CI always runs headless with no slowMo (see define-config.ts).
  HEADLESS: z
    .string()
    .optional()
    .transform((value) => (value === undefined ? undefined : value.trim().toLowerCase() === 'true')),
  SLOW_MO: z.coerce.number().int().nonnegative().optional(),
};

interface RemoteReportingFields {
  REPORTING_MODE: 'file' | 'remote';
  REPORTER_ENGINE_BASE_URL?: string | undefined;
  REPORTER_ENGINE_USERNAME?: string | undefined;
  REPORTER_ENGINE_PASSWORD?: string | undefined;
}

// Typed as unknown so it also accepts project schemas whose extension is a generic shape.
function refineRemoteReporting(input: unknown, ctx: z.RefinementCtx): void {
  const data = input as RemoteReportingFields;
  if (data.REPORTING_MODE !== 'remote') {
    return;
  }
  const requiredWhenRemote = [
    'REPORTER_ENGINE_BASE_URL',
    'REPORTER_ENGINE_USERNAME',
    'REPORTER_ENGINE_PASSWORD',
  ] as const;
  for (const field of requiredWhenRemote) {
    if (!data[field]) {
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: `${field} is required when REPORTING_MODE=remote`,
      });
    }
  }
}

/**
 * Project-agnostic schema: ENV is any non-empty name. Used by the reporter and
 * CLI tools, which only need the shared variables above. Unknown keys are
 * stripped, so parsing a full project environment with it is safe.
 */
export const BaseEnvSchema = z
  .object({ ENV: z.string().min(1).default('dev'), ...baseEnvShape })
  .superRefine(refineRemoteReporting);

export type BaseEnv = z.infer<typeof BaseEnvSchema>;

export interface CreateEnvSchemaOptions<TEnvNames extends readonly [string, ...string[]], TExtension extends z.ZodRawShape> {
  /** Allowlist of environment names this project supports (e.g. ['dev', 'qa', 'uat']). */
  envNames: TEnvNames;
  defaultEnv: TEnvNames[number];
  /** Project-specific variables (application URLs, credentials, feature gates). */
  extension: TExtension;
}

/** Builds a project's environment schema: its ENV allowlist + shared variables + its own extension. */
export function createEnvSchema<const TEnvNames extends readonly [string, ...string[]], TExtension extends z.ZodRawShape>(
  options: CreateEnvSchemaOptions<TEnvNames, TExtension>,
) {
  const envSchema = z.enum(options.envNames as unknown as [TEnvNames[number], ...TEnvNames[number][]]);
  return z
    .object({
      ENV: envSchema.default(options.defaultEnv),
      ...baseEnvShape,
      ...options.extension,
    })
    .superRefine(refineRemoteReporting);
}

/**
 * Parses and validates an environment source (process.env by default).
 * Throws with a readable, aggregated message on any missing/invalid variable —
 * callers must not catch this and fall back to defaults.
 */
export function parseEnv<TSchema extends z.ZodType>(
  schema: TSchema,
  source: NodeJS.ProcessEnv = process.env,
): z.output<TSchema> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}

/** Shared-variable view of the current process environment (reporter, tools, base fixtures). */
export function parseBaseEnv(source: NodeJS.ProcessEnv = process.env): BaseEnv {
  return parseEnv(BaseEnvSchema, source);
}
