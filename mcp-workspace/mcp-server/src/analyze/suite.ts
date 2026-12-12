import { ancestorsOf, type LegacyProject, type SuiteFile } from "../parser/project.js";
import { analyzeTest, discoverTests, effortHours, readSheet, type TestRef } from "./test.js";

export class SuiteLookupError extends Error {}

export interface SuiteListing {
  suite_filter: string | null;
  suites: Array<{ file: string; name: string; tests: string[]; parallel?: string; thread_count?: number; unresolved_classes?: string[] }>;
  tests: Array<{
    id: string;
    class: string;
    file: string;
    in_suites: string[];
    methods: string[];
    data_sheet: string | null;
    data_rows: number | null;
    page_objects: string[];
    steps: number;
    assertions: number;
    sleeps: number;
    risk_flags: string[];
    complexity: number;
    band: "simple" | "moderate" | "complex";
    effort_hours: number;
  }>;
  page_objects: Array<{ name: string; file: string; methods: number; locators: number; used_by: string[] }>;
  data_sheets: Array<{ file: string; columns: string[]; rows: number; used_by: string[] }>;
  other: { cucumber_features: string[]; cucumber_runner: string | null; base_layer: string[] };
  totals: { tests: number; page_objects: number; data_sheets: number; effort_hours: number };
  effort_note: string;
  complexity_basis: string;
  notes: string[];
}

function suiteMatches(s: SuiteFile, filter: string): boolean {
  const f = filter.trim().toLowerCase().replace(/\.xml$/, "");
  return s.file.toLowerCase().replace(/\.xml$/, "") === f || s.name.toLowerCase() === f;
}

