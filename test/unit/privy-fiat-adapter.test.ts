import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrivyFiatAdapter } from '../../src/adapters/privy/privy-fiat.adapter.js';
import { PrivyClient } from '../../src/adapters/privy/privy.client.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';

const WALLET_ID = 'wal_test_1';

describe('PrivyFiatAdapter in stub mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'stub');
  });

  it('fabricates standing USD bank details without calling Privy', async () => {
    const adapter = new PrivyFiatAdapter();
    const account = await adapter.createDepositAccount({
      walletId: WALLET_ID,
      currency: 'USD',
      destinationAsset: 'USDC',
      destinationChain: CHAIN_BASE,
      idempotencyKey: 'deposit-1',
    });

    expect(account.ref.id).toContain('da_stub_');
    expect(account.instructions?.bankName).toBe('Sample bank');
    expect(account.instructions?.accountNumber).toBe('NOTPAYABLE0000');
    expect(account.displaySummary.last4).toBe('0000');
  });

  it('parses deposit and payout webhook envelopes', () => {
    const adapter = new PrivyFiatAdapter();
    const deposit = adapter.parseWebhook({
      type: 'wallet.deposit_account.deposit_completed',
      provider_deposit_id: 'dep-1',
      deposit_account_id: 'da_xxxxx',
      wallet_id: WALLET_ID,
      data: {
        source: { amount: '1970.00', currency: 'usd', payment_rail: 'ach_push' },
        destination: {
          asset: 'usdc',
          chain: 'base',
          amount: '1968.40',
          transaction_hash: '0xabc',
        },
      },
    });
    expect(deposit).toMatchObject({
      kind: 'deposit',
      stage: 'completed',
      providerDepositId: 'dep-1',
      txHash: '0xabc',
    });
    expect(deposit?.kind === 'deposit' && deposit.destinationAmount?.asset).toBe('USDC');

    const payout = adapter.parseWebhook({
      type: 'wallet_action.payout.failed',
      id: 'act-1',
      wallet_id: WALLET_ID,
      source_asset: 'usdc',
      source_chain: 'base',
      source_amount: '100.00',
      steps: [{ type: 'evm_transaction', status: 'confirmed' }],
      failure_reason: 'bank_rejected',
    });
    expect(payout).toMatchObject({
      kind: 'payout',
      stage: 'failed',
      actionId: 'act-1',
      onChainConfirmed: true,
      retryable: false,
    });
  });
});

describe('PrivyFiatAdapter in live mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'live');
    vi.restoreAllMocks();
  });

  it('creates a deposit account with Bridge source/destination and an idempotency key', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue({
      fiat_deposit_account: {
        id: 'da_live',
        wallet_id: WALLET_ID,
        provider: 'bridge',
        environment: 'sandbox',
        status: 'activated',
        source: { currency: 'usd', payment_rails: ['ach_push', 'wire'] },
        destination: { asset: 'usdc', chain: 'base' },
        deposit_instructions: {
          bank_name: 'Lead Bank',
          bank_routing_number: '101019644',
          bank_account_number: '5555666677',
          bank_beneficiary_name: 'Acme',
          payment_rails: ['ach_push', 'wire'],
        },
      },
    });
    const adapter = new PrivyFiatAdapter(client, false);

    const account = await adapter.createDepositAccount({
      walletId: WALLET_ID,
      currency: 'USD',
      destinationAsset: 'USDC',
      destinationChain: CHAIN_BASE,
      idempotencyKey: 'deposit-live-1',
    });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: `/wallets/${WALLET_ID}/deposit_accounts/fiat`,
        idempotencyKey: 'deposit-live-1',
        body: {
          provider: 'bridge',
          environment: 'sandbox',
          source: { currency: 'usd' },
          destination: { asset: 'usdc', chain: 'base' },
        },
      }),
    );
    expect(account.displaySummary.last4).toBe('6677');
    expect(account.rail).toBe('us_ach');
  });

  it('authorises a payout with the user JWT and never treats amount as a number', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue({
      id: 'act-live',
      wallet_id: WALLET_ID,
      type: 'payout',
      status: 'pending',
      source: { asset: 'usdc', chain: 'base', amount: '100.00' },
      destination: { fiat_account_id: 'fa_1' },
    });
    const adapter = new PrivyFiatAdapter(client, false);

    await adapter.createPayout({
      walletId: WALLET_ID,
      fiatAccountId: 'fa_1',
      amount: moneyFromDecimalString('100.00', 6, 'USDC'),
      chain: CHAIN_BASE,
      authorization: { userToken: 'user-jwt-token' },
      idempotencyKey: 'payout-1',
    });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: `/wallets/${WALLET_ID}/payout/fiat`,
        idempotencyKey: 'payout-1',
        body: {
          source: { asset: 'usdc', chain: 'base', amount: '100.000000' },
          destination: { fiat_account_id: 'fa_1' },
          authorization_context: { user_jwts: ['user-jwt-token'] },
        },
      }),
    );
  });
});
