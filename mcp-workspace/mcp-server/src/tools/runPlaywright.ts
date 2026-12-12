import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import type { Config } from "../config.js";
import { startPlaywrightRun, StartError } from "../runs/start.js";
import { fail, ok } from "./result.js";

export function registerRunPlaywright(server: McpServer, config: Config): void {
  server.registerTool(
    "run_playwright",
    {
      title: "Run a migrated test in Playwright",
      description:
        "Starts a Playwright run of ONE migrated test in the target project, by its legacy id (TC001 runs the scenario tagged @tc-001): generates specs with bddgen, then runs " +
        "`playwright test --grep` headless and sequentially, `runs` times with no retries so flakiness shows (use runs=5 for equivalence evidence). " +
        "Returns a run_id immediately; the run continues in the background, so call get_run to read the result. " +
        "Use it after converting a test, or to re-run one. It drives the live, shared LeafTaps site and creates data, so only one run can be active at a time and every run needs your data `prefix` (e.g. L07-). " +
        "It does not run the legacy Selenium test, compare results, edit code, or clean up data.",
      inputSchema: {
        test: z.string().min(1).max(40).regex(/^[\w@ -]+$/, "a test id such as TC001").describe("Legacy test id, e.g. TC001. It must already be migrated (a scenario tagged @tc-001 exists)."),
        prefix: z
          .string()
          .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/, "1-16 characters: letters, digits, dash, underscore")
          .describe("Your unique data prefix, e.g. L07-. Passed to the tests as DATA_PREFIX so created data is recognisable and removable."),
        runs: z.number().int().min(1).max(10).default(1).describe("Repetitions, run one after another. Default 1; use 5 to measure flakiness."),
        project: z
          .string()
          .regex(/^[a-z][a-z0-9-]{0,19}$/)
          .default("chrome")
          .describe("Playwright project (browser) to run. Default chrome."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ test, prefix, runs, project }) => {
      try {
        return ok(startPlaywrightRun(config, { test, prefix, runs, project }));
      } catch (e) {
        if (e instanceof StartError) return fail(e.message);
        return fail(`run_playwright failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );
}
