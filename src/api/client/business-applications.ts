import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { requireClientActor } from '../../lib/client-actor.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  businessApplicationAccountParamsSchema,
  createBusinessApplicationSchema,
} from '../../schemas/business-kyb.schema.js';
import { businessKybService } from '../../services/business-kyb.service.js';
import { sessionService } from '../../services/session.service.js';

export const clientBusinessApplicationRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    const actor = requireClientActor(request);

    const body = parseBody(createBusinessApplicationSchema, request.body ?? {});
    const application = await businessKybService.createOrResume({
      userId: actor.userId,
      integratorId: actor.integratorId,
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

    if (actor.sessionId) {
      await sessionService.switchSessionAccount({
        sessionId: actor.sessionId,
        userId: actor.userId,
        accountId: application.accountId,
      });
    }

    return reply.status(201).send(businessKybService.toView(application));
  });

  app.get('/:accountId', async (request, reply) => {
    const actor = requireClientActor(request);

    const { accountId } = parseParams(businessApplicationAccountParamsSchema, request.params);
    const application = await businessKybService.getForUser(actor.userId, accountId);
    return reply.status(200).send(businessKybService.toView(application));
  });

  app.post('/:accountId/token', async (request, reply) => {
    const actor = requireClientActor(request);

    const { accountId } = parseParams(businessApplicationAccountParamsSchema, request.params);
    const result = await businessKybService.issueSdkToken(actor.userId, accountId);
    return reply.status(200).send({
      ...businessKybService.toView(result.application),
      identity_provider: result.application.identityProvider ?? 'sumsub',
      provider_applicant_id: result.application.providerApplicantId,
      kyc_provider: 'sumsub',
      external_token: result.accessToken,
      redirect_url: result.redirectUrl,
    });
  });

  app.post('/:accountId/retry', async (request, reply) => {
    const actor = requireClientActor(request);

    const { accountId } = parseParams(businessApplicationAccountParamsSchema, request.params);
    const result = await businessKybService.retry(actor.userId, accountId);
    return reply.status(200).send({
      ...businessKybService.toView(result.application),
      identity_provider: result.application.identityProvider ?? 'sumsub',
      provider_applicant_id: result.application.providerApplicantId,
      kyc_provider: 'sumsub',
      external_token: result.accessToken,
      redirect_url: result.redirectUrl,
    });
  });
};
