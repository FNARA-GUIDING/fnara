import { defineConfig, devices } from '@playwright/test';

// Not the port of `pnpm dev`, so the tests run next to it.
const port = process.env.DEMO_PORT ?? '4310';
const url = `http://localhost:${port}`;

export default defineConfig({
  testDir: 'tests',
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: { ...devices['Desktop Chrome'], baseURL: url },
  webServer: { command: 'pnpm dev', url: `${url}/home`, env: { DEMO_PORT: port } },
});
