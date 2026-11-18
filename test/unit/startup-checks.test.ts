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

function stubValidSandbox(): void {
  stubValidProduction();
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('ADAPTER_MODE', 'sandbox');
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

  it('refuses a mainnet Safe chain', async () => {
    stubValidSandbox();
    vi.stubEnv('SAFE_CHAIN', 'eip155:1');
    await expectProblem(/SAFE_CHAIN eip155:1 is not an allowed Safe testnet/);
  });

  it('refuses stub mode in production', async () => {
    stubValidProduction();
    vi.stubEnv('ADAPTER_MODE', 'stub');
    await expectProblem(/ADAPTER_MODE must be live in production/);
  });

  it('refuses sandbox mode in production', async () => {
    stubValidProduction();
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    await expectProblem(/ADAPTER_MODE must be live in production/);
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
    vi.stubEnv('PRIVY_WEBHOOK_SECRET', 'whsec_test');
    await expectProblem(/PLATFORM_INTEGRATOR_ID is not set/);
  });

  it('refuses a development bypass left on in production', async () => {
    stubValidProduction();
    vi.stubEnv('DEV_SKIP_LYDIAM_WEBHOOK_SIG', 'true');
    await expectProblem(/DEV_SKIP_LYDIAM_WEBHOOK_SIG must be false outside stub mode/);
  });

  it('refuses relaxed state guards in production', async () => {
    stubValidProduction();
    vi.stubEnv('RELAX_STATE_GUARDS', 'true');
    await expectProblem(/RELAX_STATE_GUARDS must be false outside stub mode/);
  });

  it('refuses reusing the HMAC salt as the JWT secret in production', async () => {
    stubValidProduction();
    vi.stubEnv('JWT_SECRET', '');
    await expectProblem(/JWT_SECRET must be set explicitly outside stub mode/);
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
    await expectProblem(/ADMIN_API_KEY must be set to at least 32 characters outside stub mode/);
  });

  it('refuses production Privy without a webhook secret', async () => {
    stubValidProduction();
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');
    vi.stubEnv('PRIVY_APP_ID', 'app-id');
    vi.stubEnv('PRIVY_APP_SECRET', 'app-secret');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', 'verification-key');
    vi.stubEnv('PLATFORM_INTEGRATOR_ID', '11111111-1111-1111-1111-111111111111');
    await expectProblem(/PRIVY_WEBHOOK_SECRET is required outside stub mode when Privy is enabled/);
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

  it('passes on a complete sandbox configuration', async () => {
    stubValidSandbox();
    const runStartupChecks = await loadChecks();
    expect(() => runStartupChecks()).not.toThrow();
  });

  it('refuses HMAC skip in sandbox even when NODE_ENV is development', async () => {
    stubValidSandbox();
    vi.stubEnv('DEV_SKIP_HMAC', 'true');
    await expectProblem(/DEV_SKIP_HMAC must be false outside stub mode/);
  });

  it('refuses a missing JWT_SECRET in sandbox', async () => {
    stubValidSandbox();
    vi.stubEnv('JWT_SECRET', '');
    await expectProblem(/JWT_SECRET must be set explicitly outside stub mode/);
  });

  it('refuses Honeycoin without a webhook secret outside stub mode', async () => {
    stubValidSandbox();
    vi.stubEnv('ENABLED_PROVIDERS', 'honeycoin');
    vi.stubEnv('HONEYCOIN_API_KEY', 'key');
    vi.stubEnv('HONEYCOIN_PUBLIC_KEY', 'pub');
    await expectProblem(/Honeycoin is enabled but missing HONEYCOIN_WEBHOOK_SECRET/);
  });

  it('refuses N3XT money movement when the environment is production', async () => {
    stubValidProduction();
    vi.stubEnv('N3XT_ENVIRONMENT', 'production');
    vi.stubEnv('N3XT_MONEY_MOVEMENT_ENABLED', 'true');
    await expectProblem(/N3XT_MONEY_MOVEMENT_ENABLED cannot be true when N3XT_ENVIRONMENT is production/);
  });

  it('refuses local document storage outside stub mode', async () => {
    stubValidSandbox();
    vi.stubEnv('DOCUMENT_STORAGE_PROVIDER', 'local');
    vi.stubEnv('DOCUMENT_STORAGE_LOCAL_PUBLIC_URL', 'http://localhost:3000');
    await expectProblem(/DOCUMENT_STORAGE_PROVIDER=local is for development in stub mode only/);
  });

  it('refuses S3 document storage without its bucket and keys', async () => {
    stubValidProduction();
    vi.stubEnv('DOCUMENT_STORAGE_PROVIDER', 's3');
    vi.stubEnv('S3_REGION', 'us-east-1');
    await expectProblem(/DOCUMENT_STORAGE_PROVIDER=s3 is missing S3_DOCUMENTS_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY/);
  });

  it('refuses Resend email without a sender and app URL', async () => {
    stubValidProduction();
    vi.stubEnv('EMAIL_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    await expectProblem(/EMAIL_PROVIDER=resend is missing EMAIL_FROM, PLATFORM_APP_URL/);
  });

  it('refuses a production N3XT environment outside live mode', async () => {
    stubValidSandbox();
    vi.stubEnv('N3XT_ENVIRONMENT', 'production');
    await expectProblem(/N3XT_ENVIRONMENT=production requires ADAPTER_MODE=live/);
  });
});
