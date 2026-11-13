/**
 * What each provider can do, and what it needs to do it.
 *
 * This is a description, not a router. The rail picker and the UI read it to
 * show the client which rails are capable of a given move; the client always
 * chooses. Nothing here ranks providers or selects a "best" route.
 *
 * Corridor detail that a provider publishes live — Honeycoin's supported
 * countries and currency uptime, everyone's live rates and limits — is
 * deliberately absent. A stale hardcoded corridor list is worse than no list,
 * so those providers are marked `catalogSource: 'live'` and queried at runtime.
 */
import { config } from '../config/index.js';
import { ConfigurationError } from '../errors/configuration.error.js';
import { providerChains, type ChainId } from '../lib/chains.js';
import type { TokenSymbol } from '../lib/tokens.js';
import { ProviderCapability } from '../types/index.js';
import type { ProviderId } from './contracts/common.js';

export interface ProviderDescriptor {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly capabilities: readonly ProviderCapability[];
  readonly assets: readonly TokenSymbol[];
  /**
   * Fiat currencies we can state from the provider's documentation. Empty when
   * `catalogSource` is `live`.
   */
  readonly fiatCurrencies: readonly string[];
  /** Whether the fiat catalogue is fixed or must be fetched from the provider. */
  readonly catalogSource: 'static' | 'live';
  /**
   * True when the provider runs its own KYC on the end user, which is what lets
   * Echo stay out of the compliance decision. False means the relationship is
   * merchant-level only and end-user verification has to come from elsewhere.
   */
  readonly ownsEndUserKyc: boolean;
  /** Environment variable names required outside stub mode. */
  readonly requiredCredentials: readonly string[];
}

const DESCRIPTORS: readonly ProviderDescriptor[] = [
  {
    id: 'privy',
    displayName: 'Privy',
    capabilities: [
      ProviderCapability.Wallet,
      ProviderCapability.Kyc,
      ProviderCapability.FiatIn,
      ProviderCapability.FiatOut,
      ProviderCapability.BankAccount,
      ProviderCapability.Swap,
      ProviderCapability.Earn,
    ],
    assets: ['USDC', 'USDT'],
    // Union across directions; deposit accounts and payouts differ, and the
    // live quote is always authoritative.
    fiatCurrencies: ['USD', 'EUR', 'GBP', 'BRL'],
    catalogSource: 'static',
    ownsEndUserKyc: true,
    requiredCredentials: ['PRIVY_APP_ID', 'PRIVY_APP_SECRET', 'PRIVY_VERIFICATION_KEY'],
  },
  {
    id: 'honeycoin',
    displayName: 'Honeycoin',
    capabilities: [
      ProviderCapability.FiatIn,
      ProviderCapability.FiatOut,
      ProviderCapability.BankAccount,
    ],
    assets: ['USDC'],
    fiatCurrencies: [],
    catalogSource: 'live',
    // Honeycoin onboards Echo as a merchant; its API exposes no end-user KYC,
    // so African corridors need verification from another provider.
    ownsEndUserKyc: false,
    requiredCredentials: ['HONEYCOIN_API_KEY', 'HONEYCOIN_PUBLIC_KEY', 'HONEYCOIN_WEBHOOK_SECRET'],
  },
  {
    id: 'avenia',
    displayName: 'Avenia',
    capabilities: [
      ProviderCapability.FiatIn,
      ProviderCapability.FiatOut,
      ProviderCapability.Kyc,
      ProviderCapability.BankAccount,
    ],
    assets: ['USDC'],
    fiatCurrencies: ['BRL'],
    catalogSource: 'static',
    ownsEndUserKyc: true,
    requiredCredentials: ['AVENIA_API_KEY', 'AVENIA_API_PRIVATE_KEY'],
  },
  {
    id: 'onmeta',
    displayName: 'OnMeta',
    capabilities: [
      ProviderCapability.FiatIn,
      ProviderCapability.FiatOut,
      ProviderCapability.Kyc,
      ProviderCapability.BankAccount,
    ],
    assets: ['USDC'],
    fiatCurrencies: ['INR'],
    catalogSource: 'static',
    ownsEndUserKyc: true,
    requiredCredentials: ['ONMETA_API_KEY', 'ONMETA_API_SECRET'],
  },
  {
    id: 'lydiam',
    displayName: 'Lydiam',
    capabilities: [ProviderCapability.FiatIn, ProviderCapability.FiatOut],
    assets: [],
    fiatCurrencies: [],
    catalogSource: 'live',
    ownsEndUserKyc: false,
    requiredCredentials: ['LYDIAM_API_BASE_URL', 'LYDIAM_API_KEY'],
  },
  {
    id: 'bcb',
    displayName: 'BCB Group',
    capabilities: [ProviderCapability.FiatIn, ProviderCapability.BankAccount],
    assets: [],
    fiatCurrencies: ['GBP', 'EUR', 'USD'],
    catalogSource: 'static',
    ownsEndUserKyc: false,
    requiredCredentials: ['BCB_CLIENT_ID', 'BCB_CLIENT_SECRET', 'BCB_ACCOUNT_ID'],
  },
  {
    id: 'plaid_us',
    displayName: 'Plaid',
    capabilities: [ProviderCapability.BankAccount],
    assets: [],
    fiatCurrencies: ['USD'],
    catalogSource: 'static',
    ownsEndUserKyc: false,
    requiredCredentials: ['PLAID_CLIENT_ID', 'PLAID_SECRET'],
  },
  {
    id: 'sumsub',
    displayName: 'Sumsub',
    capabilities: [ProviderCapability.Kyc],
    assets: [],
    fiatCurrencies: [],
    catalogSource: 'static',
    ownsEndUserKyc: true,
    requiredCredentials: ['SUMSUB_APP_TOKEN', 'SUMSUB_SECRET_KEY', 'SUMSUB_WEBHOOK_SECRET'],
  },
  {
    id: 'n3xt',
    displayName: 'N3XT',
    capabilities: [ProviderCapability.BusinessPayments],
    assets: [],
    fiatCurrencies: ['USD'],
    catalogSource: 'static',
    // N3XT's own login is their KYB. Rheza records the link; it does not decide.
    ownsEndUserKyc: true,
    requiredCredentials: ['N3XT_CREDENTIAL_SETS'],
  },
];

