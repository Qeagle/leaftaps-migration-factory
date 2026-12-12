/**
 * compare_results, static part: the equivalence checks that need no run (assertion parity, data
 * parity) between a legacy Selenium test and its migrated Playwright scenario. The checks that need
 * runs (outcome parity, flake rate, evidence) are reported as not_checked until run_legacy exists,
 * so the verdict is never "equivalent" yet. Policy: migration://policy/equivalence.
 */
import type { LocatorRef, ValueRef } from "../analyze/effects.js";
import type { TestAnalysis } from "../analyze/test.js";
import { scanTaggedScenarios } from "../parser/features.js";
import { TargetIndex } from "./target.js";
import { selectorKey, type PwExpect, type PwValue, type Trace, traceScenario, xpathKey } from "./trace.js";

export class CompareError extends Error {}

type LegacyAssertion = TestAnalysis["assertions"][number];
type Match = "exact" | "partial" | "pattern" | undefined;

export type Same = "same" | "different" | "unknown";
export type MatcherCheck = "same" | "weaker" | "stricter" | "pattern" | "negated" | "different";
export type ValueCheck = "same" | "different" | "runtime" | "hardcoded" | "unresolved" | "none";
export type AssertionStatus = "matched" | "differs" | "unverified" | "unmatched" | "not_compared";
export type CheckStatus = "passed" | "failed" | "unverified" | "not_checked";

// ---------------------------------------------------------------------------
// Legacy side in the comparable form
// ---------------------------------------------------------------------------

function legacyText(v: ValueRef | undefined): string | undefined {
  if (!v) return undefined;
  if (v.source === "literal") return v.value;
  if (v.source === "i18n") return v.values?.en;
  return undefined;
}

export function legacyKey(l: LocatorRef | undefined): string | undefined {
  const text = legacyText(l);
  if (!l || text === undefined) return undefined;
  switch (l.by) {
    case "id":
      return `id:${text}`;
    case "className":
      return `class:${text}`;
    case "name":
      return `name:${text}`;
    case "linkText":
      return `link:${text}`;
    case "partialLinkText":
      return `partial-link:${text}`;
    case "xpath":
      return xpathKey(text);
    case "cssSelector":
      return selectorKey(text);
    case "tagName":
      return `css:${text}`;
    default:
      return undefined;
  }
}

type Expected = { kind: "literal"; value: string; text: string } | { kind: "runtime" | "unknown"; text: string } | { kind: "none"; text: "" };

/** The value the legacy assertion compares against, resolved through what the test passes in. */
export function legacyExpected(v: ValueRef | undefined): Expected {
  if (!v) return { kind: "none", text: "" };
  if (v.source === "literal") return { kind: "literal", value: v.value!, text: JSON.stringify(v.value) };
  if (v.source === "i18n" && v.values?.en !== undefined) return { kind: "literal", value: v.values.en, text: `${JSON.stringify(v.values.en)} (i18n ${v.key}, en)` };
  if (v.source === "param") {
    const b = v.bound;
    if (b?.kind === "literal") return { kind: "literal", value: b.value, text: JSON.stringify(b.value) };
    if (b?.kind === "test-param") return { kind: "runtime", text: `data sheet value ${b.name}` };
    if (b?.kind === "computed") return { kind: "runtime", text: `${b.name} = ${b.expr}` };
    if (b?.kind === "expression") return { kind: "runtime", text: b.expr };
    return { kind: "runtime", text: v.name ?? "parameter" };
  }
  if (v.source === "config") return { kind: "runtime", text: `config ${v.key}` };
  return { kind: "unknown", text: v.expr ?? v.source };
}

// ---------------------------------------------------------------------------
// Playwright side in the comparable form
// ---------------------------------------------------------------------------

/** A regex that is plain text (optionally ^...$ anchored, no flags) reads as an exact or partial string. */
export function plainRegex(source: string, flags: string): { match: "exact" | "partial"; literal: string } | undefined {
  if (flags.replace(/[gu]/g, "") !== "") return undefined;
  const start = source.startsWith("^");
  const end = source.endsWith("$") && !source.endsWith("\\$");
  const body = source.slice(start ? 1 : 0, end ? -1 : undefined);
  if (/(?<!\\)[.*+?()[\]{}|^$]/.test(body) || /\\[^.*+?()[\]{}|^$\\/-]/.test(body)) return undefined;
  if (start !== end) return undefined;
  return { match: start ? "exact" : "partial", literal: body.replace(/\\(.)/g, "$1") };
}

