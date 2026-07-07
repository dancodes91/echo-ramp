import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { sessionService } from '../../services/session.service.js';

export const clientSessionRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const authHeader = request.headers.authorization ?? '';
    const clientToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

    const view = await sessionService.getClientSessionView(
      request.session.sessionId,
      request.session.userId,
      request.session.integratorId,
      clientToken,
    );

    if (!view) {
      throw new NotFoundError('Session not found');
    }

    return reply.status(200).send(view);
  });
};
