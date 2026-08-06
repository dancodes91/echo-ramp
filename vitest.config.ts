import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Integration tests share one Postgres database and TRUNCATE it in setup,
    // so test files must not run in parallel.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://echo:echo@localhost:5432/echo_ramp_test',
      HMAC_SECRET_SALT: 'test-secret',
      JWT_SECRET: 'test-jwt-secret',
      DEV_SKIP_HMAC: 'true',
      DEV_SKIP_SUMSUB_WEBHOOK_SIG: 'true',
      DEV_SKIP_PLAID_WEBHOOK_SIG: 'true',
      DEV_SKIP_BCB_WEBHOOK_SIG: 'true',
      DEV_SKIP_LYDIAM_WEBHOOK_SIG: 'true',
      ADAPTER_MODE: 'stub',
      ROUTING_PROVIDER: 'lydiam',
      FIAT_PROVIDER: 'bcb',
      RELAX_STATE_GUARDS: 'true',
      QUEUE_ENABLED: 'false',
      XRPL_NETWORK: 'testnet',
      RLUSD_CURRENCY: '524C555344000000000000000000000000000000',
      RLUSD_ISSUER: 'rQhWct2fv4Vc4KRjRgMrxa8xPN9Zx9iLKV',
      XRPL_STUB_PROGRAMME_DEPOSIT_ADDRESS: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      XRPL_FAUCET_ENABLED: 'false',
    },
  },
});
