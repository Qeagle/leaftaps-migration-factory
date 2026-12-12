import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

/** A scenario in the target project that carries a `@tc-NNN` tag (the migrated form of legacy TCNNN). */
export interface TaggedScenario {
  /** Legacy-style id, e.g. TC001. */
  id: string;
  /** Tag without the @, e.g. tc-001. */
  tag: string;
  title: string;
  /** Path relative to the target root. */
  file: string;
  line: number;
  tags: string[];
}

export interface NormalizedTestId {
  id: string;
  tag: string;
}

/** TC001, tc1, tc-001, @tc-001, "TC001_CreateLead" -> { id: "TC001", tag: "tc-001" }. Undefined when it is not a test id. */
export function normalizeTestId(input: string): NormalizedTestId | undefined {
  const m = /^@?(?:tc)?[-_ ]?0*(\d{1,4})(?:[_ ].*)?$/i.exec(input.trim());
  if (!m) return undefined;
  const digits = m[1]!.padStart(3, "0");
  return { id: `TC${digits}`, tag: `tc-${digits}` };
}

/**
 * Regex for `playwright test --grep`: the tag followed by anything that is not
 * a tag/word character, so `@tc-001` never matches `@tc-0011`. Verified against Playwright 1.65.
 */
export function grepForTag(tag: string): string {
  return `@${tag}(?![\\w-])`;
}

function walkFeatures(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFeatures(abs, out);
    else if (entry.isFile() && entry.name.endsWith(".feature")) out.push(abs);
  }
}

/** Scan `features/**\/*.feature` for scenarios tagged @tc-NNN. Deterministic order: file, then line. */
export function scanTaggedScenarios(targetDir: string): TaggedScenario[] {
  const root = realpathSync(targetDir);
  const featuresDir = path.join(root, "features");
  const files: string[] = [];
  try {
    if (lstatSync(featuresDir).isDirectory()) walkFeatures(featuresDir, files);
  } catch {
    return [];
  }
  const out: TaggedScenario[] = [];
  for (const abs of files) {
    const lines = readFileSync(abs, "utf8").split(/\r?\n/);
    let pending: string[] = [];
    lines.forEach((raw, i) => {
      const line = raw.trim();
      if (line.startsWith("#") || line === "") return;
      if (/^(@[^\s@]+\s*)+$/.test(line)) {
        pending.push(...line.split(/\s+/).map((t) => t.slice(1)));
        return;
      }
      const sc = /^(?:Scenario Outline|Scenario Template|Scenario|Example):\s*(.*)$/.exec(line);
      if (sc) {
        for (const tag of pending) {
          const tc = /^tc-\d+$/i.test(tag) ? normalizeTestId(tag) : undefined;
          if (tc) {
            out.push({
              id: tc.id,
              tag: tag.toLowerCase(),
              title: sc[1]!.trim(),
              file: path.relative(root, abs).split(path.sep).join("/"),
              line: i + 1,
              tags: [...pending],
            });
          }
        }
      }
      pending = [];
    });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** Does any target source file read DATA_PREFIX? (The server passes it; only the target's data builders can apply it.) */
export function targetReadsDataPrefix(targetDir: string): boolean {
  const root = realpathSync(targetDir);
  const hit = (dir: string, depth: number): boolean => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 6 && hit(abs, depth + 1)) return true;
      } else if (/\.(ts|js|mjs|cjs)$/.test(entry.name) && readFileSync(abs, "utf8").includes("DATA_PREFIX")) return true;
    }
    return false;
  };
  return ["src", "steps", "config"].some((d) => hit(path.join(root, d), 0));
}
