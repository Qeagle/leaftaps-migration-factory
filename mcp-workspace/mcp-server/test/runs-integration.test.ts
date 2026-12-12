import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { readRun, readRunWaiting } from "../src/runs/read.js";
import { startPlaywrightRun, StartError } from "../src/runs/start.js";
import { isAlive, readWorkerPid, RunLookupError } from "../src/runs/store.js";
import { makeRig, PASSWORD, type Rig } from "./helpers.js";

const rigs: Rig[] = [];
const rig = (opts?: Parameters<typeof makeRig>[0]) => {
  const r = makeRig(opts);
  rigs.push(r);
  return r;
};
afterEach(async () => {
  // Make sure no worker outlives its test before the temp folder is removed.
  for (const r of rigs.splice(0)) {
    try {
      for (const name of existsSync(r.runsDir) ? readdirSync(r.runsDir) : []) {
        const pid = readWorkerPid(path.join(r.runsDir, name));
        if (isAlive(pid)) process.kill(pid!, "SIGKILL");
      }
    } catch { /* best effort */ }
    r.cleanup();
  }
});

const finish = (r: Rig, id: string, waitMs = 30_000) => readRunWaiting(r.config, id, waitMs, r.env);
const invocation = (r: Rig, id: string, n = 1) =>
  JSON.parse(readFileSync(path.join(r.runsDir, id, `run-${n}`, "invocation.json"), "utf8")) as {
    args: string[]; env: Record<string, string | undefined>; env_names: string[]; mode: string; grandchild_pid?: number;
  };

describe("run_playwright: refuses to start when it cannot run safely", () => {
  it("rejects an id that is not a test id, and a test that is not migrated", () => {
    const r = rig();
    assert.throws(() => startPlaywrightRun(r.config, { test: "login", prefix: "L07-" }, r.env), (e) => e instanceof StartError && /not a test id/.test(e.message));
    assert.throws(() => startPlaywrightRun(r.config, { test: "TC002", prefix: "L07-" }, r.env), (e) => e instanceof StartError && /not been migrated.*TC001, TC007/.test(e.message));
    assert.ok(!existsSync(r.runsDir), "nothing is created for a rejected request");
  });

  it("explains missing dependencies, missing settings and a missing TARGET_DIR", () => {
    assert.throws(() => startPlaywrightRun(rig({ deps: false }).config, { test: "TC001", prefix: "L07-" }, rig().env), /npm install/);
    const noCreds = rig({ creds: "none" });
    assert.throws(() => startPlaywrightRun(noCreds.config, { test: "TC001", prefix: "L07-" }, noCreds.env), /DEMO_APP_PASSWORD/);
    const r = rig();
    assert.throws(() => startPlaywrightRun({ ...r.config, targetDir: undefined }, { test: "TC001", prefix: "L07-" }, r.env), /TARGET_DIR/);
  });

  it("accepts credentials from the target's .env file", async () => {
    const r = rig({ creds: "dotenv" });
    const started = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    assert.equal((await finish(r, started.run_id)).status, "passed");
  });

  it("allows only one active run at a time", async () => {
    const r = rig();
    r.control({ default: "slow" });
    const first = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    assert.throws(() => startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env), (e) => e instanceof StartError && e.message.includes(first.run_id));
    await finish(r, first.run_id);
    const second = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    assert.notEqual(second.run_id, first.run_id);
    await finish(r, second.run_id);
  });
});

