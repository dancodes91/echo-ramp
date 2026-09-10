/**
 * The mappers are the one place a database amount becomes a program value, so
 * they are where precision is either preserved or quietly lost. `pg` hands back
 * NUMERIC as a string; these tests pin that the string becomes a bigint and
 * never passes through a float on the way.
 */
import { describe, expect, it } from 'vitest';

import {
  mapChainTransaction,
  mapEarnPosition,
  mapFiatDepositAccount,
  mapPrivyIdentity,
  mapProviderConnection,
  mapRailOrder,
  mapRailQuote,
  mapUserWallet,
  mapWalletAction,
} from '../../src/db/mappers.js';
import { formatMoney } from '../../src/domain/money.js';
import {
  ChainTransactionStatus,
  FiatAccountStatus,
  MovementDirection,
  MovementStatus,
  ProviderCapability,
  ProviderConnectionStatus,
  RailQuoteStatus,
  VerificationStatus,
  VerificationSubjectType,
  WalletActionKind,
} from '../../src/types/index.js';

const NOW = new Date('2026-01-01T00:00:00.000Z');

/** The largest uint256, which no float can hold. */
const MAX_UINT256 = '115792089237316195423570985008687907853269984665640564039457584007913129639935';

function railQuoteRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'q1',
    account_id: 'a1',
    user_id: 'u1',
    provider: 'avenia',
    direction: 'fiat_to_crypto',
    corridor: 'BR',
    fiat_currency: 'BRL',
    fiat_amount: '10000',
    fiat_decimals: 2,
    asset: 'USDC',
    chain: 'eip155:8453',
    crypto_amount: '18300000',
    crypto_decimals: 6,
    rate_numerator: '10000',
    rate_denominator: '18300000',
    fee_total: '150',
    fee_asset: 'BRL',
    fee_decimals: 2,
    fee_breakdown: [
      { kind: 'provider', amount: '100' },
      { kind: 'echo', amount: '50' },
    ],
    provider_quote_ref: 'avenia-quote-1',
    provider_snapshot: {},
    status: 'active',
    expires_at: NOW,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function railOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'o1',
    account_id: 'a1',
    user_id: 'u1',
    rail_quote_id: 'q1',
    provider: 'honeycoin',
    direction: 'crypto_to_fiat',
    corridor: 'KE',
    fiat_currency: 'KES',
    fiat_amount: '5000000',
    fiat_decimals: 2,
    asset: 'USDC',
    chain: 'eip155:8453',
    crypto_amount: '38000000',
    crypto_decimals: 6,
    wallet_id: 'w1',
    provider_ref: null,
    external_reference: 'echo-ref-1',
    idempotency_key: null,
    instructions: { kind: 'crypto_transfer', to: '0xabc' },
    instructions_expire_at: null,
    status: 'pending',
    provider_status: 'AWAITING_DEPOSIT',
    failure_reason: null,
    refund_tx_hash: null,
    submitted_at: null,
    confirmed_at: null,
    failed_at: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

