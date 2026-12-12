import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import { analyzeTest, resolveTest, TestLookupError } from "../analyze/test.js";
import type { Config } from "../config.js";
import { type Conversion, ConvertError, convertTest, type FileChange, onlyInserts } from "../migrate/convert.js";
import { scanTaggedScenarios } from "../parser/features.js";
import { loadProject } from "../parser/project.js";
import { appendAudit } from "../runs/store.js";
import { fail, ok } from "./result.js";

/** Reasons nothing may be written: already migrated, a file to create that exists, a file to update that changed, a path outside the target. */
function conflictsFor(targetDir: string, id: string, conversion: Conversion): string[] {
  const root = realpathSync(targetDir);
  const out = scanTaggedScenarios(root)
    .filter((s) => s.id === id)
    .map((s) => `${id} is already migrated: ${s.file}:${s.line}`);
  for (const c of conversion.changes) {
    const abs = path.join(root, c.path);
    if (c.action === "create" && existsSync(abs)) out.push(`${c.path} already exists`);
    if (c.action === "update" && (!existsSync(abs) || readFileSync(abs, "utf8") !== c.original)) out.push(`${c.path} changed while it was being read`);
    let parent = path.dirname(abs);
    while (!existsSync(parent)) parent = path.dirname(parent);
    const real = realpathSync(parent);
    if (real !== root && !real.startsWith(root + path.sep)) out.push(`${c.path} resolves outside the target project`);
  }
  return out;
}

/** Apply every change or none: on any failure, restore the files this call updated and remove the ones it created. */
function applyAll(targetDir: string, changes: FileChange[]): void {
  const done: Array<{ abs: string; original?: string }> = [];
  try {
    for (const c of changes) {
      const abs = path.join(targetDir, c.path);
      if (c.action === "create") {
        mkdirSync(path.dirname(abs), { recursive: true });
        writeFileSync(abs, c.content, { flag: "wx" });
        done.push({ abs });
      } else {
        // Last guard: the file still holds what was read, and the new content only adds to it.
        const now = readFileSync(abs, "utf8");
        if (now !== c.original || !onlyInserts(now, c.content)) throw new Error(`${c.path} changed, or the change is not insert-only`);
        writeFileSync(abs, c.content);
        done.push({ abs, original: now });
      }
    }
  } catch (e) {
    for (const d of done.reverse()) {
      if (d.original === undefined) rmSync(d.abs, { force: true });
      else writeFileSync(d.abs, d.original);
    }
    throw e;
  }
}

export function registerMigrateTest(server: McpServer, config: Config): void {
  server.registerTool(
    "migrate_test",
    {
      title: "Convert one legacy test to playwright-bdd in the target framework",
      description:
        "Converts ONE legacy test into the Playwright target, in the framework's own style. Its feature keeps the legacy Cucumber step text of every page method " +
        "(the @When(\"...\") annotations), with the data sheet as Examples. Each step text gets one shared step definition: an existing one that matches is reused; " +
        "a missing one is added to steps/<domain>/<page>.steps.ts, using the domain fixtures and page-object locators (an existing locator field or one-line method is reused, " +
        "a missing locator is added to the page object, a missing fixture to the domain fixture file). Existing files only get insertions: nothing in them is changed or removed. " +
        "Use it to start a conversion. By default it is a preview that returns the new files and what would be added to existing ones. With write=true it applies all of it or none, " +
        "and records it in the audit log; call it with write=true only when the user has asked for the write. It refuses an already migrated test and a feature file that exists. " +
        "What it cannot translate becomes a todo() that throws, listed in `todos`: finish those, type-check, then verify with run_playwright and compare_results. " +
        "It does not run tests or compare results.",
      inputSchema: {
        test: z.string().min(1).max(120).regex(/^[\w.\- ]+$/, "letters, digits, dot, dash, underscore only").describe("Test id or class name, e.g. TC006."),
        write: z.boolean().default(false).describe("false (default) previews; true writes the files."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ test, write }) => {
      try {
        if (!config.targetDir) return fail("TARGET_DIR is not set or was not found.");
        const targetDir = config.targetDir;
        const project = loadProject(config.legacyDir);
        const analysis = analyzeTest(project, resolveTest(project, test));
        const id = analysis.test.id;
        const conversion = convertTest(analysis, targetDir);
        const conflicts = conflictsFor(targetDir, id, conversion);
        const created = conversion.changes.filter((c) => c.action === "create");
        const updated = conversion.changes.filter((c) => c.action === "update");
        const summary = {
          feature: conversion.feature,
          reused_steps: conversion.reused,
          todos: conversion.todos,
          warnings: conversion.warnings,
        };
        if (!write) {
          return ok({
            test: id,
            written: false,
            created: created.map((c) => ({ path: c.path, content: c.content })),
            updated: updated.map((c) => ({ path: c.path, adds: c.adds, inserted: c.inserted })),
            conflicts,
            ...summary,
            next: "If the user wants these changes, call again with write=true to apply them.",
          });
        }
        if (conflicts.length > 0) return fail(`Nothing was written. ${conflicts.join("; ")}.`);

        applyAll(targetDir, conversion.changes);
        appendAudit(config, { tool: "migrate_test", test: id, decision: "written", created: created.map((c) => c.path), updated: updated.map((c) => c.path) });
        return ok({
          test: id,
          written: true,
          created: created.map((c) => c.path),
          updated: updated.map((c) => ({ path: c.path, adds: c.adds })),
          ...summary,
          next: "Finish any todos, run bddgen and type-check the target, then run_playwright and compare_results.",
        });
      } catch (e) {
        if (e instanceof TestLookupError || e instanceof ConvertError) return fail(e.message);
        return fail(`migrate_test failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );
}
