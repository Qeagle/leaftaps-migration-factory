import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Pure parsing of Playwright's JSON reporter output (shape verified against Playwright 1.65). */

export type TestStatus = "passed" | "failed" | "flaky" | "skipped" | "timed_out";

export interface TestResult {
  title: string;
  project: string;
  file: string;
  line: number;
  tags: string[];
  status: TestStatus;
  /** Sum over attempts. */
  duration_ms: number;
  /** Extra attempts after the first (0 with --retries=0). */
  retries: number;
  /** First error, ANSI-stripped, paths shortened, truncated. */
  error?: string;
  attachments: { trace?: string; screenshots: string[]; videos: string[] };
}

export interface ReportSummary {
  total: number;
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  timed_out: number;
  duration_ms: number;
  /** Errors outside any test (e.g. "No tests found"). */
  global_errors: string[];
  tests: TestResult[];
}

/** Scrubbing context: what to hide or shorten in anything returned to a client. */
export interface Scrub {
  /** Absolute target dir -> `<target>`. */
  targetDir?: string;
  /** Runs dir (absolute). Paths inside are returned relative to its parent. */
  runsDir?: string;
  /** Secret values to mask. */
  secrets?: string[];
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const MAX_ERROR_CHARS = 700;

/** The path as given plus its real path (they differ when a parent folder is a symlink, e.g. macOS /var -> /private/var). */
function aliases(dir: string): string[] {
  try {
    const real = realpathSync(dir);
    return real === dir ? [dir] : [dir, real];
  } catch {
    return [dir];
  }
}

export function scrubText(text: string, scrub: Scrub): string {
  let out = text.replace(ANSI, "");
  for (const secret of scrub.secrets ?? []) {
    if (secret.length >= 4) out = out.split(secret).join("***");
  }
  if (scrub.runsDir) for (const d of aliases(scrub.runsDir)) out = out.split(d).join(path.basename(scrub.runsDir));
  if (scrub.targetDir) for (const d of aliases(scrub.targetDir)) out = out.split(d).join("<target>");
  const home = os.homedir();
  if (home && home !== "/") out = out.split(home).join("~");
  return out;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Artifact path as shown to clients: relative to the folder that contains the runs dir (e.g. `.runs/<id>/run-1/...`). */
export function publicArtifactPath(abs: string, runsDir: string): string | undefined {
  for (const root of aliases(runsDir)) {
    const rel = path.relative(root, abs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) return `${path.basename(runsDir)}/${rel.split(path.sep).join("/")}`;
  }
  return undefined;
}

interface RawAttachment {
  name?: string;
  contentType?: string;
  path?: string;
}
interface RawResult {
  status?: string;
  duration?: number;
  retry?: number;
  errors?: Array<{ message?: string }>;
  error?: { message?: string };
  attachments?: RawAttachment[];
}
interface RawTest {
  projectName?: string;
  status?: string;
  results?: RawResult[];
}
interface RawSpec {
  title?: string;
  file?: string;
  line?: number;
  tags?: string[];
  tests?: RawTest[];
}
interface RawSuite {
  specs?: RawSpec[];
  suites?: RawSuite[];
}
interface RawReport {
  suites?: RawSuite[];
  errors?: Array<{ message?: string }>;
}

function mapStatus(test: RawTest): TestStatus {
  const last = test.results?.[test.results.length - 1];
  switch (test.status) {
    case "expected":
      return "passed";
    case "flaky":
      return "flaky";
    case "skipped":
      return "skipped";
    default:
      return last?.status === "timedOut" ? "timed_out" : "failed";
  }
}

function collectSpecs(suites: RawSuite[] | undefined, out: RawSpec[]): void {
  for (const s of suites ?? []) {
    out.push(...(s.specs ?? []));
    collectSpecs(s.suites, out);
  }
}

export function summarizeReport(raw: unknown, runsDir: string, scrub: Scrub): ReportSummary {
  const report = (raw ?? {}) as RawReport;
  const specs: RawSpec[] = [];
  collectSpecs(report.suites, specs);

  const tests: TestResult[] = [];
  for (const spec of specs) {
    for (const test of spec.tests ?? []) {
      const results = test.results ?? [];
      const attachments: TestResult["attachments"] = { screenshots: [], videos: [] };
      for (const r of results) {
        for (const a of r.attachments ?? []) {
          if (!a.path) continue;
          const shown = publicArtifactPath(a.path, runsDir);
          if (!shown) continue;
          if (a.name === "trace") attachments.trace = shown;
          else if (a.contentType?.startsWith("image/")) attachments.screenshots.push(shown);
          else if (a.contentType?.startsWith("video/")) attachments.videos.push(shown);
        }
      }
      const status = mapStatus(test);
      const firstError =
        results.flatMap((r) => r.errors ?? (r.error ? [r.error] : [])).find((e) => e.message)?.message;
      tests.push({
        title: spec.title ?? "(untitled)",
        project: test.projectName ?? "",
        file: spec.file ?? "",
        line: spec.line ?? 0,
        tags: spec.tags ?? [],
        status,
        duration_ms: Math.round(results.reduce((s, r) => s + (r.duration ?? 0), 0)),
        retries: Math.max(0, results.length - 1),
        ...(firstError && status !== "passed" && { error: truncate(scrubText(firstError, scrub), MAX_ERROR_CHARS) }),
        attachments,
      });
    }
  }

  const count = (s: TestStatus) => tests.filter((t) => t.status === s).length;
  return {
    total: tests.length,
    passed: count("passed"),
    failed: count("failed"),
    flaky: count("flaky"),
    skipped: count("skipped"),
    timed_out: count("timed_out"),
    duration_ms: Math.round(tests.reduce((s, t) => s + t.duration_ms, 0)),
    global_errors: (report.errors ?? []).map((e) => truncate(scrubText(e.message ?? "", scrub), MAX_ERROR_CHARS)).filter(Boolean),
    tests,
  };
}

export type IterationStatus = "pending" | "running" | "passed" | "failed" | "flaky" | "skipped" | "timed_out" | "error" | "not_run";

/**
 * Outcome of one playwright invocation. `error` means "could not produce a
 * test verdict" (no report, no tests matched, crash) and is kept apart from
 * `failed` (the test ran and failed), because equivalence compares verdicts.
 */
export function classifyIteration(input: {
  finished: boolean;
  timedOut: boolean;
  exitCode: number | null;
  report: ReportSummary | undefined;
}): { status: IterationStatus; reason?: string } {
  if (!input.finished) return { status: "running" };
  if (input.timedOut) return { status: "timed_out", reason: "run exceeded its time limit and was stopped" };
  const r = input.report;
  if (!r) return { status: "error", reason: `playwright wrote no results (exit code ${input.exitCode ?? "none"})` };
  if (r.total === 0) {
    return { status: "error", reason: r.global_errors[0] ?? "no tests matched the tag" };
  }
  if (r.timed_out > 0) return { status: "timed_out", reason: "a test hit its timeout" };
  if (r.failed > 0) return { status: "failed" };
  if (r.flaky > 0) return { status: "flaky" };
  if (r.passed === 0) return { status: "skipped" };
  if (input.exitCode !== 0) return { status: "error", reason: `playwright exited with code ${input.exitCode} although no test failed` };
  return { status: "passed" };
}
