import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { redactInvitationUrl } from '../lib/invitation-log.js';

declare module 'fastify' {
  interface FastifyRequest {
    requestStartMs?: number;
  }
}

export function registerRequestContext(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    request.requestStartMs = Date.now();
    request.log = request.log.child({ request_id: request.id });
  });

  // Auth runs at preValidation, so integrator/session bindings are only
  // available here (this hook is registered after the auth hook).
  app.addHook('preValidation', async (request) => {
    const bindings: Record<string, string> = {};

    if (request.integrator?.integratorId) {
      bindings.integrator_id = request.integrator.integratorId;
    }

    if (request.session?.sessionId) {
      bindings.session_id = request.session.sessionId;
    }

    if (Object.keys(bindings).length > 0) {
      request.log = request.log.child(bindings);
    }
  });

  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    const durationMs = Date.now() - (request.requestStartMs ?? Date.now());
    const payload = {
      method: request.method,
      url: redactInvitationUrl(request.url.split('?')[0] ?? request.url),
      statusCode: reply.statusCode,
      duration_ms: durationMs,
    };

    if (reply.statusCode >= 500) {
      request.log.error(payload, 'request completed');
    } else if (reply.statusCode >= 400) {
      request.log.warn(payload, 'request completed');
    } else {
      request.log.info(payload, 'request completed');
    }
  });
}
