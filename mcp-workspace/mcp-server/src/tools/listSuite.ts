import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import { listSuite, SuiteLookupError } from "../analyze/suite.js";
import type { Config } from "../config.js";
import { loadProject } from "../parser/project.js";
import { fail, ok } from "./result.js";

export function registerListSuite(server: McpServer, config: Config): void {
  server.registerTool(
    "list_suite",
    {
      title: "List legacy Selenium suite",
      description:
        "Lists the legacy Selenium/TestNG tests: test ids (TC001...), the suite XML files that include them, each test's Excel data sheet (columns, row count), " +
        "the page objects, risk flags, and a complexity score with an effort estimate per test. " +
        "Use it first to see what exists, to pick a migration wave, or to check a test id before calling analyze_test. " +
        "Pass `suite` (e.g. SmokeTests.xml) to list only that suite. " +
        "Read-only static analysis: it does not run Java, Maven or a browser, does not read the Playwright project, and does not convert or change anything.",
      inputSchema: {
        suite: z
          .string()
          .max(100)
          .optional()
          .describe("Suite XML file name or suite name, e.g. SmokeTests.xml. Omit to list every test in the project."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ suite }) => {
      try {
        return ok(listSuite(loadProject(config.legacyDir), suite));
      } catch (e) {
        if (e instanceof SuiteLookupError) return fail(e.message);
        return fail(`list_suite failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );
}
