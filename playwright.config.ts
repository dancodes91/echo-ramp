import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/global-setup.ts',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://127.0.0.1:5199',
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
    },
    {
      command: 'npx --yes serve test/e2e/fixtures -p 5199',
      port: 5199,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
