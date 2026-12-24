import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env['DASHBOARD_PORT'] ?? 4200);

/** Runs the development build, which has the `/samples` page. Supabase is replaced inside the tests. */
export default defineConfig({
  testDir: 'tests',
  workers: 2,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${port}` },
  webServer: {
    // Without prebundling: it finds new packages while pages load, and those pages then stay empty.
    command: `pnpm exec ng serve --port ${port} --no-hmr --no-live-reload --no-prebundle`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
