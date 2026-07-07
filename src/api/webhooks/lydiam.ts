import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { webhooksRepo } from '../../db/repositories/webhooks.repo.js';
import { ComplianceSubmissionStatus } from '../../types/index.js';
import { ComplianceError, complianceService } from '../../services/compliance.service.js';

function extractLydiamEventId(payload: {
  event_type?: string;
  submission_id?: string;
  external_ref?: string;
  provider_order_id?: string;
}): string | null {
  if (payload.event_type === 'order_compliance_cleared' && payload.provider_order_id) {
    return `order_compliance_cleared:${payload.provider_order_id}`;
  }
  if (payload.event_type === 'compliance_submission_updated' && payload.external_ref) {
    return `compliance_submission_updated:${payload.external_ref}`;
  }
  return payload.event_type ?? null;
}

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

      const externalEventId = extractLydiamEventId(payload);
      const { record, duplicate } = await webhooksRepo.storeInbound(
        'lydiam',
        payload,
        true,
        externalEventId,
      );

      if (duplicate) {
        return reply.status(200).send({
          received: true,
          inbox_id: record.id,
          duplicate: true,
        });
      }

      await complianceService.handleLydiamComplianceWebhook(payload);
      await webhooksRepo.markProcessed(record.id);

      return reply.status(200).send({
        received: true,
        inbox_id: record.id,
        duplicate: false,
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
