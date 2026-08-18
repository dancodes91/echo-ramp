import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { activityService } from '../../services/activity.service.js';

export const clientActivityRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const items = await activityService.listForAccount(
      request.session.userId,
      request.session.accountId,
    );

    return reply.status(200).send({ items });
  });
};
