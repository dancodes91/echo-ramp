import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { requireClientActor } from '../../lib/client-actor.js';
import { activityService } from '../../services/activity.service.js';

export const clientActivityRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (request, reply) => {
    const actor = requireClientActor(request);
    const items = await activityService.listForAccount(actor.userId, actor.accountId);
    return reply.status(200).send({ items });
  });
};