describe("run_playwright + get_run end to end (fake bddgen/playwright with real report shapes)", () => {
  it("runs once and reports a pass, with evidence paths under .runs", async () => {
    const r = rig();
    const started = startPlaywrightRun(r.config, { test: "tc1", prefix: "L07-" }, r.env);
    assert.equal(started.status, "started");
    assert.equal(started.test, "TC001");
    assert.equal(started.scenario.file, "features/web/leads/create-lead.feature");
    assert.equal(started.runs, 1);
    assert.match(started.run_id, /^pw-tc001-\d{8}T\d{6}Z-[0-9a-f]{6}$/);

    const res = await finish(r, started.run_id);
    assert.equal(res.status, "passed");
    assert.equal(res.finished_runs, 1);
    assert.deepEqual(res.summary, { passed: 1, failed: 0, flaky: 0, timed_out: 0, error: 0, pass_rate: 1 });
    const it = res.runs[0]!;
    assert.equal(it.status, "passed");
    assert.equal(it.exit_code, 0);
    assert.ok(it.duration_ms! > 0);
    assert.equal(it.html_report, `.runs/${started.run_id}/run-1/html/index.html`);
    assert.ok(it.tests[0]!.attachments.screenshots[0]!.startsWith(`.runs/${started.run_id}/run-1/artifacts/`));
    assert.ok(existsSync(path.join(r.root, it.tests[0]!.attachments.screenshots[0]!)), "attachment path points at a real file");
    assert.equal(res.artifacts_root, `.runs/${started.run_id}`);
  });

  it("invokes bddgen then playwright exactly as the project's run conventions prescribe, with a safe environment", async () => {
    const r = rig();
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    await finish(r, run_id);
    const inv = invocation(r, run_id);
    assert.deepEqual(inv.args.slice(0, 1), ["test"]);
    for (const a of ["--project=chrome", "--grep=@tc-001(?![\\w-])", "--retries=0", "--workers=1", "--reporter=list,json,html"]) assert.ok(inv.args.includes(a), a);
    assert.ok(inv.args.some((a) => a.startsWith("--output=") && a.endsWith("run-1/artifacts")));
    assert.equal(inv.env.HEADLESS, "true");
    assert.equal(inv.env.DATA_PREFIX, "L07-");
    assert.equal(inv.env.SLOW_MO, "250");
    assert.equal(inv.env.PLAYWRIGHT_HTML_OPEN, "never");
    assert.ok(inv.env.PLAYWRIGHT_JSON_OUTPUT_FILE!.endsWith("run-1/results.json"));
    assert.ok(inv.env_names.includes("DEMO_APP_PASSWORD"), "settings the target needs are passed");
    for (const leaked of ["SECRET_TOKEN", "NODE_OPTIONS"]) assert.ok(!inv.env_names.includes(leaked), `${leaked} must not reach the test process`);
    assert.ok(existsSync(path.join(r.targetDir, ".features-gen")), "bddgen ran in the target folder");
    assert.equal(inv.args.includes("--headed"), false);
  });

  it("repeats sequentially and tells pass, fail and flaky apart", async () => {
    const r = rig();
    r.control({ runs: ["pass", "fail", "flaky"] });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-", runs: 3 }, r.env);
    const res = await finish(r, run_id);
    assert.deepEqual(res.runs.map((x) => x.status), ["passed", "failed", "flaky"]);
    assert.equal(res.status, "failed", "any failed repetition makes the run failed");
    assert.deepEqual(res.summary, { passed: 1, failed: 1, flaky: 1, timed_out: 0, error: 0, pass_rate: 0.333 });
    assert.equal(res.finished_runs, 3);
    const failed = res.runs[1]!.tests[0]!;
    assert.equal(failed.status, "failed");
    assert.ok(failed.error && !failed.error.includes("\u001b") && !failed.error.includes(r.targetDir), "error text is clean and has no absolute target path");
    const starts = [1, 2, 3].map((n) => Date.parse(JSON.parse(readFileSync(path.join(r.runsDir, run_id, "state.json"), "utf8")).runs[n - 1].started_at));
    assert.ok(starts[0]! < starts[1]! && starts[1]! < starts[2]!, "repetitions are sequential");
  });

  it("reports running while in progress, then finished (stateless polling)", async () => {
    const r = rig();
    r.control({ default: "slow" });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    const mid = await finish(r, run_id, 0);
    assert.equal(mid.status, "running");
    assert.match(mid.next ?? "", /get_run again/);
    // A brand-new reader (no shared memory) sees the same run.
    const again = readRun({ ...r.config }, run_id, r.env);
    assert.equal(again.run_id, run_id);
    const done = await finish(r, run_id);
    assert.equal(done.status, "passed");
    assert.equal(done.next, undefined);
  });

  it("treats 'no tests matched' as an error with a reason, not as a failure", async () => {
    const r = rig();
    r.control({ default: "nomatch" });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    const res = await finish(r, run_id);
    assert.equal(res.status, "error");
    assert.equal(res.runs[0]!.status, "error");
    assert.match(res.runs[0]!.reason!, /No tests found/);
  });

  it("returns a log tail for a crash, with the password masked", async () => {
    const r = rig();
    r.control({ default: "crash" });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    const res = await finish(r, run_id);
    assert.equal(res.status, "error");
    assert.equal(res.runs[0]!.exit_code, 2);
    const log = res.runs[0]!.log_tail!.join("\n");
    assert.match(log, /browser launch failed/);
    assert.ok(!log.includes(PASSWORD), "password must be masked");
    assert.ok(log.includes("***"));
    assert.ok(!JSON.stringify(res).includes(PASSWORD));
  });

  it("stops after a bddgen failure and marks the repetitions not_run", async () => {
    const r = rig();
    r.control({ bddgen: "fail" });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-", runs: 2 }, r.env);
    const res = await finish(r, run_id);
    assert.equal(res.status, "error");
    assert.match(res.reason!, /bddgen exited with code 1/);
    assert.deepEqual(res.runs.map((x) => x.status), ["not_run", "not_run"]);
    assert.match((res as unknown as { bddgen_log_tail: string[] }).bddgen_log_tail.join("\n"), /Cannot parse feature file/);
  });

  it("kills a hung run (process group, SIGTERM then SIGKILL) and reports timed_out", async () => {
    const r = rig({ limits: { runTimeoutMs: 1500, killGraceMs: 300 } });
    r.control({ default: "hang" });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    const res = await finish(r, run_id);
    assert.equal(res.status, "timed_out");
    assert.equal(res.runs[0]!.status, "timed_out");
    assert.match(res.runs[0]!.reason!, /time limit/);
    const inv = invocation(r, run_id);
    assert.ok(inv.grandchild_pid, "the fake spawned a child standing in for the browser");
    for (let i = 0; i < 20 && isAlive(inv.grandchild_pid); i++) await new Promise((x) => setTimeout(x, 100));
    assert.equal(isAlive(inv.grandchild_pid), false, "the browser stand-in must not be left running");
    assert.equal(isAlive(readWorkerPid(path.join(r.runsDir, run_id))), false, "the worker has exited");
  });

  it("reports an error when the worker dies mid-run", async () => {
    const r = rig();
    r.control({ default: "slow" });
    const { run_id } = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-", runs: 2 }, r.env);
    for (let i = 0; i < 50 && !existsSync(path.join(r.runsDir, run_id, "run-1", "invocation.json")); i++) await new Promise((x) => setTimeout(x, 100));
    process.kill(readWorkerPid(path.join(r.runsDir, run_id))!, "SIGKILL");
    await new Promise((x) => setTimeout(x, 300));
    const res = readRun(r.config, run_id, r.env);
    assert.equal(res.status, "error");
    assert.match(res.reason!, /worker process died/);
    assert.equal(res.runs[0]!.status, "error");
    assert.equal(res.runs[1]!.status, "not_run");
    // The fake child may still be finishing; make sure it does not leak past the test.
  });
});

