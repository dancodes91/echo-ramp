import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { BcbWebhookError, handleBcbWebhook } from '../../services/bcb-webhook.service.js';

export const bcbWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    try {
      const signature = request.headers['x-bcb-signature'] as string | undefined;
      const rawBody = request.rawBody ?? JSON.stringify(request.body);
      const result = await handleBcbWebhook(rawBody, request.body, signature);
      return reply.status(202).send({
        received: true,
        inbox_id: result.inboxId,
        queued: result.queued,
      });
    } catch (err) {
      if (err instanceof BcbWebhookError) {
        return reply.status(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
};
