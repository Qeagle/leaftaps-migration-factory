/**
 * migrate_test's converter: one legacy test -> playwright-bdd code in the target framework's own style.
 *
 * - The feature keeps the legacy Cucumber text of every page method it calls (the `@When("...")`
 *   annotations in legacy/), so it reads like the legacy feature files.
 * - Each step text has ONE step definition, shared by every test that uses it. A text an existing
 *   definition already matches is reused. A new one is written like the framework's hand-written
 *   steps: domain fixtures (`createLeadPage`), page-object locators, `expect` in the step.
 * - Missing pieces are ADDED to the files that should hold them (a locator on the page object, a
 *   fixture, a step definition, an import); a file that does not exist yet is created. Existing text
 *   is never changed or removed: every edit to an existing file is an insertion.
 *
 * Deterministic: no network, no guessing. It reads the legacy analysis and the target's source with the
 * TypeScript parser. What it cannot translate becomes `todo(...)`, which throws, so a gap never passes.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { type Effect, type LocatorRef, splitConcat, type ValueRef } from "../analyze/effects.js";
import type { Step, TestAnalysis } from "../analyze/test.js";
import type { Binding } from "../analyze/values.js";
import { type ClassInfo, TargetIndex } from "../compare/target.js";
import { LEGACY_VALUES } from "../compare/trace.js";

export class ConvertError extends Error {}

export interface FileChange {
  /** Relative to the target root, forward slashes. */
  path: string;
  action: "create" | "update";
  /** The whole file after the change. */
  content: string;
  /** update only: the file as it was read; writing refuses if it changed since. */
  original?: string;
  /** update only: the text inserted, in file order. */
  inserted: string[];
  /** What the change adds, one line each. */
  adds: string[];
}

export interface Conversion {
  feature: string;
  changes: FileChange[];
  /** Legacy step texts an existing step definition already handles. */
  reused: Array<{ step: string; definition: string }>;
  todos: string[];
  warnings: string[];
}

/** Where things live in the target framework (leaftaps-pw-framework conventions). */
const LAYOUT = {
  feature: (domain: string, slug: string) => `features/web/${domain}/${slug}.feature`,
  steps: (domain: string, base: string) => `steps/${domain}/${base}.steps.ts`,
  page: (domain: string, base: string) => `src/domains/${domain}/pages/${base}.page.ts`,
  fixture: (domain: string) => `src/domains/${domain}/${domain}.fixture.ts`,
  support: LEGACY_VALUES,
  state: "src/fixtures/scenario-state.ts",
  login: "I am logged in to LeafTaps",
};

/** Name fields on a Create page: a raw sheet value typed there must still be unique on the shared instance. */
const NAME_FIELD = /_(companyName|firstName|lastName)$/;
const VERB = /^(click|type|verify|select|enter|get|choose|read|set)(?=[A-Z_]|$)/;

/** Legacy `"$" + String.format(Locale.US, "%,.2f", Double.parseDouble(x))`: the amount as the View Lead page shows it. */
const USD = /^"\$"\s*\+\s*String\.format\((?:java\.util\.)?Locale\.US,\s*"%,\.2f",\s*Double\.parseDouble\((\w+)\)\)$/;
const usd = (amount: string) => `$${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "ViewLeadPage" -> "View Lead Page"; "LeadId" -> "Lead Id". */
const words = (name: string) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const q = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const lowerCamel = (s: string) => s.replace(/^[A-Z]+(?=[A-Z][a-z]|$)|^[A-Z]/, (m) => m.toLowerCase());
const kebab = (className: string) =>
  className
    .replace(/Page$/, "")
    .replace(/([a-z\d])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase() || "page";

// ---------------------------------------------------------------------------
// Insert-only file drafts
// ---------------------------------------------------------------------------

class Draft {
  private readonly inserts: Array<{ pos: number; text: string; seq: number }> = [];
  readonly adds: string[] = [];
  /** Body of a file this run creates. */
  body: string[] = [];

  constructor(
    readonly path: string,
    /** undefined: the file does not exist and will be created. */
    readonly original: string | undefined,
  ) {}

  get isNew(): boolean {
    return this.original === undefined;
  }

  insert(pos: number, text: string): void {
    this.inserts.push({ pos, text, seq: this.inserts.length });
  }

  change(): FileChange | undefined {
    if (this.isNew) {
      if (this.body.length === 0) return undefined;
      return { path: this.path, action: "create", content: `${this.body.join("\n").trimEnd()}\n`, inserted: [], adds: this.adds };
    }
    if (this.inserts.length === 0) return undefined;
    const sorted = [...this.inserts].sort((a, b) => a.pos - b.pos || a.seq - b.seq);
    let out = "";
    let at = 0;
    for (const i of sorted) {
      out += this.original!.slice(at, i.pos) + i.text;
      at = i.pos;
    }
    out += this.original!.slice(at);
    return { path: this.path, action: "update", content: out, original: this.original, inserted: sorted.map((i) => i.text.trim()), adds: this.adds };
  }
}

/** True when `after` is `before` with text inserted and nothing removed or changed. */
export function onlyInserts(before: string, after: string): boolean {
  let i = 0;
  for (let j = 0; j < after.length && i < before.length; j++) if (after[j] === before[i]) i++;
  return i === before.length;
}

/** Position of the start of the line that holds `pos` (inserting there keeps the closing brace's indentation). */
const lineStart = (text: string, pos: number) => text.lastIndexOf("\n", pos - 1) + 1;

/** Insert a member line before the closing brace of a block whose last char is at `closePos`. */
function insertBeforeClose(draft: Draft, closePos: number, lines: string): void {
  const text = draft.original!;
  const start = lineStart(text, closePos);
  if (text.slice(start, closePos).trim() === "") draft.insert(start, lines);
  else draft.insert(closePos, `\n${lines}`); // `{ ... }` on one line
}

/** Add named imports from `spec`, merging into an existing import of the same module. */
function ensureImports(draft: Draft, sf: ts.SourceFile | undefined, spec: string, names: string[], typeOnly = false): void {
  if (names.length === 0) return;
  if (!sf) return; // new files write their own imports
  const imports = sf.statements.filter(ts.isImportDeclaration);
  const same = imports.find((d) => ts.isStringLiteral(d.moduleSpecifier) && d.moduleSpecifier.text === spec && d.importClause?.namedBindings && ts.isNamedImports(d.importClause.namedBindings));
  if (same) {
    const bindings = same.importClause!.namedBindings as ts.NamedImports;
    const have = new Set(bindings.elements.map((e) => e.name.text));
    const missing = names.filter((n) => !have.has(n));
    if (missing.length === 0) return;
    const prefix = !typeOnly || same.importClause!.isTypeOnly ? "" : "type ";
    const last = bindings.elements.at(-1);
    draft.insert(last ? last.end : bindings.getStart(sf) + 1, `${last ? ", " : " "}${missing.map((n) => prefix + n).join(", ")}`);
    return;
  }
  const line = `import ${typeOnly ? "type " : ""}{ ${names.join(", ")} } from '${spec}';`;
  const last = imports.at(-1);
  draft.insert(last ? last.end : 0, last ? `\n${line}` : `${line}\n\n`);
}

// ---------------------------------------------------------------------------
// Locators
// ---------------------------------------------------------------------------

interface Loc {
  /** Identity used to find an existing field or method that targets the same element. */
  key: string;
  /** TypeScript for the locator, given the variable that holds the Page. */
  code: (page: string) => string;
  link: boolean;
}

function locatorOf(l: LocatorRef | undefined): Loc | string {
  if (!l) return "missing locator";
  const text = l.source === "literal" ? l.value : l.source === "i18n" ? l.values?.en : undefined;
  if (text === undefined) return `locator is not a fixed value (${l.source}${l.expr ? `: ${l.expr}` : ""})`;
  const loc = (key: string, code: (p: string) => string, link = false): Loc => ({ key, code, link });
  switch (l.by) {
    case "id":
      return /^[A-Za-z][\w-]*$/.test(text) ? loc(`css:#${text}`, (p) => `${p}.locator(${q(`#${text}`)})`) : loc(`css:[id="${text}"]`, (p) => `${p}.locator(${q(`[id="${text}"]`)})`);
    case "linkText":
      return loc(`link:${text}`, (p) => `${p}.getByRole('link', { name: ${q(text)}, exact: true })`, true);
    case "partialLinkText":
      return loc(`link~:${text}`, (p) => `${p}.getByRole('link', { name: ${q(text)} })`, true);
    // `.first()` matches Selenium's findElement, which takes the first of several.
    case "className":
      return loc(`css:.${text}`, (p) => `${p}.locator(${q(`.${text}`)}).first()`);
    case "name":
      return loc(`css:[name="${text}"]`, (p) => `${p}.locator(${q(`[name="${text}"]`)}).first()`);
    case "cssSelector":
    case "tagName":
      return loc(`css:${text}`, (p) => `${p}.locator(${q(text)}).first()`);
    case "xpath":
      return loc(`xpath:${text}`, (p) => `${p}.locator(${q(`xpath=${text}`)}).first()`);
    default:
      return `unsupported locator strategy ${l.by}`;
  }
}

