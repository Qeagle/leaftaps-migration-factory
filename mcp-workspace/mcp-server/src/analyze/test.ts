import { type Annotation, type Chain, type ChainCall, findChains, type JavaMethod, maskStrings, matchParen, splitArgs } from "../parser/java.js";
import { ancestorsOf, type ClassRef, type LegacyProject } from "../parser/project.js";
import { readXlsx, type SheetData } from "../parser/xlsx.js";
import { type Effect, type LocatorRef, scanMethod, type ScanContext, type ValueRef, valueRef, wrapperMap } from "./effects.js";
import { bindArgs, type Binding, bindEffects, type Helper, helpersFor, type TestValue, testValues } from "./values.js";

// ---------------------------------------------------------------------------
// Test discovery and lookup
// ---------------------------------------------------------------------------

export interface TestRef extends ClassRef {
  /** `TC001` for `TC001_CreateLead`; the class name when it does not follow the pattern. */
  id: string;
}

const TEST_ANNOTATION = /^Test$/;

export function hasTestMethods(cls: ClassRef["cls"]): boolean {
  return cls.methods.some((m) => m.annotations.some((a) => TEST_ANNOTATION.test(a.name)));
}

export function testIdOf(className: string): string {
  return /^(TC\d+)(?:_|$)/i.exec(className)?.[1]?.toUpperCase() ?? className;
}

/** Every class with at least one @Test method, ordered by id. */
export function discoverTests(project: LegacyProject): TestRef[] {
  const out: TestRef[] = [];
  for (const ref of project.classes.values()) {
    if (hasTestMethods(ref.cls) && ref.file.packageName?.split(".")[0] === "tests") out.push({ ...ref, id: testIdOf(ref.cls.name) });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }) || a.cls.name.localeCompare(b.cls.name));
}

export class TestLookupError extends Error {}

/** Accepts TC001, tc1, TC001_CreateLead, tests.TC001_CreateLead, TC001_CreateLead.java. Never builds a path from the input. */
export function resolveTest(project: LegacyProject, input: string): TestRef {
  const tests = discoverTests(project);
  const available = tests.map((t) => t.id).join(", ") || "(none found)";
  const raw = input.trim().replace(/\.java$/i, "");
  const simple = raw.split(/[./\\]/).pop() ?? raw;
  const byName = tests.filter((t) => t.cls.name.toLowerCase() === simple.toLowerCase());
  if (byName.length === 1) return byName[0]!;
  const num = /^(?:tc)?0*(\d+)(?:_.*)?$/i.exec(simple);
  const byNumber = num ? tests.filter((t) => /^TC0*(\d+)$/.test(t.id) && Number(/^TC0*(\d+)$/.exec(t.id)![1]) === Number(num[1])) : [];
  if (byNumber.length === 1) return byNumber[0]!;
  if (byNumber.length > 1) {
    throw new TestLookupError(`"${input}" matches several tests (${byNumber.map((t) => t.cls.name).join(", ")}). Use the full class name.`);
  }
  throw new TestLookupError(`No test matches "${input}". Available test ids: ${available}.`);
}

// ---------------------------------------------------------------------------
// Result shapes
// ---------------------------------------------------------------------------

export interface Step {
  n: number;
  /** Page object (or base class) that owns the method. */
  page: string;
  method: string;
  args: string;
  returns: string;
  /** Where the call is written in the test. */
  line: number;
  /** Where the method is defined: file:line. */
  defined_at: string;
  /** The method's Cucumber annotation in the legacy project, e.g. When "Type company name in Create Lead Page as (.*)$". */
  step_text?: { keyword: string; pattern: string };
  /** What the test passes for each parameter of the method, in order. */
  params: Array<{ name: string; bound?: Binding }>;
  effects: Effect[];
}

export interface RiskFlag {
  id: string;
  severity: "high" | "medium" | "low";
  detail: string;
  /** file:line evidence, when there is any */
  at?: string[];
}

export interface DataBinding {
  provider: string;
  provider_class: string;
  source: "xlsx" | "unknown";
  sheet?: string;
  file?: string;
  exists?: boolean;
  columns?: string[];
  row_count?: number;
  /** First rows, capped. */
  rows?: string[][];
  rows_truncated?: boolean;
  /** Test method parameters in order, paired with the sheet column at the same position. */
  param_to_column?: Array<{ param: string; column: string | null }>;
  /** Non-text cells the legacy DataInputProvider cannot read (it only calls getStringCellValue). */
  non_string_cells?: Array<{ cell: string; type: string }>;
}

