import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import {
  BankAggregatorWebhookError,
  handleBankAggregatorWebhook,
} from '../../services/bank-aggregator-webhook.service.js';

export const bankAggregatorWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    try {
      const signature =
        (request.headers['plaid-verification'] as string | undefined) ??
        (request.headers['x-plaid-verification'] as string | undefined);
      const rawBody = request.rawBody ?? JSON.stringify(request.body);
      const result = await handleBankAggregatorWebhook(rawBody, request.body, signature);

      return reply.status(result.queued ? 202 : 200).send({
        received: true,
        inbox_id: result.inboxId,
        duplicate: result.duplicate,
        queued: result.queued,
      });
    } catch (err) {
      if (err instanceof BankAggregatorWebhookError) {
        return reply.status(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
};
