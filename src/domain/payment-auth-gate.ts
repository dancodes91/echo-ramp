import {
  PaymentAuthorisation,
  PaymentAuthorisationStatus,
} from '../types/index.js';

/** True when a payment authorisation record is completed (user-authenticated). */
export function isPaymentAuthCompleted(
  authorisation: PaymentAuthorisation | null | undefined,
): boolean {
  return authorisation?.status === PaymentAuthorisationStatus.Completed;
}

/**
 * Fail-closed gate: ramp sessions that move fiat via bank rails must have a
 * completed user_payment_authorisations row before funded/settled/completed.
 */
export function assertPaymentAuthCompleted(
  authorisation: PaymentAuthorisation | null | undefined,
  context: string,
): asserts authorisation is PaymentAuthorisation {
  if (!isPaymentAuthCompleted(authorisation)) {
    throw new PaymentAuthGateError(
      'payment_authorisation_required',
      `Completed payment authorisation required for ${context}`,
      409,
      {
        payment_authorisation_status: authorisation?.status ?? null,
        payment_authorisation_id: authorisation?.id ?? null,
      },
    );
  }
}

export class PaymentAuthGateError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PaymentAuthGateError';
  }
}