/** The same identity for a locator already written in TypeScript: `page.locator('#x')`, `this.page.getByRole('link', { name })`. */
function keyOfExpression(e: ts.Expression): string | undefined {
  while (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e)) e = e.expression;
  if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression)) return undefined;
  const method = e.expression.name.text;
  if (method === "first" && e.arguments.length === 0) return keyOfExpression(e.expression.expression);
  const [a0, a1] = e.arguments;
  if (method === "locator" && a0 && ts.isStringLiteralLike(a0)) {
    const s = a0.text;
    if (s.startsWith("xpath=")) return `xpath:${s.slice(6)}`;
    const id = /^\[id="([A-Za-z][\w-]*)"\]$/.exec(s);
    return `css:${id ? `#${id[1]}` : s}`;
  }
  if (method === "getByRole" && a0 && ts.isStringLiteralLike(a0) && a0.text === "link" && a1 && ts.isObjectLiteralExpression(a1)) {
    // An existing link locator with or without `exact` is reused for a legacy linkText: it already works in the target.
    const name = a1.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === "name");
    return name && ts.isStringLiteralLike(name.initializer) ? `link:${name.initializer.text}` : undefined;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Page objects
// ---------------------------------------------------------------------------

interface PageObject {
  name: string;
  file: string;
  draft: Draft;
  sf?: ts.SourceFile;
  node?: ts.ClassDeclaration;
  /** locator key -> field name */
  fields: Map<string, string>;
  /** "click <key>" / "fill <key>" -> one-statement method that does exactly that */
  methods: Map<string, string>;
  members: Set<string>;
  fixture?: string;
  /** New class: fields to write. */
  newFields: Array<{ name: string; code: string }>;
  legacy: string;
}

function readMembers(po: PageObject): void {
  const node = po.node!;
  const fieldOf = (e: ts.Expression): string | undefined => {
    if (ts.isPropertyAccessExpression(e) && e.expression.kind === ts.SyntaxKind.ThisKeyword) {
      const name = e.name.text;
      return [...po.fields].find(([, f]) => f === name)?.[0];
    }
    return keyOfExpression(e);
  };
  for (const m of node.members) {
    const name = m.name && (ts.isIdentifier(m.name) || ts.isPrivateIdentifier(m.name)) ? m.name.text : undefined;
    if (name) po.members.add(name);
    if (ts.isPropertyDeclaration(m) && name && m.initializer) {
      const key = keyOfExpression(m.initializer);
      if (key && !po.fields.has(key)) po.fields.set(key, name);
    }
    if (ts.isConstructorDeclaration(m)) {
      for (const s of m.body?.statements ?? []) {
        if (!ts.isExpressionStatement(s) || !ts.isBinaryExpression(s.expression)) continue;
        const { left, right, operatorToken } = s.expression;
        if (operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isPropertyAccessExpression(left) || left.expression.kind !== ts.SyntaxKind.ThisKeyword) continue;
        const key = keyOfExpression(right);
        if (key && !po.fields.has(key)) po.fields.set(key, left.name.text);
      }
    }
  }
  // Methods that are exactly one click or one fill of their only parameter.
  for (const m of node.members) {
    if (!ts.isMethodDeclaration(m) || !m.body || !ts.isIdentifier(m.name) || m.body.statements.length !== 1) continue;
    const s = m.body.statements[0]!;
    if (!ts.isExpressionStatement(s)) continue;
    let call = s.expression;
    if (ts.isAwaitExpression(call)) call = call.expression;
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) continue;
    const op = call.expression.name.text;
    const key = fieldOf(call.expression.expression);
    if (!key) continue;
    if (op === "click" && m.parameters.length === 0 && call.arguments.length === 0) po.methods.set(`click ${key}`, m.name.text);
    const p = m.parameters[0];
    const a = call.arguments[0];
    if (op === "fill" && m.parameters.length === 1 && p && ts.isIdentifier(p.name) && a && ts.isIdentifier(a) && a.text === p.name.text) po.methods.set(`fill ${key}`, m.name.text);
  }
}

