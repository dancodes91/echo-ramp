import { AppError } from '../errors/app.error.js';
import { getRoutingAdapter } from '../adapters/index.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { quotesRepo } from '../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';
import {
  ComplianceCheckpointStatus,
  EchoOrder,
  OrderStatus,
  PaymentAuthorizationSession,
  QuoteStatus,
  RoutingProvider,
  SessionState,
} from '../types/index.js';

export interface SubmitOrderInput {
  sessionId: string;
  quoteId: string;
  integratorId: string;
}

export class OrderService {
  async submitOrder(input: SubmitOrderInput): Promise<EchoOrder> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session) {
      throw new OrderError('session_not_found', 'Session not found', 404);
    }

    const quote = await quotesRepo.findById(input.quoteId);
    if (!quote || quote.sessionId !== input.sessionId) {
      throw new OrderError('quote_not_found', 'Quote not found', 404);
    }

    if (quote.status !== QuoteStatus.Accepted && quote.status !== QuoteStatus.Ready) {
      throw new OrderError('quote_invalid', 'Quote must be accepted before submitting order', 422);
    }

    if (
      session.state !== SessionState.QuoteReady &&
      session.state !== SessionState.CompliancePending &&
      session.state !== SessionState.OrderPending
    ) {
      throw new OrderError(
        'invalid_session_state',
        `Cannot submit order while session is in state ${session.state}`,
        409,
      );
    }

    let userWalletId: string | null = null;
    if (quote.direction === 'off_ramp') {
      const wallet = await walletsRepo.findPrimaryByUserId(session.userId);
      if (!wallet) {
        throw new OrderError('wallet_required', 'A registered wallet is required for off-ramp orders', 422);
      }
      userWalletId = wallet.id;
    } else if (quote.direction === 'on_ramp') {
      const wallet = await walletsRepo.findPrimaryByUserId(session.userId);
      userWalletId = wallet?.id ?? null;
    }

    const routing = getRoutingAdapter();
    const orderResponse = await routing.submitOrder({
      quoteId: quote.providerQuoteId ?? input.quoteId,
      sessionId: input.sessionId,
      direction: quote.direction,
      fiatAmount: quote.fiatAmount,
      cryptoAmount: quote.cryptoAmount,
    });

    const order = await ordersRepo.create({
      sessionId: input.sessionId,
      quoteId: input.quoteId,
      providerOrderId: orderResponse.providerOrderId,
      direction: quote.direction,
      fiatAmount: quote.fiatAmount,
      cryptoAmount: quote.cryptoAmount,
      userWalletId,
      routingProvider: RoutingProvider.Lydiam,
      complianceStatus:
        orderResponse.complianceStatus === 'pending'
          ? ComplianceCheckpointStatus.Pending
          : orderResponse.complianceStatus === 'cleared'
            ? ComplianceCheckpointStatus.Cleared
            : orderResponse.complianceStatus === 'rejected'
              ? ComplianceCheckpointStatus.Rejected
              : null,
      programmeDepositAddress: orderResponse.programmeDepositAddress ?? null,
      status: OrderStatus.CompliancePending,
      txHash: null,
      filledAt: null,
      settledAt: null,
      failureReason: null,
    });

    await sessionStateMachine.transition(input.sessionId, SessionState.CompliancePending, 'order_submitted');

    await webhookDispatcherService.dispatch(input.integratorId, {
      eventType: 'compliance_pending',
      sessionId: input.sessionId,
      data: {
        order_id: order.id,
        compliance_status: order.complianceStatus,
        programme_deposit_address: order.programmeDepositAddress,
      },
      timestamp: new Date(),
    });

    return order;
  }

  async getOrder(orderId: string): Promise<EchoOrder | null> {
    return ordersRepo.findById(orderId);
  }

  async initiateBankPayout(
    _orderId: string,
    _bankLinkId: string,
  ): Promise<PaymentAuthorizationSession> {
    throw new OrderError(
      'not_implemented',
      'Bank payout requires user authentication via Plaid — awaiting sandbox',
      501,
    );
  }

  async updateStatus(orderId: string, status: OrderStatus): Promise<EchoOrder> {
    return ordersRepo.updateStatus(orderId, status);
  }
}

export class OrderError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'OrderError';
  }
}

export const orderService = new OrderService();
