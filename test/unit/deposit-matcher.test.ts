import { describe, expect, it } from 'vitest';

import {
  matchDepositToOrder,
  normalizeFiatAmount,
  shouldFillOffRampOrder,
  shouldSubmitOnRampOrder,
} from '../../src/domain/deposit-matcher.js';
import {
  ComplianceCheckpointStatus,
  EchoOrder,
  EchoSession,
  OrderStatus,
  RoutingProvider,
  SessionDirection,
  SessionState,
} from '../../src/types/index.js';

function makeSession(overrides: Partial<EchoSession> = {}): EchoSession {
  const now = new Date();
  return {
    id: 'sess-1',
    integratorId: 'int-1',
    userId: 'user-1',
    accountId: 'acc-1',
    direction: SessionDirection.OffRamp,
    sourceAsset: 'RLUSD',
    targetAsset: 'USD',
    amountNumeric: '25000.00',
    amountCurrency: 'USD',
    state: SessionState.FundingPending,
    subStatus: { funding_leg: 'awaiting_clearance' },
    corridor: 'US',
    metadata: {},
    idempotencyKey: '00000000-0000-4000-8000-000000000001',
    clientTokenVersion: 1,
    expiresAt: new Date(now.getTime() + 86_400_000),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeOrder(overrides: Partial<EchoOrder> = {}): EchoOrder {
  const now = new Date();
  return {
    id: 'order-1',
    sessionId: 'sess-1',
    quoteId: 'quote-1',
    providerOrderId: 'prov-1',
    direction: 'off_ramp',
    fiatAmount: '25000.00',
    cryptoAmount: '25000.00',
    userWalletId: null,
    routingProvider: RoutingProvider.Lydiam,
    complianceStatus: ComplianceCheckpointStatus.Cleared,
    programmeDepositAddress: 'addr-1',
    status: OrderStatus.Submitted,
    txHash: 'ABC123TXHASH',
    filledAt: null,
    settledAt: null,
    failureReason: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('deposit-matcher', () => {
  it('normalizes fiat amounts for comparison without floats', () => {
    expect(normalizeFiatAmount('25000')).toBe('25000.00');
    expect(normalizeFiatAmount('25000.00')).toBe('25000.00');
    expect(normalizeFiatAmount('25000.1')).toBe('25000.10');
    // Unparseable input is returned unchanged so matching fails closed.
    expect(normalizeFiatAmount('not-a-number')).toBe('not-a-number');
    expect(normalizeFiatAmount('1e2')).toBe('1e2');
  });

  it('matches amounts that only differ by trailing zeros', () => {
    const session = makeSession();
    const order = makeOrder({ fiatAmount: '25000.00' });
    const orders = new Map([[session.id, order]]);

    const match = matchDepositToOrder([session], orders, {
      amount: '25000',
      currency: 'USD',
    });

    expect(match?.order.id).toBe('order-1');
  });

  it('matches off-ramp deposit by amount and currency', () => {
    const session = makeSession();
    const order = makeOrder();
    const orders = new Map([[session.id, order]]);

    const match = matchDepositToOrder([session], orders, {
      amount: '25000',
      currency: 'USD',
    });

    expect(match?.session.id).toBe('sess-1');
    expect(match?.order.id).toBe('order-1');
    expect(shouldFillOffRampOrder(match!)).toBe(true);
  });

  it('rejects deposit when amount does not match order', () => {
    const session = makeSession();
    const order = makeOrder({ fiatAmount: '10000.00' });
    const orders = new Map([[session.id, order]]);

    const match = matchDepositToOrder([session], orders, {
      amount: '25000.00',
      currency: 'USD',
    });

    expect(match).toBeNull();
  });

  it('rejects off-ramp fill when crypto tx hash is missing', () => {
    const session = makeSession();
    const order = makeOrder({ txHash: null });
    const orders = new Map([[session.id, order]]);

    const match = matchDepositToOrder([session], orders, {
      amount: '25000.00',
      currency: 'USD',
    });

    expect(match).toBeNull();
  });

  it('rejects off-ramp fill when compliance not cleared', () => {
    const session = makeSession();
    const order = makeOrder({
      complianceStatus: ComplianceCheckpointStatus.Pending,
      status: OrderStatus.CompliancePending,
      txHash: 'ABC123TXHASH',
    });
    const orders = new Map([[session.id, order]]);

    const match = matchDepositToOrder([session], orders, {
      amount: '25000.00',
      currency: 'USD',
    });

    expect(match).toBeNull();
  });

  it('identifies on-ramp deposit candidates awaiting routing submission', () => {
    const session = makeSession({ direction: SessionDirection.OnRamp });
    const order = makeOrder({
      direction: 'on_ramp',
      status: OrderStatus.PendingSubmission,
      providerOrderId: null,
      complianceStatus: null,
      txHash: null,
    });
    const orders = new Map([[session.id, order]]);

    const match = matchDepositToOrder([session], orders, {
      amount: '25000.00',
      currency: 'USD',
    });

    expect(match?.order.id).toBe('order-1');
    expect(shouldSubmitOnRampOrder(match!)).toBe(true);
    expect(shouldFillOffRampOrder(match!)).toBe(false);
  });

  it('picks the most recent order when multiple candidates match', () => {
    const older = new Date('2026-01-01T00:00:00Z');
    const newer = new Date('2026-06-01T00:00:00Z');
    const session1 = makeSession({ id: 'sess-1' });
    const session2 = makeSession({ id: 'sess-2' });
    const order1 = makeOrder({ id: 'order-1', sessionId: 'sess-1', createdAt: older, updatedAt: older });
    const order2 = makeOrder({ id: 'order-2', sessionId: 'sess-2', createdAt: newer, updatedAt: newer });
    const orders = new Map([
      [session1.id, order1],
      [session2.id, order2],
    ]);

    const match = matchDepositToOrder([session1, session2], orders, {
      amount: '25000.00',
      currency: 'USD',
    });

    expect(match?.order.id).toBe('order-2');
  });
});
