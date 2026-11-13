import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import {
  handleSumsubWebhook,
  SumsubWebhookError,
} from '../../services/sumsub-webhook.service.js';
import { ComplianceError } from '../../services/compliance.service.js';

export const sumsubWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    try {
      const digest =
        (request.headers['x-payload-digest'] as string | undefined) ??
        (request.headers['X-Payload-Digest'] as string | undefined);
      const digestAlgorithm = request.headers['x-payload-digest-alg'] as string | undefined;
      const rawBody = request.rawBody ?? JSON.stringify(request.body);
      const result = await handleSumsubWebhook(rawBody, request.body, digest, digestAlgorithm);

      return reply.status(result.queued ? 202 : 200).send({
        received: true,
        inbox_id: result.inboxId,
        duplicate: result.duplicate,
        processed: result.processed,
        queued: result.queued,
      });
    } catch (err) {
      if (err instanceof SumsubWebhookError || err instanceof ComplianceError) {
        return reply.status(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
};
