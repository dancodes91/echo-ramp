import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { acceptQuoteBodySchema, acceptQuoteParamsSchema, requestQuoteSchema } from '../../schemas/quotes.schema.js';
import { quotesRepo } from '../../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { quoteService } from '../../services/quote.service.js';

export const clientQuoteRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const body = parseBody(requestQuoteSchema, request.body ?? {});
    const session = await sessionsRepo.findById(request.session.sessionId);
    if (!session) {
      throw new NotFoundError('Session not found');
    }

    const pair = body.pair ?? `${session.sourceAsset}/${session.targetAsset}`;
    const fiatAmount = body.fiat_amount ?? session.amountNumeric ?? '0';

    const quote = await quoteService.requestQuote({
      sessionId: session.id,
      pair,
      direction: session.direction === 'on_ramp' ? 'on_ramp' : 'off_ramp',
      fiatAmount,
    });

    return reply.status(201).send({
      quote_id: quote.id,
      provider_quote_id: quote.providerQuoteId,
      routing_provider: quote.routingProvider,
      desk_rate: quote.deskRate,
      fiat_amount: quote.fiatAmount,
      crypto_amount: quote.cryptoAmount,
      expires_at: quote.expiresAt.toISOString(),
      status: quote.status,
    });
  });

  app.get('/latest', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    await quotesRepo.expireStaleBySessionId(request.session.sessionId);
    const quote = await quotesRepo.findActiveBySessionId(request.session.sessionId);
    if (!quote) {
      return reply.status(200).send(null);
    }

    return reply.status(200).send({
      quote_id: quote.id,
      provider_quote_id: quote.providerQuoteId,
      routing_provider: quote.routingProvider,
      desk_rate: quote.deskRate,
      fiat_amount: quote.fiatAmount,
      crypto_amount: quote.cryptoAmount,
      expires_at: quote.expiresAt.toISOString(),
      status: quote.status,
    });
  });

  app.post('/:quoteId/accept', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { quoteId } = parseParams(acceptQuoteParamsSchema, request.params);
    const body = parseBody(acceptQuoteBodySchema, request.body ?? {});

    const result = await quoteService.acceptQuote(quoteId, request.session.sessionId, {
      walletId: body.wallet_id,
      bankLinkId: body.bank_link_id,
      integratorId: request.session.integratorId,
    });

    if ('order' in result) {
      return reply.status(201).send({
        quote_id: result.quote.id,
        status: result.quote.status,
        order_id: result.order.order.id,
        order_status: result.order.order.status,
        payment_authorisation_id: result.order.paymentAuthorisationId,
        link_token: result.order.linkToken,
        session_url: result.order.sessionUrl,
      });
    }

    return reply.status(200).send({
      quote_id: result.id,
      status: result.status,
    });
  });
};
