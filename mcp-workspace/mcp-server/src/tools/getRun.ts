import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import type { Config } from "../config.js";
import { readRunWaiting } from "../runs/read.js";
import { RunLookupError } from "../runs/store.js";
import { fail, ok } from "./result.js";

export function registerGetRun(server: McpServer, config: Config): void {
  server.registerTool(
    "get_run",
    {
      title: "Get a run's status and results",
      description:
        "Reads one run from disk by run_id: overall status (running, passed, failed, flaky, timed_out, error), the verdict and duration of each repetition, " +
        "each test's error text, and paths to its trace, screenshots, video and HTML report. " +
        "Use it after run_playwright, repeatedly until status is not 'running' (wait_s waits up to 30 seconds per call), then to read evidence. " +
        "`error` means no verdict could be produced (build, crash, no tests matched) and is different from `failed` (the test ran and failed). " +
        "Read-only: it does not start, stop or retry a run, and does not compare legacy and Playwright results (that is compare_results).",
      inputSchema: {
        run_id: z.string().min(1).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "a run_id from run_playwright").describe("The run_id returned by run_playwright."),
        wait_s: z.number().int().min(0).max(30).default(0).describe("Wait up to this many seconds for the run to finish before answering. Default 0 (answer now)."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ run_id, wait_s }) => {
      try {
        return ok(await readRunWaiting(config, run_id, wait_s * 1000));
      } catch (e) {
        if (e instanceof RunLookupError) return fail(e.message);
        return fail(`get_run failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );
}
