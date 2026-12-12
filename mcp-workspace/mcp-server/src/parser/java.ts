/**
 * Small, dependency-free Java reader. It is NOT a full Java parser: it handles
 * exactly what the legacy suite needs (classes, annotated methods, bodies,
 * fluent call chains, string literals) and is deterministic. Java is never
 * compiled or executed.
 */

export interface Annotation {
  name: string;
  /** Raw text between the parentheses, e.g. `dataProvider="fetchData"`. */
  args: string;
}

export interface JavaMethod {
  name: string;
  returnType: string;
  annotations: Annotation[];
  /** Parameter list as written, e.g. `String companyName, String firstName`. */
  params: string;
  /** Method body without the outer braces; comments blanked, strings intact. */
  body: string;
  /** 1-based line of the method name in the original file. */
  line: number;
  /** 1-based line where the body starts (first char after `{`). */
  bodyStartLine: number;
}

export interface JavaClass {
  name: string;
  extendsName: string | undefined;
  annotations: Annotation[];
  methods: JavaMethod[];
}

export interface JavaFile {
  /** Path relative to the legacy root, forward slashes. */
  relPath: string;
  packageName: string | undefined;
  imports: string[];
  /** Source with comments replaced by spaces (offsets and lines preserved). */
  code: string;
  classes: JavaClass[];
}

/** Replace comments with spaces, keeping string/char literals and newlines. */
export function blankComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") {
        out += " ";
        i++;
      }
    } else if (c === "/" && d === "*") {
      out += "  ";
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        out += src[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < n) {
        out += "  ";
        i += 2;
      }
    } else if (c === '"' || c === "'") {
      const quote = c;
      out += c;
      i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\" && i + 1 < n) {
          out += src[i]! + src[i + 1]!;
          i += 2;
        } else {
          out += src[i];
          i++;
        }
      }
      if (i < n) {
        out += src[i];
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Index of the `}` matching the `{` at `open`, skipping string literals. */
export function matchBrace(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i]!;
    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      while (i < code.length && code[i] !== quote) {
        if (code[i] === "\\") i++;
        i++;
      }
    } else if (c === "{") {
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function lineAt(code: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < code.length; i++) if (code[i] === "\n") line++;
  return line;
}

function parseAnnotations(text: string): Annotation[] {
  const out: Annotation[] = [];
  const re = /@(\w+)\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let args = "";
    const open = m.index + m[0].length;
    if (text[open] === "(") {
      // String-aware: a ")" inside "..." (e.g. a step regex "as (.*)$") does not end the arguments.
      const end = matchParen(text, open); // index just past the closing ")"
      if (end > open) {
        args = text.slice(open + 1, end - 1).trim();
        re.lastIndex = end;
      }
    }
    out.push({ name: m[1]!, args });
  }
  return out;
}

const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "try", "synchronized", "return", "new", "else", "do"]);

function parseMethods(code: string, bodyStart: number, bodyEnd: number): JavaMethod[] {
  const methods: JavaMethod[] = [];
  // Annotations*, modifiers*, return type, name, (params), optional throws, then `{`.
  const re =
    /((?:@\w+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)*)((?:public|protected|private|static|final|abstract|synchronized)\s+)*([\w<>\[\],.? ]+?)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w.,\s]+)?\s*\{/g;
  re.lastIndex = bodyStart;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) && m.index < bodyEnd) {
    const name = m[4]!;
    const returnType = m[3]!.trim();
    if (KEYWORDS.has(name) || KEYWORDS.has(returnType)) {
      re.lastIndex = m.index + 1;
      continue;
    }
    const open = m.index + m[0].length - 1;
    const close = matchBrace(code, open);
    if (close < 0) break;
    methods.push({
      name,
      returnType,
      annotations: parseAnnotations(m[1] ?? ""),
      params: m[5]!.trim(),
      body: code.slice(open + 1, close),
      line: lineAt(code, m.index + m[0].lastIndexOf(name)),
      bodyStartLine: lineAt(code, open + 1),
    });
    re.lastIndex = close + 1; // methods are not nested; skip the body
  }
  return methods;
}

