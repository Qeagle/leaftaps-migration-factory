/**
 * Static trace of ONE migrated scenario: its Gherkin steps (Background included), the step
 * definition each step binds to, and every `expect(...)` the scenario can reach, in source order,
 * through page-object methods, fields, fixtures and helper functions. Nothing is executed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { TaggedScenario } from "../parser/features.js";
import type { ClassInfo, FunctionNode, StepDef, TargetIndex } from "./target.js";

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export interface GherkinStep {
  keyword: string;
  /** Text with Scenario Outline placeholders replaced by the first Examples row. */
  text: string;
  line: number;
  background: boolean;
  /** The step text had <placeholders>, so values captured from it differ per Examples row. */
  per_example: boolean;
}

export interface ScenarioInfo {
  id: string;
  title: string;
  file: string;
  line: number;
  kind: "Scenario" | "Scenario Outline";
  /** How many times Playwright runs it: Examples rows for an outline, otherwise 1. */
  executions: number;
  examples: { header: string[]; rows: string[][] };
  steps: GherkinStep[];
}

/** The support module migrate_test adds to the target (see src/migrate/convert.ts). */
export const LEGACY_VALUES = "steps/support/legacy-values.ts";

/** A value as the Playwright code computes it. `literal` only when it is a fixed string in the code or the feature. */
export interface PwValue {
  text: string;
  literal?: string;
  regex?: { source: string; flags: string };
}

export type PwSubject = { kind: "page"; text: string } | { kind: "locator"; key?: string; text: string } | { kind: "value"; text: string };

export interface PwExpect {
  matcher: string;
  negated: boolean;
  soft: boolean;
  subject: PwSubject;
  args: PwValue[];
  /** Source of the whole expect call, shortened. */
  code: string;
  at: string;
  /** Gherkin step that reaches it. */
  step: string;
  /** Calls from the step definition down to the expect, e.g. ["ViewLeadPage.verifyTitle"]. */
  via: string[];
}

export interface TracedStep extends GherkinStep {
  definition?: string;
  ambiguous?: string[];
}

export interface Trace {
  scenario: ScenarioInfo;
  steps: TracedStep[];
  expects: PwExpect[];
  /** Files whose code the trace walked. */
  files: string[];
  /** String literals in those files plus the Examples cells (for the data check). */
  literals: Set<string>;
  notes: string[];
}

// ---------------------------------------------------------------------------
// Feature file
// ---------------------------------------------------------------------------

const STEP_LINE = /^(Given|When|Then|And|But|\*)\s+(.*)$/;
const BLOCK_START = /^(Feature|Rule|Background|Scenario Outline|Scenario Template|Scenario|Example|Examples|Scenarios):/;

interface RawStep {
  keyword: string;
  raw: string;
  line: number;
  background: boolean;
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, "|"));
}

