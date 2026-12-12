# LeafTaps Playwright BDD Framework (target framework)

Playwright + TypeScript + Gherkin (via [playwright-bdd](https://vitalets.github.io/playwright-bdd/)) target for
migrating the LeafTaps Selenium suite. Asset/consumption model:

| Repository | Holds |
| --- | --- |
| `testleaf-pw-asset` -> `@testleaf/pw-asset` | App-agnostic core: auth session, data ownership/cleanup, logging, base fixtures, env-schema and Playwright config builders, reporter, CLI tools, pipeline templates |
| this repo | LeafTaps-specific features, steps, page objects, fixtures, config |

## Setup

```bash
npm install                          # installs @testleaf/pw-asset from vendor/
npx playwright install --with-deps
cp .env.example .env                 # demo credentials are in the lab handout
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm test` | Generate specs from features, run everything |
| `npm run test:smoke` | Run `@smoke` scenarios |
| `npm run test:unit` | Config/unit tests |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run preflight` | Validate config, browsers, app reachability |
| `npm run steps:list` | List available step definitions |

`@testleaf/pw-asset` is installed from a tarball in `vendor/` (not `npm link`) because two copies of
`@playwright/test` break Playwright. Replace it with a registry dependency once the feed exists (`.npmrc`).

See `docs/01-framework-overview.md` for layout, the Selenium-to-Playwright construct mapping and rules.
