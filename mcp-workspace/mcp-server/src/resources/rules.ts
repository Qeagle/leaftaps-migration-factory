import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/**
 * MCP RESOURCE: content the client reads. It changes nothing and runs nothing.
 * A tool is something the client calls; a resource is something it (or the user) loads as context.
 */
export const RULES_URI = "migration://rules/selenium-to-playwright";

export const RULES = `# Selenium to Playwright mapping rules (LeafTaps)

## Constructs
| Legacy | Playwright TypeScript |
|---|---|
| ChromeDriver + WebDriverManager | Playwright-managed browsers |
| Implicit wait 30 s | Auto-waiting; set explicit \`expect\` timeouts only where needed |
| \`findElement(By.id("x"))\` | \`page.locator('#x')\`, or \`getByLabel\`/\`getByRole\` where the DOM supports it |
| \`By.className("smallSubmit")\` | \`page.locator('.smallSubmit')\`, then prefer a role locator if the element is a button |
| \`By.linkText(prop)\` | \`getByRole('link', { name })\` with text from \`i18n/*.json\` |
| \`@DataProvider\` + POI Excel | Loop over JSON rows, one test per row |
| \`@BeforeMethod\` login | Auth fixture with \`storageState\` |
| \`EventFiringWebDriver\` logging | Playwright trace and steps |
| ExtentReports | Playwright HTML reporter |
| \`verifyExactTitle\` | \`await expect(page).toHaveTitle(...)\` |
| \`switchToWindow(index)\` | \`context.waitForEvent('page')\` |
| \`Thread.sleep\` | Remove, replace with a web-first assertion |
| Cucumber steps on page methods | Dropped for the lab |

## Keep behaviour the same
- Every legacy \`verify*\` needs a matching \`expect\`: exact stays \`toHaveText\`, partial stays \`toContainText\`.
- Convert the value the test builds (see \`test_values\` in analyze_test), not the raw sheet value.
- Run the same data rows, the same number of times.
- Keep transforms such as \`.trim()\` where the legacy code has them.

## Shared instance
- LeafTaps is public and shared: created names must be unique and start with \`DATA_PREFIX\`.
- Never put credentials in code; they come from the environment.
`;

export function registerRules(server: McpServer): void {
  server.registerResource(
    "selenium-to-playwright-rules",
    RULES_URI,
    {
      title: "Selenium to Playwright mapping rules",
      description: "How each legacy construct maps to Playwright, what must stay equivalent, and the shared-instance data rules.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: RULES }] }),
  );
}
