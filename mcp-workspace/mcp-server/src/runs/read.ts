import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import path from "node:path";
import type { Config } from "../config.js";
import {
  isAlive, readJson, readWorkerPid, runDirOf, type IterationRecord, type RunRequest, type RunState,
} from "./store.js";
import {
  classifyIteration, publicArtifactPath, scrubText, summarizeReport, type IterationStatus, type Scrub, type TestResult,
} from "./summarize.js";

export interface IterationView {
  n: number;
  status: IterationStatus;
  reason?: string;
  exit_code?: number | null;
  duration_ms?: number;
  tests: TestResult[];
  html_report?: string;
  /** Last lines of the log; only for error and timed_out repetitions. */
  log_tail?: string[];
}

export type RunStatus = "running" | "passed" | "failed" | "flaky" | "timed_out" | "error" | "skipped";

export interface GetRunResult {
  run_id: string;
  status: RunStatus;
  reason?: string;
  test: string;
  scenario_tag: string;
  project: string;
  prefix: string;
  prefix_applied: boolean;
  requested_runs: number;
  finished_runs: number;
  started_at?: string;
  finished_at?: string;
  duration_ms?: number;
  summary: { passed: number; failed: number; flaky: number; timed_out: number; error: number; pass_rate: number | null };
  runs: IterationView[];
  artifacts_root: string;
  warnings: string[];
  next?: string;
}

const LOG_TAIL_LINES = 30;
const LOG_TAIL_BYTES = 64 * 1024;

function tail(file: string, scrub: Scrub): string[] | undefined {
  if (!existsSync(file)) return undefined;
  const size = statSync(file).size;
  const len = Math.min(size, LOG_TAIL_BYTES);
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    const lines = scrubText(buf.toString("utf8"), scrub).split(/\r?\n/).filter((l) => l.trim() !== "");
    return lines.slice(-LOG_TAIL_LINES).map((l) => (l.length > 300 ? `${l.slice(0, 299)}…` : l));
  } finally {
    closeSync(fd);
  }
}

