import type { FastifyRequest } from 'fastify';

import { UnauthorizedError } from '../errors/app.error.js';
import type { AuthenticatedPrincipal } from '../middleware/auth.js';

export function requireClientActor(request: FastifyRequest): AuthenticatedPrincipal {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}
