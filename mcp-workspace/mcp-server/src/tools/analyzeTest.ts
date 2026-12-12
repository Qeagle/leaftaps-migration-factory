import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import { analyzeTest, resolveTest, TestLookupError } from "../analyze/test.js";
import type { Config } from "../config.js";
import { loadProject } from "../parser/project.js";
import { fail, ok } from "./result.js";

export function registerAnalyzeTest(server: McpServer, config: Config): void {
  server.registerTool(
    "analyze_test",
    {
      title: "Analyze one legacy test",
      description:
        "Statically analyzes ONE legacy Selenium test: the ordered page-object chain with each step's effects, every locator (link texts resolved from the en/fr/ru properties), " +
        "waits and Thread.sleep calls, every verify*/Assert assertion with its expected value and file:line, the Excel data binding, inherited setup (login, implicit wait), " +
        "risk flags and a complexity score. Values the test builds itself (unique suffixes, formatted amounts) are in test_values, and each page-method value says what the test passes in `bound`. " +
        "Use it before converting a test, and to get the assertion list that compare_results must later match. Accepts TC001, tc1, TC001_CreateLead or tests.TC001_CreateLead (ids come from list_suite). " +
        "Static only: it does not run the test or any Java, does not propose Playwright locators (that is map_locators), and does not write files.",
      inputSchema: {
        test: z
          .string()
          .min(1)
          .max(120)
          .regex(/^[\w.\- ]+$/, "letters, digits, dot, dash, underscore only")
          .describe("Test id or class name, e.g. TC001 or TC001_CreateLead."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ test }) => {
      try {
        const project = loadProject(config.legacyDir);
        return ok(analyzeTest(project, resolveTest(project, test)));
      } catch (e) {
        if (e instanceof TestLookupError) return fail(e.message);
        return fail(`analyze_test failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );
}
