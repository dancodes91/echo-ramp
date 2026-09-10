/**
 * The ERC-20 tokens Echo moves, per chain.
 *
 * Every address below is taken from the issuer's own documentation — Circle's
 * USDC contract address list and Tether's supported-protocols page — and is
 * checksummed at module load, so a mistyped character fails the boot rather
 * than sending funds into a void.
 *
 * Two deliberate omissions:
 *
 * - **No USDT on Base.** Tether does not issue USDT on Base. The token
 *   circulating there is an unaffiliated bridged asset, so USDT off Ethereum is
 *   not something we will quote.
 * - **No bridged variants.** USDbC on Base and USDC.e on Polygon are not
 *   Circle-issued and are excluded; balances in them are not Echo balances.
 */
import { getAddress, isAddress } from 'viem';

import { ConfigurationError } from '../errors/configuration.error.js';
import {
  CHAIN_BASE,
  CHAIN_BASE_SEPOLIA,
  CHAIN_ETHEREUM,
  CHAIN_ETHEREUM_SEPOLIA,
  CHAIN_POLYGON,
  CHAIN_POLYGON_AMOY,
  requireChain,
  type ChainId,
} from './chains.js';

export type TokenSymbol = 'USDC' | 'USDT';

export interface TokenDefinition {
  readonly symbol: TokenSymbol;
  readonly chain: ChainId;
  /** EIP-55 checksummed contract address. */
  readonly address: string;
  readonly decimals: number;
  readonly displayName: string;
}

interface TokenSeed {
  readonly symbol: TokenSymbol;
  readonly address: string;
  readonly decimals: number;
  readonly displayName: string;
}

/** Source: developers.circle.com/stablecoins/usdc-contract-addresses. */
const USDC_ADDRESSES: Partial<Record<ChainId, string>> = {
  [CHAIN_BASE]: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  [CHAIN_ETHEREUM]: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  [CHAIN_POLYGON]: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
  [CHAIN_BASE_SEPOLIA]: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  [CHAIN_ETHEREUM_SEPOLIA]: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  [CHAIN_POLYGON_AMOY]: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582',
};

/** Source: tether.to/en/supported-protocols. Ethereum only, by design. */
const USDT_ADDRESSES: Partial<Record<ChainId, string>> = {
  [CHAIN_ETHEREUM]: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
};

function seedsForChain(chain: ChainId): TokenSeed[] {
  const seeds: TokenSeed[] = [];
  const usdc = USDC_ADDRESSES[chain];
  if (usdc) {
    seeds.push({ symbol: 'USDC', address: usdc, decimals: 6, displayName: 'USD Coin' });
  }
  const usdt = USDT_ADDRESSES[chain];
  if (usdt) {
    seeds.push({ symbol: 'USDT', address: usdt, decimals: 6, displayName: 'Tether USD' });
  }
  return seeds;
}

function buildRegistry(): ReadonlyMap<string, TokenDefinition> {
  const registry = new Map<string, TokenDefinition>();
  const chains: ChainId[] = [
    CHAIN_BASE,
    CHAIN_ETHEREUM,
    CHAIN_POLYGON,
    CHAIN_BASE_SEPOLIA,
    CHAIN_ETHEREUM_SEPOLIA,
    CHAIN_POLYGON_AMOY,
  ];

  for (const chain of chains) {
    for (const seed of seedsForChain(chain)) {
      if (!isAddress(seed.address, { strict: false })) {
        throw new ConfigurationError(
          `Token registry has a malformed address for ${seed.symbol} on ${chain}`,
        );
      }
      registry.set(tokenKey(chain, seed.symbol), {
        symbol: seed.symbol,
        chain,
        // Throws if the literal above is not correctly checksummed.
        address: getAddress(seed.address),
        decimals: seed.decimals,
        displayName: seed.displayName,
      });
    }
  }

  return registry;
}

function tokenKey(chain: string, symbol: string): string {
  return `${chain}|${symbol.toUpperCase()}`;
}

const REGISTRY = buildRegistry();

export function getToken(chain: string, symbol: string): TokenDefinition | null {
  return REGISTRY.get(tokenKey(chain, symbol)) ?? null;
}

export function requireToken(chain: string, symbol: string): TokenDefinition {
  const token = getToken(chain, symbol);
  if (!token) {
    const chainName = requireChain(chain).name;
    throw new ConfigurationError(`${symbol.toUpperCase()} is not supported on ${chainName}`, {
      chain,
      symbol: symbol.toUpperCase(),
    });
  }
  return token;
}

export function listTokens(chain: string): readonly TokenDefinition[] {
  return [...REGISTRY.values()].filter((token) => token.chain === chain);
}

/** Reverse lookup for on-chain logs, which carry an address and no symbol. */
export function tokenByAddress(chain: string, address: string): TokenDefinition | null {
  if (!isAddress(address, { strict: false })) {
    return null;
  }
  const checksummed = getAddress(address);
  return listTokens(chain).find((token) => token.address === checksummed) ?? null;
}

/** Chains on which a given asset can be held. */
export function chainsForToken(symbol: string): readonly ChainId[] {
  const wanted = symbol.toUpperCase();
  return [...REGISTRY.values()]
    .filter((token) => token.symbol === wanted)
    .map((token) => token.chain);
}
