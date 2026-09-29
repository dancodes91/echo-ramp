import { defineConfig } from '@playwright/test';

const HOST_PAGE_PORT = 5199;
const HOST_PAGE_ORIGIN = `http://127.0.0.1:${HOST_PAGE_PORT}`;

export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/global-setup.ts',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: HOST_PAGE_ORIGIN,
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: 'node dist/main.js',
      port: 3000,
      reuseExistingServer: !process.env.CI,
      env: {
        ...process.env,
        PORT: '3000',
        ADAPTER_MODE: 'stub',
        RELAX_STATE_GUARDS: 'true',
        DEV_SKIP_HMAC: 'true',
        DEV_SKIP_SUMSUB_WEBHOOK_SIG: 'true',
        DEV_SKIP_PLAID_WEBHOOK_SIG: 'true',
        DEV_SKIP_BCB_WEBHOOK_SIG: 'true',
        DEV_SKIP_LYDIAM_WEBHOOK_SIG: 'true',
      },
    },
    {
      command: 'npm run preview -w @echo-ramp/widget',
      port: 5173,
      reuseExistingServer: !process.env.CI,
      env: {
        ...process.env,
        // The widget's CSP frame-ancestors must admit the fixture host page, or Chromium blanks the iframe.
        VITE_WIDGET_FRAME_ANCESTORS: `'self' ${HOST_PAGE_ORIGIN} http://localhost:${HOST_PAGE_PORT}`,
      },
    },
    {
      command: `npx --yes serve test/e2e/fixtures -p ${HOST_PAGE_PORT}`,
      port: HOST_PAGE_PORT,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
