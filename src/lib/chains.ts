/**
 * The chains Echo settles on, keyed by CAIP-2 id.
 *
 * Base is primary because it is the only chain all four rails support in both
 * directions. Ethereum mainnet is kept for large tickets and for USDT, which
 * Tether only issues natively there. Testnets exist for internal development
 * only — every provider's fiat leg is mainnet-only, so a testnet chain can
 * never carry a fiat movement.
 *
 * Providers each name chains differently, so the mapping lives here and nowhere
 * else. An unmapped chain is an error, never a guess.
 */
import type { Chain } from 'viem';
import { base, baseSepolia, mainnet, polygon, polygonAmoy, sepolia } from 'viem/chains';

import { config } from '../config/index.js';
import { ConfigurationError } from '../errors/configuration.error.js';
import type { ProviderId } from '../adapters/contracts/common.js';

/** CAIP-2 identifiers. These strings are the canonical chain key everywhere. */
export const CHAIN_BASE = 'eip155:8453';
export const CHAIN_ETHEREUM = 'eip155:1';
export const CHAIN_POLYGON = 'eip155:137';
export const CHAIN_BASE_SEPOLIA = 'eip155:84532';
export const CHAIN_ETHEREUM_SEPOLIA = 'eip155:11155111';
export const CHAIN_POLYGON_AMOY = 'eip155:80002';

export type ChainId =
  | typeof CHAIN_BASE
  | typeof CHAIN_ETHEREUM
  | typeof CHAIN_POLYGON
  | typeof CHAIN_BASE_SEPOLIA
  | typeof CHAIN_ETHEREUM_SEPOLIA
  | typeof CHAIN_POLYGON_AMOY;

export interface ChainDefinition {
  readonly caip2: ChainId;
  readonly evmChainId: number;
  readonly name: string;
  readonly nativeCurrency: string;
  readonly isTestnet: boolean;
  /**
   * Confirmations before a deposit counts as settled. Higher on Ethereum
   * because reorg cost scales with ticket size, and large tickets route there.
   */
  readonly confirmations: number;
  readonly explorerTxUrl: (txHash: string) => string;
}

const DEFINITIONS: Readonly<Record<ChainId, ChainDefinition>> = {
  [CHAIN_BASE]: {
    caip2: CHAIN_BASE,
    evmChainId: 8453,
    name: 'Base',
    nativeCurrency: 'ETH',
    isTestnet: false,
    confirmations: 12,
    explorerTxUrl: (txHash) => `https://basescan.org/tx/${txHash}`,
  },
  [CHAIN_ETHEREUM]: {
    caip2: CHAIN_ETHEREUM,
    evmChainId: 1,
    name: 'Ethereum',
    nativeCurrency: 'ETH',
    isTestnet: false,
    confirmations: 24,
    explorerTxUrl: (txHash) => `https://etherscan.io/tx/${txHash}`,
  },
  [CHAIN_POLYGON]: {
    caip2: CHAIN_POLYGON,
    evmChainId: 137,
    name: 'Polygon PoS',
    nativeCurrency: 'POL',
    isTestnet: false,
    confirmations: 64,
    explorerTxUrl: (txHash) => `https://polygonscan.com/tx/${txHash}`,
  },
  [CHAIN_BASE_SEPOLIA]: {
    caip2: CHAIN_BASE_SEPOLIA,
    evmChainId: 84532,
    name: 'Base Sepolia',
    nativeCurrency: 'ETH',
    isTestnet: true,
    confirmations: 2,
    explorerTxUrl: (txHash) => `https://sepolia.basescan.org/tx/${txHash}`,
  },
  [CHAIN_ETHEREUM_SEPOLIA]: {
    caip2: CHAIN_ETHEREUM_SEPOLIA,
    evmChainId: 11155111,
    name: 'Ethereum Sepolia',
    nativeCurrency: 'ETH',
    isTestnet: true,
    confirmations: 2,
    explorerTxUrl: (txHash) => `https://sepolia.etherscan.io/tx/${txHash}`,
  },
  [CHAIN_POLYGON_AMOY]: {
    caip2: CHAIN_POLYGON_AMOY,
    evmChainId: 80002,
    name: 'Polygon Amoy',
    nativeCurrency: 'POL',
    isTestnet: true,
    confirmations: 2,
    explorerTxUrl: (txHash) => `https://amoy.polygonscan.com/tx/${txHash}`,
  },
};

const BY_EVM_CHAIN_ID: ReadonlyMap<number, ChainDefinition> = new Map(
  Object.values(DEFINITIONS).map((chain) => [chain.evmChainId, chain]),
);

const RPC_ENV_KEYS: Readonly<Record<ChainId, keyof typeof config>> = {
  [CHAIN_BASE]: 'BASE_RPC_URL',
  [CHAIN_ETHEREUM]: 'ETHEREUM_RPC_URL',
  [CHAIN_POLYGON]: 'POLYGON_RPC_URL',
  [CHAIN_BASE_SEPOLIA]: 'BASE_SEPOLIA_RPC_URL',
  [CHAIN_ETHEREUM_SEPOLIA]: 'ETHEREUM_SEPOLIA_RPC_URL',
  [CHAIN_POLYGON_AMOY]: 'POLYGON_AMOY_RPC_URL',
};

