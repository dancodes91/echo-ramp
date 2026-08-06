import { getRoutingAdapter } from '../../adapters/index.js';
import { quotesRepo } from '../../db/repositories/quotes.repo.js';
import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { paymentAuthorisationsRepo } from '../../db/repositories/payment-authorisations.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { isPaymentAuthCompleted } from '../../domain/payment-auth-gate.js';
import { sessionStateMachine } from '../../services/session-state-machine.service.js';
import { webhookDispatcherService } from '../../services/webhook-dispatcher.service.js';
import type { DepositCandidate } from '../../domain/deposit-matcher.js';
import {
  ComplianceCheckpointStatus,
  OrderStatus,
  RoutingProvider,
  SessionState,
} from '../../types/index.js';
import type { BcbDepositPayload } from './bcb-deposit.processor.js';

export async function processOnRampFiatDeposit(
  match: DepositCandidate,
  deposit: BcbDepositPayload,
): Promise<void> {
  if (match.order.providerOrderId) {
    return;
  }

  if (!match.order.quoteId) {
    return;
  }

  const paymentAuth = await paymentAuthorisationsRepo.findByOrderId(match.order.id);
  // Fail-closed: do not submit conversion until the user has authorised funding.
  if (!isPaymentAuthCompleted(paymentAuth) || !paymentAuth) {
    return;
  }

  const quote = await quotesRepo.findById(match.order.quoteId);
  if (!quote) {
    return;
  }

  const routing = getRoutingAdapter();
  const orderResponse = await routing.submitOrder({
    quoteId: quote.providerQuoteId ?? quote.id,
    sessionId: match.session.id,
    direction: 'on_ramp',
    fiatAmount: match.order.fiatAmount,
    cryptoAmount: match.order.cryptoAmount,
  });

  await ordersRepo.updateRoutingSubmission(match.order.id, {
    providerOrderId: orderResponse.providerOrderId,
    programmeDepositAddress: orderResponse.programmeDepositAddress ?? null,
    complianceStatus:
      orderResponse.complianceStatus === 'pending'
        ? ComplianceCheckpointStatus.Pending
        : orderResponse.complianceStatus === 'cleared'
          ? ComplianceCheckpointStatus.Cleared
          : orderResponse.complianceStatus === 'rejected'
            ? ComplianceCheckpointStatus.Rejected
            : ComplianceCheckpointStatus.Pending,
    status: OrderStatus.CompliancePending,
    routingProvider: RoutingProvider.Lydiam,
  });

  // Canonical path: payment-auth → Funded, then rail deposit → Screening.
  if (match.session.state === SessionState.FundingPending) {
    await sessionStateMachine.transition(
      match.session.id,
      SessionState.Funded,
      'payment_authorisation_completed',
      {
        subStatus: { funding_leg: 'fiat' },
        mergeSubStatus: true,
        metadata: { payment_authorisation_id: paymentAuth.id },
      },
    );
  }

  const funded = await sessionsRepo.findById(match.session.id);
  if (funded?.state === SessionState.Funded) {
    await sessionStateMachine.transition(
      match.session.id,
      SessionState.Screening,
      'order_submitted',
      {
        subStatus: { funding_leg: 'awaiting_clearance' },
        mergeSubStatus: true,
        metadata: {
          transaction_id: deposit.transactionId,
          payment_authorisation_id: paymentAuth.id,
        },
      },
    );
  }

  const session = await sessionsRepo.findById(match.session.id);
  if (session) {
    await webhookDispatcherService.dispatch(session.integratorId, {
      eventType: 'compliance_pending',
      sessionId: match.session.id,
      data: {
        order_id: match.order.id,
        provider_order_id: orderResponse.providerOrderId,
        compliance_status: 'pending',
        fiat_amount: deposit.amount,
      },
      timestamp: new Date(),
    });
  }

  if (orderResponse.providerOrderId) {
    const { enqueueOrderStatusCheck } = await import('../order-status.js');
    await enqueueOrderStatusCheck(orderResponse.providerOrderId);
  }
}