describe('rail quote mapper', () => {
  it('folds each amount and decimals pair into one Money', () => {
    const quote = mapRailQuote(railQuoteRow());

    expect(quote.fiat).toEqual({ base: 10000n, decimals: 2, asset: 'BRL' });
    expect(quote.crypto).toEqual({ base: 18300000n, decimals: 6, asset: 'USDC' });
    expect(formatMoney(quote.fiat)).toBe('100.00');
    expect(formatMoney(quote.crypto)).toBe('18.300000');
  });

  it('reconstructs the exchange rate as an exact rational', () => {
    const quote = mapRailQuote(railQuoteRow());

    expect(quote.rate).toEqual({
      numerator: 10000n,
      denominator: 18300000n,
      from: 'BRL',
      to: 'USDC',
    });
  });

  it('maps the fee breakdown in the fee asset, not the fiat asset', () => {
    const quote = mapRailQuote(
      railQuoteRow({ fee_asset: 'USDC', fee_decimals: 6, fee_total: '20000' }),
    );

    expect(quote.feeTotal).toEqual({ base: 20000n, decimals: 6, asset: 'USDC' });
    expect(quote.feeBreakdown).toEqual([
      { kind: 'provider', amount: { base: 100n, decimals: 6, asset: 'USDC' } },
      { kind: 'echo', amount: { base: 50n, decimals: 6, asset: 'USDC' } },
    ]);
  });

  it('drops malformed fee components rather than inventing an amount', () => {
    const quote = mapRailQuote(
      railQuoteRow({ fee_breakdown: [{ kind: 'provider' }, null, 'nonsense', { amount: '1' }] }),
    );

    expect(quote.feeBreakdown).toEqual([]);
  });

  it('tolerates a fee breakdown that is not an array', () => {
    expect(mapRailQuote(railQuoteRow({ fee_breakdown: {} })).feeBreakdown).toEqual([]);
    expect(mapRailQuote(railQuoteRow({ fee_breakdown: null })).feeBreakdown).toEqual([]);
  });

  it('carries the status and expiry through unchanged', () => {
    const quote = mapRailQuote(railQuoteRow({ status: 'superseded' }));

    expect(quote.status).toBe(RailQuoteStatus.Superseded);
    expect(quote.expiresAt).toBe(NOW);
  });
});

describe('rail order mapper', () => {
  it('maps the canonical status and keeps the provider status as metadata', () => {
    const order = mapRailOrder(railOrderRow());

    expect(order.status).toBe(MovementStatus.Pending);
    expect(order.providerStatus).toBe('AWAITING_DEPOSIT');
    expect(order.direction).toBe(MovementDirection.CryptoToFiat);
  });

  it('preserves an 18-decimal amount exactly', () => {
    const order = mapRailOrder(
      railOrderRow({ crypto_amount: '1234567890123456789', crypto_decimals: 18 }),
    );

    expect(order.crypto.base).toBe(1234567890123456789n);
    expect(formatMoney(order.crypto)).toBe('1.234567890123456789');
  });

  it('preserves the largest uint256 without rounding', () => {
    const order = mapRailOrder(
      railOrderRow({ crypto_amount: MAX_UINT256, crypto_decimals: 18 }),
    );

    expect(order.crypto.base.toString()).toBe(MAX_UINT256);
  });

  it('normalises absent optional columns to null', () => {
    const order = mapRailOrder(railOrderRow());

    expect(order.providerRef).toBeNull();
    expect(order.refundTxHash).toBeNull();
    expect(order.confirmedAt).toBeNull();
    // 018 adds these, so a row selected before that migration has no key at all.
    expect(order.fiatDepositAccountId).toBeNull();
    expect(order.fiatPayoutAccountId).toBeNull();
  });

  it('keeps the refund hash on a failed order', () => {
    const order = mapRailOrder(
      railOrderRow({
        status: 'failed',
        failure_reason: 'payer_timeout',
        refund_tx_hash: '0xdead',
      }),
    );

    expect(order.status).toBe(MovementStatus.Failed);
    expect(order.failureReason).toBe('payer_timeout');
    expect(order.refundTxHash).toBe('0xdead');
  });
});

