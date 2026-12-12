import path from 'node:path';

/** Root for per-run results, journals, ledgers and outboxes: `.artifacts/<run>/<job>/`. */
export const DEFAULT_ARTIFACTS_DIR = '.artifacts';

export function runArtifactsDir(runId: string, artifactsDir: string = DEFAULT_ARTIFACTS_DIR): string {
  return path.join(artifactsDir, runId);
}
