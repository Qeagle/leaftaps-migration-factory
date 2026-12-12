import { type JavaMethod, lineAt, maskStrings, matchParen, splitArgs } from "../parser/java.js";
import type { ClassRef, LegacyProject } from "../parser/project.js";

/** A value as the legacy code writes it: literal, i18n/config property, test/page parameter, or an expression we cannot resolve. */
export interface ValueRef {
  source: "literal" | "i18n" | "config" | "param" | "dynamic";
  /** literal text */
  value?: string;
  /** i18n or config property key */
  key?: string;
  /** i18n only: language -> text, from src/main/resources/<lang>.properties */
  values?: Record<string, string>;
  /** param only: parameter name, and any call chain applied to it (e.g. ".trim()") */
  name?: string;
  transform?: string;
  /** dynamic only: the raw expression (truncated) */
  expr?: string;
  /** param only: what the test passes for this page-method parameter */
  bound?: import("./values.js").Binding;
}

export interface LocatorRef extends ValueRef {
  by: string;
}

export type Effect =
  | { op: "type" | "click" | "select" | "read"; wrapper: string; locator?: LocatorRef; value?: ValueRef; line: number }
  | {
      op: "assert";
      wrapper: string;
      intent: string;
      match?: "exact" | "partial";
      locator?: LocatorRef;
      attribute?: string;
      expected?: ValueRef;
      args?: string[];
      line: number;
    }
  | { op: "sleep"; ms: number | null; expr?: string; line: number }
  | {
      op: "wait";
      kind: "implicit" | "explicit" | "fluent" | "loader" | "timeout";
      seconds: number | null;
      conditions?: string[];
      /** wrapper exists but its body is empty */
      noop?: boolean;
      line: number;
    }
  | { op: "window" | "frame" | "alert" | "dropdown" | "stale-handling" | "js" | "actions"; detail?: string; line: number }
  | { op: "locate"; locator: LocatorRef; line: number };

export interface ScanContext {
  project: LegacyProject;
  /** Class whose methods are being scanned. */
  owner: ClassRef;
  /** Methods inherited from superclasses, by name (the framework "wrappers": click, type, verify*...). */
  wrappers: Map<string, { ref: ClassRef; method: JavaMethod }>;
}

const MAX_DEPTH = 4;

