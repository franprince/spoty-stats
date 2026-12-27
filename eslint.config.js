import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist', 'dist-video', 'dist-ssr', 'data']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node, Bun: 'readonly' },
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/EntityDetailsDialog.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(?:^|/)EntityDetails(?:\\.tsx?)?$',
              message:
                'Import EntityDetailsDialog instead of EntityDetails to preserve the lazy modal boundary.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/server/explore-album-runs.test.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'performance',
          property: 'now',
          message:
            'Avoid flaky wall-clock timing comparisons in explore-album-runs.test.ts; assert deterministic work counts instead.',
        },
        {
          object: 'Date',
          property: 'now',
          message:
            'Avoid flaky wall-clock timing comparisons in explore-album-runs.test.ts; assert deterministic work counts instead.',
        },
        {
          object: 'process',
          property: 'hrtime',
          message:
            'Avoid flaky wall-clock timing comparisons in explore-album-runs.test.ts; assert deterministic work counts instead.',
        },
        {
          object: 'Bun',
          property: 'nanoseconds',
          message:
            'Avoid flaky wall-clock timing comparisons in explore-album-runs.test.ts; assert deterministic work counts instead.',
        },
      ],
    },
  },
]);
