import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { AveniaWebhookError, handleAveniaWebhook } from '../../services/avenia-webhook.service.js';

export const aveniaWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    try {
      const rawBody = request.rawBody ?? JSON.stringify(request.body ?? {});
      const result = await handleAveniaWebhook(rawBody, request.body, request.headers);

      return reply.status(result.queued ? 202 : 200).send({
        received: true,
        inbox_id: result.inboxId,
        duplicate: result.duplicate,
        processed: result.processed,
        queued: result.queued,
      });
    } catch (err) {
      if (err instanceof AveniaWebhookError) {
        return reply.status(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
};
