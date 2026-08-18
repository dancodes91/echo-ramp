import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  businessApplicationAccountParamsSchema,
  createBusinessApplicationSchema,
} from '../../schemas/business-kyb.schema.js';
import { businessKybService } from '../../services/business-kyb.service.js';
import { sessionService } from '../../services/session.service.js';

export const clientBusinessApplicationRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const body = parseBody(createBusinessApplicationSchema, request.body ?? {});
    const application = await businessKybService.createOrResume({
      userId: request.session.userId,
      integratorId: request.session.integratorId,
      legalName: body.legal_name,
      registrationNumber: body.registration_number,
      country: body.country,
      applicantRelationship: body.applicant_relationship,
      intent: {
        activity: body.activity,
        intendedUse: body.intended_use,
        sourceOfFunds: body.source_of_funds,
        expectedVolume: body.expected_volume,
        currencies: body.currencies,
        regions: body.regions,
      },
    });

    await sessionService.switchSessionAccount({
      sessionId: request.session.sessionId,
      userId: request.session.userId,
      accountId: application.accountId,
    });

    return reply.status(201).send(businessKybService.toView(application));
  });

  app.get('/:accountId', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(businessApplicationAccountParamsSchema, request.params);
    const application = await businessKybService.getForUser(request.session.userId, accountId);
    return reply.status(200).send(businessKybService.toView(application));
  });

  app.post('/:accountId/token', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(businessApplicationAccountParamsSchema, request.params);
    const result = await businessKybService.issueSdkToken(request.session.userId, accountId);
    return reply.status(200).send({
      ...businessKybService.toView(result.application),
      kyc_provider: 'sumsub',
      external_token: result.accessToken,
      redirect_url: result.redirectUrl,
    });
  });

  app.post('/:accountId/retry', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(businessApplicationAccountParamsSchema, request.params);
    const result = await businessKybService.retry(request.session.userId, accountId);
    return reply.status(200).send({
      ...businessKybService.toView(result.application),
      kyc_provider: 'sumsub',
      external_token: result.accessToken,
      redirect_url: result.redirectUrl,
    });
  });
};
