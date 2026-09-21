import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { config } from '../config/index.js';

const CLIENT_WINDOW_MS = 60_000;

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

function clientRoute(url: string): boolean {
  return url.startsWith('/v1/client');
}

function consumeSessionBudget(sessionId: string): boolean {
  const now = Date.now();
  let bucket = buckets.get(sessionId);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + CLIENT_WINDOW_MS };
    buckets.set(sessionId, bucket);
  }

  bucket.count += 1;
  return bucket.count <= config.CLIENT_RATE_LIMIT_MAX;
}

/** Per-session token rate limit for Client API routes (runs after auth). */
export function registerClientRateLimit(app: FastifyInstance): void {
  // preValidation so it runs after the auth hook has populated request.session.
  app.addHook('preValidation', async (request: FastifyRequest, reply: FastifyReply) => {
    const path = request.url.split('?')[0] ?? request.url;
    if (!clientRoute(path) || !request.principal) {
      return;
    }

    if (!consumeSessionBudget(request.principal.sessionId ?? request.principal.userId)) {
      return reply.status(429).send({
        error: {
          code: 'rate_limit_exceeded',
          message: 'Too many client API requests for this session',
        },
      });
    }
  });
}
