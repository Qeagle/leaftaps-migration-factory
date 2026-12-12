import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Config } from "../config.js";
import { grepForTag, normalizeTestId, scanTaggedScenarios, type TaggedScenario, targetReadsDataPrefix } from "../parser/features.js";
import { appendAudit, findActiveRun, newRunId, type RunRequest, writeJsonAtomic } from "./store.js";

export class StartError extends Error {}

export interface StartInput {
  test: string;
  prefix: string;
  runs?: number | undefined;
  project?: string | undefined;
}

export interface StartResult {
  run_id: string;
  status: "started";
  test: string;
  scenario: Pick<TaggedScenario, "title" | "file" | "line">;
  project: string;
  runs: number;
  prefix: string;
  /** False when the target's code never reads DATA_PREFIX: created data will NOT carry the prefix. */
  prefix_applied: boolean;
  headless: true;
  slow_mo_ms: number;
  commands: string[];
  timeout_s_per_run: number;
  artifacts_root: string;
  warnings: string[];
  next: string;
}

/** Variables a child may see: system basics, proxy/CA settings, and the target framework's own settings. Nothing else is inherited. */
const ENV_NAMES = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TEMP", "TMP", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "SYSTEMROOT",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
  "PLAYWRIGHT_BROWSERS_PATH", "ENV", "AUTH_CACHE", "REPORTING_MODE", "LOG_LEVEL", "SLOW_MO",
]);
const ENV_PREFIXES = ["DEMO_APP_", "REPORTER_ENGINE_"];
const DEFAULT_SLOW_MO_MS = 250;

export function childEnv(source: NodeJS.ProcessEnv, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined) continue;
    if (ENV_NAMES.has(k) || ENV_PREFIXES.some((p) => k.startsWith(p))) out[k] = v;
  }
  out.HEADLESS = "true";
  out.SLOW_MO = String(slowMo(source));
  out.DATA_PREFIX = prefix;
  return out;
}

function slowMo(source: NodeJS.ProcessEnv): number {
  const n = Number(source.SLOW_MO);
  return source.SLOW_MO !== undefined && Number.isInteger(n) && n >= 0 ? n : DEFAULT_SLOW_MO_MS;
}

/** Only the loader flags that make `.ts` runnable (tsx); never test-runner or inspector flags. */
export function loaderArgs(execArgv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < execArgv.length; i++) {
    const a = execArgv[i]!;
    if (/^--(import|require|loader|experimental-loader)=/.test(a)) out.push(a);
    else if (/^(--import|--require|--loader|--experimental-loader|-r)$/.test(a) && execArgv[i + 1] !== undefined) out.push(a, execArgv[++i]!);
  }
  return out;
}

function hasCredentials(targetDir: string, env: NodeJS.ProcessEnv): boolean {
  const all = ["DEMO_APP_BASE_URL", "DEMO_APP_USERNAME", "DEMO_APP_PASSWORD"].every((k) => (env[k] ?? "") !== "");
  return all || existsSync(path.join(targetDir, ".env"));
}

