import { createBaseConfig } from '@testleaf/pw-asset/eslint';

// Shared conventions come from the asset; the boundaries below are this
// project's (see docs/02-physical-structure.md "Boundaries"): step definitions
// are the only BDD glue — nothing else imports them; domain code (pages,
// components, clients) knows nothing of steps or reporting transport; steps
// drive the application through fixtures/domain objects, never reporting/tools.
const STEPS_IMPORT = { group: ['@steps/*', '**/steps/**'], message: 'Only step definition files may import step definitions.' };
const REPORTING_IMPORT = {
  group: ['@testleaf/pw-asset/reporter', '@testleaf/pw-asset/reporting', '@testleaf/pw-asset/tools'],
  message: 'Reporting transport and tools are wired by playwright.config.ts / tools/, not imported by test code.',
};

export default [
  ...createBaseConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ['src/**/*.ts', 'config/**/*.ts', 'tools/**/*.ts', 'verification/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [STEPS_IMPORT] }],
    },
  },
  {
    files: ['src/domains/**/*.ts', 'src/fixtures/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [STEPS_IMPORT, REPORTING_IMPORT] }],
    },
  },
  {
    files: ['steps/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [REPORTING_IMPORT] }],
    },
  },
  {
    // Playwright's fixture pattern destructures an (often empty) fixtures object per fixture.
    files: ['src/fixtures/**/*.ts', 'src/domains/**/*.fixture.ts', 'steps/**/*.ts'],
    rules: {
      'no-empty-pattern': 'off',
    },
  },
];
