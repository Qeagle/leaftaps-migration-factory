import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import { analyzeTest, resolveTest, TestLookupError } from "../analyze/test.js";
import { CompareError, compareTest } from "../compare/compare.js";
import type { Config } from "../config.js";
import { loadProject } from "../parser/project.js";
import { fail, ok } from "./result.js";

export function registerCompareResults(server: McpServer, config: Config): void {
  server.registerTool(
    "compare_results",
    {
      title: "Compare a legacy test with its Playwright migration",
      description:
        "Checks ONE migrated test against its legacy Selenium test, following the rules in migration://policy/equivalence. " +
        "Assertion parity: pairs every legacy verify* call (from analyze_test) with the expect(...) the Playwright scenario reaches, following its step definitions, page objects, fixtures and helpers; " +
        "each pair reports whether the element, the matcher strength (exact stays toHaveText, partial stays toContainText) and the expected value are the same, with file:line on both sides, " +
        "and lists Playwright expects that have no legacy counterpart. Data parity: legacy data rows against the scenario's executions, and whether each row's sheet values appear in the code. " +
        "Use it after migrating a test, and again after each fix. It is static and read-only: it runs nothing, edits nothing, and does not prove behaviour. " +
        "Outcome parity, flake rate and evidence need a legacy run (run_legacy is not built yet), so they come back not_checked and the verdict is never `equivalent`: " +
        "`not_equivalent` when a static check fails, otherwise `incomplete`.",
      inputSchema: {
        test: z
          .string()
          .min(1)
          .max(120)
          .regex(/^[\w.\- ]+$/, "letters, digits, dot, dash, underscore only")
          .describe("Legacy test id or class name, e.g. TC006. It must already be migrated (a scenario tagged @tc-006 exists)."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ test }) => {
      try {
        if (!config.targetDir) return fail("TARGET_DIR is not set or was not found.");
        const project = loadProject(config.legacyDir);
        const analysis = analyzeTest(project, resolveTest(project, test));
        return ok(compareTest(analysis, config.targetDir));
      } catch (e) {
        if (e instanceof TestLookupError || e instanceof CompareError) return fail(e.message);
        return fail(`compare_results failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );
}
