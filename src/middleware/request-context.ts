import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    requestStartMs?: number;
  }
}

export function registerRequestContext(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    request.requestStartMs = Date.now();

    const bindings: Record<string, string> = {
      request_id: request.id,
    };

    if (request.integrator?.integratorId) {
      bindings.integrator_id = request.integrator.integratorId;
    }

    if (request.session?.sessionId) {
      bindings.session_id = request.session.sessionId;
    }

    request.log = request.log.child(bindings);
  });

  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    const durationMs = Date.now() - (request.requestStartMs ?? Date.now());
    const payload = {
      method: request.method,
      url: request.url.split('?')[0],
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
