import { describe, expect, it } from 'vitest';
import { getAddress } from 'viem';

import {
  CHAIN_BASE,
  CHAIN_BASE_SEPOLIA,
  CHAIN_ETHEREUM,
  CHAIN_POLYGON,
} from '../../src/lib/chains.js';
import {
  chainsForToken,
  getToken,
  listTokens,
  requireToken,
  tokenByAddress,
} from '../../src/lib/tokens.js';
import { ConfigurationError } from '../../src/errors/configuration.error.js';

describe('token registry', () => {
  it('holds the Circle-issued USDC address on each supported chain', () => {
    expect(requireToken(CHAIN_BASE, 'USDC').address).toBe(
      '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    );
    expect(requireToken(CHAIN_ETHEREUM, 'USDC').address).toBe(
      '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    );
    expect(requireToken(CHAIN_POLYGON, 'USDC').address).toBe(
      '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    );
    expect(requireToken(CHAIN_BASE_SEPOLIA, 'USDC').address).toBe(
      '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    );
  });

  it('holds Tether-issued USDT on Ethereum only', () => {
    expect(requireToken(CHAIN_ETHEREUM, 'USDT').address).toBe(
      '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    );
    // Tether does not issue USDT on Base; the token circulating there is an
    // unaffiliated bridged asset and must never be quoted as USDT.
    expect(getToken(CHAIN_BASE, 'USDT')).toBeNull();
    expect(getToken(CHAIN_POLYGON, 'USDT')).toBeNull();
    expect(chainsForToken('USDT')).toEqual([CHAIN_ETHEREUM]);
  });

  it('stores every address EIP-55 checksummed', () => {
    for (const chain of [CHAIN_BASE, CHAIN_ETHEREUM, CHAIN_POLYGON, CHAIN_BASE_SEPOLIA]) {
      for (const token of listTokens(chain)) {
        expect(token.address).toBe(getAddress(token.address));
      }
    }
  });

  it('uses six decimals for both stablecoins', () => {
    expect(requireToken(CHAIN_BASE, 'USDC').decimals).toBe(6);
    expect(requireToken(CHAIN_ETHEREUM, 'USDT').decimals).toBe(6);
  });

  it('accepts a lower-case symbol', () => {
    expect(requireToken(CHAIN_BASE, 'usdc').symbol).toBe('USDC');
  });

  it('throws rather than returning a default for an unsupported pairing', () => {
    expect(() => requireToken(CHAIN_BASE, 'USDT')).toThrow(ConfigurationError);
    expect(() => requireToken(CHAIN_BASE, 'DAI')).toThrow(ConfigurationError);
  });

  it('resolves a token from an on-chain log address, in any casing', () => {
    const usdc = requireToken(CHAIN_BASE, 'USDC');
    expect(tokenByAddress(CHAIN_BASE, usdc.address.toLowerCase())?.symbol).toBe('USDC');
    // The bridged USDbC contract is not in the registry.
    expect(tokenByAddress(CHAIN_BASE, '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA')).toBeNull();
    expect(tokenByAddress(CHAIN_BASE, 'not-an-address')).toBeNull();
  });

  it('does not leak tokens across chains', () => {
    const baseAddresses = listTokens(CHAIN_BASE).map((token) => token.address);
    expect(baseAddresses).not.toContain(requireToken(CHAIN_ETHEREUM, 'USDC').address);
  });
});
