import { describe, expect, it } from 'vitest';

import {
  CHAIN_BASE,
  CHAIN_BASE_SEPOLIA,
  CHAIN_ETHEREUM,
  CHAIN_POLYGON,
  chainByEvmChainId,
  enabledChains,
  fromProviderChainCode,
  getChain,
  isChainEnabled,
  isChainId,
  primaryChain,
  providerChains,
  providerSupportsChain,
  requireChain,
  toProviderChainCode,
} from '../../src/lib/chains.js';
import { ConfigurationError } from '../../src/errors/configuration.error.js';

describe('chain registry', () => {
  it('identifies supported CAIP-2 ids', () => {
    expect(isChainId(CHAIN_BASE)).toBe(true);
    expect(isChainId('eip155:42161')).toBe(false);
    expect(isChainId('bip122:000000000019d6689c085ae165831e93')).toBe(false);
  });

  it('exposes chain metadata', () => {
    const base = requireChain(CHAIN_BASE);
    expect(base.evmChainId).toBe(8453);
    expect(base.name).toBe('Base');
    expect(base.isTestnet).toBe(false);
    expect(base.explorerTxUrl('0xabc')).toBe('https://basescan.org/tx/0xabc');
  });

  it('requires more confirmations on Ethereum than on Base', () => {
    expect(requireChain(CHAIN_ETHEREUM).confirmations).toBeGreaterThan(
      requireChain(CHAIN_BASE).confirmations,
    );
  });

  it('marks only testnets as testnets', () => {
    expect(requireChain(CHAIN_BASE_SEPOLIA).isTestnet).toBe(true);
    expect(requireChain(CHAIN_POLYGON).isTestnet).toBe(false);
  });

  it('returns null rather than guessing on an unknown chain', () => {
    expect(getChain('eip155:999999')).toBeNull();
    expect(() => requireChain('eip155:999999')).toThrow(ConfigurationError);
  });

  it('looks up by numeric EVM chain id', () => {
    expect(chainByEvmChainId(8453)?.caip2).toBe(CHAIN_BASE);
    expect(chainByEvmChainId(42_161)).toBeNull();
  });

  it('defaults to Base as primary and enables it', () => {
    expect(primaryChain().caip2).toBe(CHAIN_BASE);
    expect(isChainEnabled(CHAIN_BASE)).toBe(true);
    expect(enabledChains().map((chain) => chain.caip2)).toContain(CHAIN_BASE);
  });
});

describe('provider chain codes', () => {
  it('uses each provider\u2019s own vocabulary for Base', () => {
    expect(toProviderChainCode('privy', CHAIN_BASE)).toBe('base');
    expect(toProviderChainCode('honeycoin', CHAIN_BASE)).toBe('BASE');
    expect(toProviderChainCode('avenia', CHAIN_BASE)).toBe('BASE');
    expect(toProviderChainCode('onmeta', CHAIN_BASE)).toBe('8453');
  });

  it('supports Base on every corridor provider, which is why it is primary', () => {
    for (const provider of ['privy', 'honeycoin', 'avenia', 'onmeta'] as const) {
      expect(providerSupportsChain(provider, CHAIN_BASE)).toBe(true);
    }
  });

  it('throws instead of guessing an unsupported provider chain', () => {
    expect(() => toProviderChainCode('honeycoin', CHAIN_BASE_SEPOLIA)).toThrow(ConfigurationError);
    expect(() => toProviderChainCode('bcb', CHAIN_BASE)).toThrow(ConfigurationError);
  });

  it('round-trips a provider code back to a chain, case-insensitively', () => {
    expect(fromProviderChainCode('honeycoin', 'BASE')?.caip2).toBe(CHAIN_BASE);
    expect(fromProviderChainCode('honeycoin', 'base')?.caip2).toBe(CHAIN_BASE);
    expect(fromProviderChainCode('onmeta', '137')?.caip2).toBe(CHAIN_POLYGON);
    expect(fromProviderChainCode('privy', 'solana')).toBeNull();
    expect(fromProviderChainCode('bcb', 'BASE')).toBeNull();
  });

  it('lists the chains a provider settles on', () => {
    expect(providerChains('onmeta')).toContain(CHAIN_BASE);
    expect(providerChains('sumsub')).toHaveLength(0);
  });
});
