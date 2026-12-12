import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/**
 * MCP RESOURCE: the equivalence policy (plan section 6.4). compare_results implements it; the
 * resource lets the client and the user read the rules the verdict follows, in one place.
 */
export const POLICY_URI = "migration://policy/equivalence";

export const POLICY = `# Equivalence policy (LeafTaps migration)

A migrated test is equivalent to its legacy Selenium test only when ALL of these hold.
Equivalence is never claimed from "it passed".

| Check | Rule | compare_results today |
|---|---|---|
| Assertion parity | Every legacy \`verify*\` call has a matching \`expect\`, mapped by intent (title, text, attribute, displayed, selected), on the same element, with the same strength and the same expected value | Checked statically |
| Data parity | The same input rows run, the same number of times | Checked statically (row count; sheet values found in the code) |
| Outcome parity | Legacy and Playwright give the same pass/fail across 5 runs | not_checked: needs run_legacy |
| Flake rate | The Playwright flake rate is not worse than legacy's | not_checked: needs run_legacy |
| Evidence | A screenshot per business step on both sides, plus the Playwright trace | not_checked: needs runs on both sides |
| Runtime | Reported, never gating | not_checked |

## Assertion pairs
- **matched**: same element, same matcher strength, same expected value (or a value both sides build at run time).
- **differs**: paired, but Playwright checks less (exact became partial), more (partial became exact), the opposite (\`.not\`), a different value, or a fixed string where legacy uses a built value.
- **unverified**: paired, but the locators or the expected value cannot be compared without running.
- **unmatched**: no Playwright expect checks that element with that kind of assertion.
- **not_compared**: a legacy assertion the server cannot map (e.g. TestNG \`Assert.*\`); compare it by hand.

Extra Playwright expects are listed but do not fail the check; they can still change the outcome.

## Verdict
- \`not_equivalent\`: a check failed. Fix the Playwright code, never by weakening or deleting a legacy check.
- \`incomplete\`: nothing failed, but at least one check is unverified or not_checked.
- \`equivalent\`: every check passed. Not reachable until run_legacy exists.

## Limits of the static checks
- Only \`expect(...)\` and \`expect.soft(...)\` count as assertions; a hand-written \`if (...) throw\` does not.
- Calls are followed through step definitions, page-object methods and fields, fixtures (\`use(new X(page))\`) and helper functions in the target; packages are not read.
- Locators are compared by normal form: \`By.id("x")\` = \`#x\` = \`[id="x"]\`; \`By.linkText(t)\` = \`getByRole('link', { name: t })\`. Anything else (getByLabel, scoped locators) is unverified.
`;

export function registerPolicy(server: McpServer): void {
  server.registerResource(
    "equivalence-policy",
    POLICY_URI,
    {
      title: "Equivalence policy",
      description: "When a migrated test counts as equivalent to its legacy test, and which checks compare_results makes today.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: POLICY }] }),
  );
}