export function readRun(config: Config, runId: string, env: NodeJS.ProcessEnv = process.env): GetRunResult {
  const runDir = runDirOf(config, runId);
  const request = readJson<RunRequest>(path.join(runDir, "run.json"));
  if (!request) throw new Error(`run.json for ${runId} is unreadable`);
  const state = readJson<RunState>(path.join(runDir, "state.json"));
  const alive = isAlive(readWorkerPid(runDir));

  const scrub: Scrub = {
    targetDir: request.target_dir,
    runsDir: config.runsDir,
    secrets: [env.DEMO_APP_PASSWORD ?? ""],
  };

  // The worker is gone but never wrote a final state: it was killed or crashed.
  const workerLost = !alive && (!state || state.status === "running");
  const inProgress = alive && (!state || state.status === "running");

  const bddgenFailed = !!state?.bddgen && (state.bddgen.exit_code !== 0 || state.bddgen.timed_out);
  const iterations: IterationView[] = [];
  for (let n = 1; n <= request.runs; n++) {
    const rec: IterationRecord | undefined = state?.runs[n - 1];
    const dir = path.join(runDir, `run-${n}`);
    if (!rec) {
      iterations.push({ n, status: inProgress && !bddgenFailed ? "pending" : "not_run", tests: [] });
      continue;
    }
    const finished = rec.finished_at !== undefined;
    if (!finished && workerLost) {
      iterations.push({ n, status: "error", reason: "the worker process died during this repetition", tests: [], ...logTail(path.join(dir, "playwright.log"), scrub) });
      continue;
    }
    const reportRaw = readJson<unknown>(path.join(dir, "results.json"));
    const report = finished && reportRaw ? summarizeReport(reportRaw, config.runsDir, scrub) : undefined;
    const verdict = classifyIteration({
      finished,
      timedOut: rec.timed_out === true,
      exitCode: rec.exit_code ?? null,
      report,
    });
    const view: IterationView = { n, status: verdict.status, tests: report?.tests ?? [] };
    if (verdict.reason) view.reason = verdict.reason;
    if (finished) {
      view.exit_code = rec.exit_code ?? null;
      if (rec.duration_ms !== undefined) view.duration_ms = rec.duration_ms;
    }
    const html = path.join(dir, "html", "index.html");
    if (existsSync(html)) {
      const shown = publicArtifactPath(html, config.runsDir);
      if (shown) view.html_report = shown;
    }
    if (verdict.status === "error" || verdict.status === "timed_out") Object.assign(view, logTail(path.join(dir, "playwright.log"), scrub));
    iterations.push(view);
  }

  const counts = { passed: 0, failed: 0, flaky: 0, timed_out: 0, error: 0 };
  for (const it of iterations) if (it.status in counts) counts[it.status as keyof typeof counts]++;
  const verdicts = counts.passed + counts.failed + counts.flaky + counts.timed_out;
  const finishedRuns = iterations.filter((i) => !["pending", "running", "not_run"].includes(i.status)).length;

  let status: RunStatus;
  let reason: string | undefined;
  if (inProgress) {
    status = "running";
  } else if (bddgenFailed) {
    status = "error";
    reason = state?.stopped_reason ?? "bddgen failed";
  } else if (workerLost) {
    status = "error";
    reason = state ? "the worker process died before the run finished" : "the worker process never started";
  } else if (state?.status === "aborted" || finishedRuns < request.runs) {
    status = "error";
    reason = state?.stopped_reason ?? "the run stopped before all repetitions finished";
  } else if (counts.passed === request.runs) {
    status = "passed";
  } else if (counts.error > 0) {
    status = "error";
  } else if (counts.timed_out > 0) {
    status = "timed_out";
  } else if (counts.failed > 0) {
    status = "failed";
  } else if (counts.flaky > 0) {
    status = "flaky";
  } else {
    status = "skipped";
  }

  const result: GetRunResult = {
    run_id: request.run_id,
    status,
    ...(reason && { reason }),
    test: request.test,
    scenario_tag: `@${request.tag}`,
    project: request.project,
    prefix: request.prefix,
    prefix_applied: request.prefix_applied,
    requested_runs: request.runs,
    finished_runs: finishedRuns,
    ...(state?.started_at && { started_at: state.started_at }),
    ...(state?.finished_at && { finished_at: state.finished_at }),
    summary: { ...counts, pass_rate: verdicts === 0 ? null : Number((counts.passed / verdicts).toFixed(3)) },
    runs: iterations,
    artifacts_root: `${path.basename(config.runsDir)}/${request.run_id}`,
    warnings: request.prefix_applied
      ? []
      : [`The target never reads DATA_PREFIX, so data from this run is not prefixed with "${request.prefix}".`],
  };
  if (state?.started_at) {
    const end = state.finished_at ? Date.parse(state.finished_at) : Date.now();
    result.duration_ms = Math.max(0, end - Date.parse(state.started_at));
  }
  if (bddgenFailed) {
    Object.assign(result, { bddgen_log_tail: tail(path.join(runDir, "bddgen.log"), scrub) ?? [] });
  }
  if (status === "running") result.next = "Still running. Call get_run again (use wait_s to wait) before reading results.";
  return result;
}

function logTail(file: string, scrub: Scrub): { log_tail: string[] } | Record<string, never> {
  const lines = tail(file, scrub);
  return lines && lines.length > 0 ? { log_tail: lines } : {};
}

/** Wait (by re-reading the disk) until the run is no longer running, or `waitMs` passes. */
export async function readRunWaiting(config: Config, runId: string, waitMs: number, env: NodeJS.ProcessEnv = process.env): Promise<GetRunResult> {
  const deadline = Date.now() + waitMs;
  let result = readRun(config, runId, env);
  while (result.status === "running" && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, Math.min(500, Math.max(0, deadline - Date.now()))));
    result = readRun(config, runId, env);
  }
  return result;
}
