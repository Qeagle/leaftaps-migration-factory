import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { analyzeTest, resolveTest } from "../src/analyze/test.js";
import { CompareError, compareTest, legacyKey, plainRegex } from "../src/compare/compare.js";
import { cucumberToRegex, TargetIndex } from "../src/compare/target.js";
import { selectorKey, traceScenario, xpathKey } from "../src/compare/trace.js";
import { convertTest } from "../src/migrate/convert.js";
import { scanTaggedScenarios } from "../src/parser/features.js";
import { copyMigrateTarget, fixtureProject, HERE } from "./helpers.js";

const project = fixtureProject();
const analysis = (id: string) => analyzeTest(project, resolveTest(project, id));
const COMPARE_TARGET = path.join(HERE, "fixtures", "compare-target");

describe("compare_results building blocks", () => {
  it("turns cucumber expressions into anchored regexes", () => {
    const { regex, stringGroups } = cucumberToRegex("I save {int} lead(s) as {string} in red/blue");
    assert.deepEqual(stringGroups, [2]);
    const m = regex.exec('I save 2 leads as "Acme Ltd" in blue');
    assert.deepEqual(m?.slice(1), ["2", '"Acme Ltd"']);
    assert.ok(regex.test("I save 1 lead as 'x' in red"));
    assert.ok(!regex.test('I save 2 leads as "x" in green'));
    assert.ok(!cucumberToRegex("TC006 uses data row {int}").regex.test("TC006 uses data row 1 extra"));
  });

  it("puts Selenium and Playwright locators in one normal form", () => {
    assert.equal(selectorKey("#viewLead_firstName_sp"), "id:viewLead_firstName_sp");
    assert.equal(selectorKey('[id="banner"]'), "id:banner");
    assert.equal(selectorKey(".smallSubmit"), "class:smallSubmit");
    assert.equal(selectorKey("[name='partyIdFrom']"), "name:partyIdFrom");
    assert.equal(selectorKey("xpath=//input[@id='x']"), "id:x");
    assert.equal(xpathKey("(//div[contains(@class,'a')]/a)[1]"), "xpath:(//div[contains(@class,'a')]/a)[1]");
    assert.equal(legacyKey({ by: "id", source: "literal", value: "banner" }), "id:banner");
    assert.equal(legacyKey({ by: "linkText", source: "i18n", key: "home_leads", values: { en: "Leads" } }), "link:Leads");
    assert.equal(legacyKey({ by: "xpath", source: "dynamic", expr: '"//div[" + x + "]"' }), undefined);
  });

  it("reads plain-text regexes as exact or partial, and anything else as a pattern", () => {
    assert.deepEqual(plainRegex("^View Lead \\| opentaps CRM$", ""), { match: "exact", literal: "View Lead | opentaps CRM" });
    assert.deepEqual(plainRegex("Saved", ""), { match: "partial", literal: "Saved" });
    assert.equal(plainRegex("Sav.d", ""), undefined);
    assert.equal(plainRegex("Saved", "i"), undefined);
    assert.equal(plainRegex("^Saved", ""), undefined);
  });
});

describe("compare_results on a migrate_test conversion (round trip)", () => {
  const root = copyMigrateTarget();
  after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of convertTest(analysis("TC001"), root).changes) {
    mkdirSync(path.dirname(path.join(root, f.path)), { recursive: true });
    writeFileSync(path.join(root, f.path), f.content);
  }
  const r = compareTest(analysis("TC001"), root);

  it("matches every legacy assertion, through the step definition the conversion reused", () => {
    assert.equal(r.checks.assertion_parity.status, "passed");
    assert.equal(r.assertions[0]!.status, "matched");
    assert.deepEqual(r.assertions[0]!.checks, { element: "same", matcher: "same", value: "same" });
    assert.match(r.assertions[0]!.playwright!.at, /^steps\/leads\/view-lead\.steps\.ts:\d+$/);
  });

  it("runs the scenario once per sheet row and finds every row's values", () => {
    assert.equal(r.checks.data_parity.status, "passed");
    assert.equal(r.checks.data_parity.playwright_executions, analysis("TC001").data!.row_count);
  });

  it("never claims equivalence without runs", () => {
    assert.equal(r.equivalent, false);
    assert.equal(r.verdict, "incomplete");
    assert.equal(r.checks.outcome_parity.status, "not_checked");
    assert.equal(r.checks.flake_rate.status, "not_checked");
  });

  it("is deterministic", () => {
    assert.deepEqual(compareTest(analysis("TC001"), root), r);
  });
});

