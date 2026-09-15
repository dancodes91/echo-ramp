import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody } from '../../lib/validate.js';
import { initiateKycSchema } from '../../schemas/kyc.schema.js';
import { complianceService } from '../../services/compliance.service.js';

export const clientKycRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/initiate', async (request, reply) => {
    if (!request.principal) {
      throw new UnauthorizedError();
    }

    const body = parseBody(initiateKycSchema, request.body ?? {});
    const result = await complianceService.initiateKyc(
      request.principal.userId,
      body.level,
    );

    return reply.status(200).send({
      kyc_provider: result.kycProvider,
      external_token: result.externalToken,
      applicant_id: result.applicantId,
      redirect_url: result.redirectUrl,
      level: result.level,
    });
  });

  app.get('/status', async (request, reply) => {
    if (!request.principal) {
      throw new UnauthorizedError();
    }

    const kyc = await complianceService.getKycStatus(request.principal.userId);

    return reply.status(200).send({
      status: kyc?.status ?? 'pending',
      level: kyc?.level ?? 'basic',
      sumsub_applicant_id: kyc?.sumsubApplicantId ?? null,
      rejection_reason: null,
    });
  });
};
