import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function loadChecks() {
  const { runStartupChecks } = await import('../../src/config/startup-checks.js');
  return runStartupChecks;
}

/**
 * Resolved from the live module graph. `vi.resetModules` gives each test its
 * own copy of the error class, so a statically imported one would never match.
 */
async function loadConfigurationError() {
  const { ConfigurationError } = await import('../../src/errors/configuration.error.js');
  return ConfigurationError;
}

/** Everything a production boot needs, so each test can break exactly one thing. */
function stubValidProduction(): void {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('ADAPTER_MODE', 'live');
  vi.stubEnv('JWT_SECRET', 'production-jwt-secret');
  vi.stubEnv('ADMIN_API_KEY', 'production-admin-api-key-32chars-min');
  vi.stubEnv('DEV_SKIP_HMAC', 'false');
  vi.stubEnv('DEV_SKIP_BCB_WEBHOOK_SIG', 'false');
  vi.stubEnv('DEV_SKIP_LYDIAM_WEBHOOK_SIG', 'false');
  vi.stubEnv('DEV_SKIP_SUMSUB_WEBHOOK_SIG', 'false');
  vi.stubEnv('DEV_SKIP_PLAID_WEBHOOK_SIG', 'false');
  vi.stubEnv('RELAX_STATE_GUARDS', 'false');
  vi.stubEnv('ENABLED_CHAINS', 'eip155:8453');
  vi.stubEnv('PRIMARY_CHAIN', 'eip155:8453');
  vi.stubEnv('BASE_RPC_URL', 'https://base.example/rpc');
  vi.stubEnv('ENABLED_PROVIDERS', '');
}

async function expectProblem(pattern: RegExp): Promise<void> {
  const runStartupChecks = await loadChecks();
  const ConfigurationError = await loadConfigurationError();
  try {
    runStartupChecks();
    expect.unreachable('expected a ConfigurationError');
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigurationError);
    expect((error as Error).message).toMatch(pattern);
  }
}

