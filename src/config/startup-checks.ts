/**
 * Fail-fast configuration validation, run once at boot.
 *
 * The zod schema in `config/index.ts` checks that individual variables are
 * well-formed. This checks that the *combination* makes sense — an enabled
 * provider with no keys, a testnet chain in production, a development bypass
 * left switched on. Every one of those would otherwise surface as a quietly
 * degraded money path (rule 6).
 *
 * All problems are collected and reported together, so an operator fixes the
 * whole set in one pass instead of restarting once per missing variable.
 */
import { config } from './index.js';
import { enabledProviders, missingCredentials } from '../adapters/registry.js';
import { ConfigurationError } from '../errors/configuration.error.js';
import { getChain, hasRpcUrl } from '../lib/chains.js';
import { isHardenedAdapterMode, isStubMode } from '../lib/adapter-mode.js';

/** Bypasses that are useful locally and unacceptable outside stub mode. */
const DEVELOPMENT_BYPASSES = [
  'DEV_SKIP_HMAC',
  'DEV_SKIP_BCB_WEBHOOK_SIG',
  'DEV_SKIP_LYDIAM_WEBHOOK_SIG',
  'DEV_SKIP_SUMSUB_WEBHOOK_SIG',
  'DEV_SKIP_PLAID_WEBHOOK_SIG',
  'RELAX_STATE_GUARDS',
] as const;

function checkChains(problems: string[]): void {
  const isProduction = config.NODE_ENV === 'production';

  if (config.ENABLED_CHAINS.length === 0) {
    problems.push('ENABLED_CHAINS is empty; at least one chain is required');
  }

  for (const caip2 of config.ENABLED_CHAINS) {
    const chain = getChain(caip2);
    if (!chain) {
      problems.push(`ENABLED_CHAINS contains unsupported chain ${caip2}`);
      continue;
    }
    if (isProduction && chain.isTestnet) {
      problems.push(`${chain.name} is a testnet and cannot be enabled in production`);
    }
    // Without an RPC we cannot confirm a deposit, so an enabled chain we
    // cannot read is not a chain we can settle on.
    if (!isStubMode() && !hasRpcUrl(caip2)) {
      problems.push(`${chain.name} is enabled but has no RPC URL configured`);
    }
  }

  if (!config.ENABLED_CHAINS.includes(config.PRIMARY_CHAIN)) {
    problems.push(
      `PRIMARY_CHAIN ${config.PRIMARY_CHAIN} is not listed in ENABLED_CHAINS`,
    );
  }

  const safeChain = getChain(config.SAFE_CHAIN);
  if (!safeChain) {
    problems.push(`SAFE_CHAIN ${config.SAFE_CHAIN} is not a known chain`);
  } else if (
    !safeChain.isTestnet ||
    (safeChain.evmChainId !== 11155111 && safeChain.evmChainId !== 84532)
  ) {
    problems.push(
      `SAFE_CHAIN ${config.SAFE_CHAIN} is not an allowed Safe testnet. Ethereum mainnet and Base mainnet stay disabled.`,
    );
  }
}

function checkProviders(problems: string[]): void {
  if (isStubMode()) {
    return;
  }

  for (const provider of enabledProviders()) {
    const missing = missingCredentials(provider.id);
    if (missing.length > 0) {
      problems.push(
        `${provider.displayName} is enabled but missing ${missing.join(', ')}`,
      );
    }
  }
}

function checkPlatformAuth(problems: string[]): void {
  if (isStubMode()) {
    return;
  }
  // Privy logins map onto end_users, which are scoped to an integrator.
  if (config.ENABLED_PROVIDERS.includes('privy') && !config.PLATFORM_INTEGRATOR_ID) {
    problems.push('Privy is enabled but PLATFORM_INTEGRATOR_ID is not set');
  }
}

