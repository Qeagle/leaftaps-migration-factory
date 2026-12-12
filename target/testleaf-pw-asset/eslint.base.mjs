import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Generated/ignored output every Playwright + playwright-bdd project shares. */
export const DEFAULT_IGNORES = [
  'dist/**',
  'node_modules/**',
  'vendor/**',
  '.artifacts/**',
  'playwright-report/**',
  'blob-report/**',
  'test-results/**',
  'cucumber-report/**',
  '.features-gen/**',
  '.auth/**',
];

/**
 * Shared flat-config base for the asset and its consumption projects: strict
 * TypeScript naming/type-import conventions. Projects append their own
 * layer-boundary rules (no-restricted-imports) after this.
 *
 * @param {{ tsconfigRootDir: string, ignores?: string[] }} options
 */
export function createBaseConfig({ tsconfigRootDir, ignores = [] }) {
  return tseslint.config(
    { ignores: [...DEFAULT_IGNORES, ...ignores] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      files: ['**/*.ts'],
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir,
        },
      },
      rules: {
        '@typescript-eslint/naming-convention': [
          'error',
          { selector: 'default', format: ['camelCase'] },
          { selector: 'variable', format: ['camelCase', 'UPPER_CASE', 'PascalCase'] },
          { selector: 'parameter', format: ['camelCase'], leadingUnderscore: 'allow' },
          { selector: 'typeLike', format: ['PascalCase'] },
          { selector: 'enumMember', format: ['PascalCase'] },
          { selector: 'import', format: null },
          { selector: 'property', format: null },
          { selector: 'objectLiteralProperty', format: null },
        ],
        '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
        '@typescript-eslint/consistent-type-imports': 'error',
      },
    },
  );
}
