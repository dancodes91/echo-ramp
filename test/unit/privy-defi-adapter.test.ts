import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrivySwapAdapter } from '../../src/adapters/privy/privy-swap.adapter.js';
import { PrivyTransferAdapter } from '../../src/adapters/privy/privy-transfer.adapter.js';
import { PrivyEarnAdapter, STUB_EARN_VAULT_ID } from '../../src/adapters/privy/privy-earn.adapter.js';
import { PrivyClient } from '../../src/adapters/privy/privy.client.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { CHAIN_BASE, CHAIN_ETHEREUM } from '../../src/lib/chains.js';

const WALLET = { provider: 'privy' as const, id: 'wal_test_1' };

describe('Privy Defi adapters in stub mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'stub');
  });

  it('quotes a Base ETH → USDC swap without calling Privy', async () => {
    const adapter = new PrivySwapAdapter();
    const quote = await adapter.quoteSwap({
      walletRef: WALLET,
      from: { asset: 'ETH', decimals: 18, chain: CHAIN_BASE },
      to: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fromAmount: moneyFromDecimalString('1', 18, 'ETH'),
      slippageBps: 50,
    });
    expect(quote.ref.id).toContain('swapq_stub_');
    expect(quote.fromAmount.base).toBe(10n ** 18n);
    expect(quote.toAmount.asset).toBe('USDC');
    expect(quote.minimumReceived.base < quote.toAmount.base).toBe(true);
    expect(quote.providerToken).toContain('native');
  });

  it('quotes a Base → Ethereum USDC transfer', async () => {
    const adapter = new PrivyTransferAdapter();
    const from = {
      symbol: 'USDC',
      decimals: 6,
      chain: CHAIN_BASE,
      assetAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      namedAsset: 'usdc',
    };
    const to = { ...from, chain: CHAIN_ETHEREUM, assetAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' };
    const quote = await adapter.quoteTransfer({
      walletId: WALLET.id,
      from,
      to,
      amount: moneyFromDecimalString('10.00', 6, 'USDC'),
      destinationAddress: '0x2222222222222222222222222222222222222222',
      amountType: 'exact_input',
      slippageBps: 50,
    });
    expect(quote.ref.id).toContain('xferq_stub_');
    expect(quote.toAmount.asset).toBe('USDC');
  });

  it('lists the stub Morpho vault and records a pending deposit', async () => {
    const adapter = new PrivyEarnAdapter();
    const vaults = await adapter.listVaults({});
    expect(vaults[0]?.ref.id).toBe(STUB_EARN_VAULT_ID);
    expect(vaults[0]?.protocol).toBe('morpho');

    const action = await adapter.deposit({
      walletRef: WALLET,
      vault: { provider: 'privy', id: STUB_EARN_VAULT_ID },
      amount: moneyFromDecimalString('25.00', 6, 'USDC'),
      authorization: { userToken: 'user-jwt-token-value' },
      idempotencyKey: 'earn-dep-1',
    });
    expect(action.ref.id).toContain('earn_stub_');
    expect(action.providerStatus).toBe('pending');
  });
});

