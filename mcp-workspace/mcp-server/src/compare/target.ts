/**
 * Read-only syntax index of the Playwright target project, for compare_results.
 *
 * Uses the TypeScript compiler's PARSER only: no type checker, no program, no emit. That keeps it
 * deterministic and fast, and it is enough to follow what a scenario calls: step definitions,
 * page-object classes, fixtures, and helper functions, resolved through imports (relative paths
 * and the target's tsconfig `paths`, e.g. `@domains/*`).
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/** Folders never parsed: dependencies, build output, generated specs, reports. */
const SKIP_DIRS = new Set(["node_modules", "vendor", "dist", "playwright-report", "test-results", "cucumber-report"]);
/** Parsed up front: step definitions (playwright-bdd `steps/**\/*.ts`) and fixtures/page objects. Others load on import. */
const EAGER_DIRS = ["steps", "src"];
const STEP_FUNCTIONS = new Set(["Given", "When", "Then", "Step", "And", "But"]);

export type FunctionNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration | ts.GetAccessorDeclaration;

export interface ClassInfo {
  name: string;
  /** Path relative to the target root, forward slashes. */
  file: string;
  node: ts.ClassDeclaration;
}

export interface FunctionInfo {
  name: string;
  file: string;
  node: FunctionNode;
}

export type Decl = { kind: "class"; cls: ClassInfo } | { kind: "function"; fn: FunctionInfo };

export interface StepDef {
  /** The pattern as written (cucumber expression or regex source). */
  pattern: string;
  regex: RegExp;
  /** Which capture groups are {string} parameters (their quotes are stripped). */
  stringGroups: number[];
  file: string;
  line: number;
  fn: ts.ArrowFunction | ts.FunctionExpression;
}

export type Member =
  | { kind: "method"; cls: ClassInfo; node: FunctionNode }
  | { kind: "field"; cls: ClassInfo; init: ts.Expression }
  | { kind: "ctor-param"; cls: ClassInfo; param: ts.ParameterDeclaration };

// ---------------------------------------------------------------------------
// Cucumber expressions -> RegExp
// ---------------------------------------------------------------------------

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const PARAMETER_TYPES: Record<string, string> = {
  int: "(-?\\d+)",
  float: "(-?\\d*\\.?\\d+)",
  word: "([^\\s]+)",
  string: `("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`,
  "": "(.*)",
};

/**
 * Cucumber expression -> anchored RegExp: {int} {float} {word} {string} {} parameters,
 * (optional) text, a/b alternatives, and backslash escapes. Unknown {types} match anything.
 */
export function cucumberToRegex(expr: string): { regex: RegExp; stringGroups: number[] } {
  let out = "";
  let group = 0;
  const stringGroups: number[] = [];
  for (const token of expr.split(/(\s+)/)) {
    if (/^\s+$/.test(token)) {
      out += "\\s+";
      continue;
    }
    if (token.includes("/") && !/[{}()\\]/.test(token)) {
      out += `(?:${token.split("/").map(escapeRe).join("|")})`;
      continue;
    }
    for (let i = 0; i < token.length; i++) {
      const c = token[i]!;
      if (c === "\\" && i + 1 < token.length) {
        out += escapeRe(token[++i]!);
      } else if (c === "{" && token.indexOf("}", i) > i) {
        const end = token.indexOf("}", i);
        const name = token.slice(i + 1, end);
        group++;
        if (name === "string") stringGroups.push(group);
        out += PARAMETER_TYPES[name] ?? "(.*)";
        i = end;
      } else if (c === "(" && token.indexOf(")", i) > i) {
        const end = token.indexOf(")", i);
        out += `(?:${escapeRe(token.slice(i + 1, end))})?`;
        i = end;
      } else out += escapeRe(c);
    }
  }
  return { regex: new RegExp(`^${out}$`), stringGroups };
}

// ---------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------

interface PathAlias {
  prefix: string;
  suffix: string;
  wildcard: boolean;
  targets: string[];
}

