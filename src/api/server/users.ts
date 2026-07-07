import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { lookupUserSchema, userIdParamsSchema } from '../../schemas/users.schema.js';
import { userService } from '../../services/user.service.js';

function getIntegratorId(request: FastifyRequest): string {
  if (!request.integrator?.integratorId) {
    throw new UnauthorizedError();
  }
  return request.integrator.integratorId;
}

export const serverUserRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/lookup', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const body = parseBody(lookupUserSchema, request.body ?? {});

    const user = await userService.lookupOrCreate(integratorId, body.integrator_user_id);
    const detail = await userService.getUserDetail(integratorId, user.id);

    if (!detail) {
      throw new NotFoundError('User not found');
    }

    return reply.status(200).send(detail);
  });

  app.get('/:userId', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const { userId } = parseParams(userIdParamsSchema, request.params);

    const detail = await userService.getUserDetail(integratorId, userId);
    if (!detail) {
      throw new NotFoundError('User not found');
    }

    return reply.status(200).send(detail);
  });
};