const BY_ID: ReadonlyMap<ProviderId, ProviderDescriptor> = new Map(
  DESCRIPTORS.map((descriptor) => [descriptor.id, descriptor]),
);

export function listProviders(): readonly ProviderDescriptor[] {
  return DESCRIPTORS;
}

export function getProviderDescriptor(id: string): ProviderDescriptor | null {
  return BY_ID.get(id as ProviderId) ?? null;
}

export function requireProviderDescriptor(id: string): ProviderDescriptor {
  const descriptor = getProviderDescriptor(id);
  if (!descriptor) {
    throw new ConfigurationError(`Unknown provider ${id}`);
  }
  return descriptor;
}

/** Chains the provider settles on, from the single chain mapping table. */
export function providerSettlementChains(id: ProviderId): readonly ChainId[] {
  return providerChains(id);
}

export function isProviderEnabled(id: string): boolean {
  return config.ENABLED_PROVIDERS.includes(id as ProviderId);
}

export function enabledProviders(): readonly ProviderDescriptor[] {
  return DESCRIPTORS.filter((descriptor) => isProviderEnabled(descriptor.id));
}

/**
 * Enabled providers offering a capability — what the rail picker renders.
 * Order follows this file and carries no preference.
 */
export function providersWithCapability(
  capability: ProviderCapability,
): readonly ProviderDescriptor[] {
  return enabledProviders().filter((descriptor) =>
    descriptor.capabilities.includes(capability),
  );
}

export function providerHasCapability(id: string, capability: ProviderCapability): boolean {
  return getProviderDescriptor(id)?.capabilities.includes(capability) ?? false;
}

/** Names of the credentials a provider is missing. Never their values. */
export function missingCredentials(id: string): readonly string[] {
  const descriptor = requireProviderDescriptor(id);
  return descriptor.requiredCredentials.filter((key) => credentialMissing(key));
}

function credentialMissing(key: string): boolean {
  const value = config[key as keyof typeof config];
  if (typeof value === 'string') {
    return value.length === 0;
  }
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).length === 0;
  }
  return true;
}

/**
 * Whether every credential this provider needs is present. Says nothing about
 * whether we should call it — that is the adapter mode's decision.
 */
export function hasCredentials(id: string): boolean {
  return missingCredentials(id).length === 0;
}

export function assertProviderConfigured(id: string): void {
  const missing = missingCredentials(id);
  if (missing.length > 0) {
    throw new ConfigurationError(
      `${requireProviderDescriptor(id).displayName} is enabled but missing ${missing.join(', ')}`,
      { provider: id, missing },
    );
  }
}