/** Background steps, the scenario's own steps, and its Examples tables. Rule-level Backgrounds are not read. */
export function readScenario(targetRoot: string, tagged: TaggedScenario): ScenarioInfo {
  const lines = readFileSync(path.join(targetRoot, tagged.file), "utf8").split(/\r?\n/);
  const start = tagged.line - 1;
  const header = lines[start]!.trim();
  const kind = /^Scenario (Outline|Template):/.test(header) ? "Scenario Outline" : "Scenario";

  const stepsFrom = (from: number, background: boolean): { steps: RawStep[]; end: number } => {
    const steps: RawStep[] = [];
    let i = from;
    let doc: string | undefined;
    for (; i < lines.length; i++) {
      const line = lines[i]!.trim();
      if (doc) {
        if (line.startsWith(doc)) doc = undefined;
        continue;
      }
      if (line.startsWith('"""') || line.startsWith("```")) {
        doc = line.slice(0, 3);
        continue;
      }
      if (line === "" || line.startsWith("#") || line.startsWith("|")) continue;
      if (line.startsWith("@") || BLOCK_START.test(line)) break;
      const m = STEP_LINE.exec(line);
      if (m) steps.push({ keyword: m[1]!, raw: m[2]!.trim(), line: i + 1, background });
    }
    return { steps, end: i };
  };

  let background: RawStep[] = [];
  for (let i = 0; i < start; i++) {
    const line = lines[i]!.trim();
    if (/^Rule:/.test(line)) break;
    if (/^Background:/.test(line)) {
      background = stepsFrom(i + 1, true).steps;
      break;
    }
  }
  const own = stepsFrom(start + 1, false);

  const examples = { header: [] as string[], rows: [] as string[][] };
  if (kind === "Scenario Outline") {
    for (let i = own.end; i < lines.length; i++) {
      const line = lines[i]!.trim();
      if (line === "" || line.startsWith("#") || line.startsWith("@")) continue;
      if (/^(Examples|Scenarios):/.test(line)) {
        let headerRow: string[] | undefined;
        for (i = i + 1; i < lines.length; i++) {
          const row = lines[i]!.trim();
          if (row === "" || row.startsWith("#")) continue;
          if (!row.startsWith("|")) {
            i--;
            break;
          }
          if (!headerRow) {
            headerRow = cells(row);
            if (examples.header.length === 0) examples.header = headerRow;
          } else {
            const values = cells(row);
            // Align by the first table's header so several Examples tables read the same way.
            examples.rows.push(examples.header.map((h) => values[headerRow!.indexOf(h)] ?? ""));
          }
        }
        continue;
      }
      break;
    }
  }

  const first = examples.rows[0];
  const substitute = (raw: string): string =>
    first ? raw.replace(/<([^<>]+)>/g, (whole, name: string) => (examples.header.includes(name) ? first[examples.header.indexOf(name)]! : whole)) : raw;
  const steps = [...background, ...own.steps].map((s) => ({
    keyword: s.keyword,
    text: substitute(s.raw),
    line: s.line,
    background: s.background,
    per_example: kind === "Scenario Outline" && /<[^<>]+>/.test(s.raw),
  }));

  return {
    id: tagged.id,
    title: tagged.title,
    file: tagged.file,
    line: tagged.line,
    kind,
    executions: kind === "Scenario Outline" ? examples.rows.length : 1,
    examples,
    steps,
  };
}

// ---------------------------------------------------------------------------
// Locator keys: one normal form for Selenium and Playwright locators
// ---------------------------------------------------------------------------

