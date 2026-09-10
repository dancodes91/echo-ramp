import { SignJWT, jwtVerify } from 'jose';

import { config } from '../config/index.js';

const encoder = new TextEncoder();

function getSecretKey(): Uint8Array {
  return encoder.encode(config.JWT_SECRET);
}

export interface ClientTokenPayload {
  sessionId: string;
  userId: string;
  integratorId: string;
  clientTokenVersion: number;
}

export async function signClientToken(payload: ClientTokenPayload): Promise<string> {
  return new SignJWT({
    user_id: payload.userId,
    integrator_id: payload.integratorId,
    ver: payload.clientTokenVersion,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sessionId)
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getSecretKey());
}

/**
 * Token for a signed-in platform user, as opposed to a single ramp session.
 *
 * Bound to one active account so every request carries the account whose money
 * is in play; switching accounts re-issues the token after the access check,
 * which means the browser cannot widen its own scope.
 */
export interface PlatformTokenPayload {
  userId: string;
  integratorId: string;
  accountId: string;
}

const PLATFORM_TOKEN_TYPE = 'platform';

export async function signPlatformToken(payload: PlatformTokenPayload): Promise<string> {
  return new SignJWT({
    typ: PLATFORM_TOKEN_TYPE,
    integrator_id: payload.integratorId,
    account_id: payload.accountId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${config.PLATFORM_TOKEN_TTL_SECS}s`)
    .sign(getSecretKey());
}

export async function verifyPlatformToken(token: string): Promise<PlatformTokenPayload> {
  const { payload } = await jwtVerify(token, getSecretKey(), {
    algorithms: ['HS256'],
  });

  if (payload.typ !== PLATFORM_TOKEN_TYPE) {
    throw new Error('Not a platform token');
  }

  const userId = payload.sub;
  const integratorId = payload.integrator_id;
  const accountId = payload.account_id;

  if (
    typeof userId !== 'string' ||
    typeof integratorId !== 'string' ||
    typeof accountId !== 'string'
  ) {
    throw new Error('Invalid platform token payload');
  }

  return { userId, integratorId, accountId };
}

/** Which kind of bearer token this is, without trusting its signature yet. */
export function isPlatformToken(token: string): boolean {
  const segments = token.split('.');
  if (segments.length !== 3 || !segments[1]) {
    return false;
  }
  try {
    const claims = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8')) as {
      typ?: unknown;
    };
    return claims.typ === PLATFORM_TOKEN_TYPE;
  } catch {
    return false;
  }
}

export async function verifyClientToken(token: string): Promise<ClientTokenPayload> {
  const { payload } = await jwtVerify(token, getSecretKey(), {
    algorithms: ['HS256'],
  });

  const sessionId = payload.sub;
  const userId = payload.user_id;
  const integratorId = payload.integrator_id;
  const clientTokenVersion = payload.ver;

  if (
    typeof sessionId !== 'string' ||
    typeof userId !== 'string' ||
    typeof integratorId !== 'string' ||
    typeof clientTokenVersion !== 'number'
  ) {
    throw new Error('Invalid client token payload');
  }

  return { sessionId, userId, integratorId, clientTokenVersion };
}