describe("compare_results on a hand-written migration with gaps (TC900)", () => {
  const r = compareTest(analysis("TC900"), COMPARE_TARGET);
  const [banner, done] = r.assertions;

  it("follows a fixture, a superclass constructor, a field initializer and a {string} argument", () => {
    assert.equal(banner!.legacy.element, "id:banner");
    assert.equal(banner!.playwright!.element, "id:banner");
    assert.deepEqual(banner!.playwright!.via, ["QuirkPage.bannerShows"]);
    assert.equal(banner!.playwright!.expected, '"Saved"');
  });

  it("reports exact text that became a partial match as differs (weaker)", () => {
    assert.equal(banner!.status, "differs");
    assert.deepEqual(banner!.checks, { element: "same", matcher: "weaker", value: "same" });
  });

  it("reports a legacy check with no expect as unmatched, and lists the extra expect", () => {
    assert.equal(done!.status, "unmatched");
    assert.equal(done!.legacy.element, "link:Done");
    assert.deepEqual(r.extra_expects.map((e) => e.code), ["expect(page).toHaveTitle('Quirks | opentaps CRM')"]);
  });

  it("fails data parity on the row count, naming columns rather than values", () => {
    assert.equal(r.checks.data_parity.status, "failed");
    assert.equal(r.checks.data_parity.legacy_rows, 3);
    assert.equal(r.checks.data_parity.playwright_executions, 1);
    const reported = JSON.stringify(r.checks.data_parity);
    assert.ok(!reported.includes("crmsfa"), "a password-like sheet value must never be echoed");
  });

  it("is not_equivalent, with Background steps and a regex step definition bound", () => {
    assert.equal(r.verdict, "not_equivalent");
    assert.equal(r.equivalent, false);
    assert.equal(r.checks.assertion_parity.status, "failed");
    assert.deepEqual(r.playwright.steps.map((s) => [s.background, s.definition !== undefined]), [[true, true], [false, true], [false, true], [false, true]]);
    assert.deepEqual(r.notes, []);
  });
});

describe("compare_results limits", () => {
  it("refuses a test that is not migrated", () => {
    assert.throws(() => compareTest(analysis("TC901"), COMPARE_TARGET), CompareError);
  });

  it("says which steps it could not follow instead of passing", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "mf-compare-"));
    try {
      cpSync(COMPARE_TARGET, root, { recursive: true });
      rmSync(path.join(root, "steps", "quirks.steps.ts"));
      const r = compareTest(analysis("TC900"), root);
      assert.equal(r.checks.assertion_parity.status, "failed");
      assert.ok(r.assertions.every((a) => a.status === "unmatched"));
      assert.match(r.notes[0]!, /4 step\(s\) match no step definition/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("traces the scenario in source order through page objects", () => {
    const idx = new TargetIndex(COMPARE_TARGET);
    const t = traceScenario(idx, scanTaggedScenarios(COMPARE_TARGET).find((s) => s.id === "TC900")!);
    assert.deepEqual(t.expects.map((e) => e.matcher), ["toContainText", "toHaveTitle"]);
    assert.deepEqual(t.files, ["src/pages/quirk.page.ts", "steps/helpers.ts", "steps/quirks.steps.ts"]);
  });
});