export function startPlaywrightRun(config: Config, input: StartInput, env: NodeJS.ProcessEnv = process.env): StartResult {
  // --- validate what the caller asked for -------------------------------------------------
  const id = normalizeTestId(input.test);
  if (!id) throw new StartError(`"${input.test}" is not a test id. Use the legacy id, e.g. TC001 (see list_suite).`);
  const runs = input.runs ?? 1;
  const project = input.project ?? "chrome";

  if (!config.targetDir) {
    throw new StartError("TARGET_DIR is not set or was not found, so there is no Playwright project to run. Set TARGET_DIR (see .mcp.json) to target/leaftaps-pw-framework.");
  }
  const targetDir = config.targetDir;

  const scenarios = scanTaggedScenarios(targetDir).filter((s) => s.tag === id.tag);
  if (scenarios.length === 0) {
    const known = [...new Set(scanTaggedScenarios(targetDir).map((s) => s.id))].sort();
    throw new StartError(
      `${id.id} has not been migrated: no scenario tagged @${id.tag} under features/ in the target project. ` +
        `Migrated tests: ${known.join(", ") || "(none)"}.`,
    );
  }

  // --- environment is ready? ------------------------------------------------------------------
  const bddgen = path.join(targetDir, "node_modules", ".bin", "bddgen");
  const playwright = path.join(targetDir, "node_modules", ".bin", "playwright");
  if (!existsSync(bddgen) || !existsSync(playwright)) {
    throw new StartError(
      "The target project's dependencies are not installed (node_modules/.bin/bddgen or playwright is missing). " +
        "In the target folder run: npm install && npx playwright install --with-deps",
    );
  }
  if (!hasCredentials(targetDir, env)) {
    throw new StartError(
      "No LeafTaps settings found: set DEMO_APP_BASE_URL, DEMO_APP_USERNAME and DEMO_APP_PASSWORD in the server's environment, or create the target's .env (copy .env.example).",
    );
  }

  // --- one run at a time: the LeafTaps instance is shared ---------------------------------------
  const active = findActiveRun(config);
  if (active) {
    throw new StartError(`Run ${active} is still running. Only one run at a time is allowed against the shared LeafTaps instance; wait for it with get_run.`);
  }

  // --- create the run folder, then hand over to a detached worker ---------------------------------
  const runId = newRunId(id.tag);
  const runDir = path.join(config.runsDir, runId);
  mkdirSync(runDir, { recursive: true });

  const prefixApplied = targetReadsDataPrefix(targetDir);
  const request: RunRequest = {
    run_id: runId,
    kind: "playwright",
    test: id.id,
    tag: id.tag,
    grep: grepForTag(id.tag),
    project,
    runs,
    prefix: input.prefix,
    prefix_applied: prefixApplied,
    created_at: new Date().toISOString(),
    target_dir: targetDir,
    timeout_ms: config.limits.runTimeoutMs,
    bddgen_timeout_ms: config.limits.bddgenTimeoutMs,
    inter_run_delay_ms: config.limits.interRunDelayMs,
    kill_grace_ms: config.limits.killGraceMs,
    slow_mo_ms: slowMo(env),
  };
  writeJsonAtomic(path.join(runDir, "run.json"), request);

  const ext = path.extname(fileURLToPath(import.meta.url));
  const worker = fileURLToPath(new URL(`./worker${ext}`, import.meta.url));
  const child = spawn(process.execPath, [...loaderArgs(process.execArgv), worker, runDir], {
    // Not runDir: a bare `--import tsx` loader flag is resolved from the working directory.
    cwd: path.dirname(worker),
    env: childEnv(env, input.prefix),
    detached: true,
    stdio: "ignore",
  });
  child.on("error", () => undefined); // a failed spawn shows up as a dead worker in get_run
  child.unref();
  if (child.pid === undefined) throw new StartError("Could not start the run worker process.");
  writeFileSync(path.join(runDir, "worker.pid"), `${child.pid}\n`);

  appendAudit(config, { tool: "run_playwright", run_id: runId, test: id.id, runs, project, prefix: input.prefix, prefix_applied: prefixApplied });

  const warnings: string[] = [];
  if (!prefixApplied) {
    warnings.push(
      `The target project never reads DATA_PREFIX, so data created by this run will NOT start with "${input.prefix}" (its builders use "pw-co-<random>" names). ` +
        "Make the data builders honour process.env.DATA_PREFIX before running against the shared instance at scale.",
    );
  }

  const scenario = scenarios[0]!;
  return {
    run_id: runId,
    status: "started",
    test: id.id,
    scenario: { title: scenario.title, file: scenario.file, line: scenario.line },
    project,
    runs,
    prefix: input.prefix,
    prefix_applied: prefixApplied,
    headless: true,
    slow_mo_ms: request.slow_mo_ms,
    commands: [
      "bddgen",
      `playwright test --project=${project} --grep=${request.grep} --retries=0 --workers=1 --reporter=list,json,html (x${runs}, sequential)`,
    ],
    timeout_s_per_run: Math.round(config.limits.runTimeoutMs / 1000),
    artifacts_root: `${path.basename(config.runsDir)}/${runId}`,
    warnings,
    next: "Call get_run with this run_id (pass wait_s to wait) until its status is no longer 'running'.",
  };
}

/** Exposed for tests. */
export function readRequest(runDir: string): RunRequest {
  return JSON.parse(readFileSync(path.join(runDir, "run.json"), "utf8")) as RunRequest;
}
