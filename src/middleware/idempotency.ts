import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';

import { idempotencyRepo } from '../db/repositories/idempotency.repo.js';
import { computeRequestHash, isUuid } from '../lib/idempotency.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const IDEMPOTENCY_EXEMPT_PREFIXES = ['/v1/webhooks', '/health'];

/** Routes where the Idempotency-Key header is mandatory (not just honoured). */
const IDEMPOTENCY_REQUIRED_PREFIXES = ['/v1/server/sessions'];

function normalizePath(url: string): string {
  return url.split('?')[0] ?? url;
}

function isMutating(method: string, url: string): boolean {
  if (!MUTATING_METHODS.has(method)) {
    return false;
  }
  return !IDEMPOTENCY_EXEMPT_PREFIXES.some((prefix) => url.startsWith(prefix));
}

function requiresIdempotencyKey(url: string): boolean {
  return IDEMPOTENCY_REQUIRED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

function conflictPayload(message: string) {
  return {
    error: {
      code: 'idempotency_key_reuse',
      message,
    },
  };
}

export function registerIdempotencyMiddleware(app: FastifyInstance): void {
  app.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
    const url = normalizePath(request.url);

    if (!isMutating(request.method, url)) {
      return;
    }

    const idempotencyKey = request.headers['idempotency-key'];

    if (!idempotencyKey || typeof idempotencyKey !== 'string') {
      if (requiresIdempotencyKey(url)) {
        return reply.status(400).send({
          error: {
            code: 'missing_idempotency_key',
            message: 'Idempotency-Key header is required for mutating requests',
          },
        });
      }
      return;
    }

    if (!isUuid(idempotencyKey)) {
      return reply.status(400).send({
        error: {
          code: 'invalid_idempotency_key',
          message: 'Idempotency-Key must be a UUID',
        },
      });
    }

    const accountTransferMatch = /^\/v1\/client\/accounts\/([0-9a-f-]+)\/transfers$/i.exec(url);
    const storageKey = accountTransferMatch
      ? `${accountTransferMatch[1]}:${idempotencyKey}`
      : idempotencyKey;
    const requestHash = computeRequestHash(request.method, url, request.body);
    const began = await idempotencyRepo.begin({
      key: storageKey,
      method: request.method,
      path: url,
      requestHash,
      expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
    });

    if (began.outcome === 'replay') {
      return reply.status(began.record.responseStatus).send(began.record.responseBody);
    }

    if (began.outcome === 'conflict') {
      return reply
        .status(409)
        .send(
          conflictPayload(
            'Idempotency-Key was already used with a different request (method, path, or body)',
          ),
        );
    }

    if (began.outcome === 'in_progress') {
      return reply.status(409).send({
        error: {
          code: 'idempotency_in_progress',
          message:
            'Idempotency-Key is already being processed; retry with the same key after the first request completes',
        },
      });
    }

    request.idempotencyKey = storageKey;
    request.idempotencyAcquired = true;
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (!request.idempotencyKey || !request.idempotencyAcquired) {
      return payload;
    }

    const status = reply.statusCode;

    // Do not cache server errors — release the claim so a retry can proceed.
    if (status < 200 || status >= 500) {
      try {
        await idempotencyRepo.release(request.idempotencyKey);
      } catch (error) {
        request.log.warn({ err: error }, 'Failed to release idempotency claim');
      }
      return payload;
    }

    let responseBody: unknown;
    try {
      responseBody = typeof payload === 'string' ? JSON.parse(payload) : payload;
    } catch {
      try {
        await idempotencyRepo.release(request.idempotencyKey);
      } catch (error) {
        request.log.warn({ err: error }, 'Failed to release idempotency claim');
      }
      return payload;
    }

    try {
      await idempotencyRepo.complete({
        key: request.idempotencyKey,
        responseStatus: status,
        responseBody,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      });
    } catch (error) {
      request.log.warn({ err: error }, 'Failed to complete idempotency record');
    }

    return payload;
  });
}

declare module 'fastify' {
  interface FastifyRequest {
    idempotencyKey?: string;
    /** True when this request claimed a new idempotency row (must complete or release). */
    idempotencyAcquired?: boolean;
  }
}
