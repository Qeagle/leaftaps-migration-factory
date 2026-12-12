import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { type JavaClass, type JavaFile, parseJava } from "./java.js";

export interface ClassRef {
  file: JavaFile;
  cls: JavaClass;
}

export interface SuiteFile {
  /** Path relative to the legacy root. */
  file: string;
  name: string;
  /** Fully qualified class names exactly as written in the XML. */
  classes: string[];
  packages: string[];
  parallel: string | undefined;
  threadCount: number | undefined;
}

export interface LegacyProject {
  root: string;
  javaFiles: JavaFile[];
  /** Simple class name -> definition. First one wins; duplicates are reported in `duplicateClasses`. */
  classes: Map<string, ClassRef>;
  duplicateClasses: string[];
  /** Language code (en, fr, ...) -> property key -> value. `environment.properties` is deliberately not loaded. */
  i18n: Record<string, Record<string, string>>;
  /** How each properties file decoded: valid UTF-8, otherwise ISO-8859-1. Only languages with non-ASCII text are listed. */
  i18nEncodings: Record<string, "utf-8" | "iso-8859-1">;
  suites: SuiteFile[];
  /** Workbook paths relative to the legacy root, sorted. */
  dataFiles: string[];
  /** `.feature` files relative to the legacy root, sorted. */
  featureFiles: string[];
  /** Absolute-path reader confined to the legacy root. */
  readBytes(rel: string): Uint8Array;
}

const SKIP_DIRS = new Set([".git", "node_modules", "target", "reports", ".runs", ".idea", ".mvn"]);
const MAX_FILE_BYTES = 2 * 1024 * 1024;

function walk(root: string): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue; // never follow links out of the root
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(abs);
      } else if (entry.isFile()) {
        out.push(abs);
      }
    }
  };
  visit(root);
  return out;
}

function rel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

export function decodeProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    const m = /^([^=:\s]+)\s*[=:]\s*(.*)$/.exec(line);
    if (!m) continue;
    out[m[1]!] = m[2]!.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  }
  return out;
}

/** UTF-8 when the bytes are valid UTF-8, otherwise ISO-8859-1 (what java.util.Properties.load(InputStream) assumes). */
function decodeBytes(bytes: Uint8Array): { text: string; encoding: "utf-8" | "iso-8859-1" } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("latin1").decode(bytes), encoding: "iso-8859-1" };
  }
}

function parseSuiteXml(relPath: string, xml: string): SuiteFile | undefined {
  const stripped = xml.replace(/<!--[\s\S]*?-->/g, "");
  const suiteTag = /<suite\b[^>]*>/.exec(stripped)?.[0];
  if (!suiteTag) return undefined;
  const a = (tag: string, n: string) => new RegExp(`\\b${n}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1];
  const classes = [...stripped.matchAll(/<class\b[^>]*>/g)].map((m) => a(m[0], "name")).filter((x): x is string => !!x);
  const packages = [...stripped.matchAll(/<package\b[^>]*>/g)].map((m) => a(m[0], "name")).filter((x): x is string => !!x);
  const threadCount = a(suiteTag, "thread-count");
  return {
    file: relPath,
    name: a(suiteTag, "name") ?? relPath,
    classes,
    packages,
    parallel: a(suiteTag, "parallel"),
    threadCount: threadCount ? Number(threadCount) : undefined,
  };
}

/** Load and index the legacy project. Pure read; never executes anything. */
export function loadProject(rootInput: string): LegacyProject {
  const root = realpathSync(rootInput);
  const all = walk(root);

  const readText = (abs: string): string => {
    if (lstatSync(abs).size > MAX_FILE_BYTES) throw new Error(`${rel(root, abs)} is larger than ${MAX_FILE_BYTES} bytes`);
    return readFileSync(abs, "utf8");
  };

  const javaFiles: JavaFile[] = [];
  const classes = new Map<string, ClassRef>();
  const duplicateClasses: string[] = [];
  const i18n: Record<string, Record<string, string>> = {};
  const i18nEncodings: Record<string, "utf-8" | "iso-8859-1"> = {};
  const suites: SuiteFile[] = [];
  const dataFiles: string[] = [];
  const featureFiles: string[] = [];

  for (const abs of all) {
    const r = rel(root, abs);
    if (r.endsWith(".java")) {
      const file = parseJava(r, readText(abs));
      javaFiles.push(file);
      for (const cls of file.classes) {
        if (classes.has(cls.name)) duplicateClasses.push(cls.name);
        else classes.set(cls.name, { file, cls });
      }
    } else if (r.endsWith(".properties") && /(^|\/)src\/(main|test)\/resources\//.test(r)) {
      const lang = path.basename(r, ".properties");
      if (/^[a-z]{2,3}$/.test(lang)) {
        const { text, encoding } = decodeBytes(readFileSync(abs));
        i18n[lang] = decodeProperties(text);
        if (/[^\x00-\x7f]/.test(text)) i18nEncodings[lang] = encoding;
      }
    } else if (r.endsWith(".xml") && !r.includes("/") && r !== "pom.xml") {
      const suite = parseSuiteXml(r, readText(abs));
      if (suite) suites.push(suite);
    } else if (r.endsWith(".xlsx") && r.startsWith("data/")) {
      dataFiles.push(r);
    } else if (r.endsWith(".feature")) {
      featureFiles.push(r);
    }
  }

  return {
    root,
    javaFiles,
    classes,
    duplicateClasses,
    i18n,
    i18nEncodings,
    suites: suites.sort((a, b) => a.file.localeCompare(b.file)),
    dataFiles: dataFiles.sort(),
    featureFiles: featureFiles.sort(),
    readBytes(relPath: string): Uint8Array {
      const abs = path.resolve(root, relPath);
      const real = realpathSync(abs);
      if (real !== root && !real.startsWith(root + path.sep)) throw new Error(`path escapes the legacy root: ${relPath}`);
      return readFileSync(real);
    },
  };
}

/** Superclasses of `cls` that exist in the project, nearest first. */
export function ancestorsOf(project: LegacyProject, cls: JavaClass): ClassRef[] {
  const out: ClassRef[] = [];
  const seen = new Set<string>([cls.name]);
  let next = cls.extendsName?.split(".").pop();
  while (next && !seen.has(next)) {
    seen.add(next);
    const ref = project.classes.get(next);
    if (!ref) break;
    out.push(ref);
    next = ref.cls.extendsName?.split(".").pop();
  }
  return out;
}
