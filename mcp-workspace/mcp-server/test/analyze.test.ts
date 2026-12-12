import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listSuite, SuiteLookupError } from "../src/analyze/suite.js";
import { analyzeTest, discoverTests, resolveTest, TestLookupError } from "../src/analyze/test.js";
import { readXlsx } from "../src/parser/xlsx.js";
import { fixtureProject } from "./helpers.js";

const project = fixtureProject();

describe("list_suite", () => {
  const all = listSuite(project);

  it("discovers every @Test class, ordered by id", () => {
    assert.deepEqual(all.tests.map((t) => t.id), ["TC001", "TC900", "TC901"]);
    assert.deepEqual(discoverTests(project).map((t) => t.cls.name), ["TC001_CreateLead", "TC900_Quirks", "TC901_NoAssert"]);
  });

  it("maps tests to suite XML files, including a missing class", () => {
    assert.deepEqual(all.suites.map((s) => [s.file, s.tests]), [
      ["RegressionSuite.xml", ["TC001", "TC900"]],
      ["SmokeTests.xml", ["TC001"]],
    ]);
    assert.deepEqual(all.suites[0]!.unresolved_classes, ["tests.Missing_Class"]);
    assert.deepEqual(all.tests.find((t) => t.id === "TC001")!.in_suites, ["RegressionSuite.xml", "SmokeTests.xml"]);
    assert.ok(all.notes.some((n) => n.includes("not in any suite") && n.includes("TC901")));
  });

  it("filters by suite file or suite name, and rejects unknown suites", () => {
    assert.deepEqual(listSuite(project, "SmokeTests.xml").tests.map((t) => t.id), ["TC001"]);
    assert.deepEqual(listSuite(project, "smoketests").tests.map((t) => t.id), ["TC001"]);
    assert.deepEqual(listSuite(project, "Regression").tests.map((t) => t.id), ["TC001", "TC900"]);
    assert.throws(() => listSuite(project, "Nope.xml"), (e) => e instanceof SuiteLookupError && /RegressionSuite\.xml, SmokeTests\.xml/.test(e.message));
  });

  it("lists page objects and data sheets with usage", () => {
    const po = Object.fromEntries(all.page_objects.map((p) => [p.name, p]));
    assert.deepEqual(Object.keys(po).sort(), ["CreateLeadPage", "HomePage", "LoginPage", "MyHomePage", "MyLeadsPage", "QuirkPage", "ViewLeadPage"]);
    assert.equal(po.CreateLeadPage!.locators, 4);
    assert.deepEqual(po.LoginPage!.used_by, []);
    const sheets = Object.fromEntries(all.data_sheets.map((d) => [d.file, d]));
    assert.deepEqual(sheets["data/TC001.xlsx"]!.columns, ["Company Name", "First Name", "Last Name"]);
    assert.equal(sheets["data/TC001.xlsx"]!.rows, 1);
    assert.equal(sheets["data/TC002.xlsx"]!.rows, 3);
    assert.deepEqual(sheets["data/TC002.xlsx"]!.used_by, ["TC900"]);
    assert.deepEqual(sheets["data/TC003.xlsx"]!.used_by, []);
  });

  it("reports the mixed i18n encodings found in the real properties files", () => {
    assert.deepEqual(project.i18nEncodings, { fr: "iso-8859-1", ru: "utf-8" });
    assert.ok(all.notes.some((n) => n.includes("fr.properties is ISO-8859-1") && n.includes("ru.properties is UTF-8")));
    assert.equal(project.i18n.fr!.leads_create, "Créer un prospect");
  });

  it("totals the effort and states what it excludes", () => {
    assert.equal(all.totals.effort_hours, all.tests.reduce((s, t) => s + t.effort_hours, 0));
    assert.match(all.effort_note, /Excludes framework-layer/);
  });

  it("is deterministic", () => {
    assert.equal(JSON.stringify(listSuite(fixtureProject())), JSON.stringify(all));
  });
});

describe("resolveTest", () => {
  it("accepts ids, class names, fully qualified names and file names", () => {
    for (const input of ["TC001", "tc001", "tc1", "TC001_CreateLead", "tests.TC001_CreateLead", "TC001_CreateLead.java", "  TC001 "]) {
      assert.equal(resolveTest(project, input).cls.name, "TC001_CreateLead", input);
    }
  });

  it("rejects unknown tests and lists the valid ids; never treats input as a path", () => {
    assert.throws(() => resolveTest(project, "TC999"), (e) => e instanceof TestLookupError && /TC001, TC900, TC901/.test(e.message));
    assert.throws(() => resolveTest(project, "../../etc/passwd"), TestLookupError);
  });
});