describe('runStartupChecks', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('passes on the default test configuration', async () => {
    const runStartupChecks = await loadChecks();
    expect(() => runStartupChecks()).not.toThrow();
  });

  it('passes on a complete production configuration', async () => {
    stubValidProduction();
    const runStartupChecks = await loadChecks();
    expect(() => runStartupChecks()).not.toThrow();
  });

  it('refuses stub mode in production', async () => {
    stubValidProduction();
    vi.stubEnv('ADAPTER_MODE', 'stub');
    await expectProblem(/ADAPTER_MODE=stub is not permitted in production/);
  });

  it('refuses a testnet chain in production', async () => {
    stubValidProduction();
    vi.stubEnv('ENABLED_CHAINS', 'eip155:8453,eip155:84532');
    vi.stubEnv('BASE_SEPOLIA_RPC_URL', 'https://base-sepolia.example/rpc');
    await expectProblem(/Base Sepolia is a testnet and cannot be enabled in production/);
  });

  it('refuses a primary chain that is not enabled', async () => {
    stubValidProduction();
    vi.stubEnv('PRIMARY_CHAIN', 'eip155:1');
    await expectProblem(/PRIMARY_CHAIN eip155:1 is not listed in ENABLED_CHAINS/);
  });

  it('refuses an enabled chain with no RPC endpoint', async () => {
    stubValidProduction();
    vi.stubEnv('ENABLED_CHAINS', 'eip155:8453,eip155:1');
    vi.stubEnv('PRIMARY_CHAIN', 'eip155:8453');
    await expectProblem(/Ethereum is enabled but has no RPC URL configured/);
  });

  it('refuses an enabled provider with no credentials', async () => {
    stubValidProduction();
    vi.stubEnv('ENABLED_PROVIDERS', 'honeycoin');
    await expectProblem(/Honeycoin is enabled but missing HONEYCOIN_API_KEY/);
  });

  it('refuses Privy without a platform integrator to map logins onto', async () => {
    stubValidProduction();
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');
    vi.stubEnv('PRIVY_APP_ID', 'app-id');
    vi.stubEnv('PRIVY_APP_SECRET', 'app-secret');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', 'verification-key');
    await expectProblem(/PLATFORM_INTEGRATOR_ID is not set/);
  });

  it('refuses a development bypass left on in production', async () => {
    stubValidProduction();
    vi.stubEnv('DEV_SKIP_LYDIAM_WEBHOOK_SIG', 'true');
    await expectProblem(/DEV_SKIP_LYDIAM_WEBHOOK_SIG must be false in production/);
  });

  it('refuses relaxed state guards in production', async () => {
    stubValidProduction();
    vi.stubEnv('RELAX_STATE_GUARDS', 'true');
    await expectProblem(/RELAX_STATE_GUARDS must be false in production/);
  });

  it('refuses reusing the HMAC salt as the JWT secret in production', async () => {
    stubValidProduction();
    vi.stubEnv('JWT_SECRET', '');
    await expectProblem(/JWT_SECRET must be set explicitly in production/);
  });

  it('refuses the XRPL faucet on mainnet', async () => {
    stubValidProduction();
    vi.stubEnv('XRPL_NETWORK', 'mainnet');
    vi.stubEnv('XRPL_FAUCET_ENABLED', 'true');
    vi.stubEnv('RLUSD_ISSUER', 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De');
    await expectProblem(/XRPL_FAUCET_ENABLED must be false on mainnet/);
  });

  it('refuses production without an admin API key', async () => {
    stubValidProduction();
    vi.stubEnv('ADMIN_API_KEY', '');
    await expectProblem(/ADMIN_API_KEY must be set to at least 32 characters in production/);
  });

  it('refuses production Privy without a webhook secret', async () => {
    stubValidProduction();
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');
    vi.stubEnv('PRIVY_APP_ID', 'app-id');
    vi.stubEnv('PRIVY_APP_SECRET', 'app-secret');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', 'verification-key');
    vi.stubEnv('PLATFORM_INTEGRATOR_ID', '11111111-1111-1111-1111-111111111111');
    await expectProblem(/PRIVY_WEBHOOK_SECRET/);
  });

  it('reports every problem at once', async () => {
    stubValidProduction();
    vi.stubEnv('PRIMARY_CHAIN', 'eip155:1');
    vi.stubEnv('ENABLED_PROVIDERS', 'honeycoin');
    vi.stubEnv('RELAX_STATE_GUARDS', 'true');

    const runStartupChecks = await loadChecks();
    try {
      runStartupChecks();
      expect.unreachable('expected a ConfigurationError');
    } catch (error) {
      const { details } = error as { details?: { problems?: string[] } };
      expect(details?.problems).toHaveLength(3);
    }
  });

  function stubValidSandbox(): void {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('JWT_SECRET', 'sandbox-jwt-secret-not-the-hmac-salt');
    vi.stubEnv('ADMIN_API_KEY', 'sandbox-admin-api-key-32chars-min');
    vi.stubEnv('DEV_SKIP_HMAC', 'false');
    vi.stubEnv('DEV_SKIP_BCB_WEBHOOK_SIG', 'false');
    vi.stubEnv('DEV_SKIP_LYDIAM_WEBHOOK_SIG', 'false');
    vi.stubEnv('DEV_SKIP_SUMSUB_WEBHOOK_SIG', 'false');
    vi.stubEnv('DEV_SKIP_PLAID_WEBHOOK_SIG', 'false');
    vi.stubEnv('RELAX_STATE_GUARDS', 'false');
    vi.stubEnv('ENABLED_CHAINS', 'eip155:8453');
    vi.stubEnv('PRIMARY_CHAIN', 'eip155:8453');
    vi.stubEnv('BASE_RPC_URL', 'https://base.example/rpc');
    vi.stubEnv('ENABLED_PROVIDERS', '');
  }

  it('passes on a complete sandbox configuration', async () => {
    stubValidSandbox();
    const runStartupChecks = await loadChecks();
    expect(() => runStartupChecks()).not.toThrow();
  });

  it('refuses DEV_SKIP_HMAC in sandbox even when NODE_ENV is development', async () => {
    stubValidSandbox();
    vi.stubEnv('DEV_SKIP_HMAC', 'true');
    await expectProblem(/DEV_SKIP_HMAC must be false when ADAPTER_MODE=sandbox/);
  });

  it('refuses sandbox without an explicit JWT_SECRET', async () => {
    stubValidSandbox();
    vi.stubEnv('JWT_SECRET', '');
    await expectProblem(/JWT_SECRET must be set explicitly when ADAPTER_MODE=sandbox/);
  });

  it('refuses sandbox without an admin API key', async () => {
    stubValidSandbox();
    vi.stubEnv('ADMIN_API_KEY', '');
    await expectProblem(/ADMIN_API_KEY must be set to at least 32 characters when ADAPTER_MODE=sandbox/);
  });

  it('refuses sandbox Privy without a webhook secret', async () => {
    stubValidSandbox();
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');
    vi.stubEnv('PRIVY_APP_ID', 'app-id');
    vi.stubEnv('PRIVY_APP_SECRET', 'app-secret');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', 'verification-key');
    vi.stubEnv('PLATFORM_INTEGRATOR_ID', '11111111-1111-4111-8111-111111111111');
    await expectProblem(/PRIVY_WEBHOOK_SECRET/);
  });

  it('refuses sandbox Honeycoin without a webhook secret', async () => {
    stubValidSandbox();
    vi.stubEnv('ENABLED_PROVIDERS', 'honeycoin');
    vi.stubEnv('HONEYCOIN_API_KEY', 'hc-key');
    vi.stubEnv('HONEYCOIN_PUBLIC_KEY', 'hc-public');
    await expectProblem(/HONEYCOIN_WEBHOOK_SECRET/);
  });

  it('refuses sandbox without an RPC for the primary chain', async () => {
    stubValidSandbox();
    vi.stubEnv('BASE_RPC_URL', '');
    await expectProblem(/Base is enabled but has no RPC URL configured/);
  });
});
