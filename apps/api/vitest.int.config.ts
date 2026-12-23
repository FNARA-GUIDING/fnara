import { defineConfig } from 'vitest/config';

/** Against the local stack (`pnpm dev:db`). */
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['**/*.int-spec.ts'],
    env: { NEST_LOG_LEVEL: 'warn' },
  },
});