describe('Privy Defi adapters in live mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'live');
    vi.restoreAllMocks();
  });

  it('posts swap quote params as CAIP-2 + base units + explicit slippage', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue({
      caip2: CHAIN_BASE,
      input_token: 'native',
      output_token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      input_amount: '1000000000000000000',
      est_output_amount: '3000000000',
      minimum_output_amount: '2985000000',
    });
    const adapter = new PrivySwapAdapter(client, false);
    await adapter.quoteSwap({
      walletRef: WALLET,
      from: { asset: 'ETH', decimals: 18, chain: CHAIN_BASE },
      to: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fromAmount: moneyFromDecimalString('1', 18, 'ETH'),
      slippageBps: 50,
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: `/wallets/${WALLET.id}/swap/quote`,
        body: expect.objectContaining({
          source: { caip2: CHAIN_BASE, asset_address: 'native' },
          destination: { asset_address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
          base_amount: '1000000000000000000',
          amount_type: 'exact_input',
          slippage_bps: 50,
        }),
      }),
    );
  });

  it('accepts a transfer quote that omits estimated_input_amount', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    vi.spyOn(client, 'request').mockResolvedValue({
      amount_type: 'exact_input',
      estimated_output_amount: '9.94',
      expires_at: 1_715_200_000,
    });
    const adapter = new PrivyTransferAdapter(client, false);
    const from = {
      symbol: 'USDC',
      decimals: 6,
      chain: CHAIN_BASE,
      assetAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      namedAsset: 'usdc',
    };
    const to = { ...from, chain: CHAIN_ETHEREUM, assetAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' };
    const quote = await adapter.quoteTransfer({
      walletId: WALLET.id,
      from,
      to,
      amount: moneyFromDecimalString('10.00', 6, 'USDC'),
      destinationAddress: '0x2222222222222222222222222222222222222222',
      amountType: 'exact_input',
    });
    expect(quote.fromAmount.base).toBe(10_000_000n);
    expect(quote.toAmount.base).toBe(9_940_000n);
  });

  it('authorises a transfer with the user JWT and decimal source amount', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue({
      id: 'act-xfer',
      status: 'pending',
      wallet_id: WALLET.id,
      type: 'transfer',
      source_asset: 'usdc',
      source_amount: '10.00',
      source_chain: 'base',
    });
    const adapter = new PrivyTransferAdapter(client, false);
    const from = {
      symbol: 'USDC',
      decimals: 6,
      chain: CHAIN_BASE,
      assetAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      namedAsset: 'usdc',
    };
    await adapter.executeTransfer({
      walletId: WALLET.id,
      from,
      to: from,
      amount: moneyFromDecimalString('10.00', 6, 'USDC'),
      destinationAddress: '0x2222222222222222222222222222222222222222',
      amountType: 'exact_input',
      authorization: { userToken: 'user-jwt-token-value' },
      idempotencyKey: 'xfer-1',
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: `/wallets/${WALLET.id}/transfer`,
        idempotencyKey: 'xfer-1',
        body: expect.objectContaining({
          source: { chain: 'base', amount: '10.000000', asset: 'usdc' },
          destination: { address: '0x2222222222222222222222222222222222222222' },
          authorization_context: { user_jwts: ['user-jwt-token-value'] },
        }),
      }),
    );
  });

  it('deposits into a vault with raw_amount and the earn surface prefix', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    vi.spyOn(client, 'request').mockImplementation(async (options) => {
      if (options.path.startsWith('/earn/ethereum/vaults/')) {
        return {
          id: 'vault_live',
          name: 'Gauntlet USDC Prime',
          provider: 'morpho',
          vault_address: '0x04422053aDDbc9bB2759b248B574e3FCA76Bc145',
          asset: {
            address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
            symbol: 'usdc',
            decimals: 6,
          },
          caip2: CHAIN_BASE,
          user_apy: 500,
        };
      }
      return {
        id: 'act-earn',
        status: 'pending',
        type: 'earn_deposit',
        vault_id: 'vault_live',
        raw_amount: '25000000',
        asset: 'usdc',
        decimals: 6,
      };
    });
    const adapter = new PrivyEarnAdapter(client, false);
    vi.spyOn(adapter, 'getVault').mockResolvedValue({
      ref: { provider: 'privy', id: 'vault_live' },
      protocol: 'morpho',
      name: 'Gauntlet USDC Prime',
      asset: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      apyBps: 500,
      apyObservedAt: new Date(),
      minimumDeposit: null,
      availableLiquidityUsd: '500000',
      withdrawalDelaySeconds: null,
    });

    await adapter.deposit({
      walletRef: WALLET,
      vault: { provider: 'privy', id: 'vault_live' },
      amount: moneyFromDecimalString('25.00', 6, 'USDC'),
      authorization: { userToken: 'user-jwt-token-value' },
      idempotencyKey: 'earn-live-1',
    });

    const calls = (client.request as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    const depositCall = (client.request as ReturnType<typeof vi.spyOn>).mock.calls.find(
      (call) => (call[0] as { path: string }).path.includes('/earn/ethereum/deposit'),
    );
    expect(depositCall?.[0]).toMatchObject({
      method: 'POST',
      surface: 'earn',
      idempotencyKey: 'earn-live-1',
      body: {
        vault_id: 'vault_live',
        raw_amount: '25000000',
        authorization_context: { user_jwts: ['user-jwt-token-value'] },
      },
    });
    expect(calls.length).toBeGreaterThan(0);
  });
});
