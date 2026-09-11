import { describe, expect, it } from 'vitest';

import {
  moneyFromSwapBaseUnits,
  parseDefiWebhook,
  resolveDefiAsset,
  toEarnClaimChain,
  toTransferChainCode,
} from '../../src/adapters/privy/privy-defi-map.js';
import { CHAIN_BASE, CHAIN_BASE_SEPOLIA, CHAIN_ETHEREUM, CHAIN_ETHEREUM_SEPOLIA } from '../../src/lib/chains.js';

describe('privy-defi-map', () => {
  it('resolves USDC on Base to Circle’s contract and ETH to native', () => {
    const usdc = resolveDefiAsset({ asset: 'USDC', chain: CHAIN_BASE });
    expect(usdc.assetAddress).toBe('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
    expect(usdc.namedAsset).toBe('usdc');
    expect(usdc.decimals).toBe(6);

    const eth = resolveDefiAsset({ asset: 'ETH', chain: CHAIN_BASE });
    expect(eth.assetAddress).toBe('native');
    expect(eth.namedAsset).toBe('eth');
    expect(eth.decimals).toBe(18);
  });

  it('maps Echo CAIP-2 ids onto Privy transfer chain codes', () => {
    expect(toTransferChainCode(CHAIN_BASE)).toBe('base');
    expect(toTransferChainCode(CHAIN_ETHEREUM)).toBe('ethereum');
    expect(toTransferChainCode('eip155:84532')).toBe('base_sepolia');
  });

  it('parses swap and earn webhook envelopes without using floats', () => {
    const swap = parseDefiWebhook({
      type: 'wallet_action.swap.succeeded',
      id: 'act-swap-1',
      wallet_id: 'wal_1',
      caip2: CHAIN_BASE,
      input_token: 'native',
      output_token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      input_amount: '1000000000000000000',
      output_amount: '3000000000',
    });
    expect(swap).toMatchObject({ kind: 'swap', stage: 'succeeded', actionId: 'act-swap-1' });
    expect(swap?.fromAmount?.asset).toBe('ETH');
    expect(swap?.fromAmount?.base).toBe(1000000000000000000n);
    expect(swap?.toAmount?.asset).toBe('USDC');
    expect(swap?.toAmount?.base).toBe(3000000000n);

    const deposit = parseDefiWebhook({
      type: 'wallet_action.earn_deposit.succeeded',
      id: 'act-earn-1',
      wallet_id: 'wal_1',
      vault_id: 'vault_1',
      asset: 'usdc',
      raw_amount: '1500000',
      decimals: 6,
      caip2: CHAIN_BASE,
    });
    expect(deposit).toMatchObject({ kind: 'earn_deposit', stage: 'succeeded', vaultId: 'vault_1' });
    expect(deposit?.fromAmount?.base).toBe(1500000n);
  });

  it('maps earn claim chains onto Privy names, including testnets', () => {
    expect(toEarnClaimChain(CHAIN_BASE)).toBe('base');
    expect(toEarnClaimChain(CHAIN_BASE_SEPOLIA)).toBe('base');
    expect(toEarnClaimChain(CHAIN_ETHEREUM)).toBe('ethereum');
    expect(toEarnClaimChain(CHAIN_ETHEREUM_SEPOLIA)).toBe('ethereum');
  });

  it('builds swap money from integer base units only', () => {
    const usdc = resolveDefiAsset({ asset: 'USDC', chain: CHAIN_BASE });
    const amount = moneyFromSwapBaseUnits('2500000', usdc);
    expect(amount?.base).toBe(2500000n);
    expect(amount?.decimals).toBe(6);
  });
});
