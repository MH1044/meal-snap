import { defineConfig, devices } from '@playwright/test';

const PORT = 8787;
const APP_PORT = 8797;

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
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, testIgnore: /ai-live|app-gate/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: /ai-live|screenshots|app-gate/ },
    // The downloaded app's pages (dist-app), with the app shell's commands mocked.
    { name: 'app-desktop', testMatch: /app-gate/, use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${APP_PORT}` } },
    { name: 'app-mobile', testMatch: /app-gate/, use: { ...devices['Pixel 7'], baseURL: `http://127.0.0.1:${APP_PORT}` } },
    {
      // Live provider checks; each test skips unless its key is in the environment.
      name: 'ai-live',
      testMatch: /ai-live/,
      // Keys come from the environment: never record traces, video or screenshots here.
      use: { ...devices['Desktop Chrome'], trace: 'off', screenshot: 'off', video: 'off' },
    },
  ],
  webServer: [{
    command: `npx wrangler dev --port ${PORT} --ip 127.0.0.1 --show-interactive-dev-session=false --log-level warn`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  }, {
    command: `npx vite preview --mode app --host 127.0.0.1 --port ${APP_PORT} --strictPort`,
    url: `http://127.0.0.1:${APP_PORT}/app/index.html`,
    reuseExistingServer: !process.env.CI,
  }],
});
