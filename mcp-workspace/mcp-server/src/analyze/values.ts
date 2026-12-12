/**
 * Follows values from the @Test method into page-object methods: a page method only knows its own
 * parameter name, but the test may pass a literal, a data-sheet value or something it built first.
 */
import { type JavaMethod, maskStrings, splitArgs } from "../parser/java.js";
import { ancestorsOf, type LegacyProject } from "../parser/project.js";
import type { Effect, ValueRef } from "./effects.js";

/** What the test really passes for a page-method parameter. */
export type Binding =
  | { kind: "literal"; value: string }
  | { kind: "test-param"; name: string }
  | { kind: "computed"; name: string; expr: string; line: number }
  | { kind: "expression"; expr: string };

/** A local variable the test builds before using it. */
export interface TestValue {
  test_method: string;
  name: string;
  expr: string;
  line: number;
  /** Test parameters and earlier locals the expression reads. */
  built_from: string[];
}

export interface Helper {
  call: string;
  at: string;
  body: string;
}

export function paramNames(method: JavaMethod): string[] {
  return method.params
    .split(",")
    .map((p) => p.trim().split(/\s+/).pop() ?? "")
    .filter(Boolean);
}

/** `Type name = expr;` declarations in a test body. Page-object variables are not values and are skipped. */
export function testValues(project: LegacyProject, method: JavaMethod): TestValue[] {
  const masked = maskStrings(method.body);
  const known = new Set(paramNames(method));
  const out: TestValue[] = [];
  for (const m of masked.matchAll(/(?<![\w.])([A-Za-z_]\w*(?:<[^<>;=]*>)?(?:\[\])?)\s+(\w+)\s*=(?!=)([^;]*);/g)) {
    if (project.classes.has(m[1]!)) continue;
    const end = m.index + m[0].length - 1;
    const start = end - m[3]!.length;
    const used = new Set((m[3]!.match(/(?<![\w.])[A-Za-z_]\w*/g) ?? []).filter((w) => known.has(w)));
    out.push({
      test_method: method.name,
      name: m[2]!,
      expr: method.body.slice(start, end).trim().replace(/\s+/g, " "),
      line: method.bodyStartLine + method.body.slice(0, m.index).split("\n").length - 1,
      built_from: [...used],
    });
    known.add(m[2]!);
  }
  return out;
}

function bind(arg: string, testParams: Set<string>, locals: Map<string, TestValue>): Binding {
  const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(arg);
  if (lit) return { kind: "literal", value: lit[1]!.replace(/\\(["\\])/g, "$1") };
  const local = locals.get(arg);
  if (local) return { kind: "computed", name: local.name, expr: local.expr, line: local.line };
  if (testParams.has(arg)) return { kind: "test-param", name: arg };
  return { kind: "expression", expr: arg };
}

/** What the test passes for each parameter of a page method, in parameter order (no binding: the call omits it). */
export function bindArgs(pageMethod: JavaMethod, callArgs: string, testMethod: JavaMethod, values: TestValue[]): Array<{ name: string; bound?: Binding }> {
  const args = splitArgs(callArgs).map((a) => a.trim());
  const testParams = new Set(paramNames(testMethod));
  const locals = new Map(values.map((v) => [v.name, v]));
  return paramNames(pageMethod).map((name, i) => (args[i] ? { name, bound: bind(args[i], testParams, locals) } : { name }));
}

/** Returns copies of the page method's effects with `bound` set on every value that comes from one of its parameters. */
export function bindEffects(
  effects: Effect[],
  pageMethod: JavaMethod,
  callArgs: string,
  testMethod: JavaMethod,
  values: TestValue[],
): Effect[] {
  const bindings = new Map<string, Binding>();
  for (const p of bindArgs(pageMethod, callArgs, testMethod, values)) if (p.bound) bindings.set(p.name, p.bound);

  const apply = <T extends ValueRef>(ref: T): T => {
    const bound = ref.source === "param" && ref.name ? bindings.get(ref.name) : undefined;
    // A test parameter passed straight through under the same name adds nothing.
    return bound && !(bound.kind === "test-param" && bound.name === ref.name) ? { ...ref, bound } : ref;
  };
  return effects.map((e) => {
    const copy = { ...e } as Effect & { locator?: ValueRef; value?: unknown; expected?: ValueRef };
    if (copy.locator) copy.locator = apply(copy.locator);
    if (copy.expected) copy.expected = apply(copy.expected);
    if (copy.value && typeof copy.value === "object") copy.value = apply(copy.value as ValueRef);
    return copy as Effect;
  });
}

/** Source of the project's static helpers that the test's values call, including same-class calls they make. */
export function helpersFor(project: LegacyProject, values: TestValue[]): Helper[] {
  const out = new Map<string, Helper>();
  const add = (className: string, methodName: string): void => {
    const call = `${className}.${methodName}`;
    const ref = project.classes.get(className);
    if (!ref || out.has(call)) return;
    const owner = [ref, ...ancestorsOf(project, ref.cls)].find((r) => r.cls.methods.some((m) => m.name === methodName));
    if (!owner) return;
    const method = owner.cls.methods.find((m) => m.name === methodName)!;
    out.set(call, { call, at: `${owner.file.relPath}:${method.line}`, body: method.body.trim().replace(/\s+/g, " ").slice(0, 300) });
    for (const m of maskStrings(method.body).matchAll(/(?<![\w.])(\w+)\s*\(/g)) add(className, m[1]!);
  };
  for (const v of values) for (const m of maskStrings(v.expr).matchAll(/(?<![\w.])([A-Z]\w*)\s*\.\s*(\w+)\s*\(/g)) add(m[1]!, m[2]!);
  return [...out.values()];
}
