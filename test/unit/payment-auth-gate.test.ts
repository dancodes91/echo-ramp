import { describe, expect, it } from 'vitest';

import {
  assertPaymentAuthCompleted,
  isPaymentAuthCompleted,
  PaymentAuthGateError,
} from '../../src/domain/payment-auth-gate.js';
import {
  BankLinkProvider,
  PaymentAuthorisation,
  PaymentAuthorisationStatus,
} from '../../src/types/index.js';

function makeAuth(
  status: PaymentAuthorisationStatus,
): PaymentAuthorisation {
  const now = new Date();
  return {
    id: 'pay-1',
    orderId: 'ord-1',
    userId: 'user-1',
    bankLinkId: 'bl-1',
    provider: BankLinkProvider.PlaidUs,
    paymentIntentId: 'tr-1',
    amount: '1000.00',
    currency: 'USD',
    status,
    authorisedAt: status === PaymentAuthorisationStatus.Completed ? now : null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('payment-auth-gate', () => {
  it('treats only completed authorisations as satisfied', () => {
    expect(isPaymentAuthCompleted(null)).toBe(false);
    expect(isPaymentAuthCompleted(makeAuth(PaymentAuthorisationStatus.Initiated))).toBe(false);
    expect(isPaymentAuthCompleted(makeAuth(PaymentAuthorisationStatus.Completed))).toBe(true);
  });

  it('assertPaymentAuthCompleted throws until completed', () => {
    expect(() => assertPaymentAuthCompleted(null, 'on-ramp completion')).toThrow(
      PaymentAuthGateError,
    );
    expect(() =>
      assertPaymentAuthCompleted(makeAuth(PaymentAuthorisationStatus.Initiated), 'on-ramp'),
    ).toThrow(PaymentAuthGateError);

    expect(() =>
      assertPaymentAuthCompleted(makeAuth(PaymentAuthorisationStatus.Completed), 'on-ramp'),
    ).not.toThrow();
  });
});