function legacyTags(node: ts.ClassDeclaration): string[] {
  return ts
    .getJSDocTags(node)
    .filter((t) => t.tagName.text === "legacy")
    .flatMap((t) => (typeof t.comment === "string" ? t.comment : ts.getTextOfJSDocComment(t.comment) ?? "").split(/[\s,]+/))
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// The conversion
// ---------------------------------------------------------------------------

export function convertTest(analysis: TestAnalysis, targetDir: string): Conversion {
  const { id } = analysis.test;
  if (!/^TC\d+$/.test(id)) throw new ConvertError(`${analysis.test.class} has no TCnnn id.`);
  if (analysis.test_methods.length !== 1) throw new ConvertError(`${id} has ${analysis.test_methods.length} @Test methods; only one is supported.`);
  if (analysis.data?.rows_truncated) throw new ConvertError(`${id} has more data rows than the analysis returns.`);
  if (analysis.data && !analysis.data.rows?.length) throw new ConvertError(`${id}: no data rows could be read from ${analysis.data.file ?? "its data source"}.`);
  if (analysis.steps.length === 0) throw new ConvertError(`${id}: no page-object steps were found.`);

  const params = analysis.data?.param_to_column?.map((p) => p.param) ?? [];
  const secret = params.find((p) => /pass|secret|token/i.test(p));
  if (secret) throw new ConvertError(`${id} takes "${secret}" from its data sheet; secrets are not copied into code.`);
  const rows = analysis.data?.rows ?? [];

  const domain = (analysis.metadata.nodes ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "leads";
  const slug = id.toLowerCase().replace("tc", "tc-");
  const index = new TargetIndex(targetDir);
  const root = index.root;

  const todos: string[] = [];
  const warnings: string[] = [];
  const reused: Conversion["reused"] = [];
  const todo = (what: string): string => {
    const text = oneLine(what);
    if (!todos.includes(text)) todos.push(text);
    return `todo(${q(text)})`;
  };

  // --- drafts -----------------------------------------------------------------------------------
  const drafts = new Map<string, Draft>();
  const sources = new Map<string, ts.SourceFile>();
  const draft = (rel: string): Draft => {
    let d = drafts.get(rel);
    if (!d) {
      const abs = path.join(root, rel);
      const original = existsSync(abs) ? readFileSync(abs, "utf8") : undefined;
      d = new Draft(rel, original);
      if (original !== undefined) sources.set(rel, ts.createSourceFile(rel, original, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
      drafts.set(rel, d);
    }
    return d;
  };

  // --- page objects -----------------------------------------------------------------------------
  const allClasses = (): ClassInfo[] => {
    const out: ClassInfo[] = [];
    for (const file of index.parsedFiles()) {
      if (!file.startsWith("src/")) continue;
      for (const s of index.source(file)?.statements ?? []) if (ts.isClassDeclaration(s) && s.name) out.push({ name: s.name.text, file, node: s });
    }
    return out;
  };
  const fixtureOf = (cls: { name: string; file: string }): string | undefined =>
    [...index.fixtures].find(([, list]) => list.some((c) => c.name === cls.name && c.file === cls.file))?.[0];

  const pages = new Map<string, PageObject>();
  const pageFor = (legacy: string): PageObject => {
    const known = pages.get(legacy);
    if (known) return known;
    const classes = allClasses();
    const found =
      classes.find((c) => legacyTags(c.node).includes(legacy)) ??
      classes.find((c) => c.name === legacy && c.file.startsWith(`src/domains/${domain}/`)) ??
      classes.find((c) => c.name === legacy);
    let po: PageObject;
    if (found) {
      const d = draft(found.file);
      const sf = sources.get(found.file)!;
      const node = sf.statements.find((s): s is ts.ClassDeclaration => ts.isClassDeclaration(s) && s.name?.text === found.name)!;
      po = { name: found.name, file: found.file, draft: d, sf, node, fields: new Map(), methods: new Map(), members: new Set(), newFields: [], legacy };
      readMembers(po);
      po.fixture = fixtureOf(found);
    } else {
      const file = LAYOUT.page(domain, kebab(legacy));
      const reusedFile = [...pages.values()].find((p) => p.file === file);
      if (reusedFile) return reusedFile;
      po = { name: legacy, file, draft: draft(file), fields: new Map(), methods: new Map(), members: new Set(["page"]), newFields: [], legacy };
      if (!po.draft.isNew) throw new ConvertError(`${file} exists but has no class ${legacy}; add \`@legacy ${legacy}\` to the class that stands for it.`);
    }
    // Every legacy page that maps to the same class shares one PageObject.
    const same = [...pages.values()].find((p) => p.file === po.file && p.name === po.name);
    if (same) po = same;
    pages.set(legacy, po);
    return po;
  };

  /** A field for this locator on the page object: an existing one, or one this run adds. */
  const fieldFor = (po: PageObject, loc: Loc, hint: string): string => {
    const have = po.fields.get(loc.key);
    if (have) return have;
    let base = lowerCamel(hint.replace(VERB, "")) || "element";
    if (loc.link && !/Link$/.test(base)) base += "Link";
    let name = base;
    for (let n = 2; po.members.has(name); n++) name = `${base}${n}`;
    po.members.add(name);
    po.fields.set(loc.key, name);
    if (po.draft.isNew) {
      po.newFields.push({ name, code: loc.code("page") });
    } else {
      addField(po, name, loc);
    }
    po.draft.adds.push(`${po.name}.${name}`);
    return name;
  };

  const addField = (po: PageObject, name: string, loc: Loc): void => {
    const d = po.draft;
    const sf = po.sf!;
    const node = po.node!;
    const ctor = node.members.find(ts.isConstructorDeclaration);
    const pageParam = ctor?.parameters[0]?.name;
    if (!ctor?.body || !pageParam || !ts.isIdentifier(pageParam)) {
      throw new ConvertError(`${po.file}: ${po.name} needs a constructor that takes the Page, to add ${name}.`);
    }
    // Declaration after the last field, or at the top of the class body.
    const fields = node.members.filter(ts.isPropertyDeclaration);
    const lastField = fields.at(-1);
    if (lastField) d.insert(lastField.end, `\n  readonly ${name}: Locator;`);
    else d.insert(node.members.pos, `\n  readonly ${name}: Locator;\n`);
    // Assignment at the end of the constructor body.
    const body = ctor.body;
    const assign = `    this.${name} = ${loc.code(pageParam.text)};\n`;
    if (body.statements.length === 0 && d.original!.slice(body.getStart(sf), body.end).replace(/\s/g, "") === "{}") {
      d.insert(body.getStart(sf) + 1, `\n${assign}  `);
    } else insertBeforeClose(d, body.end - 1, assign);
    ensureImports(d, sf, "@playwright/test", ["Locator"], true);
  };

  /** The fixture that provides the page object; added to the domain fixture file when there is none. */
  const fixtureFor = (po: PageObject): string => {
    if (po.fixture) return po.fixture;
    const name = lowerCamel(po.name);
    po.fixture = name;
    const rel = LAYOUT.fixture(domain);
    const d = draft(rel);
    const sf = sources.get(rel);
    if (!sf) throw new ConvertError(`${rel} does not exist; it should register the ${domain} page-object fixtures.`);
    const iface = sf.statements.find(ts.isInterfaceDeclaration);
    let extendObj: ts.ObjectLiteralExpression | undefined;
    const visit = (n: ts.Node): void => {
      if (!extendObj && ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "extend" && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) extendObj = n.arguments[0];
      ts.forEachChild(n, visit);
    };
    visit(sf);
    if (!iface || !extendObj) throw new ConvertError(`${rel}: expected an interface of fixtures and a \`.extend({ ... })\` call.`);
    let spec = path.posix.relative(path.posix.dirname(rel), po.file).replace(/\.ts$/, "");
    if (!spec.startsWith(".")) spec = `./${spec}`;
    ensureImports(d, sf, spec, [po.name]);
    insertBeforeClose(d, iface.end - 1, `  ${name}: ${po.name};\n`);
    const last = extendObj.properties.at(-1);
    const text = d.original!;
    if (last && text.slice(last.end, extendObj.end - 1).trim() === "") d.insert(last.end, ",");
    insertBeforeClose(d, extendObj.end - 1, `  ${name}: async ({ page }, use) => {\n    await use(new ${po.name}(page));\n  },\n`);
    d.adds.push(`fixture ${name}`);
    return name;
  };

  // --- step text ------------------------------------------------------------------------------
  /**
   * How a value appears in a Gherkin line, and how a "Type..." step must treat it. `<col>` is an Examples
   * column; `{name}` is a value an earlier step saved or made (a lead id, a phone number), which valueOf
   * fills in at run time. Kinds of/email/phone are made unique when typed, like legacy UniqueData.of/email/phone.
   */
  type ArgKind = "plain" | "of" | "email" | "phone";
  type Arg = { text: string; sample: string; kind: ArgKind };
  const columns: Array<{ name: string; values: string[] }> = [];
  const column = (name: string, values: string[]): Arg => {
    if (!columns.some((c) => c.name === name)) columns.push({ name, values });
    return { text: `<${name}>`, sample: values[0] ?? "", kind: "plain" };
  };
  const sheetColumn = (param: string): Arg | undefined => {
    const i = params.indexOf(param);
    return i < 0 ? undefined : column(param, rows.map((r) => r[i] ?? ""));
  };
  /** The name a getter's value is saved under when the test does not name it: getLeadId -> leadId. */
  const savedName = (getter: string): string => lowerCamel(getter.replace(/^get/, ""));
  const token = (name: string): Arg => ({ text: `{${name}}`, sample: `{${name}}`, kind: "plain" });

  /** A Java expression the test builds a value with, as Gherkin text; undefined when no rule covers it. */
  const renderExpr = (expr: string, name: string | undefined, inside = false): Arg | undefined => {
    const e = expr.trim();
    let m: RegExpExecArray | null;
    if ((m = /^UniqueData\.(of|email)\((\w+)\)$/.exec(e))) {
      const col = sheetColumn(m[2]!);
      if (!col) return undefined;
      // Inside a `+`, the value must already be unique (an earlier step typed it): {…} looks it up.
      return inside ? { text: `{${col.text}}`, sample: `{${col.sample}}`, kind: "plain" } : { ...col, kind: m[1] as "of" | "email" };
    }
    if (/^UniqueData\.phone\(\)$/.test(e)) return { ...token(name ?? "phone"), kind: inside ? "plain" : "phone" };
    if ((m = /^\w+\.(get\w+)\(\)$/.exec(e))) return token(name ?? savedName(m[1]!));
    if ((m = USD.exec(e))) {
      const i = params.indexOf(m[1]!);
      return i < 0 ? undefined : column(name ?? `${m[1]}Shown`, rows.map((r) => usd(r[i] ?? "")));
    }
    if (inside) return undefined;
    // A `+` of literals, sheet values, values the test built, and getters (`newCompany + " (" + leadId + ")"`).
    const parts = splitConcat(e);
    if (parts.length < 2) return undefined;
    let text = "";
    let sample = "";
    for (const part of parts) {
      const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(part);
      let a: Arg | undefined;
      if (lit) {
        const v = lit[1]!.replace(/\\(.)/g, "$1");
        a = { text: v, sample: v, kind: "plain" };
      } else if (/^\w+$/.test(part)) {
        const built = analysis.test_values.find((v) => v.name === part);
        a = built ? renderExpr(built.expr, built.name, true) : sheetColumn(part);
      } else a = renderExpr(part, undefined, true);
      if (!a) return undefined;
      text += a.text;
      sample += a.sample;
    }
    return { text, sample, kind: "plain" };
  };

  /** How a page-method argument appears in the Gherkin line. */
  const argOf = (step: Step, p: { name: string; bound?: Binding }): Arg => {
    const b = p.bound;
    const gap = (why: string): Arg => {
      todo(`${step.page}.${step.method}: ${p.name} ${why}`);
      return { text: `<${p.name}>`, sample: "", kind: "plain" };
    };
    if (!b) return gap("is not passed by the test");
    switch (b.kind) {
      case "literal":
        return { text: b.value, sample: b.value, kind: "plain" };
      case "test-param":
        return sheetColumn(b.name) ?? gap(`comes from test parameter ${b.name}, which has no data column`);
      case "computed":
        return renderExpr(b.expr, b.name) ?? gap(`is ${b.name} = ${b.expr} (legacy line ${b.line}); no rule covers this expression yet`);
      default:
        return renderExpr(b.expr, undefined) ?? gap(`is the expression ${b.expr}; no rule covers it yet`);
    }
  };

  /** Legacy pattern + arguments -> the Gherkin text, and the pattern for a new step definition. */
  const renderStep = (step: Step, args: Arg[]): { text: string; sample: string; pattern: string } | string => {
    const raw = step.step_text!.pattern;
    const isRegex = raw.startsWith("^") || raw.endsWith("$");
    let text = "";
    let sample = "";
    let n = 0;
    if (isRegex) {
      const body = raw.replace(/^\^/, "").replace(/\$$/, "");
      for (let i = 0; i < body.length; i++) {
        const c = body[i]!;
        if (c === "\\" && i + 1 < body.length) {
          text += body[i + 1];
          sample += body[++i];
        } else if (c === "(" && body[i + 1] !== "?") {
          let depth = 1;
          let j = i + 1;
          for (; j < body.length && depth > 0; j++) {
            if (body[j] === "\\") j++;
            else if (body[j] === "(") depth++;
            else if (body[j] === ")") depth--;
          }
          const a = args[n++];
          if (!a) return `the step text has more captures than ${step.method} has parameters`;
          text += a.text;
          sample += a.sample;
          i = j - 1;
        } else if (/[.*+?[\]{}|()]/.test(c)) return `the step text uses regex syntax that has no single Gherkin form: ${raw}`;
        else {
          text += c;
          sample += c;
        }
      }
      return n === args.length ? { text, sample, pattern: `^${body}$` } : `${step.method} has ${args.length} parameter(s) but its step text captures ${n}`;
    }
    // Cucumber expression: {string} is quoted in Gherkin, other parameters are written as they are.
    for (const part of raw.split(/(\{[^}]*\})/)) {
      const param = /^\{([^}]*)\}$/.exec(part);
      if (param) {
        const a = args[n++];
        if (!a) return `the step text has more parameters than ${step.method}`;
        text += param[1] === "string" ? `"${a.text}"` : a.text;
        sample += param[1] === "string" ? `"${a.sample}"` : a.sample;
      } else {
        const plain = part.replace(/\([^)]*\)/g, "").replace(/(\w+)\/\w+/g, "$1");
        text += plain;
        sample += plain;
      }
    }
    return n === args.length ? { text, sample, pattern: raw } : `${step.method} has ${args.length} parameter(s) but its step text has ${n}`;
  };

  const lines: Array<{ kind: "Given" | "When" | "Then"; text: string }> = [];

  // --- step definitions -------------------------------------------------------------------------
  interface StepFile {
    draft: Draft;
    sf?: ts.SourceFile;
    blocks: string[];
    bdd: Set<string>;
    expect: boolean;
    support: Set<string>;
  }
  const stepFiles = new Map<string, StepFile>();
  const stepFile = (rel: string): StepFile => {
    let f = stepFiles.get(rel);
    if (!f) {
      f = { draft: draft(rel), sf: sources.get(rel), blocks: [], bdd: new Set(), expect: false, support: new Set() };
      stepFiles.set(rel, f);
    }
    return f;
  };
  const generated = new Map<string, string>(); // pattern -> step file
  let usesValues = false;

  /** The body of a new step definition, from the legacy page method's effects. */
  const defineStep = (step: Step, pattern: string, kinds: ReadonlyMap<string, ArgKind>): void => {
    const po = pageFor(step.page);
    const fixtures: string[] = [];
    const support = new Set<string>();
    let needsPage = false;
    let usesExpect = false;
    const used = new Set<string>();
    const fx = (): string => {
      const name = fixtureFor(po);
      if (!fixtures.includes(name)) fixtures.push(name);
      return name;
    };
    const value = (ref: ValueRef | undefined, mode: "type" | "check", what: string, locatorId?: string): string => {
      if (ref?.source === "literal") return q(ref.value!);
      if (ref?.source === "i18n" && ref.values?.en !== undefined) return q(ref.values.en);
      if (ref?.source === "param" && ref.name) {
        used.add(ref.name);
        const kind = kinds.get(ref.name) ?? "plain";
        const rawName = mode === "type" && kind === "plain" && /^Create/.test(step.page) && NAME_FIELD.test(locatorId ?? "");
        if (rawName) {
          warnings.push(`${step.page}.${step.method}: legacy types the sheet value as it is; the step makes it unique (DATA_PREFIX + value + suffix) for the shared instance.`);
        }
        // Typing makes a value unique the way the legacy test did (UniqueData.of/email/phone); anything else is looked up.
        const fn = mode !== "type" ? "valueOf" : rawName || kind === "of" ? "uniqueValue" : kind === "email" ? "uniqueEmail" : kind === "phone" ? "uniquePhone" : "valueOf";
        support.add(fn);
        const base = `${fn}(ctx, ${ref.name})`;
        if (!ref.transform) return base;
        if (ref.transform === ".trim()") return `${base}.trim()`;
        return todo(`${step.page}.${step.method}: ${ref.transform} on ${ref.name}`);
      }
      return todo(`${what} in ${step.page}.${step.method} cannot be resolved${ref?.expr ? `: ${ref.expr}` : ""}`);
    };
    const body: string[] = [];
    /** A locator built at run time from the method's own parameters (`By.linkText(email)`, `"//div[.='" + x + "']"`). */
    const runtimeLocator = (l: LocatorRef): string => {
      if (l.source === "param" && l.name && !l.transform) {
        used.add(l.name);
        const v = `valueOf(ctx, ${l.name})`;
        if (l.by === "linkText") return `page.getByRole('link', { name: ${v}, exact: true })`;
        if (l.by === "partialLinkText") return `page.getByRole('link', { name: ${v} })`;
        if (l.by === "id") return `page.locator(\`[id="\${${v}}"]\`)`;
        return "";
      }
      if (l.source !== "dynamic" || !l.expr || l.expr.endsWith("...")) return "";
      const names = new Set(step.params.map((p) => p.name));
      let template = "";
      for (const part of splitConcat(l.expr)) {
        const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(part);
        if (lit) template += lit[1]!.replace(/\\(.)/g, "$1").replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
        else if (names.has(part)) {
          used.add(part);
          template += `\${valueOf(ctx, ${part})}`;
        } else return "";
      }
      if (l.by === "xpath") return `page.locator(\`xpath=${template}\`).first()`;
      if (l.by === "cssSelector") return `page.locator(\`${template}\`).first()`;
      return "";
    };
    /** The element an effect acts on: a page-object field or one-line method, or a locator built at run time. */
    const element = (l: LocatorRef | undefined, op: string): { code?: string; method?: string; error?: string } => {
      if (l && (l.source === "param" || l.source === "dynamic")) {
        const code = runtimeLocator(l);
        if (!code) return { error: `${step.page}.${step.method}: locator is built at run time from ${l.expr ?? l.name ?? "a value"}, and no rule covers it yet` };
        needsPage = true;
        support.add("valueOf");
        warnings.push(`${step.page}.${step.method}: its locator is built from a value at run time (${code}); check it on the live site.`);
        return { code };
      }
      const loc = locatorOf(l);
      if (typeof loc === "string") return { error: `${step.page}.${step.method}: ${loc}` };
      const method = po.methods.get(`${op} ${loc.key}`);
      if (method) return { method: `${fx()}.${method}` };
      return { code: `${fx()}.${fieldFor(po, loc, step.method)}` };
    };
    for (const e of step.effects as Effect[]) {
      switch (e.op) {
        case "click": {
          const el = element(e.locator, "click");
          if (el.error) body.push(`${todo(el.error)};`);
          else body.push(el.method ? `await ${el.method}();` : `await ${el.code}.click();`);
          break;
        }
        case "type": {
          const el = element(e.locator, "fill");
          const v = value(e.value, "type", "typed value", e.locator?.value);
          if (el.error) body.push(`${todo(el.error)};`);
          else body.push(el.method ? `await ${el.method}(${v});` : `await ${el.code}.fill(${v});`);
          break;
        }
        case "select": {
          if (e.wrapper !== "selectDropDownUsingVisibleText") {
            body.push(`${todo(`${e.wrapper} in ${step.page}.${step.method}`)};`);
            break;
          }
          const el = element(e.locator, "select");
          const v = value(e.value, "check", "option");
          body.push(el.error ? `${todo(el.error)};` : `await ${el.code}.selectOption({ label: ${v} });`);
          break;
        }
        case "assert": {
          if (e.intent === "title" && e.match === "exact") {
            needsPage = usesExpect = true;
            body.push(`await expect(page).toHaveTitle(${value(e.expected, "check", "expected title")});`);
          } else if ((e.intent === "text" && e.match) || e.intent === "displayed" || (e.intent === "attribute" && e.match === "exact" && e.attribute)) {
            const el = element(e.locator, "assert");
            if (el.error) {
              body.push(`${todo(el.error)};`);
              break;
            }
            usesExpect = true;
            const target = el.code!;
            if (e.intent === "displayed") body.push(`await expect(${target}).toBeVisible();`);
            else if (e.intent === "attribute") {
              // verifyExactAttribute: the value attribute of a field is what toHaveValue checks.
              const v = value(e.expected, "check", "expected attribute value");
              body.push(e.attribute === "value" ? `await expect(${target}).toHaveValue(${v});` : `await expect(${target}).toHaveAttribute(${q(e.attribute!)}, ${v});`);
            } else body.push(`await expect(${target}).${e.match === "exact" ? "toHaveText" : "toContainText"}(${value(e.expected, "check", "expected text")});`);
          } else body.push(`${todo(`assertion ${e.wrapper} in ${step.page}.${step.method}`)};`);
          break;
        }
        case "dropdown":
        case "locate":
        case "wait":
        case "sleep":
          break; // Playwright locators and assertions wait on their own; select/assert cover the element
        default:
          body.push(`${todo(`${e.op} in ${step.page}.${step.method} (legacy line ${e.line})`)};`);
      }
    }
    if (body.length === 0) body.push(`${todo(`${step.page}.${step.method} has no effect the analyzer recognises (${step.defined_at})`)};`);
    if (body.some((l) => l.startsWith("todo("))) support.add("todo");
    if ([...support].some((s) => s !== "todo")) usesValues = true;

    const verifies = step.effects.some((e) => e.op === "assert");
    const keyword = verifies ? "Then" : "When";
    const fixtureNames = [...fixtures, ...([...support].some((s) => s !== "todo") ? ["ctx"] : []), ...(needsPage ? ["page"] : [])];
    // playwright-bdd wants the fixtures object plus one argument per capture; a capture the body
    // never reads is `_`-prefixed (the target has noUnusedParameters).
    const captures = step.params.map((p) => `, ${used.has(p.name) ? p.name : `_${p.name}`}: string`).join("");
    const head = `async ({${fixtureNames.length > 0 ? ` ${fixtureNames.join(", ")} ` : ""}}${captures})`;
    addStepBlock(kebab(po.name), `${step.page}.${step.method} (${step.defined_at})`, keyword, pattern, head, body, support, usesExpect);
  };

  /** One step definition, appended to the step file of the page object it drives. */
  const addStepBlock = (file: string, origin: string, keyword: string, pattern: string, head: string, body: string[], support: Set<string>, usesExpect: boolean): void => {
    const patternCode = pattern.startsWith("^") ? `/${pattern.replace(/(?<!\\)\//g, "\\/")}/` : q(pattern);
    const rel = LAYOUT.steps(domain, file);
    const f = stepFile(rel);
    f.bdd.add(keyword);
    if (usesExpect) f.expect = true;
    for (const s of support) f.support.add(s);
    f.blocks.push([`// Legacy ${origin}`, `${keyword}(${patternCode}, ${head} => {`, ...body.map((l) => `  ${l}`), "});"].join("\n"));
    f.draft.adds.push(`step "${pattern}"`);
    generated.set(pattern, rel);
  };

  /**
   * A legacy getter (`String leadId = view.getLeadId()`) has no step text: the step is
   * "Save lead id in View Lead Page as {leadId}", and later steps refer to the value as {leadId}.
   * It reuses the target page object's own method (`leadId()` or `getLeadId()`); without one it is a todo.
   */
  const saveStep = (step: Step): string => {
    const named = analysis.test_values.find((v) => v.line === step.line && new RegExp(`^\\w+\\.${step.method}\\(\\)$`).test(v.expr));
    const name = named?.name ?? savedName(step.method);
    const thing = words(step.method.replace(/^get/, "")).toLowerCase();
    const where = words(step.page);
    const text = `Save ${thing} in ${where} as {${name}}`;
    const pattern = `^Save ${escapeRe(thing)} in ${escapeRe(where)} as \\{(\\w+)\\}$`;
    const existing = index.stepDefs.find((d) => d.regex.test(text));
    if (existing) {
      reused.push({ step: text, definition: `${existing.file}:${existing.line}` });
      return text;
    }
    if (generated.has(pattern)) return text;
    const po = pageFor(step.page);
    const own = [savedName(step.method), step.method].find((m) => po.node?.members.some((x) => ts.isMethodDeclaration(x) && ts.isIdentifier(x.name) && x.name.text === m));
    usesValues = true;
    if (own) {
      const fixture = fixtureFor(po);
      addStepBlock(kebab(po.name), `${step.page}.${step.method} (${step.defined_at})`, "When", pattern, `async ({ ${fixture}, ctx }, name: string)`, [`saveValue(ctx, name, await ${fixture}.${own}());`], new Set(["saveValue"]), false);
    } else {
      const what = todo(`add a method to ${po.name} that returns what legacy ${step.page}.${step.method} returns (${step.defined_at}), then save it with saveValue`);
      addStepBlock(kebab(po.name), `${step.page}.${step.method} (${step.defined_at})`, "When", pattern, "async ({}, _name: string)", [`${what};`], new Set(["todo"]), false);
    }
    return text;
  };

  /**
   * An effect written in the test method itself, not in a page object. `Assert.assertEquals/assertNotEquals`
   * on values becomes "Check that … equals/differs from …"; anything else becomes a step that fails, so a
   * check the converter cannot translate never disappears from the scenario.
   */
  const directStep = (e: Effect): string => {
    const where = `${analysis.test.file}:${e.line}`;
    if (e.op === "assert" && e.intent === "testng" && /^Assert\.assert(Not)?Equals$/.test(e.wrapper) && e.args && e.args.length >= 2) {
      const operand = (arg: string): Arg | undefined => {
        const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(arg.trim());
        if (lit) return { text: lit[1]!, sample: lit[1]!, kind: "plain" };
        const built = analysis.test_values.find((v) => v.name === arg.trim());
        return built ? renderExpr(built.expr, built.name) : sheetColumn(arg.trim());
      };
      const [a, b] = [operand(e.args[0]!), operand(e.args[1]!)];
      const message = e.args[2] ? /^"((?:[^"\\]|\\.)*)"$/.exec(e.args[2].trim())?.[1] : undefined;
      if (a && b) {
        const differs = e.wrapper.includes("Not");
        const verb = differs ? "differs from" : "equals";
        const text = `Check that ${a.text} ${verb} ${b.text}`;
        const pattern = `^Check that (.*) ${verb} (.*)$`;
        const existing = index.stepDefs.find((d) => d.regex.test(`Check that ${a.sample} ${verb} ${b.sample}`));
        if (existing) reused.push({ step: text, definition: `${existing.file}:${existing.line}` });
        else if (!generated.has(pattern)) {
          usesValues = true;
          const matcher = `${differs ? ".not" : ""}.toBe(valueOf(ctx, expected))`;
          addStepBlock("legacy-checks", `${e.wrapper} in ${where}`, "Then", pattern, "async ({ ctx }, actual: string, expected: string)", [`expect(valueOf(ctx, actual)${message ? `, ${q(message)}` : ""})${matcher};`], new Set(["valueOf"]), true);
        }
        return text;
      }
    }
    const what = todo(`${e.op === "assert" ? e.wrapper : e.op} written in the test method at ${where} is not translated`);
    const text = `${id} legacy line ${e.line} is not translated`;
    addStepBlock("legacy-checks", where, "Then", text, "async ({})", [`${what};`], new Set(["todo"]), false);
    return text;
  };
  const direct = [...analysis.direct_effects].filter((e) => e.op !== "wait" && e.op !== "sleep").sort((x, y) => x.line - y.line);
  const flushDirect = (beforeLine: number): void => {
    while (direct.length > 0 && direct[0]!.line < beforeLine) lines.push({ kind: "Then", text: directStep(direct.shift()!) });
  };

  // --- walk the legacy steps ------------------------------------------------------------------
  const login = index.stepDefs.find((d) => d.regex.test(LAYOUT.login));
  if (login) reused.push({ step: LAYOUT.login, definition: `${login.file}:${login.line}` });
  else warnings.push(`No step definition matches "${LAYOUT.login}"; the login step is left for you to define.`);
  lines.push({ kind: "Given", text: LAYOUT.login });

  let navigating = true;
  for (const step of analysis.steps) {
    flushDirect(step.line);
    const verifies = step.effects.some((e) => e.op === "assert");
    const clickOnly = step.effects.length > 0 && step.effects.every((e) => e.op === "click" || e.op === "locate" || e.op === "wait" || e.op === "sleep");
    if (!clickOnly) navigating = false;
    const kind = verifies ? "Then" : navigating ? "Given" : "When";

    if (!step.step_text && /^get[A-Z]/.test(step.method) && step.params.length === 0 && step.returns === "String") {
      lines.push({ kind: lines.at(-1)?.kind ?? "When", text: saveStep(step) });
      continue;
    }
    if (!step.step_text) {
      // Still one line and one definition, so bddgen succeeds and only this scenario fails, loudly.
      const text = `${step.page}.${step.method} has no legacy step text`;
      const what = todo(`${step.page}.${step.method}(${step.args}) has no Cucumber step text in the legacy project; give it one and translate it (${step.defined_at})`);
      lines.push({ kind, text });
      if (!generated.has(text) && !index.stepDefs.some((d) => d.regex.test(text))) {
        addStepBlock(kebab(pageFor(step.page).name), `${step.page}.${step.method} (${step.defined_at})`, verifies ? "Then" : "When", text, "async ({})", [`${what};`], new Set(["todo"]), false);
      }
      continue;
    }
    const args = step.params.map((p) => argOf(step, p));
    const rendered = renderStep(step, args);
    if (typeof rendered === "string") {
      todo(`${step.page}.${step.method}: ${rendered}`);
      lines.push({ kind, text: step.step_text.pattern });
      continue;
    }
    lines.push({ kind, text: rendered.text });
    const existing = index.stepDefs.filter((d) => d.regex.test(rendered.sample));
    if (existing.length > 0) {
      if (existing.length > 1) warnings.push(`"${rendered.text}" matches ${existing.length} step definitions (${existing.map((d) => `${d.file}:${d.line}`).join(", ")}); playwright-bdd will report it as ambiguous.`);
      reused.push({ step: rendered.text, definition: `${existing[0]!.file}:${existing[0]!.line}` });
      continue;
    }
    if (generated.has(rendered.pattern)) continue;
    defineStep(step, rendered.pattern, new Map(step.params.map((p, i) => [p.name, args[i]!.kind])));
  }
  flushDirect(Number.POSITIVE_INFINITY);

  // A new step definition must not also match a step an existing scenario already uses.
  for (const [pattern] of generated) {
    const re = pattern.startsWith("^") ? new RegExp(pattern) : undefined;
    if (!re) continue;
    for (const d of index.stepDefs) if (re.test(d.pattern)) warnings.push(`The new step /${pattern}/ also matches the existing step "${d.pattern}" (${d.file}:${d.line}).`);
  }

  // --- write the step files ---------------------------------------------------------------------
  for (const [rel, f] of stepFiles) {
    if (f.blocks.length === 0) continue;
    const support = [...f.support].sort();
    if (f.draft.isNew) {
      f.draft.body = [
        ...(f.expect ? ["import { expect } from '@playwright/test';"] : []),
        `import { ${[...f.bdd].sort().join(", ")} } from '../bdd';`,
        ...(support.length ? [`import { ${support.join(", ")} } from '../support/legacy-values';`] : []),
        "",
        ...f.blocks.flatMap((b) => [b, ""]),
      ];
    } else {
      const sf = f.sf!;
      if (f.expect) ensureImports(f.draft, sf, "@playwright/test", ["expect"]);
      ensureImports(f.draft, sf, "../bdd", [...f.bdd].sort());
      ensureImports(f.draft, sf, "../support/legacy-values", support);
      const text = f.draft.original!;
      f.draft.insert(text.length, `${text.endsWith("\n") ? "" : "\n"}\n${f.blocks.join("\n\n")}\n`);
    }
  }

  // --- new page-object classes --------------------------------------------------------------------
  for (const po of new Set(pages.values())) {
    if (!po.draft.isNew || po.newFields.length === 0) continue;
    const legacyNames = [...pages].filter(([, p]) => p === po).map(([l]) => l);
    po.draft.body = [
      "import type { Locator, Page } from '@playwright/test';",
      "",
      "/**",
      ` * Legacy ${legacyNames.join(", ")}, added by migrate_test.`,
      ` * @legacy ${legacyNames.join(" ")}`,
      " */",
      `export class ${po.name} {`,
      ...po.newFields.map((f) => `  readonly ${f.name}: Locator;`),
      "",
      "  constructor(page: Page) {",
      ...po.newFields.map((f) => `    this.${f.name} = ${f.code};`),
      "  }",
      "}",
    ];
  }

  // --- shared support: unique sheet values, todo() -----------------------------------------------
  const needSupport = [...stepFiles.values()].some((f) => f.support.size > 0);
  if (needSupport) {
    const d = draft(LAYOUT.support);
    if (d.isNew) {
      d.body = SUPPORT_FILE;
      d.adds.push("uniqueValue, uniqueEmail, uniquePhone, saveValue, valueOf, todo");
    } else if (!d.original!.includes(SUPPORT_VERSION)) {
      throw new ConvertError(`${LAYOUT.support} was written by an older migrate_test and lacks what new steps need; replace it with the current version (SUPPORT_FILE in src/migrate/convert.ts), then convert again.`);
    }
  }
  if (usesValues) {
    const d = draft(LAYOUT.state);
    const sf = sources.get(LAYOUT.state);
    const iface = sf?.statements.find((s): s is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(s) && s.name.text === "ScenarioState");
    if (!iface) throw new ConvertError(`${LAYOUT.state} has no ScenarioState interface for the unique sheet values.`);
    if (!iface.members.some((m) => m.name && ts.isIdentifier(m.name) && m.name.text === "uniqueValues")) {
      insertBeforeClose(d, iface.end - 1, "  /** Unique forms of data-sheet values (steps/support/legacy-values.ts). */\n  uniqueValues: Record<string, string>;\n");
      d.adds.push("ScenarioState.uniqueValues");
    }
  }

  // --- the feature --------------------------------------------------------------------------------
  const title = oneLine(analysis.metadata.testDescription || analysis.test.class);
  const keyworded: string[] = [];
  let prev = "";
  for (const l of lines) {
    keyworded.push(`    ${l.kind === prev ? "And" : l.kind} ${l.text}`);
    prev = l.kind;
  }
  const cell = (s: string) => s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
  const table = [columns.map((c) => c.name), ...rows.map((_, ri) => columns.map((c) => c.values[ri] ?? ""))].map((r) => r.map(cell));
  const widths = columns.map((_, i) => Math.max(...table.map((r) => r[i]!.length)));
  const outline = columns.length > 0;
  const featurePath = LAYOUT.feature(domain, slug);
  const feature = draft(featurePath);
  if (!feature.isNew) throw new ConvertError(`${featurePath} already exists.`);
  feature.body = [
    `@web @regression @${domain} @crm`,
    `Feature: ${id} - ${title}`,
    `  Migrated by migrate_test from ${analysis.test.class}, keeping the legacy step text.`,
    "",
    `  @${slug}`,
    `  ${outline ? "Scenario Outline" : "Scenario"}: ${id} - ${title}`,
    ...keyworded,
    ...(outline ? ["", "    Examples:", ...table.map((r) => `      | ${r.map((c, i) => c.padEnd(widths[i]!)).join(" | ")} |`)] : []),
  ];
  feature.adds.push(`scenario @${slug}`);

  const changes = [...drafts.values()].map((d) => d.change()).filter((c): c is FileChange => c !== undefined);
  // The feature first, then new files, then the files that get additions.
  changes.sort((a, b) => Number(b.path === featurePath) - Number(a.path === featurePath) || Number(a.action === "update") - Number(b.action === "update") || a.path.localeCompare(b.path));
  for (const c of changes) if (c.action === "update" && !onlyInserts(c.original!, c.content)) throw new ConvertError(`internal: the change to ${c.path} is not insert-only.`);
  return { feature: featurePath, changes, reused, todos, warnings: [...new Set(warnings)] };
}

