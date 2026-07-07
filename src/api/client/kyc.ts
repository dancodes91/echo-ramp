import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { complianceService } from '../../services/compliance.service.js';

export const clientKycRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/initiate', async (_request, reply) => {
    return reply.status(501).send({
      error: { code: 'not_implemented', message: 'Initiate KYC — awaiting Sumsub sandbox credentials' },
    });
  });

  app.get('/status', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const kyc = await complianceService.getKycStatus(request.session.userId);

    return reply.status(200).send({
      status: kyc?.status ?? 'pending',
      level: kyc?.level ?? 'basic',
      sumsub_applicant_id: kyc?.sumsubApplicantId ?? null,
    });
  });
};
