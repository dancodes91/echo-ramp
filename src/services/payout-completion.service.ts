import { ordersRepo } from '../db/repositories/orders.repo.js';
import { paymentAuthorisationsRepo } from '../db/repositories/payment-authorisations.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { auditService } from './audit.service.js';
import { ledgerService } from './ledger.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';
import {
  LedgerEventType,
  OrderStatus,
  PaymentAuthorisationStatus,
  SessionDirection,
  SessionState,
} from '../types/index.js';

export class PaymentAuthorisationCompletionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'PaymentAuthorisationCompletionError';
  }
}

/**
 * Marks a user payment authorisation complete (Plaid TRANSFER_COMPLETED / POSTED).
 * On-ramp: gates Funded (user-authenticated funding).
 * Off-ramp: gates Settled/Completed (user-authenticated bank payout).
 */
export async function completePaymentAuthorisation(paymentIntentId: string): Promise<void> {
  const authorisation = await paymentAuthorisationsRepo.findByPaymentIntentId(paymentIntentId);
  if (!authorisation) {
    throw new PaymentAuthorisationCompletionError(
      'payment_authorisation_not_found',
      'Payment authorisation not found',
      404,
    );
  }

  if (authorisation.status === PaymentAuthorisationStatus.Completed) {
    return;
  }

  const order = await ordersRepo.findById(authorisation.orderId);
  if (!order) {
    throw new PaymentAuthorisationCompletionError(
      'order_not_found',
      'Order not found for payment authorisation',
      404,
    );
  }

  const session = await sessionsRepo.findById(order.sessionId);
  if (!session) {
    throw new PaymentAuthorisationCompletionError('session_not_found', 'Session not found', 404);
  }

  if (
    session.direction !== SessionDirection.OnRamp &&
    session.direction !== SessionDirection.OffRamp
  ) {
    throw new PaymentAuthorisationCompletionError(
      'invalid_direction',
      'Payment authorisation completion applies to on-ramp and off-ramp only',
      422,
    );
  }

  if (session.direction === SessionDirection.OffRamp) {
    if (order.status !== OrderStatus.Filled && order.status !== OrderStatus.Settled) {
      throw new PaymentAuthorisationCompletionError(
        'order_not_filled',
        'Payout can only complete after the order is filled',
        409,
      );
    }
  }

  await paymentAuthorisationsRepo.updateStatus(
    authorisation.id,
    PaymentAuthorisationStatus.Completed,
  );

  await auditService.record({
    actorType: 'webhook',
    actorId: session.userId,
    action: 'payment_authorisation.completed',
    resourceType: 'payment_authorisation',
    resourceId: authorisation.id,
    changes: {
      session_id: session.id,
      order_id: order.id,
      direction: session.direction,
      amount: authorisation.amount,
      currency: authorisation.currency,
      provider: authorisation.provider,
    },
  });

  if (session.direction === SessionDirection.OnRamp) {
    if (session.state === SessionState.FundingPending) {
      await sessionStateMachine.transition(
        session.id,
        SessionState.Funded,
        'payment_authorisation_completed',
        {
          subStatus: { funding_leg: 'fiat' },
          mergeSubStatus: true,
          metadata: {
            executed_by: 'user',
            payment_authorisation_id: authorisation.id,
          },
        },
      );
    }

    return;
  }

  // Off-ramp payout completion
  if (order.status !== OrderStatus.Settled) {
    await ordersRepo.markSettled(order.id);
  }

  await ledgerService.appendEvent({
    sessionId: session.id,
    eventType: LedgerEventType.OffRamp,
    asset: authorisation.currency,
    amount: authorisation.amount,
    counterparty: authorisation.provider,
    referenceId: authorisation.paymentIntentId,
    orderId: order.id,
    txHash: order.txHash,
    metadata: {
      executed_by: 'user',
      payment_authorisation_id: authorisation.id,
      order_id: order.id,
      tx_hash: order.txHash,
    },
  });

  if (session.state === SessionState.Settling) {
    await sessionStateMachine.transition(session.id, SessionState.Completed, 'payout_completed', {
      metadata: { payment_authorisation_id: authorisation.id },
    });
  }

  await webhookDispatcherService.dispatch(session.integratorId, {
    eventType: 'completed',
    sessionId: session.id,
    data: {
      order_id: order.id,
      payment_authorisation_id: authorisation.id,
      fiat_amount: authorisation.amount,
      currency: authorisation.currency,
      tx_hash: order.txHash,
    },
    timestamp: new Date(),
  });
}

/** @deprecated Prefer completePaymentAuthorisation — kept for call-site clarity on off-ramp. */
export async function completeBankPayout(paymentIntentId: string): Promise<void> {
  return completePaymentAuthorisation(paymentIntentId);
}

export { PaymentAuthorisationCompletionError as PayoutCompletionError };
