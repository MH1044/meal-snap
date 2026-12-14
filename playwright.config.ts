import { defineConfig, devices } from '@playwright/test';

const PORT = 8787;

/**
 * E2E runs against the production build served by `wrangler dev`, so the Worker route,
 * static-asset routing, 404 handling and the _headers security policy are all exercised.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, testIgnore: /ai-live/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: /ai-live|screenshots/ },
    {
      // Live provider checks; each test skips unless its key is in the environment.
      name: 'ai-live',
      testMatch: /ai-live/,
      // Keys come from the environment: never record traces, video or screenshots here.
      use: { ...devices['Desktop Chrome'], trace: 'off', screenshot: 'off', video: 'off' },
    },
  ],
  webServer: {
    command: `npx wrangler dev --port ${PORT} --ip 127.0.0.1 --show-interactive-dev-session=false --log-level warn`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