/** Marks the support file's version; bump it when its functions change, so an outdated copy is reported. */
const SUPPORT_VERSION = "migrate_test support v2";

const SUPPORT_FILE = [
  `// ${SUPPORT_VERSION}: uniqueValue, uniqueEmail, uniquePhone, saveValue, valueOf, todo`,
  "import { generateUniqueName } from '@testleaf/pw-asset';",
  "import type { ScenarioContext } from '@testleaf/pw-asset/fixtures';",
  "import type { ScenarioState } from '@fixtures/scenario-state';",
  "",
  "/**",
  " * Values in steps migrated from the legacy suite (added by migrate_test), kept per scenario.",
  " *",
  " * - A sheet value the legacy test made unique (UniqueData.of/email/phone) is made unique the first",
  " *   time a step types it; every later step that types or checks the same sheet value gets that form.",
  " * - A value a step reads off the page (a lead id) is saved under a name; later steps write it as {name}.",
  " */",
  "type Ctx = ScenarioContext<ScenarioState>;",
  "",
  "function known(ctx: Ctx): Record<string, string> {",
  "  if (!ctx.has('uniqueValues')) ctx.set('uniqueValues', {});",
  "  return ctx.get('uniqueValues');",
  "}",
  "",
  "const prefix = () => process.env.DATA_PREFIX ?? '';",
  "",
  "/** UniqueData.of: DATA_PREFIX + the sheet value + a unique suffix, made once per scenario. */",
  "export function uniqueValue(ctx: Ctx, value: string): string {",
  "  const values = known(ctx);",
  "  return (values[value] ??= `${prefix()}${generateUniqueName(value)}`);",
  "}",
  "",
  "/** UniqueData.email: a unique lower-case address at example.com, made once per scenario. */",
  "export function uniqueEmail(ctx: Ctx, value: string): string {",
  "  const values = known(ctx);",
  "  return (values[value] ??= `${prefix()}${generateUniqueName(value)}`.toLowerCase() + '@example.com');",
  "}",
  "",
  "/** UniqueData.phone: a random seven-digit number for {name}, made once per scenario; other text is used as written. */",
  "export function uniquePhone(ctx: Ctx, text: string): string {",
  "  if (!/^\\{\\w+\\}$/.test(text)) return text;",
  "  const values = known(ctx);",
  "  return (values[text] ??= String(1_000_000 + Math.floor(Math.random() * 9_000_000)));",
  "}",
  "",
  "/** Keep a value read off the page (a lead id) for later steps, which write it as {name}. */",
  "export function saveValue(ctx: Ctx, name: string, value: string): void {",
  "  known(ctx)[`{${name}}`] = value;",
  "}",
  "",
  "/**",
  " * What a step's text stands for in this scenario: the unique form of a sheet value, or the text with",
  " * every {name} filled in ({leadId} -> a saved value, {lg-co} -> that sheet value's unique form).",
  " */",
  "export function valueOf(ctx: Ctx, text: string): string {",
  "  if (!ctx.has('uniqueValues')) return text;",
  "  const values = ctx.get('uniqueValues');",
  "  const whole = values[text];",
  "  if (whole !== undefined) return whole;",
  "  return text.replace(/\\{([^{}]+)\\}/g, (token: string, inner: string) => values[token] ?? values[inner] ?? token);",
  "}",
  "",
  "/** A legacy step migrate_test could not translate: it fails the scenario until someone finishes it. */",
  "export function todo(what: string): never {",
  "  throw new Error(`TODO(migrate_test): ${what}`);",
  "}",
];
