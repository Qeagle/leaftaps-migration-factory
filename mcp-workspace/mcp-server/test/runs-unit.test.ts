import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { grepForTag, normalizeTestId, scanTaggedScenarios } from "../src/parser/features.js";
import { childEnv, loaderArgs } from "../src/runs/start.js";
import { classifyIteration, publicArtifactPath, scrubText, summarizeReport } from "../src/runs/summarize.js";
import { HERE, TARGET_FIXTURE } from "./helpers.js";

const sample = (name: string) => JSON.parse(readFileSync(path.join(HERE, "fixtures", "playwright-samples", `${name}.json`), "utf8")) as unknown;
const RUNS = "/work/pw/.runs";
const scrub = { targetDir: "/work/pw", runsDir: RUNS, secrets: ["s3cr3t-pass"] };

describe("test id and tag handling", () => {
  it("normalizes every spelling of a test id", () => {
    for (const input of ["TC001", "tc1", "TC-001", "tc_001", "@tc-001", "1", "001", "TC001_CreateLead", "  tc001 "]) {
      assert.deepEqual(normalizeTestId(input), { id: "TC001", tag: "tc-001" }, input);
    }
    assert.deepEqual(normalizeTestId("TC30"), { id: "TC030", tag: "tc-030" });
    for (const bad of ["", "login", "TC", "TC12345", "../x", "TC001; rm -rf /"]) assert.equal(normalizeTestId(bad), undefined, bad);
  });

  it("builds a grep that matches the tag but not a longer id (checked against real Playwright)", () => {
    const re = new RegExp(grepForTag("tc-001"));
    assert.ok(re.test("[chrome] › create-lead.feature.spec.js › TC001 - Create @smoke @tc-001"));
    assert.ok(re.test("title @tc-001"));
    assert.ok(!re.test("title @tc-0011"));
    assert.ok(!re.test("title @tc-001-extra"));
  });

  it("finds @tc-NNN scenarios in the real target feature files and ignores traps", () => {
    const found = scanTaggedScenarios(TARGET_FIXTURE);
    assert.deepEqual(found.map((s) => [s.id, s.file, s.title]), [
      ["TC001", "features/web/leads/create-lead.feature", "TC001 - Create a lead with the mandatory fields"],
      ["TC011", "features/web/leads/find-lead.feature", "TC0011 - Not TC001 (id prefix trap)"],
      ["TC007", "features/web/leads/find-lead.feature", "TC007 - Find a lead by <field>"],
    ]);
    assert.deepEqual(found[0]!.tags, ["smoke", "tc-001"]);
  });
});

