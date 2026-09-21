import { describe, expect, it } from 'vitest';

import {
  defaultAssetForChain,
  isEvmWalletChain,
  isSupportedWalletChain,
  normalizeWalletChain,
  WALLET_CHAIN_BASE,
  WALLET_CHAIN_BASE_SEPOLIA,
  WALLET_CHAIN_ETHEREUM,
  WALLET_CHAIN_SEPOLIA,
  WALLET_CHAIN_XRPL,
} from '../../src/lib/wallet-chain.js';

describe('normalizeWalletChain', () => {
  it('keeps XRPL', () => {
    expect(normalizeWalletChain('xrpl')).toBe(WALLET_CHAIN_XRPL);
  });

  it('maps Ethereum aliases to CAIP-2', () => {
    expect(normalizeWalletChain('ETH')).toBe(WALLET_CHAIN_ETHEREUM);
    expect(normalizeWalletChain('ethereum')).toBe(WALLET_CHAIN_ETHEREUM);
    expect(normalizeWalletChain('eip155:1')).toBe(WALLET_CHAIN_ETHEREUM);
  });

  it('maps Sepolia aliases to CAIP-2', () => {
    expect(normalizeWalletChain('sepolia')).toBe(WALLET_CHAIN_SEPOLIA);
    expect(normalizeWalletChain('EIP155:11155111')).toBe(WALLET_CHAIN_SEPOLIA);
  });

  it('maps Base aliases to CAIP-2', () => {
    expect(normalizeWalletChain('base')).toBe(WALLET_CHAIN_BASE);
    expect(normalizeWalletChain('eip155:8453')).toBe(WALLET_CHAIN_BASE);
    expect(normalizeWalletChain('base-sepolia')).toBe(WALLET_CHAIN_BASE_SEPOLIA);
    expect(normalizeWalletChain('eip155:84532')).toBe(WALLET_CHAIN_BASE_SEPOLIA);
  });
});

describe('isSupportedWalletChain', () => {
  it('allows XRPL, Ethereum, Sepolia, Base, and Base Sepolia', () => {
    expect(isSupportedWalletChain(WALLET_CHAIN_XRPL)).toBe(true);
    expect(isSupportedWalletChain(WALLET_CHAIN_ETHEREUM)).toBe(true);
    expect(isSupportedWalletChain(WALLET_CHAIN_SEPOLIA)).toBe(true);
    expect(isSupportedWalletChain(WALLET_CHAIN_BASE)).toBe(true);
    expect(isSupportedWalletChain(WALLET_CHAIN_BASE_SEPOLIA)).toBe(true);
    expect(isSupportedWalletChain('EIP155:137')).toBe(false);
  });
});

describe('defaultAssetForChain', () => {
  it('defaults EVM to USDC and XRPL to RLUSD', () => {
    expect(defaultAssetForChain(WALLET_CHAIN_SEPOLIA)).toBe('USDC');
    expect(defaultAssetForChain(WALLET_CHAIN_BASE)).toBe('USDC');
    expect(defaultAssetForChain(WALLET_CHAIN_XRPL)).toBe('RLUSD');
    expect(isEvmWalletChain(WALLET_CHAIN_SEPOLIA)).toBe(true);
    expect(isEvmWalletChain(WALLET_CHAIN_BASE)).toBe(true);
  });
});