export function ownMethods(owner: ClassRef): Map<string, JavaMethod> {
  const m = new Map<string, JavaMethod>();
  for (const method of owner.cls.methods) if (!m.has(method.name)) m.set(method.name, method);
  return m;
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function unquote(expr: string): string | undefined {
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(expr.trim());
  return m ? m[1]!.replace(/\\(["\\])/g, "$1") : undefined;
}

/** Split a Java expression on top-level `+` (outside strings and parentheses). */
export function splitConcat(expr: string): string[] {
  const masked = maskStrings(expr);
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i]!;
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "+" && depth === 0) {
      parts.push(expr.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
}

/**
 * A method-local text constant as a value: a literal, an i18n property, or a `+` of those
 * (`"//div[text()='" + message + "']"` with `String message = getProperties().getProperty("find_norecords")`).
 */
function constantRef(expr: string, locals: ReadonlyMap<string, ValueRef>, project: LegacyProject): ValueRef | undefined {
  const e = expr.trim();
  if (/^\w+$/.test(e)) return locals.get(e);
  const parts = splitConcat(e);
  if (parts.length < 2) return undefined;
  const refs = parts.map((part) => (/^\w+$/.test(part) ? locals.get(part) : valueRef(part, project, new Set())));
  if (refs.some((r) => !r || (r.source !== "literal" && r.source !== "i18n"))) return undefined;
  const i18n = refs.filter((r): r is ValueRef & { values: Record<string, string> } => r!.source === "i18n" && r!.values !== undefined);
  if (i18n.length === 0) return { source: "literal", value: refs.map((r) => r!.value!).join("") };
  const langs = Object.keys(i18n[0]!.values).filter((l) => i18n.every((r) => r.values[l] !== undefined));
  const values = Object.fromEntries(langs.map((l) => [l, refs.map((r) => (r!.source === "literal" ? r!.value! : r!.values![l]!)).join("")]));
  return { source: "i18n", key: i18n.map((r) => r.key).join("+"), values };
}

/** Interpret a Java expression the way migration cares about it. */
export function valueRef(expr: string, project: LegacyProject, params: Set<string>): ValueRef {
  const e = expr.trim();
  const lit = unquote(e);
  if (lit !== undefined) return { source: "literal", value: lit };
  const prop = /^[\w.()\s]*?\.getProperty\(\s*"([^"]+)"\s*\)$/.exec(e) ?? /^getProperty\(\s*"([^"]+)"\s*\)$/.exec(e);
  if (prop) {
    const key = prop[1]!;
    const values: Record<string, string> = {};
    for (const [lang, dict] of Object.entries(project.i18n)) if (dict[key] !== undefined) values[lang] = dict[key]!;
    return Object.keys(values).length > 0 ? { source: "i18n", key, values } : { source: "config", key };
  }
  const p = /^(\w+)((?:\s*\.\s*\w+\s*\([^()]*\))*)$/.exec(e);
  if (p && params.has(p[1]!)) {
    const transform = p[2]!.replace(/\s+/g, "");
    return transform ? { source: "param", name: p[1]!, transform } : { source: "param", name: p[1]! };
  }
  return { source: "dynamic", expr: e.length > 100 ? `${e.slice(0, 97)}...` : e };
}

type WrapperKind =
  | { op: "type" | "click" | "select" | "read" }
  | { op: "assert"; intent: string; match?: "exact" | "partial" }
  | { op: "window" | "frame" | "alert" }
  | { op: "loader" };

/** Classify a framework wrapper by its name (the legacy base class names them consistently). */
export function classifyWrapper(name: string): WrapperKind | undefined {
  if (/^type/.test(name)) return { op: "type" };
  if (/^click/.test(name)) return { op: "click" };
  if (/^select/.test(name)) return { op: "select" };
  if (/^(getText|getTitle|getAttribute)$/.test(name)) return { op: "read" };
  const v = /^verify(Exact|Partial)?(\w+)$/.exec(name);
  if (v) {
    const intent = v[2]!.charAt(0).toLowerCase() + v[2]!.slice(1);
    return v[1] ? { op: "assert", intent, match: v[1] === "Exact" ? "exact" : "partial" } : { op: "assert", intent };
  }
  if (/^switchToWindow/.test(name)) return { op: "window" };
  if (/^switchToFrame/.test(name)) return { op: "frame" };
  if (/^(accept|dismiss|get)Alert/.test(name)) return { op: "alert" };
  if (/^waitFor/.test(name)) return { op: "loader" };
  return undefined;
}

function asSeconds(expr: string): number | null {
  const e = expr.trim();
  let m = /^(\d+)L?$/.exec(e);
  if (m) return Number(m[1]);
  m = /Duration\s*\.\s*ofSeconds\s*\(\s*(\d+)/.exec(e);
  if (m) return Number(m[1]);
  m = /Duration\s*\.\s*ofMillis\s*\(\s*(\d+)/.exec(e);
  if (m) return Number(m[1]) / 1000;
  return null;
}

function unitSeconds(n: number, unit: string): number | null {
  switch (unit.toUpperCase()) {
    case "SECONDS":
      return n;
    case "MILLISECONDS":
      return n / 1000;
    case "MINUTES":
      return n * 60;
    default:
      return null;
  }
}

interface Piece {
  at: number;
  effects: Effect[];
}

const LOCATOR_RE = /\bBy\s*\.\s*(id|name|className|linkText|partialLinkText|xpath|cssSelector|tagName)\s*\(/g;
const LOCATE_ELEMENT_BY: Record<string, string> = {
  id: "id",
  name: "name",
  class: "className",
  link: "linkText",
  xpath: "xpath",
};

/**
 * Scan one method body (and, recursively, same-class methods it calls) for
 * migration-relevant effects, in source order. Static text analysis only.
 */
export function scanMethod(ctx: ScanContext, method: JavaMethod, depth = 0, visiting: Set<string> = new Set()): Effect[] {
  const key = `${ctx.owner.cls.name}.${method.name}`;
  if (depth > MAX_DEPTH || visiting.has(key)) return [];
  const nextVisiting = new Set(visiting).add(key);

  const body = method.body;
  const masked = maskStrings(body);
  const line = (offset: number) => method.bodyStartLine + lineAt(body, offset) - 1;
  const params = new Set(
    method.params
      .split(",")
      .map((p) => p.trim().split(/\s+/).pop() ?? "")
      .filter(Boolean),
  );
  const own = ownMethods(ctx.owner);
  // Text constants declared in the method body (`String message = getProperties().getProperty("x");`).
  const locals = new Map<string, ValueRef>();
  for (const m of masked.matchAll(/\bString\s+(\w+)\s*=(?!=)([^;]*);/g)) {
    const rhsStart = m.index + m[0].length - 1 - m[2]!.length;
    const rhs = body.slice(rhsStart, m.index + m[0].length - 1);
    const r = constantRef(rhs, locals, ctx.project) ?? valueRef(rhs, ctx.project, params);
    if ((r.source === "literal" || r.source === "i18n") && !params.has(m[1]!)) locals.set(m[1]!, r);
  }
  const ref = (expr: string) => constantRef(expr, locals, ctx.project) ?? valueRef(expr, ctx.project, params);
  const pieces: Piece[] = [];

  // --- locators --------------------------------------------------------------
  interface Loc {
    at: number;
    end: number;
    locator: LocatorRef;
    taken: boolean;
  }
  const locators: Loc[] = [];
  for (const m of masked.matchAll(LOCATOR_RE)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    if (end < 0) continue;
    locators.push({
      at: m.index,
      end,
      locator: { by: m[1]!, ...ref(body.slice(open + 1, end - 1)) },
      taken: false,
    });
  }
  if (ctx.wrappers.has("locateElement") && !own.has("locateElement")) {
    for (const m of masked.matchAll(/(?<![\w.])(?:this\s*\.\s*)?locateElement\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const end = matchParen(masked, open);
      if (end < 0) continue;
      const args = splitArgs(body.slice(open + 1, end - 1));
      const how = args.length === 2 ? unquote(args[0]!) : "id";
      const by = (how && LOCATE_ELEMENT_BY[how]) || "id";
      locators.push({ at: m.index, end, locator: { by, ...ref(args[args.length - 1] ?? "") }, taken: false });
    }
  }
  locators.sort((a, b) => a.at - b.at);

  // --- framework wrapper calls (type/click/verify*/switchTo*...) --------------
  const wrapperNames = [...ctx.wrappers.keys()].filter((n) => !own.has(n) && n !== "locateElement" && classifyWrapper(n));
  if (wrapperNames.length > 0) {
    const re = new RegExp(`(?<![\\w.])(?:this\\s*\\.\\s*)?(${wrapperNames.map(esc).join("|")})\\s*\\(`, "g");
    for (const m of masked.matchAll(re)) {
      const name = m[1]!;
      const kind = classifyWrapper(name)!;
      const open = m.index + m[0].length - 1;
      const end = matchParen(masked, open);
      if (end < 0) continue;
      const args = splitArgs(body.slice(open + 1, end - 1));
      const inside = locators.find((l) => !l.taken && l.at > open && l.end <= end);
      if (inside) inside.taken = true;
      const locator = inside?.locator;
      const ln = line(m.index);
      switch (kind.op) {
        case "type":
        case "select":
          pieces.push({
            at: m.index,
            effects: [{ op: kind.op, wrapper: name, ...(locator && { locator }), ...(args[1] !== undefined && { value: ref(args[1]) }), line: ln }],
          });
          break;
        case "click":
        case "read":
          pieces.push({ at: m.index, effects: [{ op: kind.op, wrapper: name, ...(locator && { locator }), line: ln }] });
          break;
        case "assert": {
          let expected: ValueRef | undefined;
          let attribute: string | undefined;
          if (kind.intent === "title") expected = args[0] !== undefined ? ref(args[0]) : undefined;
          else if (kind.intent === "attribute") {
            attribute = args[1] !== undefined ? (unquote(args[1]) ?? args[1]) : undefined;
            expected = args[2] !== undefined ? ref(args[2]) : undefined;
          } else if (kind.intent === "text") expected = args[1] !== undefined ? ref(args[1]) : undefined;
          pieces.push({
            at: m.index,
            effects: [
              {
                op: "assert",
                wrapper: name,
                intent: kind.intent,
                ...(kind.match && { match: kind.match }),
                ...(locator && { locator }),
                ...(attribute !== undefined && { attribute }),
                ...(expected && { expected }),
                line: ln,
              },
            ],
          });
          break;
        }
        case "window":
        case "frame":
        case "alert":
          pieces.push({ at: m.index, effects: [{ op: kind.op, detail: name, line: ln }] });
          break;
        case "loader": {
          const wrapper = ctx.wrappers.get(name)!;
          pieces.push({
            at: m.index,
            effects: [{ op: "wait", kind: "loader", seconds: null, ...(wrapper.method.body.trim() === "" && { noop: true }), line: ln }],
          });
          break;
        }
      }
      if (kind.op === "select") pieces.push({ at: m.index, effects: [{ op: "dropdown", detail: name, line: ln }] });
    }
  }
  for (const l of locators) {
    if (!l.taken) pieces.push({ at: l.at, effects: [{ op: "locate", locator: l.locator, line: line(l.at) }] });
  }

  // --- TestNG assertions ------------------------------------------------------
  for (const m of masked.matchAll(/(?<![\w.])Assert\s*\.\s*(\w+)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    if (end < 0) continue;
    const args = splitArgs(body.slice(open + 1, end - 1)).map((a) => (a.length > 80 ? `${a.slice(0, 77)}...` : a));
    pieces.push({ at: m.index, effects: [{ op: "assert", wrapper: `Assert.${m[1]}`, intent: "testng", args, line: line(m.index) }] });
  }

  // --- sleeps and waits -------------------------------------------------------
  for (const m of masked.matchAll(/(?<![\w.])Thread\s*\.\s*sleep\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    const arg = end < 0 ? "" : body.slice(open + 1, end - 1).trim();
    const num = /^(\d+)L?$/.exec(arg);
    pieces.push({
      at: m.index,
      effects: [{ op: "sleep", ms: num ? Number(num[1]) : null, ...(!num && { expr: arg }), line: line(m.index) }],
    });
  }
  for (const m of masked.matchAll(/\bTimeUnit\s*\.\s*(\w+)\s*\.\s*sleep\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    const arg = end < 0 ? "" : body.slice(open + 1, end - 1).trim();
    const n = /^(\d+)L?$/.exec(arg);
    const secs = n ? unitSeconds(Number(n[1]), m[1]!) : null;
    pieces.push({
      at: m.index,
      effects: [{ op: "sleep", ms: secs === null ? null : secs * 1000, ...(secs === null && { expr: `${m[1]}.sleep(${arg})` }), line: line(m.index) }],
    });
  }
  for (const m of masked.matchAll(/\bimplicitlyWait\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    if (end < 0) continue;
    const args = splitArgs(body.slice(open + 1, end - 1));
    let seconds: number | null = null;
    if (args.length === 2) {
      const unit = /TimeUnit\s*\.\s*(\w+)/.exec(args[1]!)?.[1];
      const n = /^(\d+)L?$/.exec(args[0]!.trim());
      seconds = n && unit ? unitSeconds(Number(n[1]), unit) : null;
    } else if (args.length === 1) seconds = asSeconds(args[0]!);
    pieces.push({ at: m.index, effects: [{ op: "wait", kind: "implicit", seconds, line: line(m.index) }] });
  }
  const conditions = [...new Set([...masked.matchAll(/\bExpectedConditions\s*\.\s*(\w+)/g)].map((m) => m[1]!))];
  let conditionsUsed = false;
  for (const m of masked.matchAll(/\bnew\s+(WebDriverWait|FluentWait\s*<[^>]*>|FluentWait)\s*(?:<[^>]*>)?\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    if (end < 0) continue;
    const args = splitArgs(body.slice(open + 1, end - 1));
    const fluent = m[1]!.startsWith("FluentWait");
    const seconds = fluent ? null : args[1] !== undefined ? asSeconds(args[1]) : null;
    const cond = !conditionsUsed && conditions.length > 0 ? conditions : undefined;
    if (cond) conditionsUsed = true;
    pieces.push({
      at: m.index,
      effects: [{ op: "wait", kind: fluent ? "fluent" : "explicit", seconds, ...(cond && { conditions: cond }), line: line(m.index) }],
    });
  }
  for (const m of masked.matchAll(/\b(pageLoadTimeout|setScriptTimeout)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = matchParen(masked, open);
    if (end < 0) continue;
    const args = splitArgs(body.slice(open + 1, end - 1));
    const n = /^(\d+)L?$/.exec(args[0]?.trim() ?? "");
    const unit = /TimeUnit\s*\.\s*(\w+)/.exec(args[1] ?? "")?.[1];
    pieces.push({
      at: m.index,
      effects: [{ op: "wait", kind: "timeout", seconds: n && unit ? unitSeconds(Number(n[1]), unit) : null, line: line(m.index) }],
    });
  }

  // --- risky Selenium constructs ------------------------------------------------
  const construct = (re: RegExp, op: "window" | "frame" | "alert" | "dropdown" | "stale-handling" | "js" | "actions", detail: string) => {
    for (const m of masked.matchAll(re)) pieces.push({ at: m.index, effects: [{ op, detail, line: line(m.index) }] });
  };
  construct(/\bgetWindowHandles?\s*\(|\bswitchTo\s*\(\s*\)\s*\.\s*window\s*\(/g, "window", "switchTo().window / getWindowHandles");
  construct(/\bswitchTo\s*\(\s*\)\s*\.\s*(frame|defaultContent|parentFrame)\s*\(/g, "frame", "switchTo().frame");
  construct(/\bswitchTo\s*\(\s*\)\s*\.\s*alert\s*\(/g, "alert", "switchTo().alert");
  construct(/\bnew\s+Select\s*\(/g, "dropdown", "new Select(...)");
  construct(/\bStaleElementReferenceException\b/g, "stale-handling", "StaleElementReferenceException");
  construct(/\b(executeScript|executeAsyncScript)\s*\(/g, "js", "JavascriptExecutor");
  construct(/\bnew\s+Actions\s*\(/g, "actions", "Actions API");

  // --- same-class calls: expand the callee inline ------------------------------------
  const ownNames = [...own.keys()].filter((n) => n !== method.name);
  if (ownNames.length > 0) {
    const re = new RegExp(`(?:(?<![\\w.])(?:this\\s*\\.\\s*)?|\\)\\s*\\.\\s*)(${ownNames.map(esc).join("|")})\\s*\\(`, "g");
    for (const m of masked.matchAll(re)) {
      const callee = own.get(m[1]!);
      if (!callee) continue;
      const effects = scanMethod(ctx, callee, depth + 1, nextVisiting);
      if (effects.length > 0) pieces.push({ at: m.index, effects });
    }
  }

  return pieces.sort((a, b) => a.at - b.at).flatMap((p) => p.effects);
}

/** Wrappers visible to a class: every method declared in its superclasses (nearest definition wins). */
export function wrapperMap(ancestors: ClassRef[]): Map<string, { ref: ClassRef; method: JavaMethod }> {
  const map = new Map<string, { ref: ClassRef; method: JavaMethod }>();
  for (const ref of ancestors) {
    for (const method of ref.cls.methods) {
      const isLifecycle = method.annotations.some((a) => /^(Before|After)(Suite|Test|Class|Method|Group)$|^DataProvider$/.test(a.name));
      if (!isLifecycle && !map.has(method.name)) map.set(method.name, { ref, method });
    }
  }
  return map;
}