describe("analyze_test TC001 (the real legacy test)", () => {
  const a = analyzeTest(project, resolveTest(project, "TC001"));

  it("returns the 8-step page-object chain in order, with defining file:line", () => {
    assert.deepEqual(a.steps.map((s) => `${s.page}.${s.method}`), [
      "HomePage.clickCRMSFA", "MyHomePage.clickLeadsTab", "MyLeadsPage.clickCreateLeadLink", "CreateLeadPage.typeCompanyName",
      "CreateLeadPage.typeFirstName", "CreateLeadPage.typeLastName", "CreateLeadPage.clickCreateLead", "ViewLeadPage.verifyTitle",
    ]);
    assert.equal(a.steps[0]!.defined_at, "src/main/java/pages/HomePage.java:25");
    assert.equal(a.steps[7]!.returns, "ViewLeadPage");
    assert.deepEqual(a.steps[3]!.step_text, { keyword: "When", pattern: "Type company name in Create Lead Page as (.*)$" });
    assert.deepEqual(a.steps[3]!.params, [{ name: "companyName", bound: { kind: "test-param", name: "companyName" } }]);
    assert.deepEqual(a.unresolved, []);
  });

  it("extracts locators with strategy, source and i18n values", () => {
    assert.deepEqual(a.locator_counts, { linkText: 3, id: 3, className: 1 });
    const by = (page: string) => a.locators.filter((l) => l.page === page).map((l) => l.locator);
    assert.deepEqual(by("CreateLeadPage").map((l) => [l.by, l.value]), [
      ["id", "createLeadForm_companyName"], ["id", "createLeadForm_firstName"], ["id", "createLeadForm_lastName"], ["className", "smallSubmit"],
    ]);
    assert.deepEqual(by("HomePage")[0], { by: "linkText", source: "literal", value: "CRM/SFA" });
    const leads = by("MyHomePage")[0]!;
    assert.equal(leads.source, "i18n");
    assert.equal(leads.key, "home_leads");
    assert.equal(leads.values!.en, "Leads");
  });

  it("records typed values as parameters, including the .trim() transform", () => {
    const last = a.steps[5]!.effects[0]!;
    assert.equal(last.op, "type");
    assert.deepEqual((last as { value: unknown }).value, { source: "param", name: "lastName", transform: ".trim()" });
  });

  it("finds the single assertion with its resolved expected title", () => {
    assert.equal(a.assertions.length, 1);
    const as = a.assertions[0]!;
    assert.equal(as.wrapper, "verifyExactTitle");
    assert.equal(as.intent, "title");
    assert.equal(as.match, "exact");
    assert.equal(as.expected!.key, "view_title");
    assert.equal(as.expected!.values!.en, "View Lead | opentaps CRM");
    assert.equal(as.at, "src/main/java/pages/ViewLeadPage.java:20");
    assert.equal(a.reporter_fail_throws, true);
  });

  it("separates waits: inherited implicit 30s, explicit 10s inside click(), none in the test", () => {
    assert.deepEqual(a.sleeps, []);
    assert.deepEqual(a.waits.in_test, []);
    assert.equal(a.waits.inherited.length, 1);
    assert.equal(a.waits.inherited[0]!.kind, "implicit");
    assert.equal(a.waits.inherited[0]!.seconds, 30);
    const click = a.waits.via_wrappers.find((w) => w.wrapper === "click")!;
    assert.deepEqual(click.found[0], { op: "wait", kind: "explicit", seconds: 10, conditions: ["elementToBeClickable"], line: 94 });
  });

  it("reports the inherited login hook without leaking credential values", () => {
    const login = a.inherited_lifecycle.find((h) => h.method === "startLogin")!;
    assert.equal(login.hook, "BeforeMethod");
    assert.deepEqual(login.effects.map((e) => e.op), ["type", "type", "click"]);
    const text = JSON.stringify(a);
    assert.ok(!text.includes("crmsfa"), "password value must not appear");
    assert.ok(!text.includes("DemoSalesManager"), "username value must not appear");
    assert.deepEqual((login.effects[1] as { value: unknown }).value, { source: "config", key: "Password" });
  });

  it("binds the data sheet to the test parameters", () => {
    assert.equal(a.data!.file, "data/TC001.xlsx");
    assert.equal(a.data!.provider, "fetchData");
    assert.equal(a.data!.row_count, 1);
    assert.deepEqual(a.data!.rows, [["TestLeaf", "Babu", "Manickam"]]);
    assert.deepEqual(a.data!.param_to_column!.map((p) => p.column), ["Company Name", "First Name", "Last Name"]);
    assert.equal(a.metadata.dataSheetName, "TC001");
  });

  it("is simple, with only low-severity flags", () => {
    assert.deepEqual(a.risk_flags.map((r) => r.id), ["i18n-locator", "hardcoded-link-text", "title-only-assertion"]);
    assert.ok(a.risk_flags.every((r) => r.severity === "low"));
    assert.equal(a.complexity.score, 2);
    assert.equal(a.complexity.band, "simple");
    assert.match(a.summary, /^TC001_CreateLead: 8-step chain/);
  });

  it("stays small enough for a client to read", () => {
    assert.ok(JSON.stringify(a).length < 12_000, `${JSON.stringify(a).length} bytes`);
  });
});

