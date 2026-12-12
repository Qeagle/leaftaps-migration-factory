export interface ExecutionMetadata {
  branch: string;
  commit: string;
  triggeredBy: string;
  ciBuildId?: string;
}

/**
 * Reads Azure Pipelines predefined variables when present, falling back to
 * local-dev-friendly defaults so this never throws outside CI.
 */
export function resolveExecutionMetadata(env: NodeJS.ProcessEnv = process.env): ExecutionMetadata {
  return {
    branch: env.BUILD_SOURCEBRANCHNAME ?? 'local',
    commit: env.BUILD_SOURCEVERSION ?? 'local',
    triggeredBy: env.BUILD_REQUESTEDFOR ?? env.USER ?? 'unknown',
    ciBuildId: env.BUILD_BUILDID,
  };
}
