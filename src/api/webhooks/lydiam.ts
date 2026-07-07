import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { ComplianceSubmissionStatus } from '../../types/index.js';
import { ComplianceError } from '../../services/compliance.service.js';
import { handleLydiamWebhook } from '../../services/lydiam-webhook.service.js';

export const lydiamWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    try {
      const payload = request.body as {
        event_type: string;
        submission_id?: string;
        external_ref?: string;
        provider_order_id?: string;
        status?: ComplianceSubmissionStatus;
      };

      const result = await handleLydiamWebhook(payload);

      return reply.status(result.queued ? 202 : 200).send({
        received: true,
        inbox_id: result.inboxId,
        duplicate: result.duplicate,
        queued: result.queued,
      });
    } catch (err) {
      if (err instanceof ComplianceError) {
        return reply.status(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
};
