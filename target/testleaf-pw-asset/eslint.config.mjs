import { createBaseConfig } from './eslint.base.mjs';

// Asset-internal boundaries: core is the lowest layer; reporting consumes result
// metadata only. Consumption projects never appear here — the asset has no
// knowledge of any application under test.
export default [
  ...createBaseConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['**/config/**', '../config', '../../config'], message: 'core must not import config.' },
          { group: ['**/fixtures/**'], message: 'core must not import fixtures.' },
          { group: ['**/reporting/**'], message: 'core must not import reporting transport.' },
          { group: ['**/cli/**', '**/tools/**'], message: 'core must not import CLI/tools.' },
        ],
      }],
    },
  },
  {
    files: ['src/reporting/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['**/fixtures/**'], message: 'reporting must consume result metadata, not fixtures/page objects.' },
        ],
      }],
    },
  },
  {
    // Playwright's fixture pattern destructures an (often empty) fixtures object per fixture.
    files: ['src/fixtures/**/*.ts'],
    rules: {
      'no-empty-pattern': 'off',
    },
  },
];
