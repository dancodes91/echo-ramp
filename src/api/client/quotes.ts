import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { acceptQuoteParamsSchema, requestQuoteSchema } from '../../schemas/quotes.schema.js';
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

  app.post('/:quoteId/accept', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { quoteId } = parseParams(acceptQuoteParamsSchema, request.params);
    const quote = await quoteService.acceptQuote(quoteId, request.session.sessionId);

    return reply.status(200).send({
      quote_id: quote.id,
      status: quote.status,
    });
  });
};