export interface Complexity {
  score: number;
  band: "simple" | "moderate" | "complex";
  basis: string;
  breakdown: Array<{ points: number; reason: string }>;
}

export interface TestAnalysis {
  test: { id: string; class: string; file: string; extends: string[]; methods: string[] };
  summary: string;
  metadata: Record<string, string>;
  test_methods: Array<{ name: string; params: string; annotation: Record<string, string>; line: number }>;
  data: DataBinding | null;
  /** Locals the test builds before passing them on (unique suffixes, formatted amounts). Not the raw sheet values. */
  test_values: TestValue[];
  /** Source of the project helpers those expressions call. */
  value_helpers: Helper[];
  /** Page-object call chain, in execution order, with the effects of each step. */
  steps: Step[];
  /** Effects written directly in the test method bodies, outside any page-object chain. */
  direct_effects: Effect[];
  locators: Array<{ step: number | null; page: string; at: string; locator: LocatorRef }>;
  locator_counts: Record<string, number>;
  assertions: Array<Extract<Effect, { op: "assert" }> & { step: number | null; at: string }>;
  sleeps: Array<{ step: number | null; at: string; ms: number | null; expr?: string }>;
  waits: {
    /** Written in the test or in page objects on the chain. */
    in_test: Array<Extract<Effect, { op: "wait" }> & { step: number | null; at: string }>;
    /** Framework wrappers the chain calls whose bodies contain waits, sleeps or stale handling. */
    via_wrappers: Array<{ wrapper: string; at: string; found: Effect[] }>;
    /** Set up once per test by inherited lifecycle hooks (e.g. an implicit wait). */
    inherited: Array<Extract<Effect, { op: "wait" }> & { hook: string; at: string }>;
  };
  inherited_lifecycle: Array<{ hook: string; class: string; method: string; at: string; effects: Effect[] }>;
  /** The reporter throws on FAIL, so verify* wrappers stop the test (hard assertions). Null when the reporter was not found. */
  reporter_fail_throws: boolean | null;
  risk_flags: RiskFlag[];
  complexity: Complexity;
  unresolved: Array<{ line: number; call: string; reason: string }>;
}

const LIFECYCLE = /^(Before|After)(Suite|Test|Class|Method|Group)$/;
const KNOWN_METADATA = ["testCaseName", "testDescription", "category", "authors", "dataSheetName", "nodes"];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STEP_ANNOTATION = /^(Given|When|Then|And|But)$/;

/** The Cucumber step text a page method carries in the legacy project (`@When("...")`), unescaped from Java. */
function stepTextOf(method: JavaMethod): { step_text?: { keyword: string; pattern: string } } {
  const a = method.annotations.find((x) => STEP_ANNOTATION.test(x.name));
  const lit = a && /^\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(a.args);
  return lit ? { step_text: { keyword: a.name, pattern: lit[1]!.replace(/\\(.)/g, "$1") } } : {};
}

function parseAnnotationArgs(a: Annotation): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of splitArgs(a.args)) {
    const m = /^(\w+)\s*=\s*([\s\S]*)$/.exec(part);
    if (m) out[m[1]!] = m[2]!.trim().replace(/^"(.*)"$/s, "$1");
  }
  return out;
}

function at(file: string, line: number): string {
  return `${file}:${line}`;
}

function collectMetadata(refs: ClassRef[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ref of refs) {
    for (const m of ref.cls.methods) {
      if (!m.annotations.some((a) => /^Before(Test|Class|Suite)$/.test(a.name))) continue;
      for (const k of KNOWN_METADATA) {
        const hit = new RegExp(`(?<![\\w.])${k}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*;`).exec(m.body);
        if (hit) out[k] = hit[1]!;
      }
    }
  }
  return out;
}

function findMethod(chain: ClassRef[], name: string): { ref: ClassRef; method: JavaMethod } | undefined {
  for (const ref of chain) {
    const method = ref.cls.methods.find((m) => m.name === name);
    if (method) return { ref, method };
  }
  return undefined;
}