/** `//*[@id='x']` -> id:x; anything else stays an xpath key. */
export function xpathKey(xpath: string): string {
  const m = /^\/\/(?:\*|[\w-]+)\[@id\s*=\s*(["'])([^"']+)\1\]$/.exec(xpath.trim());
  return m ? `id:${m[2]}` : `xpath:${xpath.trim()}`;
}

/** A CSS (or Playwright `xpath=`/`css=`) selector in the same normal form as a Selenium By. */
export function selectorKey(selector: string): string {
  const s = selector.trim();
  let m = /^#([A-Za-z_][\w-]*)$/.exec(s);
  if (m) return `id:${m[1]}`;
  m = /^\[id\s*=\s*(["']?)([^"'\]]+)\1\s*\]$/.exec(s);
  if (m) return `id:${m[2]}`;
  m = /^\.([A-Za-z_][\w-]*)$/.exec(s);
  if (m) return `class:${m[1]}`;
  m = /^\[name\s*=\s*(["']?)([^"'\]]+)\1\s*\]$/.exec(s);
  if (m) return `name:${m[2]}`;
  m = /^xpath=(.+)$/s.exec(s);
  if (m) return xpathKey(m[1]!);
  if (/^\(?\/\//.test(s)) return xpathKey(s);
  m = /^css=(.+)$/s.exec(s);
  if (m) return selectorKey(m[1]!);
  return `css:${s}`;
}

// ---------------------------------------------------------------------------
// Walker
// ---------------------------------------------------------------------------

type Val =
  | { kind: "page"; text: string }
  | { kind: "instance"; cls: ClassInfo; text: string }
  | { kind: "locator"; key?: string; text: string }
  | { kind: "value"; text: string; literal?: string; regex?: { source: string; flags: string } };

interface Ctx {
  file: string;
  self?: ClassInfo;
  bindings: Map<string, Val>;
  step: string;
  via: string[];
}

const MAX_DEPTH = 12;
const LOCATOR_FACTORIES = new Set(["locator", "getByRole", "getByText", "getByLabel", "getByPlaceholder", "getByTestId", "getByAltText", "getByTitle"]);
const short = (s: string, n = 160) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 3)}...` : one;
};

function strip(e: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e)) {
    e = e.expression;
  }
  return e;
}

function stringOf(e: ts.Expression | undefined): string | undefined {
  if (!e) return undefined;
  const s = strip(e);
  return ts.isStringLiteral(s) || ts.isNoSubstitutionTemplateLiteral(s) ? s.text : undefined;
}

/** `expect(x).not.toHaveText(...)` -> parts; undefined for any other call. */
function asExpect(call: ts.CallExpression): { matcher: string; negated: boolean; soft: boolean; subject?: ts.Expression } | undefined {
  if (!ts.isPropertyAccessExpression(call.expression)) return undefined;
  const matcher = call.expression.name.text;
  let target: ts.Expression = call.expression.expression;
  let negated = false;
  if (ts.isPropertyAccessExpression(target) && target.name.text === "not") {
    negated = true;
    target = target.expression;
  }
  if (!ts.isCallExpression(target)) return undefined;
  const callee = target.expression;
  const plain = ts.isIdentifier(callee) && callee.text === "expect";
  const soft = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === "expect" && callee.name.text === "soft";
  if (!plain && !soft) return undefined;
  return { matcher, negated, soft, subject: target.arguments[0] };
}

class Walker {
  private readonly stack: ts.Node[] = [];
  private readonly fieldMemo = new Map<string, Val>();
  readonly files = new Set<string>();
  readonly expects: PwExpect[] = [];
  readonly notes = new Set<string>();

  constructor(private readonly idx: TargetIndex) {}

  /** Bind a step definition's parameters (fixtures object first, then the values captured from the step text) and walk its body. */
  runStep(def: StepDef, step: GherkinStep): void {
    const m = def.regex.exec(step.text)!;
    const captures = m.slice(1);
    const ctx: Ctx = { file: def.file, bindings: new Map(), step: step.text, via: [] };
    def.fn.parameters.forEach((p, i) => {
      if (i === 0 && ts.isObjectBindingPattern(p.name)) {
        for (const el of p.name.elements) {
          const name = (el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName : el.name) as ts.Identifier;
          const local = ts.isIdentifier(el.name) ? el.name.text : undefined;
          if (local) ctx.bindings.set(local, this.fixture(name.text));
        }
        return;
      }
      if (!ts.isIdentifier(p.name)) return;
      const raw = captures[i - 1];
      if (raw === undefined) return ctx.bindings.set(p.name.text, { kind: "value", text: p.name.text });
      const value = def.stringGroups.includes(i) ? raw.slice(1, -1) : raw;
      ctx.bindings.set(
        p.name.text,
        step.per_example ? { kind: "value", text: `${JSON.stringify(value)} (first Examples row)` } : { kind: "value", text: JSON.stringify(value), literal: value },
      );
    });
    this.files.add(def.file);
    this.body(def.fn, ctx);
  }

  private fixture(name: string): Val {
    if (name === "page") return { kind: "page", text: "page" };
    const classes = this.idx.fixtures.get(name);
    if (classes?.length === 1) return { kind: "instance", cls: classes[0]!, text: name };
    if (classes && classes.length > 1) this.notes.add(`fixture "${name}" builds ${classes.map((c) => `${c.name} (${c.file})`).join(" or ")}; not followed`);
    return { kind: "value", text: name };
  }

  private body(fn: FunctionNode, ctx: Ctx): void {
    if (!fn.body) return;
    if (this.stack.includes(fn) || this.stack.length >= MAX_DEPTH) {
      this.notes.add(`stopped following ${ctx.via.join(" > ") || "a call"} (recursion or depth ${MAX_DEPTH})`);
      return;
    }
    this.stack.push(fn);
    this.visit(fn.body, ctx);
    this.stack.pop();
  }

  private visit(node: ts.Node, ctx: Ctx): void {
    if (ts.isVariableDeclaration(node)) {
      if (node.initializer) this.visit(node.initializer, ctx);
      if (node.initializer && ts.isIdentifier(node.name)) ctx.bindings.set(node.name.text, this.evaluate(node.initializer, ctx));
      else if (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name)) {
        for (const el of node.name.elements) {
          if (ts.isBindingElement(el) && ts.isIdentifier(el.name)) ctx.bindings.set(el.name.text, { kind: "value", text: el.name.text });
        }
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      const exp = asExpect(node);
      if (exp) {
        this.record(node, exp, ctx);
        return;
      }
      ts.forEachChild(node, (c) => this.visit(c, ctx));
      this.descend(node, ctx);
      return;
    }
    ts.forEachChild(node, (c) => this.visit(c, ctx));
  }

  private record(call: ts.CallExpression, exp: NonNullable<ReturnType<typeof asExpect>>, ctx: Ctx): void {
    const subject = exp.subject ? this.evaluate(exp.subject, ctx) : ({ kind: "value", text: "" } as Val);
    this.expects.push({
      matcher: exp.matcher,
      negated: exp.negated,
      soft: exp.soft,
      subject: subject.kind === "page" || subject.kind === "locator" ? subject : { kind: "value", text: subject.text },
      args: call.arguments.map((a) => {
        const v = this.evaluate(a, ctx);
        return v.kind === "value" ? { text: v.text, ...(v.literal !== undefined && { literal: v.literal }), ...(v.regex && { regex: v.regex }) } : { text: v.text };
      }),
      code: short(call.getText()),
      at: this.idx.at(call),
      step: ctx.step,
      via: ctx.via,
    });
  }

  /** Follow a call into code the target owns: a page-object method, or a function declared in or imported by this file. */
  private descend(call: ts.CallExpression, ctx: Ctx): void {
    const callee = strip(call.expression);
    if (ts.isPropertyAccessExpression(callee)) {
      const recv = this.evaluate(callee.expression, ctx);
      if (recv.kind !== "instance") return;
      const m = this.idx.member(recv.cls, callee.name.text);
      if (m?.kind === "method") this.call(m.node, m.cls, call.arguments, ctx, `${recv.cls.name}.${callee.name.text}`);
      else if (!m) this.notes.add(`${recv.cls.name}.${callee.name.text} was not found in ${recv.cls.file}`);
      return;
    }
    if (ts.isIdentifier(callee)) {
      const d = this.idx.lookup(ctx.file, callee.text);
      if (d?.kind === "function") this.call(d.fn.node, undefined, call.arguments, ctx, callee.text, d.fn.file);
    }
  }

  private call(fn: FunctionNode, self: ClassInfo | undefined, args: readonly ts.Expression[], caller: Ctx, label: string, file?: string): void {
    const ctx: Ctx = { file: self?.file ?? file ?? caller.file, self, bindings: new Map(), step: caller.step, via: [...caller.via, label] };
    fn.parameters.forEach((p, i) => {
      if (ts.isIdentifier(p.name)) {
        const arg = args[i];
        ctx.bindings.set(p.name.text, arg ? this.evaluate(arg, caller) : p.initializer ? this.evaluate(p.initializer, ctx) : { kind: "value", text: p.name.text });
      } else {
        for (const el of p.name.elements) {
          if (ts.isBindingElement(el) && ts.isIdentifier(el.name)) ctx.bindings.set(el.name.text, { kind: "value", text: el.name.text });
        }
      }
    });
    this.files.add(ctx.file);
    this.body(fn, ctx);
  }

  /** What an expression stands for: the page, a page object, a locator (with its key), or a value (with its literal when fixed). */
  evaluate(expr: ts.Expression, ctx: Ctx): Val {
    const e = strip(expr);
    const text = short(e.getText(), 120);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { kind: "value", text, literal: e.text };
    if (ts.isRegularExpressionLiteral(e)) {
      const m = /^\/(.*)\/([a-z]*)$/s.exec(e.text);
      return { kind: "value", text, ...(m && { regex: { source: m[1]!, flags: m[2]! } }) };
    }
    if (e.kind === ts.SyntaxKind.ThisKeyword) return ctx.self ? { kind: "instance", cls: ctx.self, text: "this" } : { kind: "value", text };
    if (ts.isIdentifier(e)) return ctx.bindings.get(e.text) ?? { kind: "value", text };
    if (ts.isNewExpression(e) && ts.isIdentifier(e.expression)) {
      const d = this.idx.lookup(ctx.file, e.expression.text);
      if (d?.kind === "class") return { kind: "instance", cls: d.cls, text };
      return { kind: "value", text };
    }
    if (ts.isPropertyAccessExpression(e)) {
      const recv = this.evaluate(e.expression, ctx);
      const name = e.name.text;
      if (recv.kind === "instance") {
        const m = this.idx.member(recv.cls, name);
        if (m?.kind === "field" || m?.kind === "ctor-param") return this.field(m.cls, name, m.kind === "field" ? m.init : undefined, m.kind === "ctor-param" ? m.param : undefined);
        if (m?.kind === "method" && ts.isGetAccessorDeclaration(m.node)) return this.returned(m.node, m.cls, ctx) ?? { kind: "value", text };
      }
      return { kind: "value", text: `${recv.text}.${name}` };
    }
    // migrate_test's valueOf(ctx, x) (steps/support/legacy-values.ts) is x, unless an earlier step made that
    // sheet value unique; such values are already runtime on the legacy side (UniqueData.of). Text with a
    // {name} in it (a saved lead id, a unique value inside a longer text) is only known at run time.
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "valueOf" && e.arguments.length === 2) {
      const d = this.idx.lookup(ctx.file, "valueOf");
      if (d?.kind === "function" && d.fn.file === LEGACY_VALUES) {
        const v = this.evaluate(e.arguments[1]!, ctx);
        if (v.kind === "value" && v.literal !== undefined && /\{[^{}]+\}/.test(v.literal)) return { kind: "value", text };
        return { ...v, text };
      }
    }
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) {
      const recv = this.evaluate(e.expression.expression, ctx);
      const name = e.expression.name.text;
      if ((recv.kind === "page" || recv.kind === "locator") && LOCATOR_FACTORIES.has(name)) return this.locator(name, e.arguments, recv, ctx, text);
      if (recv.kind === "locator") {
        if (name === "first") return { ...recv, text: `${recv.text}.first()` };
        return { kind: "locator", text: `${recv.text}.${name}(...)` };
      }
      if (recv.kind === "instance") {
        const m = this.idx.member(recv.cls, name);
        if (m?.kind === "method") return this.returned(m.node, m.cls, ctx, e.arguments) ?? { kind: "value", text };
      }
    }
    return { kind: "value", text };
  }

  private locator(name: string, args: readonly ts.Expression[], recv: Val, ctx: Ctx, text: string): Val {
    const first = args[0] ? this.evaluate(args[0], ctx) : undefined;
    const lit = first?.kind === "value" ? first.literal : undefined;
    let key: string | undefined;
    if (lit !== undefined) {
      if (name === "locator") key = selectorKey(lit);
      else if (name === "getByRole") {
        const opts = args[1] && strip(args[1]);
        const nameProp = opts && ts.isObjectLiteralExpression(opts) ? opts.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === "name") : undefined;
        const roleName = nameProp && ts.isPropertyAssignment(nameProp) ? this.evaluate(nameProp.initializer, ctx) : undefined;
        if (roleName?.kind === "value" && roleName.literal !== undefined) key = lit === "link" ? `link:${roleName.literal}` : `role:${lit}:${roleName.literal}`;
      } else if (name === "getByText") key = `text:${lit}`;
      else if (name === "getByLabel") key = `label:${lit}`;
      else if (name === "getByTestId") key = `testid:${lit}`;
    }
    return { kind: "locator", ...(key && { key }), text: recv.kind === "locator" ? `${recv.text} > ${text}` : text };
  }

  /** A class field: evaluated once, in the class, with constructor parameters typed `Page` bound to the page. */
  private field(cls: ClassInfo, name: string, init: ts.Expression | undefined, param: ts.ParameterDeclaration | undefined): Val {
    const key = `${cls.file}#${cls.name}.${name}`;
    const memo = this.fieldMemo.get(key);
    if (memo) return memo;
    const isPage = (p: ts.ParameterDeclaration) => p.type !== undefined && /\bPage\b/.test(p.type.getText());
    if (param) {
      const v: Val = isPage(param) ? { kind: "page", text: `this.${name}` } : { kind: "value", text: `this.${name}` };
      this.fieldMemo.set(key, v);
      return v;
    }
    this.fieldMemo.set(key, { kind: "value", text: `this.${name}` }); // guards self-reference
    const bindings = new Map<string, Val>();
    for (const p of this.idx.constructorParams(cls)) {
      if (ts.isIdentifier(p.name)) bindings.set(p.name.text, isPage(p) ? { kind: "page", text: p.name.text } : { kind: "value", text: p.name.text });
    }
    const v = this.evaluate(init!, { file: cls.file, self: cls, bindings, step: "", via: [] });
    this.fieldMemo.set(key, v);
    return v;
  }

  /** The value a short method or getter returns (`return this.page.locator(...)`), when its body is a single return. */
  private returned(fn: FunctionNode, cls: ClassInfo, caller: Ctx, args: readonly ts.Expression[] = []): Val | undefined {
    const body = fn.body;
    if (!body || this.stack.includes(fn)) return undefined;
    let expr: ts.Expression | undefined;
    if (ts.isBlock(body)) {
      const ret = body.statements.length === 1 ? body.statements[0] : undefined;
      expr = ret && ts.isReturnStatement(ret) ? ret.expression : undefined;
    } else expr = body;
    if (!expr) return undefined;
    const bindings = new Map<string, Val>();
    fn.parameters.forEach((p, i) => {
      if (ts.isIdentifier(p.name)) bindings.set(p.name.text, args[i] ? this.evaluate(args[i]!, caller) : { kind: "value", text: p.name.text });
    });
    this.stack.push(fn);
    const v = this.evaluate(expr, { file: cls.file, self: cls, bindings, step: caller.step, via: caller.via });
    this.stack.pop();
    return v;
  }
}

/** Collect every string literal of the walked files (the data check looks for the legacy sheet values there). */
function literalsOf(idx: TargetIndex, files: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const f of files) {
    const sf = idx.source(f);
    if (!sf) continue;
    const visit = (n: ts.Node): void => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.add(n.text);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

export function traceScenario(idx: TargetIndex, tagged: TaggedScenario): Trace {
  const scenario = readScenario(idx.root, tagged);
  const walker = new Walker(idx);
  const steps: TracedStep[] = [];
  for (const step of scenario.steps) {
    const defs = idx.stepDefs.filter((d) => d.regex.test(step.text));
    if (defs.length === 0) {
      steps.push(step);
      continue;
    }
    const def = defs[0]!;
    steps.push({ ...step, definition: `${def.file}:${def.line}`, ...(defs.length > 1 && { ambiguous: defs.map((d) => `${d.file}:${d.line}`) }) });
    walker.runStep(def, step);
  }
  const literals = literalsOf(idx, walker.files);
  for (const row of scenario.examples.rows) for (const c of row) literals.add(c);
  return {
    scenario,
    steps,
    expects: walker.expects,
    files: [...walker.files].sort(),
    literals,
    notes: [...walker.notes],
  };
}