describe("report summary (real Playwright 1.65 reports)", () => {
  it("pass: one passed test, attachment paths made relative to the runs folder", () => {
    const r = summarizeReport(sample("pass"), RUNS, scrub);
    assert.equal(r.total, 1);
    assert.equal(r.passed, 1);
    assert.deepEqual(r.tests[0]!.tags, ["smoke", "tc-001"]);
    assert.equal(r.tests[0]!.status, "passed");
    assert.equal(r.tests[0]!.error, undefined);
    // The sample's artifacts live under /work/pw/out, so treat that as the runs folder here.
    const withEvidence = summarizeReport(sample("pass"), "/work/pw/out", scrub);
    assert.deepEqual(withEvidence.tests[0]!.attachments, {
      trace: "out/artifacts/a-TC001-passes-chrome/trace.zip",
      screenshots: ["out/artifacts/a-TC001-passes-chrome/test-finished-1.png"],
      videos: ["out/artifacts/a-TC001-passes-chrome/video.webm"],
    });
    assert.deepEqual(classifyIteration({ finished: true, timedOut: false, exitCode: 0, report: r }), { status: "passed" });
  });

  it("fail: failed with a clean, scrubbed error", () => {
    const r = summarizeReport(sample("fail"), RUNS, scrub);
    assert.equal(r.failed, 1);
    const t = r.tests[0]!;
    assert.equal(t.status, "failed");
    assert.ok(t.error!.includes("Expected"));
    assert.ok(!t.error!.includes("\u001b"), "no ANSI codes");
    assert.ok(!t.error!.includes("/work/pw"), "target path is shortened");
    assert.ok(t.error!.length <= 700);
    assert.equal(classifyIteration({ finished: true, timedOut: false, exitCode: 1, report: r }).status, "failed");
  });

  it("flaky: failed once then passed on retry", () => {
    const r = summarizeReport(sample("flaky"), RUNS, scrub);
    assert.equal(r.flaky, 1);
    assert.equal(r.tests[0]!.status, "flaky");
    assert.equal(r.tests[0]!.retries, 1);
    assert.equal(classifyIteration({ finished: true, timedOut: false, exitCode: 0, report: r }).status, "flaky");
  });

  it("no tests matched is an error, not a failure", () => {
    const r = summarizeReport(sample("nomatch"), RUNS, scrub);
    assert.equal(r.total, 0);
    assert.deepEqual(r.global_errors, ["Error: No tests found"]);
    assert.deepEqual(classifyIteration({ finished: true, timedOut: false, exitCode: 1, report: r }), { status: "error", reason: "Error: No tests found" });
  });

  it("classifies the cases without a verdict", () => {
    assert.equal(classifyIteration({ finished: false, timedOut: false, exitCode: null, report: undefined }).status, "running");
    assert.equal(classifyIteration({ finished: true, timedOut: true, exitCode: null, report: undefined }).status, "timed_out");
    assert.equal(classifyIteration({ finished: true, timedOut: false, exitCode: 2, report: undefined }).status, "error");
    const passed = summarizeReport(sample("pass"), RUNS, scrub);
    assert.equal(classifyIteration({ finished: true, timedOut: false, exitCode: 1, report: passed }).status, "error", "exit 1 with no failing test is suspicious");
  });

  it("scrubs ANSI, secrets and absolute paths", () => {
    const out = scrubText("\u001b[31mred\u001b[39m pw s3cr3t-pass at /work/pw/src/x.ts and /work/pw/.runs/r1/log", scrub);
    assert.equal(out, "red pw *** at <target>/src/x.ts and .runs/r1/log");
  });

  it("shows artifact paths relative to the folder holding .runs, and drops paths outside it", () => {
    assert.equal(publicArtifactPath("/work/pw/.runs/r1/run-1/artifacts/t/trace.zip", RUNS), ".runs/r1/run-1/artifacts/t/trace.zip");
    assert.equal(publicArtifactPath("/etc/passwd", RUNS), undefined);
  });
});

describe("worker environment", () => {
  const source: NodeJS.ProcessEnv = {
    PATH: "/usr/bin", HOME: "/home/u", DEMO_APP_USERNAME: "u", DEMO_APP_PASSWORD: "p", DEMO_APP_BASE_URL: "https://x", SLOW_MO: "100",
    AWS_SECRET_ACCESS_KEY: "nope", SECRET_TOKEN: "nope", NODE_OPTIONS: "--inspect", HEADLESS: "false", RUN_CONTEXT: "ci", DATA_PREFIX: "attacker",
  };
  it("passes only an allow-list, forces headless, and sets the prefix itself", () => {
    const env = childEnv(source, "L07-");
    assert.equal(env.HEADLESS, "true");
    assert.equal(env.DATA_PREFIX, "L07-");
    assert.equal(env.SLOW_MO, "100");
    assert.equal(env.DEMO_APP_PASSWORD, "p");
    for (const k of ["AWS_SECRET_ACCESS_KEY", "SECRET_TOKEN", "NODE_OPTIONS", "RUN_CONTEXT"]) assert.ok(!(k in env), k);
  });
  it("defaults to a short delay between actions", () => {
    assert.equal(childEnv({}, "L07-").SLOW_MO, "250");
  });
  it("forwards only loader flags to the worker", () => {
    assert.deepEqual(loaderArgs(["--test", "--import", "tsx", "--require=/a/b.cjs", "--inspect-brk", "-r", "x", "--max-old-space-size=4"]), ["--import", "tsx", "--require=/a/b.cjs", "-r", "x"]);
  });
});