interface PwAssertion {
  intent: string;
  match: Match;
  attribute?: string;
  expected?: PwValue;
  literal?: string;
}

function strength(v: PwValue | undefined, plainMatch: "exact" | "partial"): { match: Match; literal?: string } {
  if (!v) return { match: undefined };
  if (v.literal !== undefined) return { match: plainMatch, literal: v.literal };
  if (v.regex) {
    const plain = plainRegex(v.regex.source, v.regex.flags);
    if (!plain) return { match: "pattern" };
    return { match: plainMatch === "partial" ? "partial" : plain.match, literal: plain.literal };
  }
  return { match: plainMatch };
}

/** What a Playwright expect checks, in the legacy vocabulary (title, text, attribute, displayed, selected). */
export function pwAssertion(e: PwExpect): PwAssertion | undefined {
  const [a0, a1] = e.args;
  const onElement = e.subject.kind === "locator";
  switch (e.matcher) {
    case "toHaveTitle":
      return e.subject.kind === "page" ? { intent: "title", expected: a0, ...strength(a0, "exact") } : undefined;
    case "toHaveText":
      return onElement ? { intent: "text", expected: a0, ...strength(a0, "exact") } : undefined;
    case "toContainText":
      return onElement ? { intent: "text", expected: a0, ...strength(a0, "partial") } : undefined;
    case "toHaveValue":
      return onElement ? { intent: "attribute", attribute: "value", expected: a0, ...strength(a0, "exact") } : undefined;
    case "toHaveAttribute":
      return onElement ? { intent: "attribute", attribute: a0?.literal, expected: a1, ...(a1 ? strength(a1, "exact") : { match: "pattern" as const }) } : undefined;
    case "toBeVisible":
      return onElement ? { intent: "displayed", match: undefined } : undefined;
    case "toBeChecked":
      return onElement ? { intent: "selected", match: undefined } : undefined;
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// Pairing
// ---------------------------------------------------------------------------

export interface AssertionPair {
  n: number;
  legacy: {
    wrapper: string;
    at: string;
    step: number | null;
    intent: string;
    match?: string;
    element?: string;
    expected?: string;
  };
  status: AssertionStatus;
  playwright?: { code: string; at: string; step: string; via: string[]; element?: string; expected?: string };
  checks?: { element: Same; matcher: MatcherCheck; value: ValueCheck };
  notes: string[];
}

interface Candidate {
  i: number;
  e: PwExpect;
  pw: PwAssertion;
}

function elementCheck(legacy: string | undefined, e: PwExpect, intent: string): Same {
  if (intent === "title") return "same";
  const pw = e.subject.kind === "locator" ? e.subject.key : undefined;
  if (legacy === undefined || pw === undefined) return "unknown";
  return legacy === pw ? "same" : "different";
}

function matcherCheck(a: LegacyAssertion, c: Candidate): MatcherCheck {
  if (c.e.negated) return "negated";
  if (a.intent === "attribute" && a.attribute !== undefined && c.pw.attribute !== undefined && a.attribute !== c.pw.attribute) return "different";
  const want = a.match;
  const got = c.pw.match;
  if (want === undefined) return "same";
  if (got === "pattern" || got === undefined) return "pattern";
  if (want === got) return "same";
  return want === "exact" ? "weaker" : "stricter";
}

function valueCheck(want: Expected, c: Candidate): ValueCheck {
  if (want.kind === "none") return "none";
  const got = c.pw.literal;
  if (want.kind === "literal") return got === undefined ? "unresolved" : got === want.value ? "same" : "different";
  if (want.kind === "runtime") return got !== undefined ? "hardcoded" : "runtime";
  return "unresolved";
}

const NOTES: Record<string, string> = {
  weaker: "Playwright checks less than legacy: exact text became a partial match.",
  stricter: "Playwright checks more than legacy: a partial match became exact, so it can fail where legacy passes.",
  pattern: "Playwright uses a regex or no expected value; the server cannot tell whether it is as strict as legacy.",
  negated: "Playwright negates the assertion (.not).",
  "matcher-different": "Playwright checks a different attribute.",
  "element-unknown": "The two locators cannot be compared statically; check on the live page that they find the same element.",
  "value-different": "The expected values differ.",
  hardcoded: "Legacy compares with a value the test builds or reads from the data sheet; Playwright compares with a fixed string.",
  unresolved: "The Playwright expected value is not a fixed string the server can read, so it cannot compare it with legacy's.",
  runtime: "Both sides compare with a value built at run time; only a run checks it.",
};

export function pairAssertions(assertions: LegacyAssertion[], expects: PwExpect[]): { pairs: AssertionPair[]; extras: PwExpect[] } {
  const candidates: Candidate[] = [];
  expects.forEach((e, i) => {
    const pw = pwAssertion(e);
    if (pw) candidates.push({ i, e, pw });
  });
  const used = new Set<number>();
  const pairs: Array<AssertionPair | undefined> = new Array(assertions.length);

  const describe = (a: LegacyAssertion): AssertionPair["legacy"] => {
    const key = legacyKey(a.locator);
    const want = legacyExpected(a.expected);
    return {
      wrapper: a.wrapper,
      at: a.at,
      step: a.step,
      intent: a.intent,
      ...(a.match && { match: a.match }),
      ...((key ?? a.locator) && { element: key ?? `${a.locator!.by}: ${a.locator!.expr ?? "computed"}` }),
      ...(want.text && { expected: want.text }),
    };
  };

  const build = (a: LegacyAssertion, n: number, c: Candidate): AssertionPair => {
    const want = legacyExpected(a.expected);
    const element = elementCheck(legacyKey(a.locator), c.e, a.intent);
    const matcher = matcherCheck(a, c);
    const value = valueCheck(want, c);
    const notes: string[] = [];
    if (matcher !== "same") notes.push(NOTES[matcher === "different" ? "matcher-different" : matcher]!);
    if (element === "unknown") notes.push(NOTES["element-unknown"]!);
    if (value === "different") notes.push(NOTES["value-different"]!);
    else if (value === "hardcoded" || value === "unresolved" || value === "runtime") notes.push(NOTES[value]!);
    const differs = matcher !== "same" || value === "different" || value === "hardcoded";
    const unverified = element === "unknown" || value === "unresolved";
    return {
      n: n + 1,
      legacy: describe(a),
      status: differs ? "differs" : unverified ? "unverified" : "matched",
      playwright: {
        code: c.e.code,
        at: c.e.at,
        step: c.e.step,
        via: c.e.via,
        ...(c.e.subject.kind === "locator" && { element: c.e.subject.key ?? c.e.subject.text }),
        ...(c.pw.expected && { expected: c.pw.expected.text }),
      },
      checks: { element, matcher, value },
      notes,
    };
  };

  // Pass 1 pairs what is certainly the same check (same element; for titles, the same expected text).
  // Pass 2 pairs the rest by intent, in order, never across elements known to differ.
  for (const strong of [true, false]) {
    assertions.forEach((a, n) => {
      if (pairs[n]) return;
      if (a.intent === "testng" || !["title", "text", "attribute", "displayed", "selected"].includes(a.intent)) {
        if (!strong) pairs[n] = { n: n + 1, legacy: describe(a), status: "not_compared", notes: [`The server does not map ${a.wrapper} to an expect matcher; compare it by hand.`] };
        return;
      }
      const key = legacyKey(a.locator);
      const want = legacyExpected(a.expected);
      let best: { c: Candidate; score: number } | undefined;
      for (const c of candidates) {
        if (used.has(c.i) || c.pw.intent !== a.intent) continue;
        const element = elementCheck(key, c.e, a.intent);
        if (element === "different") continue;
        const sameValue = want.kind === "literal" && c.pw.literal === want.value;
        const isStrong = a.intent === "title" ? sameValue : element === "same";
        if (strong && !isStrong) continue;
        const score = (element === "same" ? 8 : 0) + (sameValue ? 4 : 0) + (matcherCheck(a, c) === "same" ? 2 : 0);
        if (!best || score > best.score) best = { c, score };
      }
      if (best) {
        used.add(best.c.i);
        pairs[n] = build(a, n, best.c);
      } else if (!strong) {
        pairs[n] = { n: n + 1, legacy: describe(a), status: "unmatched", notes: ["No Playwright expect checks this element with this kind of assertion."] };
      }
    });
  }
  return { pairs: pairs as AssertionPair[], extras: expects.filter((_, i) => !used.has(i)) };
}

// ---------------------------------------------------------------------------
// The comparison
// ---------------------------------------------------------------------------

export interface DataRowCheck {
  row: number;
  found: boolean;
  /** Columns whose value for this row is not a string in the reached code. */
  missing: string[];
}

export interface CompareResult {
  test: string;
  summary: string;
  equivalent: false;
  verdict: "not_equivalent" | "incomplete";
  legacy: { class: string; file: string; assertions: number; data_rows: number | null };
  playwright: {
    scenario: string;
    kind: string;
    executions: number;
    steps: Array<{ text: string; line: number; background: boolean; definition?: string; ambiguous?: string[] }>;
    files: string[];
  };
  checks: {
    assertion_parity: { status: CheckStatus; matched: number; total: number; counts: Record<AssertionStatus, number>; reason?: string };
    data_parity: { status: CheckStatus; legacy_rows: number | null; playwright_executions: number; rows: DataRowCheck[]; reason?: string };
    outcome_parity: { status: "not_checked"; reason: string };
    flake_rate: { status: "not_checked"; reason: string };
    evidence: { status: "not_checked"; reason: string };
    runtime: { status: "not_checked"; reason: string };
  };
  assertions: AssertionPair[];
  extra_expects: Array<{ code: string; at: string; step: string }>;
  notes: string[];
  policy: string;
  next: string;
}

const SECRET = /pass|secret|token/i;
const NEEDS_LEGACY_RUN = "Needs a legacy Selenium run to compare with; run_legacy is not built yet.";

function dataParity(analysis: TestAnalysis, trace: Trace): CompareResult["checks"]["data_parity"] {
  const executions = trace.scenario.executions;
  const data = analysis.data;
  if (data && data.source !== "xlsx") {
    return { status: "unverified", legacy_rows: null, playwright_executions: executions, rows: [], reason: `Legacy data comes from ${data.source} provider ${data.provider}; the server cannot count its rows.` };
  }
  const legacyRows = data ? (data.row_count ?? data.rows?.length ?? 0) : 1;
  // Columns are named, never their values; secret-looking columns are skipped (they must not be in code at all).
  const columnName = (i: number) => data?.columns?.[i] ?? data?.param_to_column?.[i]?.param ?? `column ${i + 1}`;
  const secret = (i: number) => SECRET.test(columnName(i)) || SECRET.test(data?.param_to_column?.[i]?.param ?? "");
  const rows: DataRowCheck[] = (data?.rows ?? []).map((r, row) => {
    const missing = r.flatMap((c, i) => (c !== "" && !secret(i) && !trace.literals.has(c) ? [columnName(i)] : []));
    return { row: row + 1, found: missing.length === 0, missing };
  });
  if (legacyRows !== executions) {
    return {
      status: "failed",
      legacy_rows: legacyRows,
      playwright_executions: executions,
      rows,
      reason: `Legacy runs ${legacyRows} time(s) (${data ? `data sheet ${data.sheet}` : "no data provider"}); the Playwright ${trace.scenario.kind.toLowerCase()} runs ${executions} time(s).`,
    };
  }
  const missing = rows.filter((r) => !r.found);
  if (missing.length > 0 || data?.rows_truncated) {
    return {
      status: "unverified",
      legacy_rows: legacyRows,
      playwright_executions: executions,
      rows,
      reason: data?.rows_truncated
        ? "The data sheet has more rows than the analysis returns."
        : `Row(s) ${missing.map((r) => r.row).join(", ")}: their sheet values are not in the code this scenario reaches, so the server cannot show the same inputs are used.`,
    };
  }
  return { status: "passed", legacy_rows: legacyRows, playwright_executions: executions, rows };
}

export function compareTest(analysis: TestAnalysis, targetDir: string): CompareResult {
  const id = analysis.test.id;
  const tagged = scanTaggedScenarios(targetDir).filter((s) => s.id === id);
  if (tagged.length === 0) throw new CompareError(`${id} is not migrated: no scenario in the target is tagged @${id.toLowerCase().replace("tc", "tc-")}. Use migrate_test first.`);
  if (tagged.length > 1) {
    throw new CompareError(`${id} has ${tagged.length} tagged scenarios (${tagged.map((s) => `${s.file}:${s.line}`).join(", ")}); compare_results handles one scenario per legacy test.`);
  }
  const idx = new TargetIndex(targetDir);
  const trace = traceScenario(idx, tagged[0]!);
  const { pairs, extras } = pairAssertions(analysis.assertions, trace.expects);

  const unbound = trace.steps.filter((s) => !s.definition);
  const notes = [...trace.notes];
  if (unbound.length > 0) notes.unshift(`${unbound.length} step(s) match no step definition the server can find, so their expects are missing from this comparison: ${unbound.map((s) => `"${s.text}" (line ${s.line})`).join("; ")}.`);
  for (const s of trace.steps) if (s.ambiguous) notes.push(`"${s.text}" matches ${s.ambiguous.length} step definitions; the first (${s.definition}) was followed.`);
  if (trace.expects.some((e) => e.soft)) notes.push("Some expects are expect.soft: the test keeps going after a failure, which legacy verify* calls do not.");

  const counts: Record<AssertionStatus, number> = { matched: 0, differs: 0, unverified: 0, unmatched: 0, not_compared: 0 };
  for (const p of pairs) counts[p.status]++;
  const total = pairs.length;
  let assertionStatus: CheckStatus;
  let assertionReason: string | undefined;
  if (counts.differs + counts.unmatched > 0) {
    assertionStatus = "failed";
    assertionReason = `${counts.unmatched} legacy assertion(s) have no matching expect and ${counts.differs} are checked differently.`;
  } else if (counts.unverified + counts.not_compared > 0 || unbound.length > 0) {
    assertionStatus = "unverified";
    assertionReason = unbound.length > 0 ? "Some steps could not be followed." : `${counts.unverified + counts.not_compared} assertion(s) could not be compared statically.`;
  } else if (total === 0) {
    assertionStatus = "unverified";
    assertionReason = "The legacy test has no assertions, so there is nothing to match; equivalence rests on the run outcome alone.";
  } else assertionStatus = "passed";

  const data = dataParity(analysis, trace);
  const failed = assertionStatus === "failed" || data.status === "failed";
  const verdict = failed ? "not_equivalent" : "incomplete";
  const summary =
    `${id}: ${counts.matched}/${total} legacy assertion(s) matched` +
    (counts.differs ? `, ${counts.differs} differ` : "") +
    (counts.unmatched ? `, ${counts.unmatched} unmatched` : "") +
    (counts.unverified ? `, ${counts.unverified} unverified` : "") +
    `; data ${data.status} (${data.legacy_rows ?? "?"} legacy row(s), ${data.playwright_executions} Playwright execution(s)); ` +
    `${extras.length} extra expect(s). Verdict: ${verdict === "not_equivalent" ? "NOT equivalent" : "incomplete (run checks not done)"}.`;

  return {
    test: id,
    summary,
    equivalent: false,
    verdict,
    legacy: { class: analysis.test.class, file: analysis.test.file, assertions: total, data_rows: data.legacy_rows },
    playwright: {
      scenario: `${trace.scenario.file}:${trace.scenario.line}`,
      kind: trace.scenario.kind,
      executions: trace.scenario.executions,
      steps: trace.steps.map((s) => ({ text: s.text, line: s.line, background: s.background, ...(s.definition && { definition: s.definition }), ...(s.ambiguous && { ambiguous: s.ambiguous }) })),
      files: trace.files,
    },
    checks: {
      assertion_parity: { status: assertionStatus, matched: counts.matched, total, counts, ...(assertionReason && { reason: assertionReason }) },
      data_parity: data,
      outcome_parity: { status: "not_checked", reason: `${NEEDS_LEGACY_RUN} Rule: same pass/fail on both sides across 5 runs.` },
      flake_rate: { status: "not_checked", reason: `${NEEDS_LEGACY_RUN} Rule: the Playwright flake rate is not worse than legacy's.` },
      evidence: { status: "not_checked", reason: "Needs runs on both sides: a screenshot per business step, plus the Playwright trace." },
      runtime: { status: "not_checked", reason: "Reported from runs, never gating." },
    },
    assertions: pairs,
    extra_expects: extras.map((e) => ({ code: e.code, at: e.at, step: e.step })),
    notes,
    policy: "migration://policy/equivalence",
    next:
      verdict === "not_equivalent"
        ? "Fix each assertion with status differs or unmatched (and the data rows) in the Playwright code, then call compare_results again. Never weaken or delete a legacy check to get a pass."
        : "The static checks found no difference. Equivalence still needs the run checks: run_playwright with runs=5 now, and a legacy run once run_legacy exists.",
  };
}