describe('chain transaction mapper', () => {
  const row = {
    id: 'c1',
    account_id: 'a1',
    chain: 'eip155:8453',
    tx_hash: '0xabc',
    log_index: 3,
    direction: 'in',
    from_address: '0x1',
    to_address: '0x2',
    token_address: '0x3',
    asset: 'USDC',
    amount: '2500000',
    decimals: 6,
    block_number: '21000000',
    confirmations: 4,
    required_confirmations: 12,
    status: 'pending',
    rail_order_id: 'o1',
    failure_reason: null,
    first_seen_at: NOW,
    confirmed_at: null,
    created_at: NOW,
    updated_at: NOW,
  };

  it('maps the amount into Money and the block number into a number', () => {
    const tx = mapChainTransaction(row);

    expect(tx.amount).toEqual({ base: 2500000n, decimals: 6, asset: 'USDC' });
    // pg returns BIGINT as a string; block heights are far below 2^53.
    expect(tx.blockNumber).toBe(21_000_000);
    expect(tx.status).toBe(ChainTransactionStatus.Pending);
  });

  it('keeps the confirmation threshold that was snapshotted at creation', () => {
    const tx = mapChainTransaction({ ...row, confirmations: 12 });

    expect(tx.confirmations).toBe(12);
    expect(tx.requiredConfirmations).toBe(12);
  });

  it('leaves an unmatched log index and block number null', () => {
    const tx = mapChainTransaction({ ...row, log_index: null, block_number: null });

    expect(tx.logIndex).toBeNull();
    expect(tx.blockNumber).toBeNull();
  });
});

describe('provider connection and identity mappers', () => {
  it('maps a connection with its own verification status', () => {
    const connection = mapProviderConnection({
      id: 'pc1',
      account_id: 'a1',
      provider: 'avenia',
      capability: 'fiat_out',
      external_ref: 'sub-1',
      status: 'active',
      verification_status: 'approved',
      provider_status: 'ACTIVE',
      fee_band: 'standard',
      failure_reason: null,
      metadata: {},
      connected_at: NOW,
      created_at: NOW,
      updated_at: NOW,
    });

    expect(connection.capability).toBe(ProviderCapability.FiatOut);
    expect(connection.status).toBe(ProviderConnectionStatus.Active);
    expect(connection.verificationStatus).toBe(VerificationStatus.Approved);
  });

  it('maps a Privy identity without assuming a KYC outcome', () => {
    const identity = mapPrivyIdentity({
      id: 'pi1',
      user_id: 'u1',
      privy_did: 'did:privy:abc',
      privy_user_id: null,
      kyc_status: 'not_started',
      subject_type: 'individual',
      capabilities: { payout_fiat: 'denied' },
      provider_snapshot: {},
      kyc_updated_at: null,
      created_at: NOW,
      updated_at: NOW,
    });

    expect(identity.privyDid).toBe('did:privy:abc');
    expect(identity.kycStatus).toBe(VerificationStatus.NotStarted);
    expect(identity.subjectType).toBe(VerificationSubjectType.Individual);
    expect(identity.capabilities).toEqual({ payout_fiat: 'denied' });
  });
});

describe('wallet action mapper', () => {
  const row = {
    id: 'wa1',
    account_id: 'a1',
    user_id: 'u1',
    wallet_id: 'w1',
    provider: 'privy',
    provider_action_id: 'act-1',
    kind: 'swap',
    chain: 'eip155:8453',
    asset: 'USDC',
    amount: '5000000',
    decimals: 6,
    target_asset: 'USDT',
    target_chain: 'eip155:1',
    target_amount: '4990000',
    target_decimals: 6,
    status: 'submitted',
    provider_status: 'broadcasted',
    tx_hash: '0xfeed',
    rail_order_id: null,
    earn_position_id: null,
    idempotency_key: 'idem-1',
    failure_reason: null,
    metadata: {},
    submitted_at: NOW,
    confirmed_at: null,
    created_at: NOW,
    updated_at: NOW,
  };

  it('maps both legs of a swap', () => {
    const action = mapWalletAction(row);

    expect(action.kind).toBe(WalletActionKind.Swap);
    expect(action.amount).toEqual({ base: 5000000n, decimals: 6, asset: 'USDC' });
    expect(action.targetAmount).toEqual({ base: 4990000n, decimals: 6, asset: 'USDT' });
    expect(action.status).toBe(MovementStatus.Submitted);
  });

  it('leaves amounts null for an action that moves no stated value', () => {
    const action = mapWalletAction({
      ...row,
      kind: 'incentive_claim',
      amount: null,
      decimals: null,
      asset: null,
      target_asset: null,
      target_amount: null,
      target_decimals: null,
    });

    expect(action.amount).toBeNull();
    expect(action.targetAmount).toBeNull();
  });
});

