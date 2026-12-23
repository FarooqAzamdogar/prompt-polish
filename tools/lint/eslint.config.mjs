// ESLint configuration for the whole repository.
//
// It lives in this workspace, not at the repository root, because
// typescript-eslint needs the TypeScript 5.x JavaScript API and the extension
// itself compiles with TypeScript 7, which does not ship one. Run it from the
// repository root with `npm run lint`.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export default tseslint.config(
  {
    ignores: ['node_modules/**', 'tools/lint/node_modules/**', 'tools/mcp-check/node_modules/**', 'dist/**', 'out/**', '.vscode-test/**', 'website/dist/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { project: resolve(root, 'tsconfig.json'), tsconfigRootDir: root },
    },
    rules: {
      // Promises that nobody awaits are how an extension loses errors silently.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
    },
  },
  {
    // The eval runner is a command-line tool: printing is its job.
    files: ['evals/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    // Tests build deliberately loose fakes.
    files: ['tests/unit/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/unbound-method': 'off',
      // Fakes rethrow whatever failure the test handed them, typed unknown.
      '@typescript-eslint/only-throw-error': 'off',
    },
  },
  {
    // The website has its own tsconfig: its scripts need the DOM types and the extension's must not have them.
    files: ['website/**/*.ts'],
    languageOptions: {
      parserOptions: { project: resolve(root, 'website/tsconfig.json'), tsconfigRootDir: root },
    },
  },
  {
    // Scripts that run in the visitor's browser.
    files: ['website/src/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // The site build is a command-line tool: printing is its job.
    files: ['website/build.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    // Webview and website scripts run in a browser.
    files: ['media/**/*.js', 'website/assets/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, acquireVsCodeApi: 'readonly' } },
    rules: { eqeqeq: ['error', 'always'] },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.mocha } },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },
);