function typeName(t: string): string {
  return t.replace(/<.*>/, "").replace(/\[\]/g, "").trim().split(".").pop() ?? t;
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export function analyzeTest(project: LegacyProject, test: TestRef): TestAnalysis {
  const ancestors = ancestorsOf(project, test.cls);
  const hierarchy: ClassRef[] = [test, ...ancestors];
  const ctxFor = (owner: ClassRef): ScanContext => ({
    project,
    owner,
    wrappers: wrapperMap(ancestorsOf(project, owner.cls)),
  });

  const metadata = collectMetadata(hierarchy);
  const testMethods = test.cls.methods.filter((m) => m.annotations.some((a) => TEST_ANNOTATION.test(a.name)));
  const unresolved: TestAnalysis["unresolved"] = [];
  const steps: Step[] = [];
  const direct: Effect[] = [];
  const values: TestValue[] = [];

  // --- the page-object chain of each @Test method --------------------------------
  const testCtx = ctxFor(test);
  for (const method of testMethods) {
    // Direct effects: scanning the test body does not match `.call(...)` chain members, only bare wrapper calls.
    direct.push(...scanMethod(testCtx, method));

    const methodValues = testValues(project, method);
    values.push(...methodValues);

    const vars = new Map<string, string>();
    for (const m of method.body.matchAll(/\b([A-Z]\w*)\s+(\w+)\s*=/g)) vars.set(m[2]!, m[1]!);
    const chains: Chain[] = findChains(method.body, method.bodyStartLine, vars);

    /** Record one page-method call as a step; returns the page type the call returns, if it is one. */
    const pushCall = (current: string | undefined, call: ChainCall): string | undefined => {
      const owner: ClassRef | undefined = current ? project.classes.get(current) : undefined;
      const found: { ref: ClassRef; method: JavaMethod } | undefined = owner
        ? findMethod([owner, ...ancestorsOf(project, owner.cls)], call.name)
        : undefined;
      if (!owner || !found) {
        unresolved.push({
          line: call.line,
          call: `${current ?? "?"}.${call.name}(${call.args})`,
          reason: owner ? `method not found on ${owner.cls.name} or its superclasses` : "receiver type is not a class in the legacy project",
        });
        steps.push({ n: steps.length + 1, page: current ?? "?", method: call.name, args: call.args, returns: "?", line: call.line, defined_at: "?", params: [], effects: [] });
        return undefined;
      }
      const effects = bindEffects(scanMethod(ctxFor(found.ref), found.method), found.method, call.args, method, methodValues);
      steps.push({
        n: steps.length + 1,
        page: found.ref.cls.name,
        method: found.method.name,
        args: call.args,
        returns: typeName(found.method.returnType),
        line: call.line,
        defined_at: at(found.ref.file.relPath, found.method.line),
        ...stepTextOf(found.method),
        params: bindArgs(found.method, call.args, method, methodValues),
        effects,
      });
      return project.classes.has(typeName(found.method.returnType)) ? typeName(found.method.returnType) : undefined;
    };

    /** Page calls written inside a call's arguments (`verifyCompanyName(c + view.getLeadId())`): Java runs them first. */
    const nestedCalls = (call: ChainCall): Array<{ type: string; call: ChainCall }> => {
      const masked = maskStrings(call.args);
      const out: Array<{ type: string; call: ChainCall }> = [];
      for (const m of masked.matchAll(/(?<![\w.])(\w+)\s*\.\s*(\w+)\s*\(/g)) {
        const type = vars.get(m[1]!);
        if (!type || !project.classes.has(type)) continue;
        const open = m.index + m[0].length - 1;
        const end = matchParen(masked, open);
        if (end > open) out.push({ type, call: { name: m[2]!, args: call.args.slice(open + 1, end - 1).trim(), line: call.line } });
      }
      return out;
    };

    for (const chain of chains) {
      if (!project.classes.has(chain.receiver.type)) continue;
      let current: string | undefined = chain.receiver.type;
      for (const call of chain.calls) {
        for (const nested of nestedCalls(call)) pushCall(nested.type, nested.call);
        current = pushCall(current, call);
        if (!current) break;
      }
    }
  }

  // --- aggregate -------------------------------------------------------------------------
  const fileOfStep = (s: Step) => s.defined_at.split(":")[0]!;
  const locators: TestAnalysis["locators"] = [];
  const assertions: TestAnalysis["assertions"] = [];
  const sleeps: TestAnalysis["sleeps"] = [];
  const inTestWaits: TestAnalysis["waits"]["in_test"] = [];
  const stepEffects: Array<{ step: number | null; file: string; page: string; effect: Effect }> = [];
  for (const s of steps) for (const e of s.effects) stepEffects.push({ step: s.n, file: fileOfStep(s), page: s.page, effect: e });
  for (const e of direct) stepEffects.push({ step: null, file: test.file.relPath, page: test.cls.name, effect: e });

  for (const { step, file, page, effect: e } of stepEffects) {
    const where = at(file, e.line);
    if (e.op === "type" || e.op === "click" || e.op === "select" || e.op === "read") {
      if (e.locator) locators.push({ step, page, at: where, locator: e.locator });
    } else if (e.op === "locate") locators.push({ step, page, at: where, locator: e.locator });
    else if (e.op === "assert") {
      assertions.push({ ...e, step, at: where });
      if (e.locator) locators.push({ step, page, at: where, locator: e.locator });
    } else if (e.op === "sleep") sleeps.push({ step, at: where, ms: e.ms, ...(e.expr && { expr: e.expr }) });
    else if (e.op === "wait") inTestWaits.push({ ...e, step, at: where });
  }
  const locatorCounts: Record<string, number> = {};
  for (const l of locators) locatorCounts[l.locator.by] = (locatorCounts[l.locator.by] ?? 0) + 1;

  // --- wrappers the chain relies on: do their bodies wait, sleep, retry? ------------------------
  const viaWrappers: TestAnalysis["waits"]["via_wrappers"] = [];
  const usedWrappers = new Set<string>();
  for (const { effect: e } of stepEffects) {
    if (e.op === "type" || e.op === "click" || e.op === "select" || e.op === "read" || e.op === "assert") usedWrappers.add(e.wrapper);
    if (e.op === "window" || e.op === "frame" || e.op === "alert") if (e.detail) usedWrappers.add(e.detail);
  }
  const testWrappers = wrapperMap(ancestors);
  const wrapperFindings: Effect[] = [];
  for (const name of [...usedWrappers].sort()) {
    const w = testWrappers.get(name);
    if (!w) continue;
    // Scan the wrapper body for low-level waits/sleeps only: no wrapper map, so it does not recurse into the framework.
    const found = scanMethod({ project, owner: w.ref, wrappers: new Map() }, w.method).filter(
      (e) => e.op === "wait" || e.op === "sleep" || e.op === "stale-handling" || e.op === "js" || e.op === "actions",
    );
    if (found.length > 0) {
      viaWrappers.push({ wrapper: name, at: at(w.ref.file.relPath, w.method.line), found });
      wrapperFindings.push(...found);
    }
  }

  // --- inherited lifecycle hooks (login, browser start, implicit wait) ---------------------------
  const inheritedLifecycle: TestAnalysis["inherited_lifecycle"] = [];
  const inheritedWaits: TestAnalysis["waits"]["inherited"] = [];
  for (const ref of ancestors) {
    for (const m of ref.cls.methods) {
      const hook = m.annotations.find((a) => LIFECYCLE.test(a.name));
      if (!hook) continue;
      const effects = scanMethod(ctxFor(ref), m).filter((e) => e.op !== "dropdown");
      if (effects.length === 0) continue; // hooks with nothing migration-relevant (report start/stop) are omitted
      inheritedLifecycle.push({ hook: hook.name, class: ref.cls.name, method: m.name, at: at(ref.file.relPath, m.line), effects });
      for (const e of effects) {
        if (e.op === "wait") inheritedWaits.push({ ...e, hook: `${ref.cls.name}.${m.name} (@${hook.name})`, at: at(ref.file.relPath, e.line) });
      }
    }
  }

  // --- reporter semantics: does reportStep(..., "FAIL") throw? -----------------------------------
  let reporterFailThrows: boolean | null = null;
  for (const ref of ancestors) {
    const rs = ref.cls.methods.find((m) => m.name === "reportStep" && m.params.split(",").length >= 3);
    if (rs) reporterFailThrows = /"FAIL"[\s\S]*?\bthrow\s+new\b/i.test(rs.body) || /equalsIgnoreCase\(\s*"FAIL"\s*\)[\s\S]*?\bthrow\b/.test(rs.body);
  }

  // --- data binding ---------------------------------------------------------------------------------
  const data = bindData(project, hierarchy, testMethods, metadata);

  // --- risk flags -----------------------------------------------------------------------------------
  const risk: RiskFlag[] = [];
  const ats = (ops: Array<Effect["op"]>) =>
    stepEffects.filter((x) => ops.includes(x.effect.op)).map((x) => at(x.file, x.effect.line));
  if (sleeps.length > 0) {
    risk.push({ id: "thread-sleep", severity: "medium", detail: `${sleeps.length} fixed sleep(s); replace with web-first assertions`, at: sleeps.map((s) => s.at) });
  }
  const wrapperSleeps = wrapperFindings.filter((e) => e.op === "sleep");
  if (wrapperSleeps.length > 0) {
    risk.push({ id: "thread-sleep-in-wrapper", severity: "medium", detail: "a framework wrapper used by this test sleeps", at: viaWrappers.filter((v) => v.found.some((f) => f.op === "sleep")).map((v) => v.at) });
  }
  if (ats(["stale-handling"]).length > 0 || wrapperFindings.some((e) => e.op === "stale-handling")) {
    risk.push({ id: "stale-element-handling", severity: "medium", detail: "StaleElementReferenceException workaround; Playwright locators re-resolve, so usually removable", at: ats(["stale-handling"]) });
  }
  if (ats(["window"]).length > 0) risk.push({ id: "window-switch", severity: "high", detail: "switches browser windows; map to context.waitForEvent('page')", at: ats(["window"]) });
  if (ats(["frame"]).length > 0) risk.push({ id: "frame-switch", severity: "medium", detail: "switches frames; map to frameLocator", at: ats(["frame"]) });
  if (ats(["alert"]).length > 0) risk.push({ id: "alert", severity: "medium", detail: "handles a JS alert/dialog; map to page.on('dialog')", at: ats(["alert"]) });
  if (ats(["dropdown"]).length > 0) risk.push({ id: "dropdown", severity: "low", detail: "uses a <select> dropdown; map to selectOption", at: ats(["dropdown"]) });
  if (ats(["js"]).length > 0) risk.push({ id: "javascript-executor", severity: "medium", detail: "runs JavaScript in the page", at: ats(["js"]) });
  if (ats(["actions"]).length > 0) risk.push({ id: "actions-api", severity: "medium", detail: "uses the Selenium Actions API (hover/drag/keys)", at: ats(["actions"]) });
  const i18nLocs = locators.filter((l) => l.locator.source === "i18n");
  if (i18nLocs.length > 0) {
    risk.push({ id: "i18n-locator", severity: "low", detail: `${i18nLocs.length} locator(s) take their text from en/fr/ru.properties; move the text to i18n JSON`, at: i18nLocs.map((l) => l.at) });
  }
  const literalText = locators.filter((l) => (l.locator.by === "linkText" || l.locator.by === "partialLinkText") && l.locator.source === "literal");
  if (literalText.length > 0) {
    risk.push({ id: "hardcoded-link-text", severity: "low", detail: "link text is a literal in code, not read from the i18n properties; check on the live site that it is language-independent", at: literalText.map((l) => l.at) });
  }
  const fragile = locators.filter((l) => (l.locator.by === "xpath" || l.locator.by === "cssSelector") && (l.locator.source !== "literal" || /\[\d+\]|^\/html|\/\/.*\/\//.test(l.locator.value ?? "")));
  if (fragile.length > 0) {
    risk.push({ id: "fragile-locator", severity: "medium", detail: "index-based, absolute or computed xpath/css locator; needs live verification", at: fragile.map((l) => l.at) });
  }
  const dynamicLocs = locators.filter((l) => l.locator.source === "dynamic" || l.locator.source === "param");
  if (dynamicLocs.length > 0) {
    risk.push({ id: "dynamic-locator", severity: "medium", detail: "locator value is computed at runtime and cannot be resolved statically", at: dynamicLocs.map((l) => l.at) });
  }
  if (values.length > 0) {
    risk.push({ id: "computed-test-data", severity: "medium", detail: `the test builds ${values.map((v) => v.name).join(", ")} itself (see test_values): convert the expression, not the raw sheet value`, at: values.map((v) => at(test.file.relPath, v.line)) });
  }
  if (assertions.length === 0) {
    risk.push({ id: "no-assertion", severity: "high", detail: "no verify*/Assert call in the test or its page objects: nothing to prove equivalence against" });
  }
  if (assertions.every((a) => a.intent === "title") && assertions.length > 0) {
    risk.push({ id: "title-only-assertion", severity: "low", detail: "the only assertion(s) check the page title; consider whether the business outcome is also checked" });
  }
  if (unresolved.length > 0) {
    risk.push({ id: "unresolved-step", severity: "high", detail: `${unresolved.length} call(s) could not be resolved statically`, at: unresolved.map((u) => `${test.file.relPath}:${u.line}`) });
  }
  if (!data && testMethods.some((m) => m.params.trim() !== "")) {
    risk.push({ id: "unbound-test-parameters", severity: "medium", detail: "test method takes parameters but no data provider was resolved" });
  }
  if (data) {
    if (data.source === "unknown") risk.push({ id: "data-source-unknown", severity: "medium", detail: `data provider "${data.provider}" does not read an .xlsx sheet we recognise` });
    if (data.exists === false) risk.push({ id: "data-sheet-missing", severity: "high", detail: `${data.file} not found`, at: data.file ? [data.file] : [] });
    if ((data.non_string_cells?.length ?? 0) > 0) {
      risk.push({ id: "data-non-string-cells", severity: "medium", detail: "numeric/boolean cells: legacy getStringCellValue() fails on them and leaves null parameters", at: data.non_string_cells!.map((c) => `${data.file}!${c.cell}`) });
    }
    if (data.param_to_column && data.param_to_column.some((p) => p.column === null)) {
      risk.push({ id: "data-arity-mismatch", severity: "medium", detail: "the test has more parameters than the data sheet has columns" });
    }
  }

  const complexity = scoreComplexity({ steps: steps.length, risk, data, unresolved: unresolved.length, sleeps: sleeps.length });

  const pages = [...new Set(steps.map((s) => s.page))];
  const summary =
    `${test.cls.name}: ${steps.length}-step chain across ${pages.length} page object(s), ` +
    `${locators.length} locator(s), ${assertions.length} assertion(s), ${sleeps.length} sleep(s), ` +
    (data ? `data sheet ${data.sheet ?? "?"} (${data.row_count ?? "?"} row(s)), ` : "no data sheet, ") +
    `complexity ${complexity.score}/10 (${complexity.band}), ${risk.length} risk flag(s).`;

  return {
    test: {
      id: test.id,
      class: test.cls.name,
      file: test.file.relPath,
      extends: ancestors.map((a) => a.cls.name),
      methods: testMethods.map((m) => m.name),
    },
    summary,
    metadata,
    test_methods: testMethods.map((m) => ({
      name: m.name,
      params: m.params,
      annotation: parseAnnotationArgs(m.annotations.find((a) => TEST_ANNOTATION.test(a.name))!),
      line: m.line,
    })),
    data,
    test_values: values,
    value_helpers: helpersFor(project, values),
    steps,
    direct_effects: direct,
    locators,
    locator_counts: locatorCounts,
    assertions,
    sleeps,
    waits: { in_test: inTestWaits, via_wrappers: viaWrappers, inherited: inheritedWaits },
    inherited_lifecycle: inheritedLifecycle,
    reporter_fail_throws: reporterFailThrows,
    risk_flags: risk,
    complexity,
    unresolved,
  };
}

// ---------------------------------------------------------------------------
// Data binding
// ---------------------------------------------------------------------------

const MAX_ROWS = 20;

export function readSheet(project: LegacyProject, sheet: string): { file: string; exists: boolean; data?: SheetData; error?: string } {
  const file = `data/${sheet}.xlsx`;
  if (!/^[\w.-]+$/.test(sheet) || !project.dataFiles.includes(file)) return { file, exists: false };
  try {
    return { file, exists: true, data: readXlsx(project.readBytes(file)) };
  } catch (e) {
    return { file, exists: true, error: e instanceof Error ? e.message : String(e) };
  }
}

function bindData(
  project: LegacyProject,
  hierarchy: ClassRef[],
  testMethods: JavaMethod[],
  metadata: Record<string, string>,
): DataBinding | null {
  const withProvider = testMethods.find((m) => m.annotations.some((a) => TEST_ANNOTATION.test(a.name) && /\bdataProvider\s*=/.test(a.args)));
  if (!withProvider) return null;
  const attrs = parseAnnotationArgs(withProvider.annotations.find((a) => TEST_ANNOTATION.test(a.name))!);
  const providerName = attrs.dataProvider ?? "";
  let providerMethod: { ref: ClassRef; method: JavaMethod } | undefined;
  for (const ref of hierarchy) {
    const m = ref.cls.methods.find((x) => x.annotations.some((a) => a.name === "DataProvider" && (parseAnnotationArgs(a).name === providerName || (!a.args && x.name === providerName))));
    if (m) {
      providerMethod = { ref, method: m };
      break;
    }
  }
  if (!providerMethod) return { provider: providerName, provider_class: "?", source: "unknown" };

  const base: DataBinding = { provider: providerName, provider_class: providerMethod.ref.cls.name, source: "unknown" };
  const call = /\bDataInputProvider\s*\.\s*getSheet\s*\(\s*([^)]*?)\s*\)/.exec(providerMethod.method.body);
  if (!call) return base;
  const arg = valueRef(call[1]!, project, new Set());
  let sheet: string | undefined = arg.source === "literal" ? arg.value : undefined;
  if (!sheet && /^\w+$/.test(call[1]!.trim())) sheet = metadata[call[1]!.trim()];
  if (!sheet) return base;

  const read = readSheet(project, sheet);
  const out: DataBinding = { ...base, source: "xlsx", sheet, file: read.file, exists: read.exists };
  if (read.data) {
    const params = withProvider.params
      .split(",")
      .map((p) => p.trim().split(/\s+/).pop() ?? "")
      .filter(Boolean);
    out.columns = read.data.columns;
    out.row_count = read.data.rows.length;
    out.rows = read.data.rows.slice(0, MAX_ROWS);
    if (read.data.rows.length > MAX_ROWS) out.rows_truncated = true;
    out.param_to_column = params.map((p, i) => ({ param: p, column: read.data!.columns[i] ?? null }));
    if (read.data.nonStringCells.length > 0) out.non_string_cells = read.data.nonStringCells.slice(0, 10);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Complexity
// ---------------------------------------------------------------------------

const BASIS =
  "Heuristic, deterministic: 1 base + 1 per 10 chain steps + per-risk points (window 2, frame 2, stale 2, alert 1, dropdown 1, js 1, actions 1, " +
  "sleep 1 each up to 3, fragile/dynamic locator 1, i18n 1, no assertion 1, unresolved 2 each) + 1 if the data sheet has more than one row. Capped at 10. " +
  "Bands: 1-3 simple, 4-6 moderate, 7+ complex. Calibrate against the first migrated wave.";

const RISK_POINTS: Record<string, number> = {
  "window-switch": 2,
  "frame-switch": 2,
  "stale-element-handling": 2,
  alert: 1,
  dropdown: 1,
  "javascript-executor": 1,
  "actions-api": 1,
  "fragile-locator": 1,
  "dynamic-locator": 1,
  "i18n-locator": 1,
  "no-assertion": 1,
};

export function scoreComplexity(input: {
  steps: number;
  risk: RiskFlag[];
  data: DataBinding | null;
  unresolved: number;
  sleeps: number;
}): Complexity {
  const breakdown: Complexity["breakdown"] = [{ points: 1, reason: "base" }];
  const stepPoints = Math.floor(input.steps / 10);
  if (stepPoints > 0) breakdown.push({ points: stepPoints, reason: `${input.steps} chain steps` });
  for (const r of input.risk) {
    const p = RISK_POINTS[r.id];
    if (p) breakdown.push({ points: p, reason: r.id });
  }
  if (input.sleeps > 0) breakdown.push({ points: Math.min(input.sleeps, 3), reason: `${input.sleeps} sleep(s)` });
  if (input.unresolved > 0) breakdown.push({ points: 2 * input.unresolved, reason: `${input.unresolved} unresolved step(s)` });
  if ((input.data?.row_count ?? 0) > 1) breakdown.push({ points: 1, reason: `${input.data!.row_count} data rows` });
  const score = Math.min(10, breakdown.reduce((s, b) => s + b.points, 0));
  return { score, band: score <= 3 ? "simple" : score <= 6 ? "moderate" : "complex", basis: BASIS, breakdown };
}

export function effortHours(score: number): number {
  return Math.max(0.5, score * 0.5);
}

export type { ValueRef };