describe('earn position mapper', () => {
  it('maps principal and balance in the same asset', () => {
    const position = mapEarnPosition({
      id: 'ep1',
      account_id: 'a1',
      user_id: 'u1',
      wallet_id: 'w1',
      provider: 'privy',
      protocol: 'morpho',
      vault_ref: 'vault-1',
      vault_name: 'Morpho USDC',
      chain: 'eip155:8453',
      asset: 'USDC',
      decimals: 6,
      principal_amount: '10000000',
      balance_amount: '10042500',
      apy_bps: 425,
      apy_observed_at: NOW,
      status: 'active',
      provider_snapshot: {},
      last_synced_at: NOW,
      created_at: NOW,
      updated_at: NOW,
    });

    expect(position.principal).toEqual({ base: 10000000n, decimals: 6, asset: 'USDC' });
    expect(position.balance).toEqual({ base: 10042500n, decimals: 6, asset: 'USDC' });
    // Yield is derived from the two, never stored.
    expect(position.balance.base - position.principal.base).toBe(42500n);
    expect(position.apyObservedAt).toBe(NOW);
  });
});

describe('fiat deposit account mapper', () => {
  it('keeps full coordinates encrypted and separate from the display summary', () => {
    const account = mapFiatDepositAccount({
      id: 'fd1',
      account_id: 'a1',
      user_id: 'u1',
      wallet_id: 'w1',
      provider: 'privy',
      provider_ref: 'dep-1',
      currency: 'USD',
      rail: 'us_ach',
      destination_asset: 'USDC',
      destination_chain: 'eip155:8453',
      display_summary: { bank_name: 'Lead Bank', last4: '1234' },
      details_encrypted: 'base64blob',
      reusable: true,
      expires_at: null,
      status: 'active',
      failure_reason: null,
      metadata: {},
      created_at: NOW,
      updated_at: NOW,
    });

    expect(account.status).toBe(FiatAccountStatus.Active);
    expect(account.displaySummary).toEqual({ bank_name: 'Lead Bank', last4: '1234' });
    // Still ciphertext: decryption is a deliberate act, not a side effect of a read.
    expect(account.detailsEncrypted).toBe('base64blob');
    expect(account.reusable).toBe(true);
  });
});

describe('user wallet mapper', () => {
  it('maps the Privy external id and entity assignment', () => {
    const wallet = mapUserWallet({
      id: 'w1',
      user_id: 'u1',
      account_id: 'a1',
      address: '0xabc',
      chain: 'eip155:8453',
      asset: 'USDC',
      provider: 'privy',
      external_wallet_id: 'privy-wallet-1',
      external_id: 'echo-a1-base',
      entity_type: 'individual',
      entity_id: 'entity-1',
      entity_assigned_at: NOW,
      created_at: NOW,
    });

    expect(wallet.externalWalletId).toBe('privy-wallet-1');
    expect(wallet.externalId).toBe('echo-a1-base');
    expect(wallet.entityType).toBe(VerificationSubjectType.Individual);
    expect(wallet.entityAssignedAt).toBe(NOW);
  });

  it('leaves the Privy columns null on a legacy XRPL row', () => {
    const wallet = mapUserWallet({
      id: 'w2',
      user_id: 'u1',
      account_id: 'a1',
      address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
      chain: 'xrpl',
      asset: 'RLUSD',
      created_at: NOW,
    });

    expect(wallet.provider).toBeNull();
    expect(wallet.externalId).toBeNull();
    expect(wallet.entityType).toBeNull();
    expect(wallet.entityId).toBeNull();
  });
});
