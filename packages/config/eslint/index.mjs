import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Folders where money math lives. Floating-point and rounding helpers are banned here
 * (CLAUDE.md rule 1: money is bigint base units, never number).
 */
export const MONEY_PATHS = ['money', 'payments', 'ledger', 'invoices'].map(
  (dir) => `packages/core/src/${dir}/**/*.{ts,tsx}`,
);

const MONEY_MESSAGE =
  'Money must be bigint base units (CLAUDE.md rule 1): no parseFloat, Number(), Math.* or toFixed here.';

export default tseslint.config(
  {
    // tools/qie-probe, reference-contracts and reference-scripts stay at the repo root but are
    // excluded from lint (and typecheck).
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/dist/**',
      '**/coverage/**',
      '**/artifacts/**',
      '**/cache/**',
      '**/typechain-types/**',
      '**/next-env.d.ts',
      'tools/**',
      'reference-contracts/**',
      'reference-scripts/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // CLAUDE.md rule 15: no `any`, no @ts-ignore.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': 'allow-with-description' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Import boundary: packages/core is pure domain logic (SYSTEM_ARCHITECTURE.md §2).
    // It must not import next, react or anything under apps/.
    files: ['packages/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'next',
                'next/*',
                'react',
                'react/*',
                'react-dom',
                'react-dom/*',
                '@tidewire/web',
                '@tidewire/web/*',
                '@tidewire/worker',
                '@tidewire/worker/*',
                '**/apps/**',
              ],
              message:
                'packages/core must not import next, react or apps/* (it is pure domain logic).',
            },
          ],
        },
      ],
    },
  },
  {
    // Money bans (CLAUDE.md rule 1).
    files: MONEY_PATHS,
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'parseFloat', message: MONEY_MESSAGE },
        { name: 'Math', message: MONEY_MESSAGE },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', message: MONEY_MESSAGE },
        { object: 'Number', property: 'parseFloat', message: MONEY_MESSAGE },
        { property: 'toFixed', message: MONEY_MESSAGE },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.name='Number']", message: MONEY_MESSAGE },
        { selector: "NewExpression[callee.name='Number']", message: MONEY_MESSAGE },
        { selector: "CallExpression[callee.name='parseFloat']", message: MONEY_MESSAGE },
      ],
    },
  },
  {
    // Web app: Next.js, React hooks and accessibility rules (CLAUDE.md rule 19).
    files: ['apps/web/**/*.{ts,tsx}'],
    ...jsxA11y.flatConfigs.recommended,
    plugins: {
      ...jsxA11y.flatConfigs.recommended.plugins,
      '@next/next': nextPlugin,
      'react-hooks': reactHooks,
    },
    languageOptions: {
      ...jsxA11y.flatConfigs.recommended.languageOptions,
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      // App Router only: there is no pages/ directory for this rule to check.
      '@next/next/no-html-link-for-pages': 'off',
      ...reactHooks.configs.recommended.rules,
    },
  },
  prettier,
);
