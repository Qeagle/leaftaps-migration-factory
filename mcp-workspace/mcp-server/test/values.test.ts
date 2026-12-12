import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { analyzeTest, resolveTest } from "../src/analyze/test.js";
import { loadProject } from "../src/parser/project.js";
import { FIXTURE } from "./helpers.js";

const root = mkdtempSync(path.join(os.tmpdir(), "mf-values-"));
cpSync(FIXTURE, root, { recursive: true });
const java = path.join(root, "src", "main", "java");
mkdirSync(path.join(java, "utils"), { recursive: true });
writeFileSync(path.join(java, "utils", "UniqueData.java"), `package utils;
public class UniqueData {
  public static String of(String prefix) { return prefix + "-x"; }
  public static String email(String prefix) { return of(prefix) + "@example.com"; }
}
`);
writeFileSync(path.join(java, "tests", "TC902_Computed.java"), `package tests;
public class TC902_Computed extends TestNgHooks {
  @Test
  public void run(String companyName, String firstName) {
    String company = UniqueData.of(companyName);
    // String ignored = "in a comment";
    String shown = "$" + String.format("%,.2f; x=y", 1.0);
    new HomePage().clickCRMSFA().clickLeadsTab().clickCreateLeadLink()
      .typeCompanyName(company).typeFirstName(firstName).typeLastName("Lit").clickCreateLead();
  }
}
`);

describe("analyze_test: values built in the test", () => {
  after(() => rmSync(root, { recursive: true, force: true }));
  const project = loadProject(root);
  const result = analyzeTest(project, resolveTest(project, "TC902"));
  const typed = result.steps.flatMap((s) => s.effects).flatMap((e) => (e.op === "type" ? [e.value?.bound] : []));

  it("lists each built value with its expression and source parameters", () => {
    assert.deepEqual(result.test_values.map((v) => [v.name, v.line, v.built_from]), [["company", 5, ["companyName"]], ["shown", 7, []]]);
    assert.equal(result.test_values[1]!.expr, '"$" + String.format("%,.2f; x=y", 1.0)');
  });

  it("binds each typed value to what the test passes", () => {
    assert.deepEqual(typed, [
      { kind: "computed", name: "company", expr: "UniqueData.of(companyName)", line: 5 },
      undefined,
      { kind: "literal", value: "Lit" },
    ]);
  });

  it("includes the helper source and flags the risk", () => {
    assert.deepEqual(result.value_helpers.map((h) => h.call), ["UniqueData.of"]);
    assert.ok(result.risk_flags.some((r) => r.id === "computed-test-data"));
  });
});
