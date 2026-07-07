import { ordersRepo } from '../db/repositories/orders.repo.js';
import { paymentAuthorisationsRepo } from '../db/repositories/payment-authorisations.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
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

export class PayoutCompletionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'PayoutCompletionError';
  }
}

export async function completeBankPayout(paymentIntentId: string): Promise<void> {
  const authorisation = await paymentAuthorisationsRepo.findByPaymentIntentId(paymentIntentId);
  if (!authorisation) {
    throw new PayoutCompletionError(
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
    throw new PayoutCompletionError('order_not_found', 'Order not found for payout', 404);
  }

  const session = await sessionsRepo.findById(order.sessionId);
  if (!session || session.direction !== SessionDirection.OffRamp) {
    throw new PayoutCompletionError('invalid_direction', 'Payout completion is off-ramp only', 422);
  }

  if (order.status !== OrderStatus.Filled && order.status !== OrderStatus.Settled) {
    throw new PayoutCompletionError(
      'order_not_filled',
      'Payout can only complete after the order is filled',
      409,
    );
  }

  await paymentAuthorisationsRepo.updateStatus(
    authorisation.id,
    PaymentAuthorisationStatus.Completed,
  );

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
    metadata: {
      payment_authorisation_id: authorisation.id,
      order_id: order.id,
      tx_hash: order.txHash,
    },
  });

  if (session.state === SessionState.OrderFilled) {
    await sessionStateMachine.transition(session.id, SessionState.Completed, 'payout_completed', {
      payment_authorisation_id: authorisation.id,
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