describe("analyze_test on synthetic quirks", () => {
  const a = analyzeTest(project, resolveTest(project, "TC900"));
  const flags = Object.fromEntries(a.risk_flags.map((r) => [r.id, r]));

  it("follows a variable-held page object and its chain", () => {
    assert.deepEqual(a.steps.map((s) => `${s.page}.${s.method}`), [
      "HomePage.clickCRMSFA", "QuirkPage.openMerge", "QuirkPage.pickStatus", "QuirkPage.retryClick", "QuirkPage.typeUnsafe", "QuirkPage.verifyBanner",
    ]);
  });

  it("flags every Selenium problem the plan wants the analyzer to find", () => {
    for (const id of ["thread-sleep", "stale-element-handling", "window-switch", "alert", "dropdown", "fragile-locator", "dynamic-locator", "data-arity-mismatch"]) {
      assert.ok(flags[id], `missing flag ${id}`);
    }
    assert.equal(flags["window-switch"]!.severity, "high");
    assert.deepEqual(flags["thread-sleep"]!.at, ["src/main/java/pages/QuirkPage.java:17", "src/main/java/tests/TC900_Quirks.java:28"]);
  });

  it("captures sleep durations, explicit waits and both assertions", () => {
    assert.deepEqual(a.sleeps.map((s) => s.ms), [2000, 500]);
    assert.equal(a.sleeps[1]!.step, null);
    assert.deepEqual(a.waits.in_test.map((w) => [w.kind, w.seconds, w.conditions]), [["explicit", 15, ["visibilityOfElementLocated"]]]);
    assert.deepEqual(a.assertions.map((x) => [x.intent, x.locator?.value]), [["text", "banner"], ["displayed", "Done"]]);
  });

  it("scores it complex, and shows how", () => {
    assert.equal(a.complexity.score, 10);
    assert.equal(a.complexity.band, "complex");
    assert.equal(a.complexity.breakdown.reduce((s, b) => s + b.points, 0) >= 10, true);
  });

  it("reports unresolved calls and missing assertions instead of guessing", () => {
    const b = analyzeTest(project, resolveTest(project, "TC901"));
    assert.equal(b.unresolved.length, 1);
    assert.match(b.unresolved[0]!.call, /MyHomePage\.doesNotExist/);
    const ids = b.risk_flags.map((r) => r.id);
    assert.ok(ids.includes("no-assertion") && ids.includes("unresolved-step"));
  });
});

describe("xlsx reader", () => {
  it("reads the multi-language sheet the way DataInputProvider would", () => {
    const sheet = readXlsx(project.readBytes("data/TC002.xlsx"));
    assert.deepEqual(sheet.columns, ["LANG", "User", "Password", "Company Name", "First Name", "Last Name"]);
    assert.equal(sheet.rows.length, 3);
    assert.deepEqual(sheet.rows.map((r) => r[0]), ["en", "fr", "ru"]);
    assert.deepEqual(sheet.nonStringCells, []);
  });

  it("refuses paths that leave the legacy root", () => {
    assert.throws(() => project.readBytes("../../package.json"));
  });
});
