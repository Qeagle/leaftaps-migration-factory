import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod/v4";
import { RULES, RULES_URI } from "../resources/rules.js";

/**
 * MCP PROMPT: a workflow the USER starts. The server only returns text; the client then
 * follows it, calling tools. The rules resource is embedded so the client always has it.
 */
export function registerMigrateTestPrompt(server: McpServer): void {
  server.registerPrompt(
    "migrate-test",
    {
      title: "Migrate one legacy test",
      description: "Guided migration of one Selenium test: analyze, scaffold, finish, type-check, run, compare, report. Stops before any pull request.",
      argsSchema: {
        test: z.string().max(40).regex(/^[\w.\-]+$/, "a test id such as TC006").describe("Legacy test id, e.g. TC006"),
        prefix: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/).optional().describe("Your data prefix, e.g. L07-"),
      },
    },
    ({ test, prefix }) => ({
      description: `Migrate ${test} to Playwright`,
      messages: [
        { role: "user", content: { type: "resource", resource: { uri: RULES_URI, mimeType: "text/markdown", text: RULES } } },
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Migrate the legacy test ${test} to Playwright, following the mapping rules above.`,
              "",
              `1. Call analyze_test for ${test}. Note its assertions, test_values and risk flags.`,
              `2. Call migrate_test for ${test} to preview. If it is already migrated, say so and skip to step 5.`,
              "3. Call migrate_test with write=true. It creates the feature and any new files, and adds missing steps, locators and fixtures to existing files. If it reports a conflict, stop and tell me: do not create or overwrite the files another way.",
              "   Once written, finish every item in `todos` by reading the legacy code. Never delete or weaken an assertion to get a pass.",
              "4. Type-check the target project.",
              prefix
                ? `5. Call run_playwright with test ${test} and prefix ${prefix}, then get_run until it finishes.`
                : "5. Ask me for my data prefix before running: the run creates data on a shared public site. Then call run_playwright and get_run.",
              `6. Call compare_results for ${test}. Fix every assertion with status differs or unmatched in the Playwright code (never in the legacy expectation), re-run, and call it again.`,
              "7. Report: files created, the compare_results table (each legacy assertion with its matching expect and status), the run result, and anything left unverified or not_checked.",
              "",
              "A passing run does not prove equivalence with Selenium, and compare_results cannot compare run outcomes yet (no legacy run); say so.",
              "Stop there: do not commit, push or open a pull request.",
            ].join("\n"),
          },
        },
      ],
    }),
  );
}
