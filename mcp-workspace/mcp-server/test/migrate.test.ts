import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import { analyzeTest, resolveTest } from "../src/analyze/test.js";
import { type Conversion, ConvertError, convertTest, onlyInserts } from "../src/migrate/convert.js";
import { copyMigrateTarget, fixtureProject } from "./helpers.js";

const project = fixtureProject();
const analysis = (id: string) => analyzeTest(project, resolveTest(project, id));

function apply(dir: string, c: Conversion): void {
  for (const ch of c.changes) {
    mkdirSync(path.dirname(path.join(dir, ch.path)), { recursive: true });
    writeFileSync(path.join(dir, ch.path), ch.content);
  }
}

describe("migrate_test conversion (TC001 into a framework-shaped target)", () => {
  const dir = copyMigrateTarget();
  after(() => rmSync(dir, { recursive: true, force: true }));
  const c = convertTest(analysis("TC001"), dir);
  const file = (p: string) => c.changes.find((ch) => ch.path === p);
  const content = (p: string) => file(p)?.content ?? "";

  it("keeps the legacy step text in the feature, with the data sheet as Examples", () => {
    const feature = content("features/web/leads/tc-001.feature");
    const steps = feature.split("\n").filter((l) => /^ {4}(Given|When|Then|And) /.test(l)).map((l) => l.trim());
    assert.deepEqual(steps, [
      "Given I am logged in to LeafTaps",
      "And CRM is clicked",
      "And Click Leads Tab in My Home Page",
      "And Click Create Lead Link in My Leads Page",
      "When Type company name in Create Lead Page as <companyName>",
      "And Type first name in Create Lead Page as <firstName>",
      "And Type last name in Create Lead Page as <lastName>",
      "And Click Create Lead button in Create Lead Page",
      "Then Verify the Page Title",
    ]);
    assert.match(feature, /@tc-001\n {2}Scenario Outline: TC001 - /);
    assert.match(feature, /Examples:\n {6}\| companyName +\| firstName +\| lastName +\|/);
  });

  it("reuses the step definitions, one-line methods and locator fields the framework already has", () => {
    assert.deepEqual(c.reused.map((r) => r.step), ["I am logged in to LeafTaps", "Verify the Page Title"]);
    assert.match(c.reused[1]!.definition, /^steps\/leads\/view-lead\.steps\.ts:\d+$/);
    const crm = content("steps/leads/crm-home.steps.ts");
    assert.match(crm, /When\('CRM is clicked', async \(\{ crmHomePage \}\) => \{\n {2}await crmHomePage\.openCrm\(\);/);
    assert.match(crm, /await crmHomePage\.openLeadsTab\(\);/);
    const create = content("steps/leads/create-lead.steps.ts");
    assert.match(create, /await createLeadPage\.companyName\.fill\(/);
    assert.match(create, /await createLeadPage\.submit\.click\(\);/);
    assert.ok(!c.changes.some((ch) => ch.path.endsWith("create-lead.page.ts")), "every CreateLeadPage locator already exists");
  });

  it("adds a step for each legacy text in the framework's style, keeping the legacy regex", () => {
    const create = content("steps/leads/create-lead.steps.ts");
    assert.match(create, /When\(\/\^Type company name in Create Lead Page as \(\.\*\)\$\/, async \(\{ createLeadPage, ctx \}, companyName: string\) => \{/);
    assert.match(create, /\/\/ Legacy CreateLeadPage\.typeCompanyName \(src\/main\/java\/pages\/CreateLeadPage\.java:\d+\)/);
  });

  it("makes raw names typed on a Create page unique, keeps the legacy trim, and says so", () => {
    const create = content("steps/leads/create-lead.steps.ts");
    assert.match(create, /\.fill\(uniqueValue\(ctx, companyName\)\)/);
    assert.match(create, /\.fill\(uniqueValue\(ctx, lastName\)\.trim\(\)\)/);
    assert.ok(c.warnings.some((w) => w.includes("legacy types the sheet value as it is")));
    assert.match(content("steps/support/legacy-values.ts"), /export function uniqueValue\(ctx: Ctx, value: string\)/);
    assert.match(content("src/fixtures/scenario-state.ts"), /uniqueValues: Record<string, string>;/);
  });

  it("creates a page object and its fixture for a legacy page the framework lacks", () => {
    const page = content("src/domains/leads/pages/my-leads.page.ts");
    assert.match(page, /@legacy MyLeadsPage/);
    assert.match(page, /this\.createLeadLink = page\.getByRole\('link', \{ name: 'Create Lead', exact: true \}\);/);
    const fixture = content("src/domains/leads/leads.fixture.ts");
    assert.match(fixture, /import \{ MyLeadsPage \} from '\.\/pages\/my-leads\.page';/);
    assert.match(fixture, /myLeadsPage: MyLeadsPage;\n\}/);
    assert.match(fixture, /myLeadsPage: async \(\{ page \}, use\) => \{\n {4}await use\(new MyLeadsPage\(page\)\);\n {2}\},\n\}\);/);
    assert.match(content("steps/leads/my-leads.steps.ts"), /await myLeadsPage\.createLeadLink\.click\(\);/);
  });

  it("only inserts into existing files: nothing in them is changed or removed", () => {
    const updates = c.changes.filter((ch) => ch.action === "update");
    assert.deepEqual(updates.map((u) => u.path), ["src/domains/leads/leads.fixture.ts", "src/fixtures/scenario-state.ts", "steps/leads/create-lead.steps.ts"]);
    for (const u of updates) {
      assert.equal(u.original, readFileSync(path.join(dir, u.path), "utf8"));
      assert.ok(onlyInserts(u.original!, u.content), u.path);
    }
    assert.deepEqual(c.todos, []);
  });

  it("is deterministic", () => {
    assert.deepEqual(convertTest(analysis("TC001"), dir), c);
  });

  it("once applied, a second conversion only adds its feature: every step is reused", () => {
    const second = copyMigrateTarget();
    try {
      apply(second, c);
      rmSync(path.join(second, c.feature));
      const again = convertTest(analysis("TC001"), second);
      assert.deepEqual(again.changes.map((ch) => ch.path), [c.feature]);
      assert.equal(again.reused.length, 9);
    } finally {
      rmSync(second, { recursive: true, force: true });
    }
  });

  it("refuses a feature file that already exists", () => {
    const third = copyMigrateTarget();
    try {
      writeFileSync(path.join(third, "features/web/leads/tc-001.feature"), "Feature: by hand\n");
      assert.throws(() => convertTest(analysis("TC001"), third), ConvertError);
    } finally {
      rmSync(third, { recursive: true, force: true });
    }
  });
});

describe("onlyInserts", () => {
  it("accepts insertions and refuses any removal or change", () => {
    assert.ok(onlyInserts("a{}b", "a{\n  x;\n}b"));
    assert.ok(onlyInserts("import { A } from 'm';", "import { A, B } from 'm';"));
    assert.ok(!onlyInserts("abc", "ac"));
    assert.ok(!onlyInserts("abc", "abX"));
  });
});
