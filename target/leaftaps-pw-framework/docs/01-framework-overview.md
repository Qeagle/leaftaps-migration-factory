# Framework overview

Target of the Selenium → Playwright migration lab (LeafTaps CRM, 30 legacy tests TC001–TC030).

## Layout

| Path | Holds |
| --- | --- |
| `features/web/<module>/*.feature` | Gherkin scenarios, one file per module; tags `@web @regression @<module> @tc-<nnn>` |
| `steps/<module>/*.steps.ts` | Step definitions — the only BDD glue |
| `src/domains/<module>/pages` | Page objects (locators + actions, no assertions of business rules) |
| `src/domains/<module>/data` | Unique-data builders (parallel-safe) |
| `src/domains/<module>/<module>.fixture.ts` | Playwright fixtures exposing the pages |
| `src/fixtures` | Base test (from `@testleaf/pw-asset`), composed test, per-scenario state |
| `config/` | zod env schema + environment resolution |
| `tools/preflight.ts` | Checks config, browser and app reachability before a run |

## Construct mapping (Selenium → this framework)

| Selenium | Playwright here |
| --- | --- |
| `@BeforeMethod` driver + login | worker-scoped session in base fixture (login once per worker) |
| `driver.findElement(By.id(..))` | `page.locator('#..')` / `getByRole` — auto-waiting, no explicit waits |
| `@DataProvider` / Excel | Gherkin `Examples` tables or data builders |
| TestNG `@Test` | `Scenario` tagged `@tc-<nnn>` |
| `Assert.assertEquals` | `expect(locator).toHaveText(..)` (web-first, retrying) |
| screenshot on failure | Playwright trace/screenshot/video config in the asset |

## Rules

1. Steps call page objects through fixtures; they never use raw selectors.
2. Every created entity name comes from `buildLead()`-style builders (unique suffix).
3. No `waitForTimeout`; rely on web-first assertions.
4. Credentials only from environment variables.

## Status

TC001 (Create Lead) is implemented and was run green end-to-end against the live site. Edit and Delete locators follow the
legacy Selenium repo and the public page structure, and **must be confirmed against the live
site** before the remaining 29 scenarios are generated.