describe("prefix handling", () => {
  it("warns that the prefix is not applied while the target ignores DATA_PREFIX", async () => {
    const r = rig();
    const s = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    assert.equal(s.prefix_applied, false);
    assert.match(s.warnings[0]!, /never reads DATA_PREFIX/);
    const res = await finish(r, s.run_id);
    assert.equal(res.prefix_applied, false);
    assert.equal(res.warnings.length, 1);
  });

  it("is quiet once the target reads DATA_PREFIX", async () => {
    const r = rig({ readsPrefix: true });
    const s = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    assert.equal(s.prefix_applied, true);
    assert.deepEqual(s.warnings, []);
    await finish(r, s.run_id);
  });
});

describe("audit log and run lookup", () => {
  it("writes one audit line per started run, without secrets", async () => {
    const r = rig();
    const s = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-", runs: 1 }, r.env);
    await finish(r, s.run_id);
    const lines = readFileSync(path.join(r.runsDir, "audit.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]!.tool, "run_playwright");
    assert.equal(lines[0]!.run_id, s.run_id);
    assert.ok(!JSON.stringify(lines).includes(PASSWORD));
  });

  it("rejects unknown run ids and anything path-like", async () => {
    const r = rig();
    const s = startPlaywrightRun(r.config, { test: "TC001", prefix: "L07-" }, r.env);
    await finish(r, s.run_id);
    for (const bad of ["pw-nope", "../target", "..", "a/b", `${s.run_id}/../${s.run_id}`, ""]) {
      assert.throws(() => readRun(r.config, bad, r.env), RunLookupError, bad);
    }
  });
});