export function isChainId(value: string): value is ChainId {
  return Object.hasOwn(DEFINITIONS, value);
}

export function getChain(caip2: string): ChainDefinition | null {
  return isChainId(caip2) ? DEFINITIONS[caip2] : null;
}

export function requireChain(caip2: string): ChainDefinition {
  const chain = getChain(caip2);
  if (!chain) {
    throw new ConfigurationError(`Unsupported chain ${caip2}`);
  }
  return chain;
}

export function chainByEvmChainId(evmChainId: number): ChainDefinition | null {
  return BY_EVM_CHAIN_ID.get(evmChainId) ?? null;
}

/** Chains switched on for this environment, in the configured order. */
export function enabledChains(): readonly ChainDefinition[] {
  return config.ENABLED_CHAINS.map((caip2) => requireChain(caip2));
}

export function isChainEnabled(caip2: string): boolean {
  return config.ENABLED_CHAINS.includes(caip2);
}

/** The chain Echo defaults to when the client expresses no preference. */
export function primaryChain(): ChainDefinition {
  return requireChain(config.PRIMARY_CHAIN);
}

/**
 * RPC endpoint for a chain. Absent configuration is an error rather than a
 * fallback to a public endpoint, which would be a silent reliability and
 * privacy downgrade in production (rule 6).
 */
export function requireRpcUrl(caip2: string): string {
  const chain = requireChain(caip2);
  const key = RPC_ENV_KEYS[chain.caip2];
  const url = config[key];
  if (typeof url !== 'string' || url.length === 0) {
    throw new ConfigurationError(
      `${chain.name} is enabled but ${String(key)} is not set`,
      { chain: chain.caip2 },
    );
  }
  return url;
}

export function hasRpcUrl(caip2: string): boolean {
  const chain = getChain(caip2);
  if (!chain) {
    return false;
  }
  const url = config[RPC_ENV_KEYS[chain.caip2]];
  return typeof url === 'string' && url.length > 0;
}

/** Viem chain object for RPC clients (multicall requires this). */
export function toViemChain(caip2: string): Chain {
  const chain = requireChain(caip2);
  switch (chain.caip2) {
    case CHAIN_BASE:
      return base;
    case CHAIN_ETHEREUM:
      return mainnet;
    case CHAIN_POLYGON:
      return polygon;
    case CHAIN_BASE_SEPOLIA:
      return baseSepolia;
    case CHAIN_ETHEREUM_SEPOLIA:
      return sepolia;
    case CHAIN_POLYGON_AMOY:
      return polygonAmoy;
    default: {
      const _exhaustive: never = chain.caip2;
      throw new ConfigurationError(`No viem chain mapping for ${_exhaustive}`);
    }
  }
}

// ─── Provider chain codes ────────────────────────────────────────────────────

/**
 * Each provider's own name for a chain, taken from its documentation.
 * A provider absent from this table does not settle on-chain at all.
 */
const PROVIDER_CHAIN_CODES: Partial<Record<ProviderId, Partial<Record<ChainId, string>>>> = {
  privy: {
    [CHAIN_BASE]: 'base',
    [CHAIN_ETHEREUM]: 'ethereum',
    [CHAIN_POLYGON]: 'polygon',
    [CHAIN_BASE_SEPOLIA]: 'base-sepolia',
    [CHAIN_ETHEREUM_SEPOLIA]: 'sepolia',
  },
  honeycoin: {
    [CHAIN_BASE]: 'BASE',
    [CHAIN_ETHEREUM]: 'ETHEREUM',
    [CHAIN_POLYGON]: 'POLYGON',
  },
  avenia: {
    [CHAIN_BASE]: 'BASE',
    [CHAIN_ETHEREUM]: 'ETHEREUM',
    [CHAIN_POLYGON]: 'POLYGON',
  },
  // OnMeta identifies chains by numeric EVM id.
  onmeta: {
    [CHAIN_BASE]: '8453',
    [CHAIN_ETHEREUM]: '1',
    [CHAIN_POLYGON]: '137',
  },
};

export function toProviderChainCode(provider: ProviderId, caip2: string): string {
  const chain = requireChain(caip2);
  const code = PROVIDER_CHAIN_CODES[provider]?.[chain.caip2];
  if (!code) {
    throw new ConfigurationError(`${provider} does not support ${chain.name}`, {
      provider,
      chain: chain.caip2,
    });
  }
  return code;
}

/** Reverse lookup for webhook payloads, which arrive in the provider's terms. */
export function fromProviderChainCode(provider: ProviderId, code: string): ChainDefinition | null {
  const mapping = PROVIDER_CHAIN_CODES[provider];
  if (!mapping) {
    return null;
  }
  const normalised = code.trim().toLowerCase();
  for (const [caip2, providerCode] of Object.entries(mapping)) {
    if (providerCode?.toLowerCase() === normalised) {
      return DEFINITIONS[caip2 as ChainId];
    }
  }
  return null;
}

export function providerSupportsChain(provider: ProviderId, caip2: string): boolean {
  const chain = getChain(caip2);
  return Boolean(chain && PROVIDER_CHAIN_CODES[provider]?.[chain.caip2]);
}

export function providerChains(provider: ProviderId): readonly ChainId[] {
  return Object.keys(PROVIDER_CHAIN_CODES[provider] ?? {}) as ChainId[];
}
