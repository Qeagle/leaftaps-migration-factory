import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolved server configuration.
 *
 * Guard rail (plan section 8.5): the server only ever reads below `legacyDir`.
 * Step 1 tools are read-only; nothing here writes.
 */
export interface RunLimits {
  /** Wall-clock limit for one `playwright test` invocation. */
  runTimeoutMs: number;
  /** Wall-clock limit for `bddgen`. */
  bddgenTimeoutMs: number;
  /** Pause between repeated runs (the LeafTaps instance is shared). */
  interRunDelayMs: number;
  /** SIGTERM -> SIGKILL grace when a run is stopped. */
  killGraceMs: number;
}

export interface Config {
  /** Real path of the legacy Selenium project (read-only to this server). */
  legacyDir: string;
  /** Real path of the Playwright target project; undefined when TARGET_DIR is unset or not found. */
  targetDir: string | undefined;
  /** Where run results live (`.runs/<run_id>/`). The only place step-2 tools write, besides the target's own generated files. */
  runsDir: string;
  limits: RunLimits;
}

export const DEFAULT_LIMITS: RunLimits = {
  runTimeoutMs: 300_000,
  bddgenTimeoutMs: 120_000,
  interRunDelayMs: 2_000,
  killGraceMs: 5_000,
};

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** cwd, then every ancestor of cwd and of the server folder (nearest first). */
function searchRoots(): string[] {
  const roots: string[] = [];
  for (const start of [process.cwd(), SERVER_ROOT]) {
    let dir = start;
    for (let i = 0; i < 5; i++) {
      if (!roots.includes(dir)) roots.push(dir);
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return roots;
}

/**
 * Resolve a directory setting. Absolute paths are used as-is. Relative ones
 * (e.g. `LEGACY_DIR=legacy` from .mcp.json) are looked up from the launch
 * directory and its ancestors, then from the server folder and its ancestors,
 * so the server works whether the client starts it in the workspace or its parent.
 */
export function resolveDir(setting: string): string | undefined {
  const candidates = path.isAbsolute(setting)
    ? [setting]
    : searchRoots().map((root) => path.resolve(root, setting));
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isDirectory()) {
      return realpathSync(candidate);
    }
  }
  return undefined;
}

function seconds(env: NodeJS.ProcessEnv, name: string, fallbackMs: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallbackMs;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be a number of seconds between ${min} and ${max}, got "${raw}"`);
  return Math.round(n * 1000);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const legacySetting = env.LEGACY_DIR ?? "legacy";
  const legacyDir = resolveDir(legacySetting);
  if (!legacyDir) {
    throw new Error(
      `LEGACY_DIR "${legacySetting}" was not found (looked from ${process.cwd()} and ${SERVER_ROOT}, and their parents). ` +
        `Set LEGACY_DIR to the folder that contains pom.xml.`,
    );
  }
  const targetSetting = env.TARGET_DIR;
  const targetDir = targetSetting ? resolveDir(targetSetting) : undefined;
  // Default: next to legacy/ and target/, as in the plan's workspace diagram. Not created until a run starts.
  const runsDir = env.RUNS_DIR ? path.resolve(path.dirname(legacyDir), env.RUNS_DIR) : path.join(path.dirname(legacyDir), ".runs");
  const limits: RunLimits = {
    runTimeoutMs: seconds(env, "MF_RUN_TIMEOUT_S", DEFAULT_LIMITS.runTimeoutMs, 5, 3600),
    bddgenTimeoutMs: seconds(env, "MF_BDDGEN_TIMEOUT_S", DEFAULT_LIMITS.bddgenTimeoutMs, 5, 1800),
    interRunDelayMs: seconds(env, "MF_INTER_RUN_DELAY_S", DEFAULT_LIMITS.interRunDelayMs, 0, 300),
    killGraceMs: DEFAULT_LIMITS.killGraceMs,
  };
  return { legacyDir, targetDir, runsDir, limits };
}
