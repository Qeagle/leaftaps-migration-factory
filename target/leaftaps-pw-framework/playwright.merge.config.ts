import { defineConfig } from '@playwright/test';

/**
 * Used only by `pw-asset merge-reports` (npx playwright merge-reports) to
 * render final HTML from blob reports produced by CI jobs. Deliberately
 * excludes the live framework reporter (network-side-effecting) — merging must
 * never re-emit remote reporting events (see docs/02-physical-structure.md).
 */
export default defineConfig({
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }]],
});
