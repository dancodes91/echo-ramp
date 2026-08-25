import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

import { config } from '../config/index.js';
import { AppError, UnauthorizedError } from '../errors/app.error.js';

export interface CognitoIdTokenClaims {
  sub: string;
  email: string | null;
}

export interface CognitoPublicConfig {
  client_id: string | null;
  user_pool_id: string | null;
  region: string;
  configured: boolean;
}

export function isCognitoConfigured(): boolean {
  return Boolean(config.COGNITO_USER_POOL_ID && config.COGNITO_CLIENT_ID);
}

export function getCognitoPublicConfig(): CognitoPublicConfig {
  const configured = isCognitoConfigured();
  return {
    client_id: configured ? (config.COGNITO_CLIENT_ID ?? null) : null,
    user_pool_id: configured ? (config.COGNITO_USER_POOL_ID ?? null) : null,
    region: config.COGNITO_REGION,
    configured,
  };
}

function cognitoIssuer(): string {
  return `https://cognito-idp.${config.COGNITO_REGION}.amazonaws.com/${config.COGNITO_USER_POOL_ID}`;
}

let remoteJwks: JWTVerifyGetKey | null = null;
/** Test-only JWKS override (avoids network). */
let jwksOverride: JWTVerifyGetKey | null = null;

function getJwks(): JWTVerifyGetKey {
  if (jwksOverride) {
    return jwksOverride;
  }
  if (!config.COGNITO_USER_POOL_ID) {
    throw new AppError('cognito_not_configured', 'Cognito is not configured', 503);
  }
  if (!remoteJwks) {
    const url = new URL(`${cognitoIssuer()}/.well-known/jwks.json`);
    remoteJwks = createRemoteJWKSet(url);
  }
  return remoteJwks;
}

/** @internal Vitest only */
export function setCognitoJwksOverrideForTests(jwks: JWTVerifyGetKey | null): void {
  jwksOverride = jwks;
  remoteJwks = null;
}

export async function verifyCognitoIdToken(idToken: string): Promise<CognitoIdTokenClaims> {
  if (!isCognitoConfigured()) {
    throw new AppError('cognito_not_configured', 'Cognito is not configured', 503);
  }

  try {
    const { payload } = await jwtVerify(idToken, getJwks(), {
      issuer: cognitoIssuer(),
      audience: config.COGNITO_CLIENT_ID,
      algorithms: ['RS256'],
    });

    if (payload.token_use !== undefined && payload.token_use !== 'id') {
      throw new UnauthorizedError('Cognito token is not an ID token');
    }

    const sub = payload.sub;
    if (typeof sub !== 'string' || !sub) {
      throw new UnauthorizedError('Cognito token missing sub');
    }

    const email = typeof payload.email === 'string' ? payload.email : null;
    return { sub, email };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new UnauthorizedError('Invalid Cognito ID token');
  }
}
