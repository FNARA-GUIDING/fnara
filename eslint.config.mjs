import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const restrictedSdk = {
  'no-restricted-imports': ['error', {
    patterns: [
      { group: ['@fnara/contracts/schemas', '@fnara/contracts/schemas/*'], message: 'SDK and studio must not import Zod schemas.' },
      { regex: String.raw`^(?!\.{1,2}(/|$)|@fnara/(contracts|ui-primitives)$)`, message: 'Only @fnara/contracts and @fnara/ui-primitives are allowed.' },
      { group: ['node:*'], message: 'No Node built-ins in browser bundles.' },
    ],
  }],
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/.angular/**', '**/node_modules/**', '**/coverage/**', '**/test-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  {
    files: ['apps/sdk/src/**/*.ts', 'apps/studio/src/**/*.ts', 'packages/ui-primitives/src/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['apps/demo/site/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['apps/sdk/src/**/*.ts', 'apps/studio/src/**/*.ts'],
    rules: restrictedSdk,
  },
  {
    files: ['apps/sdk/src/**/*.test.ts', 'apps/studio/src/**/*.test.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['apps/api/src/**/*.ts', 'apps/dashboard/src/**/*.ts', 'packages/contracts/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@fnara/ui-primitives'], message: 'ui-primitives is for sdk and studio only.' }] }],
    },
  },
);