interface FileTables {
  sf: ts.SourceFile;
  decls: Map<string, Decl>;
  /** local name -> { module specifier, exported name } */
  imports: Map<string, { spec: string; name: string }>;
  /** exported name -> { module specifier, local name in that module } */
  reexports: Map<string, { spec: string; name: string }>;
  starExports: string[];
}

export class TargetIndex {
  readonly root: string;
  readonly stepDefs: StepDef[] = [];
  /** fixture name -> the classes its fixture function constructs (more than one means ambiguous). */
  readonly fixtures = new Map<string, ClassInfo[]>();
  private readonly tables = new Map<string, FileTables | null>();
  private readonly aliases: PathAlias[];

  constructor(targetDir: string) {
    this.root = realpathSync(targetDir);
    this.aliases = this.readAliases();
    for (const dir of EAGER_DIRS) this.walk(path.join(this.root, dir));
    for (const [file, t] of this.tables) if (t) this.scanFile(file, t.sf);
  }

  /** Every parsed file, relative path -> source. */
  parsedFiles(): string[] {
    return [...this.tables].filter(([, t]) => t).map(([f]) => f);
  }

  source(file: string): ts.SourceFile | undefined {
    return this.load(file)?.sf;
  }

  /** `file:line` of a node (files are parsed under their relative path). */
  at(node: ts.Node): string {
    const sf = node.getSourceFile();
    return `${sf.fileName}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
  }

  /** A class or function visible under `name` in `file`: declared there, or imported (re-exports followed). */
  lookup(file: string, name: string, depth = 0): Decl | undefined {
    const t = this.load(file);
    if (!t || depth > 6) return undefined;
    const local = t.decls.get(name);
    if (local) return local;
    const imp = t.imports.get(name);
    if (!imp) return undefined;
    const target = this.resolveModule(file, imp.spec);
    return target ? this.lookupExport(target, imp.name, depth + 1) : undefined;
  }

  /** Classes with this name anywhere in the parsed files (fallback when an import cannot be followed). */
  classesNamed(name: string): ClassInfo[] {
    const out: ClassInfo[] = [];
    for (const t of this.tables.values()) {
      const d = t?.decls.get(name);
      if (d?.kind === "class") out.push(d.cls);
    }
    return out;
  }

  /** A member of a class or its superclasses: method, field initializer, `this.x = ...` in the constructor, or a constructor parameter property. */
  member(cls: ClassInfo, name: string, depth = 0): Member | undefined {
    if (depth > 6) return undefined;
    let ctorAssign: Member | undefined;
    for (const m of cls.node.members) {
      const mName = m.name && (ts.isIdentifier(m.name) || ts.isPrivateIdentifier(m.name)) ? m.name.text : undefined;
      if (mName === name) {
        if ((ts.isMethodDeclaration(m) || ts.isGetAccessorDeclaration(m)) && m.body) return { kind: "method", cls, node: m };
        if (ts.isPropertyDeclaration(m) && m.initializer) {
          const init = m.initializer;
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return { kind: "method", cls, node: init };
          return { kind: "field", cls, init };
        }
      }
      if (ts.isConstructorDeclaration(m)) {
        for (const p of m.parameters) {
          if (ts.isIdentifier(p.name) && p.name.text === name && ts.getModifiers(p)?.length) return { kind: "ctor-param", cls, param: p };
        }
        m.body?.statements.forEach((s) => {
          if (!ts.isExpressionStatement(s) || !ts.isBinaryExpression(s.expression)) return;
          const { left, operatorToken, right } = s.expression;
          if (operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isPropertyAccessExpression(left)) return;
          if (left.expression.kind === ts.SyntaxKind.ThisKeyword && left.name.text === name) ctorAssign = { kind: "field", cls, init: right };
        });
      }
    }
    if (ctorAssign) return ctorAssign;
    const parent = this.superclass(cls);
    return parent ? this.member(parent, name, depth + 1) : undefined;
  }

  /** Constructor parameters of a class (nearest constructor up the chain), for evaluating field initializers. */
  constructorParams(cls: ClassInfo, depth = 0): ts.ParameterDeclaration[] {
    const ctor = cls.node.members.find(ts.isConstructorDeclaration);
    if (ctor) return [...ctor.parameters];
    const parent = depth < 6 ? this.superclass(cls) : undefined;
    return parent ? this.constructorParams(parent, depth + 1) : [];
  }

  superclass(cls: ClassInfo): ClassInfo | undefined {
    const ext = cls.node.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    if (!ext || !ts.isIdentifier(ext)) return undefined;
    const d = this.lookup(cls.file, ext.text);
    return d?.kind === "class" ? d.cls : undefined;
  }

  /** Resolve an import specifier from `fromFile` to a parsed file inside the target, or undefined (packages, missing files). */
  resolveModule(fromFile: string, spec: string): string | undefined {
    const bases: string[] = [];
    if (spec.startsWith(".")) bases.push(path.join(this.root, path.dirname(fromFile), spec));
    else {
      for (const a of this.aliases) {
        if (a.wildcard ? spec.startsWith(a.prefix) && spec.endsWith(a.suffix) : spec === a.prefix) {
          const star = a.wildcard ? spec.slice(a.prefix.length, spec.length - a.suffix.length) : "";
          for (const t of a.targets) bases.push(t.replace("*", star));
        }
      }
    }
    for (const base of bases) {
      const noJs = base.replace(/\.(m|c)?js$/, "");
      for (const candidate of [base, `${noJs}.ts`, `${noJs}.tsx`, path.join(base, "index.ts")]) {
        if (!candidate.endsWith(".ts") && !candidate.endsWith(".tsx")) continue;
        const rel = this.relative(candidate);
        if (rel && this.load(rel)) return rel;
      }
    }
    return undefined;
  }

  // --- internals -------------------------------------------------------------------------------

  private lookupExport(file: string, name: string, depth: number): Decl | undefined {
    const t = this.load(file);
    if (!t || depth > 6) return undefined;
    const local = t.decls.get(name) ?? (t.imports.has(name) ? this.lookup(file, name, depth + 1) : undefined);
    if (local) return local;
    const re = t.reexports.get(name);
    if (re) {
      const target = this.resolveModule(file, re.spec);
      return target ? this.lookupExport(target, re.name, depth + 1) : undefined;
    }
    for (const spec of t.starExports) {
      const target = this.resolveModule(file, spec);
      const found = target ? this.lookupExport(target, name, depth + 1) : undefined;
      if (found) return found;
    }
    return undefined;
  }

  private relative(abs: string): string | undefined {
    const rel = path.relative(this.root, path.resolve(abs));
    if (rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
    if (rel.split(path.sep).some((part) => SKIP_DIRS.has(part) || part.startsWith("."))) return undefined;
    return rel.split(path.sep).join("/");
  }

  private load(rel: string): FileTables | undefined {
    if (this.tables.has(rel)) return this.tables.get(rel) ?? undefined;
    const abs = path.join(this.root, rel);
    let t: FileTables | null = null;
    try {
      if (existsSync(abs) && lstatSync(abs).isFile()) {
        const sf = ts.createSourceFile(rel, readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        t = this.tablesOf(rel, sf);
      }
    } catch {
      t = null;
    }
    this.tables.set(rel, t);
    return t ?? undefined;
  }

  private walk(dir: string): void {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) this.walk(abs);
      else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        const rel = this.relative(abs);
        if (rel) this.load(rel);
      }
    }
  }

  private tablesOf(file: string, sf: ts.SourceFile): FileTables {
    const t: FileTables = { sf, decls: new Map(), imports: new Map(), reexports: new Map(), starExports: [] };
    for (const s of sf.statements) {
      if (ts.isClassDeclaration(s) && s.name) t.decls.set(s.name.text, { kind: "class", cls: { name: s.name.text, file, node: s } });
      else if (ts.isFunctionDeclaration(s) && s.name && s.body) t.decls.set(s.name.text, { kind: "function", fn: { name: s.name.text, file, node: s } });
      else if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) {
            t.decls.set(d.name.text, { kind: "function", fn: { name: d.name.text, file, node: d.initializer } });
          }
        }
      } else if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)) {
        const spec = s.moduleSpecifier.text;
        const bindings = s.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const el of bindings.elements) t.imports.set(el.name.text, { spec, name: (el.propertyName ?? el.name).text });
        }
        if (s.importClause?.name) t.imports.set(s.importClause.name.text, { spec, name: "default" });
      } else if (ts.isExportDeclaration(s) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier)) {
        const spec = s.moduleSpecifier.text;
        if (!s.exportClause) t.starExports.push(spec);
        else if (ts.isNamedExports(s.exportClause)) {
          for (const el of s.exportClause.elements) t.reexports.set(el.name.text, { spec, name: (el.propertyName ?? el.name).text });
        }
      }
    }
    return t;
  }

  /** Step definitions (in steps/) and fixtures (`name: async ({ page }, use) => use(new X(page))`) of one file. */
  private scanFile(file: string, sf: ts.SourceFile): void {
    const isStepFile = file.startsWith("steps/");
    const visit = (node: ts.Node): void => {
      if (isStepFile && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && STEP_FUNCTIONS.has(node.expression.text)) {
        const [first] = node.arguments;
        const fn = node.arguments.at(-1);
        if (first && fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) {
          let def: Pick<StepDef, "pattern" | "regex" | "stringGroups"> | undefined;
          if (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) def = { pattern: first.text, ...cucumberToRegex(first.text) };
          else if (ts.isRegularExpressionLiteral(first)) {
            const m = /^\/(.*)\/([a-z]*)$/s.exec(first.text);
            if (m) def = { pattern: first.text, regex: new RegExp(m[1]!, m[2]!.replace(/[gy]/g, "")), stringGroups: [] };
          }
          if (def) this.stepDefs.push({ ...def, file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, fn });
        }
      }
      if ((ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) && ts.isObjectLiteralExpression(node.parent)) {
        const fn = ts.isPropertyAssignment(node) ? node.initializer : node;
        const name = node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) ? node.name.text : undefined;
        if (name && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isMethodDeclaration(fn))) {
          const useParam = fn.parameters[1]?.name;
          if (useParam && ts.isIdentifier(useParam)) {
            for (const cls of this.fixtureClasses(file, fn, useParam.text)) {
              const list = this.fixtures.get(name) ?? [];
              if (!list.some((c) => c.file === cls.file && c.name === cls.name)) list.push(cls);
              this.fixtures.set(name, list);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  private fixtureClasses(file: string, fn: ts.Node, useName: string): ClassInfo[] {
    const out: ClassInfo[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === useName) {
        let arg = node.arguments[0];
        while (arg && (ts.isParenthesizedExpression(arg) || ts.isAwaitExpression(arg))) arg = arg.expression;
        if (arg && ts.isNewExpression(arg) && ts.isIdentifier(arg.expression)) {
          const d = this.lookup(file, arg.expression.text);
          if (d?.kind === "class") out.push(d.cls);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(fn);
    return out;
  }

  /** tsconfig `compilerOptions.paths` (and baseUrl), read with the compiler's JSONC reader. `extends` is not followed. */
  private readAliases(): PathAlias[] {
    const file = path.join(this.root, "tsconfig.json");
    if (!existsSync(file)) return [];
    const { config } = ts.readConfigFile(file, (f) => readFileSync(f, "utf8"));
    const opts = (config?.compilerOptions ?? {}) as { paths?: Record<string, string[]>; baseUrl?: string };
    const base = path.resolve(this.root, opts.baseUrl ?? ".");
    return Object.entries(opts.paths ?? {}).map(([pattern, targets]) => {
      const star = pattern.indexOf("*");
      return {
        prefix: star < 0 ? pattern : pattern.slice(0, star),
        suffix: star < 0 ? "" : pattern.slice(star + 1),
        wildcard: star >= 0,
        targets: targets.map((t) => path.resolve(base, t)),
      };
    });
  }
}
