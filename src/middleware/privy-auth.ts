/**
 * Route guard for endpoints authenticated by a Privy access token rather than
 * an Echo token — that is, the login exchange itself.
 *
 * Kept separate from the Echo session middleware because the trust boundary is
 * different: here we are validating a third party's assertion about who the
 * user is, and the only thing we take from it is the DID.
 */
import type { FastifyRequest } from 'fastify';

import { UnauthorizedError } from '../errors/app.error.js';
import {
  verifyPrivyAccessToken,
  type PrivyAccessTokenClaims,
} from '../adapters/privy/privy-access-token.js';

const BEARER_PREFIX = 'Bearer ';
/** Set when Privy is configured for HTTP-only cookie sessions. */
const PRIVY_COOKIE = 'privy-token';

function extractToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith(BEARER_PREFIX)) {
    const token = header.slice(BEARER_PREFIX.length).trim();
    return token.length > 0 ? token : null;
  }

  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === PRIVY_COOKIE && rest.length > 0) {
      const value = decodeURIComponent(rest.join('='));
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

/** Verified Privy claims, or a 401. Never reveals why verification failed. */
export async function requirePrivyUser(
  request: FastifyRequest,
): Promise<PrivyAccessTokenClaims> {
  const token = extractToken(request);
  if (!token) {
    throw new UnauthorizedError('Missing Privy access token');
  }
  return verifyPrivyAccessToken(token);
}
