import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody } from '../../lib/validate.js';
import { switchSessionAccountSchema } from '../../schemas/accounts.schema.js';
import { privyLinkSchema } from '../../schemas/sessions.schema.js';
import {
  requireRampSession,
  sessionPrivyLinkService,
} from '../../services/session-privy-link.service.js';
import { sessionService } from '../../services/session.service.js';
import { platformAuthService } from '../../services/platform-auth.service.js';

export const clientSessionRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (request, reply) => {
    if (request.session) {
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
    }

    if (!request.principal) {
      throw new UnauthorizedError();
    }

    const view = await sessionService.getPlatformHomeView(
      request.principal.userId,
      request.principal.integratorId,
      request.principal.accountId,
    );
    if (!view) {
      throw new NotFoundError('Account not found');
    }
    return reply.status(200).send(view);
  });

  app.post('/account', async (request, reply) => {
    const body = parseBody(switchSessionAccountSchema, request.body ?? {});

    if (request.session) {
      await sessionService.switchSessionAccount({
        sessionId: request.session.sessionId,
        userId: request.session.userId,
        accountId: body.account_id,
      });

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
    }

    if (!request.principal) {
      throw new UnauthorizedError();
    }

    const switched = await platformAuthService.switchAccount({
      userId: request.principal.userId,
      integratorId: request.principal.integratorId,
      accountId: body.account_id,
    });
    const view = await sessionService.getPlatformHomeView(
      switched.userId,
      switched.integratorId,
      switched.activeAccountId,
    );
    if (!view) {
      throw new NotFoundError('Account not found');
    }
    return reply.status(200).send({ ...view, platform_token: switched.token });
  });

  /**
   * Bind the caller's Privy DID to this ramp-session user.
   *
   * Platform tokens are rejected: first-party embeds use POST /v1/auth/privy/sessions
   * instead. Session embeds must never take that path.
   */
  app.post('/privy-link', async (request, reply) => {
    const session = requireRampSession(request.session);
    const body = parseBody(privyLinkSchema, request.body ?? {});
    const result = await sessionPrivyLinkService.link({
      userId: session.userId,
      sessionId: session.sessionId,
      privyAccessToken: body.privy_access_token,
      ipAddress: request.ip,
    });

    return reply.status(result.linked ? 201 : 200).send({
      user_id: result.userId,
      privy_did: result.privyDid,
      linked: result.linked,
    });
  });
};
