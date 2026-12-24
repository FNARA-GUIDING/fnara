import { defineConfig } from 'vitest/config';

/** Against the local stack (`pnpm dev:db`). */
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['**/*.int-spec.ts'],
    // One stack for all files: a release worker takes the builds of every project, also of another file.
    fileParallelism: false,
    env: { NEST_LOG_LEVEL: 'warn' },
  },
});
