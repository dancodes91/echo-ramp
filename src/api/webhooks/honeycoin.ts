import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import {
  handleHoneycoinWebhook,
  HoneycoinWebhookError,
} from '../../services/honeycoin-webhook.service.js';

export const honeycoinWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    try {
      const rawBody = request.rawBody ?? JSON.stringify(request.body ?? {});
      const result = await handleHoneycoinWebhook(rawBody, request.body, request.headers);

      return reply.status(result.queued ? 202 : 200).send({
        received: true,
        inbox_id: result.inboxId,
        duplicate: result.duplicate,
        processed: result.processed,
        queued: result.queued,
      });
    } catch (err) {
      if (err instanceof HoneycoinWebhookError) {
        return reply.status(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
};
