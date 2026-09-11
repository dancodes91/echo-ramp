import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { AppError, NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { ValidationError } from '../../errors/validation.error.js';
import { signClientToken } from '../../lib/jwt.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { toSessionDetailResponse } from '../../lib/session-response.js';
import { createSessionSchema, sessionIdParamsSchema } from '../../schemas/sessions.schema.js';
import { sessionService } from '../../services/session.service.js';

function getIntegratorId(request: FastifyRequest): string {
  if (!request.integrator?.integratorId) {
    throw new UnauthorizedError();
  }
  return request.integrator.integratorId;
}

function getIdempotencyKey(request: FastifyRequest): string {
  const headerKey = request.headers['idempotency-key'];
  if (typeof headerKey === 'string' && headerKey.length > 0) {
    return headerKey;
  }
  throw new AppError('missing_idempotency_key', 'Idempotency-Key header is required', 400);
}

export const serverSessionRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const idempotencyKey = getIdempotencyKey(request);
    const body = parseBody(createSessionSchema, request.body);

    if (body.idempotency_key && body.idempotency_key !== idempotencyKey) {
      throw new ValidationError('Body idempotency_key must match Idempotency-Key header');
    }

    const result = await sessionService.createSession({
      integratorId,
      integratorUserId: body.integrator_user_id,
      direction: body.direction,
      sourceAsset: body.source_asset,
      targetAsset: body.target_asset,
      amountNumeric: body.amount,
      amountCurrency: body.currency,
      corridor: body.corridor,
      metadata: body.metadata,
      idempotencyKey,
      accountId: body.account_id,
      settlement: body.settlement,
    });

    return reply.status(201).send(result.responseBody);
  });

  app.get('/:sessionId', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const { sessionId } = parseParams(sessionIdParamsSchema, request.params);

    const result = await sessionService.getSessionWithUser(sessionId, integratorId);
    if (!result) {
      throw new NotFoundError('Session not found');
    }

    const clientToken = await signClientToken({
      sessionId: result.session.id,
      userId: result.session.userId,
      integratorId: result.session.integratorId,
      clientTokenVersion: result.session.clientTokenVersion,
    });

    return reply.send(
      toSessionDetailResponse(result.session, clientToken, result.integratorUserId),
    );
  });
};

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
    idempotencyKey?: string;
  }
}
