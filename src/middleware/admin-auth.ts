import { timingSafeEqual } from 'node:crypto';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { config } from '../config/index.js';
import { AppError, UnauthorizedError } from '../errors/app.error.js';

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function extractAdminKey(request: FastifyRequest): string | null {
  const headerKey = headerValue(request.headers['x-admin-key']);
  if (headerKey) {
    return headerKey;
  }
  const authorization = headerValue(request.headers.authorization);
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    return authorization.slice(7).trim();
  }
  return null;
}

function keysEqual(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export function registerAdminAuth(app: FastifyInstance): void {
  app.addHook('onRequest', async (request: FastifyRequest) => {
    const path = request.url.split('?')[0] ?? request.url;
    if (!path.startsWith('/v1/admin')) {
      return;
    }

    if (!config.ADMIN_API_KEY) {
      throw new AppError(
        'admin_not_configured',
        'Admin API is not configured. Set ADMIN_API_KEY (min 32 characters). This is operator API-key auth, not MFA.',
        503,
        'Admin Not Configured',
      );
    }

    const provided = extractAdminKey(request);
    if (!provided || !keysEqual(provided, config.ADMIN_API_KEY)) {
      throw new UnauthorizedError('Invalid admin credentials');
    }
  });
}
