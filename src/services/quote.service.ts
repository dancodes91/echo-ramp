import { AppError } from '../errors/app.error.js';
import { getRoutingAdapter } from '../adapters/index.js';
import { quotesRepo } from '../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { auditService } from './audit.service.js';
import { accountService } from './account.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';
import { EchoQuote, QuoteStatus, RoutingProvider, SessionDirection, SessionState } from '../types/index.js';
import { orderService } from './order.service.js';

export interface RequestQuoteInput {
  sessionId: string;
  pair: string;
  direction: 'on_ramp' | 'off_ramp';
  fiatAmount: string;
}

export class QuoteService {
  async requestQuote(input: RequestQuoteInput): Promise<EchoQuote> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session) {
      throw new QuoteError('session_not_found', 'Session not found', 404);
    }
    await accountService.requireActiveAccount(session.accountId);

    await quotesRepo.expireStaleBySessionId(input.sessionId);

    const quotableStates = [SessionState.QuotePending, SessionState.QuoteReceived];
    if (!quotableStates.includes(session.state)) {
      throw new QuoteError(
        'invalid_session_state',
        `Cannot request quote while session is in state ${session.state}`,
        409,
        { state: session.state, allowed_states: quotableStates },
      );
    }

    if (session.state === SessionState.QuoteReceived) {
      await sessionStateMachine.transition(
        input.sessionId,
        SessionState.QuotePending,
        'quote_requested',
      );
    }

    const routing = getRoutingAdapter();
    const quoteResponse = await routing.requestQuote({
      pair: input.pair,
      direction: input.direction,
      fiatAmount: input.fiatAmount,
      corridor: session.corridor,
    });

    const quote = await quotesRepo.create({
      sessionId: input.sessionId,
      providerQuoteId: quoteResponse.providerQuoteId,
      routingProvider: RoutingProvider.Lydiam,
      pair: input.pair,
      direction: input.direction,
      deskRate: quoteResponse.deskRate,
      feeEchoBps: 0,
      feeIntegratorBps: 0,
      totalRate: quoteResponse.deskRate,
      fiatAmount: input.fiatAmount,
      cryptoAmount: quoteResponse.cryptoAmount,
      expiresAt: quoteResponse.expiresAt,
      status: QuoteStatus.Ready,
    });

    await sessionStateMachine.transition(input.sessionId, SessionState.QuoteReceived, 'quote_created');

    await auditService.record({
      actorType: 'user',
      actorId: session.userId,
      action: 'quote.requested',
      resourceType: 'quote',
      resourceId: quote.id,
      changes: {
        session_id: input.sessionId,
        pair: quote.pair,
        direction: quote.direction,
        fiat_amount: quote.fiatAmount,
        crypto_amount: quote.cryptoAmount,
      },
    });

    await webhookDispatcherService.dispatch(session.integratorId, {
      eventType: 'quote_ready',
      sessionId: input.sessionId,
      data: {
        quote_id: quote.id,
        pair: quote.pair,
        fiat_amount: quote.fiatAmount,
        crypto_amount: quote.cryptoAmount,
      },
      timestamp: new Date(),
    });

    return quote;
  }

  async acceptQuote(
    quoteId: string,
    sessionId: string,
    options?: { walletId?: string; bankLinkId?: string; integratorId?: string },
  ): Promise<
    | EchoQuote
    | {
        quote: EchoQuote;
        order: Awaited<ReturnType<typeof orderService.createPendingOnRampOrder>>;
      }
  > {
    const quote = await quotesRepo.findById(quoteId);
    if (!quote || quote.sessionId !== sessionId) {
      throw new QuoteError('quote_not_found', 'Quote not found', 404);
    }

    if (!this.isQuoteValid(quote)) {
      throw new QuoteError('quote_expired', 'Quote has expired', 410);
    }

    const session = await sessionsRepo.findById(sessionId);
    if (!session) {
      throw new QuoteError('session_not_found', 'Session not found', 404);
    }

    const accepted = await quotesRepo.updateStatus(quoteId, QuoteStatus.Accepted);

    await auditService.record({
      actorType: 'user',
      actorId: session.userId,
      action: 'quote.accepted',
      resourceType: 'quote',
      resourceId: accepted.id,
      changes: {
        session_id: sessionId,
        direction: accepted.direction,
        fiat_amount: accepted.fiatAmount,
        crypto_amount: accepted.cryptoAmount,
      },
    });

    if (session.direction === SessionDirection.OnRamp) {
      if (!options?.integratorId) {
        throw new QuoteError('integrator_required', 'Integrator context is required', 500);
      }

      const onRampOrder = await orderService.createPendingOnRampOrder({
        sessionId,
        quoteId,
        integratorId: options.integratorId,
        walletId: options.walletId,
        bankLinkId: options.bankLinkId,
      });

      return { quote: accepted, order: onRampOrder };
    }

    if (options?.integratorId) {
      await webhookDispatcherService.dispatch(options.integratorId, {
        eventType: 'quote_accepted',
        sessionId,
        data: { quote_id: accepted.id },
        timestamp: new Date(),
      });
    }

    return accepted;
  }

  async getActiveQuote(sessionId: string): Promise<EchoQuote | null> {
    await quotesRepo.expireStaleBySessionId(sessionId);
    return quotesRepo.findActiveBySessionId(sessionId);
  }

  async expireStaleQuotes(sessionId: string): Promise<void> {
    await quotesRepo.expireStaleBySessionId(sessionId);
  }

  isQuoteValid(quote: EchoQuote): boolean {
    return quote.status === QuoteStatus.Ready && quote.expiresAt > new Date();
  }
}

export class QuoteError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'QuoteError';
  }
}

export const quoteService = new QuoteService();
