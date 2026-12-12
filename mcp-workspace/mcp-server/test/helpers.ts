import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Config } from "../src/config.js";
import { loadProject } from "../src/parser/project.js";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(HERE, "..");
/** Copy of the real legacy files (TC001, pages, base layer, data) plus synthetic TC900/TC901/RegressionSuite.xml. */
export const FIXTURE = path.join(HERE, "fixtures", "legacy");

export const fixtureProject = () => loadProject(FIXTURE);

/** A small copy of the target framework's layout (fixtures, page objects, steps) for migrate_test. */
export const MIGRATE_TARGET = path.join(HERE, "fixtures", "migrate-target");

/** A temp copy of MIGRATE_TARGET; the caller removes it. */
export function copyMigrateTarget(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mf-migrate-"));
  cpSync(MIGRATE_TARGET, dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// Fake target project + runs dir for step-2 tests
// ---------------------------------------------------------------------------

export const TARGET_FIXTURE = path.join(HERE, "fixtures", "target");

export interface Rig {
  root: string;
  targetDir: string;
  runsDir: string;
  config: Config;
  /** Environment handed to startPlaywrightRun (never the real process.env). */
  env: NodeJS.ProcessEnv;
  control(c: { bddgen?: "ok" | "fail"; runs?: string[]; default?: string }): void;
  cleanup(): void;
}

export const PASSWORD = "s3cr3t-pass";

/** A temp copy of the fake target with fake `bddgen`/`playwright` binaries, plus a runs dir and a Config using short limits. */
export function makeRig(opts: { deps?: boolean; creds?: "env" | "dotenv" | "none"; readsPrefix?: boolean; limits?: Partial<Config["limits"]> } = {}): Rig {
  const root = mkdtempSync(path.join(os.tmpdir(), "mf-rig-"));
  const targetDir = path.join(root, "target");
  const runsDir = path.join(root, ".runs");
  cpSync(TARGET_FIXTURE, targetDir, { recursive: true });
  cpSync(path.join(HERE, "fixtures", "playwright-samples"), path.join(targetDir, "_samples"), { recursive: true });
  if (opts.deps !== false) {
    const bin = path.join(targetDir, "node_modules", ".bin");
    mkdirSync(bin, { recursive: true });
    cpSync(path.join(targetDir, "_bin", "bddgen.js"), path.join(bin, "bddgen"));
    cpSync(path.join(targetDir, "_bin", "playwright.js"), path.join(bin, "playwright"));
  }
  if (opts.readsPrefix) {
    mkdirSync(path.join(targetDir, "src"), { recursive: true });
    writeFileSync(path.join(targetDir, "src", "builder.ts"), "export const p = process.env.DATA_PREFIX ?? '';\n");
  }
  const creds = opts.creds ?? "env";
  if (creds === "dotenv") writeFileSync(path.join(targetDir, ".env"), "DEMO_APP_BASE_URL=https://example.invalid\n");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    SECRET_TOKEN: "do-not-leak",
    NODE_OPTIONS: "--max-old-space-size=64",
    ...(creds === "env" && { DEMO_APP_BASE_URL: "https://example.invalid", DEMO_APP_USERNAME: "demo-user", DEMO_APP_PASSWORD: PASSWORD }),
  };
  const config: Config = {
    legacyDir: FIXTURE,
    targetDir,
    runsDir,
    limits: { runTimeoutMs: 20_000, bddgenTimeoutMs: 20_000, interRunDelayMs: 50, killGraceMs: 300, ...opts.limits },
  };
  return {
    root, targetDir, runsDir, config, env,
    control: (c) => writeFileSync(path.join(targetDir, ".fake-pw.json"), JSON.stringify(c)),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