function checkHardenedMode(problems: string[]): void {
  if (config.NODE_ENV === 'production' && config.ADAPTER_MODE !== 'live') {
    problems.push('ADAPTER_MODE must be live in production');
  }

  if (!isHardenedAdapterMode() && config.NODE_ENV !== 'production') {
    return;
  }

  for (const bypass of DEVELOPMENT_BYPASSES) {
    if (config[bypass]) {
      problems.push(`${bypass} must be false outside stub mode`);
    }
  }

  // Falling back to HMAC_SECRET_SALT reuses one secret for two purposes.
  if (!process.env.JWT_SECRET) {
    problems.push('JWT_SECRET must be set explicitly outside stub mode');
  }

  if (!config.ADMIN_API_KEY || config.ADMIN_API_KEY.length < 32) {
    problems.push('ADMIN_API_KEY must be set to at least 32 characters outside stub mode');
  }

  if (config.ENABLED_PROVIDERS.includes('privy')) {
    if (!config.PRIVY_VERIFICATION_KEY) {
      problems.push('PRIVY_VERIFICATION_KEY is required outside stub mode when Privy is enabled');
    }
    if (!config.PRIVY_WEBHOOK_SECRET) {
      problems.push(
        'PRIVY_WEBHOOK_SECRET is required outside stub mode when Privy is enabled (POST /v1/webhooks/privy)',
      );
    }
  }

  if (config.XRPL_NETWORK === 'mainnet' && config.XRPL_FAUCET_ENABLED) {
    problems.push('XRPL_FAUCET_ENABLED must be false on mainnet');
  }
}

function checkN3xt(problems: string[]): void {
  if (config.N3XT_ENVIRONMENT === 'production' && config.ADAPTER_MODE !== 'live') {
    problems.push('N3XT_ENVIRONMENT=production requires ADAPTER_MODE=live');
  }
  if (config.N3XT_MONEY_MOVEMENT_ENABLED && config.N3XT_ENVIRONMENT === 'production') {
    problems.push(
      'N3XT_MONEY_MOVEMENT_ENABLED cannot be true when N3XT_ENVIRONMENT is production',
    );
  }
  if (config.N3XT_MONEY_MOVEMENT_ENABLED && !config.N3XT_ENVIRONMENT) {
    problems.push('N3XT_MONEY_MOVEMENT_ENABLED requires N3XT_ENVIRONMENT');
  }
  if (!isStubMode() && config.ENABLED_PROVIDERS.includes('n3xt') && !config.N3XT_ENVIRONMENT) {
    problems.push('N3XT is enabled but N3XT_ENVIRONMENT is not set');
  }
}

function checkDocumentStorage(problems: string[]): void {
  if (config.DOCUMENT_STORAGE_PROVIDER === 'local') {
    if (!isStubMode() || config.NODE_ENV === 'production') {
      problems.push('DOCUMENT_STORAGE_PROVIDER=local is for development in stub mode only');
    }
    if (!config.DOCUMENT_STORAGE_LOCAL_PUBLIC_URL) {
      problems.push('DOCUMENT_STORAGE_PROVIDER=local requires DOCUMENT_STORAGE_LOCAL_PUBLIC_URL');
    }
  }
  if (config.DOCUMENT_STORAGE_PROVIDER === 's3') {
    const missing = (
      ['S3_DOCUMENTS_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const
    ).filter((key) => !config[key]);
    if (missing.length > 0) {
      problems.push(`DOCUMENT_STORAGE_PROVIDER=s3 is missing ${missing.join(', ')}`);
    }
  }
}

function checkEmail(problems: string[]): void {
  if (config.EMAIL_PROVIDER === 'none') {
    return;
  }
  const missing = (['RESEND_API_KEY', 'EMAIL_FROM', 'PLATFORM_APP_URL'] as const).filter((key) => !config[key]);
  if (missing.length > 0) {
    problems.push(`EMAIL_PROVIDER=resend is missing ${missing.join(', ')}`);
  }
}

/** Throws a single {@link ConfigurationError} listing everything that is wrong. */
export function runStartupChecks(): void {
  const problems: string[] = [];

  checkChains(problems);
  checkProviders(problems);
  checkPlatformAuth(problems);
  checkHardenedMode(problems);
  checkN3xt(problems);
  checkDocumentStorage(problems);
  checkEmail(problems);

  if (problems.length > 0) {
    throw new ConfigurationError(
      `Invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
      { problems },
    );
  }
}