export function parseJava(relPath: string, source: string): JavaFile {
  const code = blankComments(source);
  const packageName = /\bpackage\s+([\w.]+)\s*;/.exec(code)?.[1];
  const imports = [...code.matchAll(/\bimport\s+(?:static\s+)?([\w.*]+)\s*;/g)].map((m) => m[1]!);
  const classes: JavaClass[] = [];
  const classRe = /((?:@\w+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)*)(?:public\s+|abstract\s+|final\s+)*class\s+(\w+)(?:\s+extends\s+([\w.]+))?(?:\s+implements\s+[\w.,\s]+)?\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = classRe.exec(code))) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(code, open);
    if (close < 0) break;
    classes.push({
      name: m[2]!,
      extendsName: m[3],
      annotations: parseAnnotations(m[1] ?? ""),
      methods: parseMethods(code, open + 1, close),
    });
    classRe.lastIndex = close + 1;
  }
  return { relPath, packageName, imports, code, classes };
}

/** One call in a fluent chain, e.g. `.typeCompanyName(companyName)`. */
export interface ChainCall {
  name: string;
  /** Raw argument text. */
  args: string;
  /** 1-based line of the call name in the file. */
  line: number;
}

export interface Chain {
  /** Receiver of the chain: `new HomePage()` or a variable declared with a class type (`LoginPage lp`). */
  receiver: { kind: "new" | "var"; type: string; name?: string };
  /** Offset of the receiver in the body, for ordering. */
  at: number;
  calls: ChainCall[];
}

/** Split a top-level argument list on commas (ignores nested parens and strings). */
export function splitArgs(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < args.length; i++) {
    const c = args[i]!;
    if (c === '"' || c === "'") {
      const q = c;
      cur += c;
      i++;
      while (i < args.length && args[i] !== q) {
        if (args[i] === "\\") cur += args[i++];
        cur += args[i++] ?? "";
      }
      cur += q;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    if (c === ")" || c === "]" || c === "}") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Index just past the `)` matching the `(` at `open`; -1 if unbalanced. */
export function matchParen(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i]!;
    if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < code.length && code[i] !== q) {
        if (code[i] === "\\") i++;
        i++;
      }
    } else if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** Read `.call(args).call2(args)...` starting at `pos`; returns the calls and the offset after the last one. */
function readCalls(body: string, pos: number, lineBase: number): { calls: ChainCall[]; end: number } {
  const calls: ChainCall[] = [];
  for (;;) {
    const next = /^\s*\.\s*(\w+)\s*\(/.exec(body.slice(pos));
    if (!next) break;
    const openIdx = pos + next[0].length - 1;
    const end = matchParen(body, openIdx);
    if (end < 0) break;
    const nameOffset = pos + next[0].indexOf(next[1]!);
    calls.push({
      name: next[1]!,
      args: body.slice(openIdx + 1, end - 1).trim(),
      line: lineBase + lineAt(body, nameOffset) - 1,
    });
    pos = end;
  }
  return { calls, end: pos };
}

/**
 * Find fluent chains in a method body: `new Type()` or a typed variable
 * (`vars`: name -> declared type) followed by `.call(args)` repeated.
 * `lineBase` is the 1-based line of the first character of `body`, so reported
 * lines are file lines. Chains come back in source order.
 */
export function findChains(body: string, lineBase: number, vars: ReadonlyMap<string, string> = new Map()): Chain[] {
  const chains: Chain[] = [];
  const masked = maskStrings(body);
  const ctor = /\bnew\s+(\w+)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = ctor.exec(masked))) {
    const afterCtor = matchParen(masked, m.index + m[0].length - 1);
    if (afterCtor < 0) continue;
    const { calls, end } = readCalls(body, afterCtor, lineBase);
    if (calls.length > 0) {
      chains.push({ receiver: { kind: "new", type: m[1]! }, at: m.index, calls });
      ctor.lastIndex = end;
    }
  }
  for (const [name, type] of vars) {
    const re = new RegExp(`(?<![\\w.])${name}(?=\\s*\\.\\s*\\w+\\s*\\()`, "g");
    while ((m = re.exec(masked))) {
      const { calls, end } = readCalls(body, m.index + m[0].length, lineBase);
      if (calls.length > 0) {
        chains.push({ receiver: { kind: "var", type, name }, at: m.index, calls });
        re.lastIndex = end;
      }
    }
  }
  return chains.sort((a, b) => a.at - b.at);
}

/** Replace the inside of string/char literals with `_` (same length, newlines kept) so regexes cannot match text in strings. */
export function maskStrings(code: string): string {
  let out = "";
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!;
    if (c === '"' || c === "'") {
      const q = c;
      out += c;
      i++;
      while (i < code.length && code[i] !== q) {
        if (code[i] === "\\" && i + 1 < code.length) {
          out += "__";
          i += 2;
        } else {
          out += code[i] === "\n" ? "\n" : "_";
          i++;
        }
      }
      if (i < code.length) out += code[i];
    } else out += c;
  }
  return out;
}
