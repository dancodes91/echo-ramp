import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { requireClientActor } from '../../lib/client-actor.js';
import { parseBody } from '../../lib/validate.js';
import { initiateKycSchema } from '../../schemas/kyc.schema.js';
import { complianceService } from '../../services/compliance.service.js';

export const clientKycRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/initiate', async (request, reply) => {
    const actor = requireClientActor(request);
    const body = parseBody(initiateKycSchema, request.body ?? {});
    const result = await complianceService.initiateKyc(actor.userId, body.level);

    return reply.status(200).send({
      identity_provider: result.provider,
      provider_applicant_id: result.providerApplicantId,
      kyc_provider: result.kycProvider,
      external_token: result.externalToken,
      applicant_id: result.applicantId,
      redirect_url: result.redirectUrl,
      level: result.level,
    });
  });

  app.get('/status', async (request, reply) => {
    const actor = requireClientActor(request);
    const kyc = await complianceService.getKycStatus(actor.userId);

    return reply.status(200).send({
      status: kyc?.status ?? 'pending',
      level: kyc?.level ?? 'basic',
      identity_provider: kyc?.provider ?? null,
      provider_applicant_id: kyc?.providerApplicantId ?? null,
      sumsub_applicant_id: kyc?.sumsubApplicantId ?? null,
      rejection_reason: null,
    });
  });
};