export function listSuite(project: LegacyProject, suiteFilter?: string): SuiteListing {
  const allTests = discoverTests(project);
  const byClass = new Map<string, TestRef>(allTests.map((t) => [t.cls.name, t]));

  const suites = project.suites.map((s) => {
    const resolved: string[] = [];
    const missing: string[] = [];
    for (const fq of s.classes) {
      const t = byClass.get(fq.split(".").pop()!);
      if (t) resolved.push(t.id);
      else missing.push(fq);
    }
    for (const pkg of s.packages) {
      const prefix = pkg.replace(/\.\*$/, "");
      for (const t of allTests) if (t.file.packageName === prefix || t.file.packageName?.startsWith(`${prefix}.`)) resolved.push(t.id);
    }
    return { file: s.file, name: s.name, tests: [...new Set(resolved)], s, missing };
  });

  let selected = suites;
  let tests = allTests;
  if (suiteFilter) {
    selected = suites.filter((x) => suiteMatches(x.s, suiteFilter));
    if (selected.length === 0) {
      throw new SuiteLookupError(
        `No suite matches "${suiteFilter}". Suite files found: ${project.suites.map((s) => s.file).join(", ") || "(none)"}.`,
      );
    }
    const ids = new Set(selected.flatMap((x) => x.tests));
    tests = allTests.filter((t) => ids.has(t.id));
  }

  const inSuites = (t: TestRef) => suites.filter((x) => x.tests.includes(t.id)).map((x) => x.file);

  const rows: SuiteListing["tests"] = [];
  const pageUse = new Map<string, Set<string>>();
  const sheetUse = new Map<string, Set<string>>();
  let complexityBasis = "";
  for (const t of tests) {
    const a = analyzeTest(project, t);
    complexityBasis = a.complexity.basis;
    const pages = [...new Set(a.steps.map((s) => s.page))];
    for (const p of pages) (pageUse.get(p) ?? pageUse.set(p, new Set()).get(p)!).add(t.id);
    if (a.data?.file) (sheetUse.get(a.data.file) ?? sheetUse.set(a.data.file, new Set()).get(a.data.file)!).add(t.id);
    rows.push({
      id: t.id,
      class: t.cls.name,
      file: t.file.relPath,
      in_suites: inSuites(t),
      methods: a.test.methods,
      data_sheet: a.data?.file ?? null,
      data_rows: a.data?.row_count ?? null,
      page_objects: pages,
      steps: a.steps.length,
      assertions: a.assertions.length,
      sleeps: a.sleeps.length,
      risk_flags: a.risk_flags.map((r) => r.id),
      complexity: a.complexity.score,
      band: a.complexity.band,
      effort_hours: effortHours(a.complexity.score),
    });
  }

  // Page objects: classes in a `pages` package.
  const pageObjects: SuiteListing["page_objects"] = [];
  for (const ref of project.classes.values()) {
    if (ref.file.packageName !== "pages") continue;
    const locatorCount = [...ref.file.code.matchAll(/\bBy\s*\.\s*\w+\s*\(/g)].length;
    pageObjects.push({
      name: ref.cls.name,
      file: ref.file.relPath,
      methods: ref.cls.methods.length,
      locators: locatorCount,
      used_by: [...(pageUse.get(ref.cls.name) ?? [])].sort(),
    });
  }
  pageObjects.sort((a, b) => a.name.localeCompare(b.name));

  // Data sheets: every workbook under data/, with what the legacy provider would read.
  const dataSheets: SuiteListing["data_sheets"] = [];
  for (const file of project.dataFiles) {
    const sheet = /^data\/(.+)\.xlsx$/.exec(file)?.[1] ?? file;
    const read = readSheet(project, sheet);
    dataSheets.push({
      file,
      columns: read.data?.columns ?? [],
      rows: read.data?.rows.length ?? 0,
      used_by: [...(sheetUse.get(file) ?? [])].sort(),
    });
  }

  // Framework layers (for orientation only; analyze_framework covers them in depth).
  const baseLayer = new Set<string>();
  for (const t of allTests) for (const a of ancestorsOf(project, t.cls)) baseLayer.add(`${a.cls.name} (${a.file.relPath})`);

  const runner = [...project.classes.values()].find((r) => r.cls.annotations.some((a) => a.name === "CucumberOptions"));

  const notes: string[] = [];
  const orphanTests = allTests.filter((t) => inSuites(t).length === 0).map((t) => t.id);
  if (!suiteFilter && orphanTests.length > 0) notes.push(`Tests not in any suite XML: ${orphanTests.join(", ")}.`);
  if (!suiteFilter) {
    const unused = dataSheets.filter((d) => d.used_by.length === 0).map((d) => d.file);
    if (unused.length > 0) notes.push(`Data sheets no test reads: ${unused.join(", ")}.`);
  }
  for (const s of selected) if (s.missing.length > 0) notes.push(`${s.file} lists classes that were not found as tests: ${s.missing.join(", ")}.`);
  if (project.duplicateClasses.length > 0) notes.push(`Duplicate class names (first one used): ${[...new Set(project.duplicateClasses)].join(", ")}.`);
  const nonUtf8 = Object.entries(project.i18nEncodings).filter(([, e]) => e === "iso-8859-1").map(([l]) => l);
  const utf8 = Object.entries(project.i18nEncodings).filter(([, e]) => e === "utf-8").map(([l]) => l);
  if (nonUtf8.length > 0 && utf8.length > 0) {
    notes.push(
      `i18n encodings are mixed: ${nonUtf8.map((l) => `${l}.properties is ISO-8859-1`).join(", ")}; ${utf8.map((l) => `${l}.properties is UTF-8`).join(", ")}. ` +
        "Legacy loads them with Properties.load(InputStream), which decodes ISO-8859-1, so the UTF-8 file would be read garbled by legacy code. Check before migrating the i18n tests.",
    );
  }
  if (runner || project.featureFiles.length > 0) {
    notes.push("Cucumber runner/features exist but are outside the migration scope (plan 6.6: Cucumber steps are dropped for the lab).");
  }

  return {
    suite_filter: suiteFilter ?? null,
    suites: selected.map((x) => ({
      file: x.file,
      name: x.name,
      tests: x.tests,
      ...(x.s.parallel && { parallel: x.s.parallel }),
      ...(x.s.threadCount !== undefined && { thread_count: x.s.threadCount }),
      ...(x.missing.length > 0 && { unresolved_classes: x.missing }),
    })),
    tests: rows,
    page_objects: pageObjects,
    data_sheets: dataSheets,
    other: {
      cucumber_features: project.featureFiles,
      cucumber_runner: runner ? runner.file.relPath : null,
      base_layer: [...baseLayer].sort(),
    },
    totals: {
      tests: rows.length,
      page_objects: pageObjects.length,
      data_sheets: dataSheets.length,
      effort_hours: rows.reduce((s, r) => s + r.effort_hours, 0),
    },
    effort_note: "Hours = 0.5 x complexity score, per test, converting the test and its page-object calls only. Excludes framework-layer work (base class, listeners, reporting, data provider).",
    complexity_basis: complexityBasis,
    notes,
  };
}
