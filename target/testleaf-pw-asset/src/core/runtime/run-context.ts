export const RUN_CONTEXTS = ['local', 'ci'] as const;
export type RunContext = (typeof RUN_CONTEXTS)[number];

export function isCiRunContext(runContext: RunContext): boolean {
  return runContext === 'ci';
}
