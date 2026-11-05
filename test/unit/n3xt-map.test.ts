import { describe, expect, it } from 'vitest';

import {
  escrowStatusFromRecord,
  mapPaymentStatus,
  parseUsdField,
  toBusinessWallet,
  toPublicNddWallet,
  usdToCents,
} from '../../src/adapters/n3xt/n3xt-map.js';
import { toBusinessPayment, toProviderEscrow } from '../../src/adapters/n3xt/n3xt-map.js';
import { MoneyError } from '../../src/errors/money.error.js';

const OUR = '73a156ba-014a-4b29-9809-5edeea78b437';
const THEIRS = '7f12ccaf-67f1-442f-bd94-7509eb5dddac';

describe('usdToCents', () => {
  it('accepts the decimal strings N3XT returns', () => {
    expect(usdToCents('1000')).toBe('100000');
    expect(usdToCents('0.5')).toBe('50');
    expect(usdToCents('200.00')).toBe('20000');
    expect(parseUsdField(0.5)).toBe('50');
  });

  it('rejects exponents, extra places, signs and whitespace', () => {
    for (const value of ['1e2', '1.234', '-1', '+1', ' 1', '1.2 ']) {
      expect(() => usdToCents(value), value).toThrow(MoneyError);
    }
    expect(() => parseUsdField(Number('1e+21'))).toThrow(MoneyError);
  });
});

describe('N3XT status mapping', () => {
  it('maps payment statuses and keeps an unknown raw status', () => {
    expect(mapPaymentStatus('lockbox')).toBe('pending');
    expect(mapPaymentStatus('completed')).toBe('completed');
    expect(mapPaymentStatus('declined')).toBe('cancelled');
    expect(mapPaymentStatus('reverted')).toBe('failed');
    expect(mapPaymentStatus('partial')).toBe('unknown');
  });

  it('overlays delivery and cancellation only while the funds are locked', () => {
    expect(
      escrowStatusFromRecord({ providerStatus: 'lockbox', deliveryId: 'd', cancellationId: null }),
    ).toBe('fulfillment_pending');
    expect(
      escrowStatusFromRecord({ providerStatus: 'lockbox', deliveryId: null, cancellationId: 'c' }),
    ).toBe('cancellation_pending');
    expect(
      escrowStatusFromRecord({
        providerStatus: 'programmable_complete',
        deliveryId: 'd',
        cancellationId: null,
      }),
    ).toBe('completed');
    expect(
      escrowStatusFromRecord({ providerStatus: 'contract_pending', deliveryId: null, cancellationId: null }),
    ).toBe('pending_acceptance');
  });
});

describe('N3XT payment classification', () => {
  it('marks a programmable fee and a deposit without inventing a formula', () => {
    const fee = toBusinessPayment(
      {
        id: 'fee-1',
        senderBusinessId: OUR,
        recipientBusinessId: '24307264-51ea-44b0-bc57-99420bde32bf',
        recipientBusinessName: 'N3XT System',
        amount: '0.5',
        status: 'completed',
        description: 'Programmable fee of 0.5 for [938ee36d-40d0-4998-8029-6d252932812a]',
        createdAt: '2026-10-22T00:00:00.000Z',
        updatedAt: '2026-10-22T00:00:00.000Z',
      },
      OUR,
    );
    expect(fee.kind).toBe('fee');
    expect(fee.amountCents).toBe('50');

    const deposit = toBusinessPayment(
      {
        id: 'dep-1',
        senderBusinessId: '24307264-51ea-44b0-bc57-99420bde32bf',
        senderBusinessName: 'N3XT System',
        recipientBusinessId: OUR,
        amount: '10.00',
        status: 'completed',
        description: 'Deposit',
        createdAt: '2026-10-22T00:00:00.000Z',
        updatedAt: '2026-10-22T00:00:00.000Z',
      },
      OUR,
    );
    expect(deposit.kind).toBe('deposit');
    expect(deposit.direction).toBe('in');
  });

  it('names the payer and the recipient from who started the escrow', () => {
    const escrow = toProviderEscrow(
      {
        programmable: {
          id: 'mf-1',
          contractId: 'contract-1',
          payerInitiated: true,
          amount: '200.00',
          feeAmount: '0.50',
          status: 'lockbox',
          deliveryId: 'delivery-1',
          authorBusinessId: OUR,
          authorBusinessName: 'Rheza A',
          counterPartyBusinessId: THEIRS,
          counterPartyBusinessName: 'Rheza B',
          createdAt: '2026-10-22T00:00:00.000Z',
          updatedAt: '2026-10-22T00:00:00.000Z',
        },
      },
      THEIRS,
    );
    expect(escrow.role).toBe('recipient');
    expect(escrow.status).toBe('fulfillment_pending');
    expect(escrow.feeCents).toBe('50');
    expect(escrow.counterpartyBusinessRef).toBe(OUR);
  });
});

describe('public NDD wallets', () => {
  const wallet = {
    id: 'public-1',
    nickname: 'NDD',
    balance: '1.00',
    status: 'active',
    isPublicWallet: true,
  };

  it('keeps a public wallet off the USD list and does not invent a contract', () => {
    expect(toBusinessWallet(wallet)).toBeNull();
    expect(toPublicNddWallet(wallet)).toEqual({ ref: 'public-1', nickname: 'NDD', contract: null });
  });
});
