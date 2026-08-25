import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody } from '../../lib/validate.js';
import {
  authService,
  exchangeSessionSchema,
  onRampSessionSchema,
} from '../../services/auth.service.js';

export const clientAuthRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/config', async (_request, reply) => {
    return reply.status(200).send(authService.getConfig());
  });

  app.post('/session', async (request, reply) => {
    const body = parseBody(exchangeSessionSchema, request.body ?? {});
    const result = await authService.exchangeCognitoIdToken(body.id_token);
    return reply.status(200).send(result);
  });

  app.post('/on-ramp-session', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }
    const body = parseBody(onRampSessionSchema, request.body ?? {});
    const result = await authService.createOnRampSession({
      userId: request.session.userId,
      integratorId: request.session.integratorId,
      accountId: body.account_id,
      direction: body.direction,
    });
    return reply.status(200).send(result);
  });

  app.post('/logout', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }
    await authService.logout(request.session.sessionId);
    return reply.status(204).send();
  });
};
