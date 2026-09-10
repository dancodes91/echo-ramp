/**
 * Verification of Privy user access tokens.
 *
 * Tokens are ES256 JWTs issued by Privy with `iss = privy.io` and `aud` set to
 * our app id. We verify offline against the app's SPKI verification key so no
 * network call sits on the hot path of every authenticated request.
 *
 * A wallet address is never accepted as identity (rule 10): the only thing that
 * proves who is calling is a valid token, and the DID it carries.
 */
import { importSPKI, jwtVerify, type JWTPayload, type KeyObject } from 'jose';

import { config } from '../../config/index.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { UnauthorizedError } from '../../errors/app.error.js';

const PRIVY_ISSUER = 'privy.io';
const PRIVY_ALGORITHM = 'ES256';

export interface PrivyAccessTokenClaims {
  /** The user's Privy DID. Stored as an external reference, never as our id. */
  readonly did: string;
  /** Privy's session id, useful for correlating a logout. */
  readonly privySessionId: string | null;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
}

/** Accepts a bare base64 key or a full PEM block, with real or escaped newlines. */
function toPem(verificationKey: string): string {
  const normalised = verificationKey.replace(/\\n/g, '\n').trim();
  if (normalised.includes('BEGIN PUBLIC KEY')) {
    return normalised;
  }
  const body = normalised.replace(/\s+/g, '');
  return `-----BEGIN PUBLIC KEY-----\n${body}\n-----END PUBLIC KEY-----`;
}

let cachedKey: KeyObject | Uint8Array | null = null;
let cachedKeySource: string | null = null;

async function getVerificationKey(): Promise<KeyObject | Uint8Array> {
  const verificationKey = config.PRIVY_VERIFICATION_KEY;
  if (!verificationKey) {
    throw new ConfigurationError(
      'Privy access tokens cannot be verified: PRIVY_VERIFICATION_KEY is not set',
    );
  }

  if (cachedKey && cachedKeySource === verificationKey) {
    return cachedKey;
  }

  try {
    cachedKey = await importSPKI(toPem(verificationKey), PRIVY_ALGORITHM);
  } catch {
    throw new ConfigurationError('PRIVY_VERIFICATION_KEY is not a valid ES256 SPKI public key');
  }
  cachedKeySource = verificationKey;
  return cachedKey;
}

function requireStringClaim(payload: JWTPayload, claim: 'sub'): string {
  const value = payload[claim];
  if (typeof value !== 'string' || value.length === 0) {
    throw new UnauthorizedError('Privy access token is missing the subject claim');
  }
  return value;
}

/**
 * Verifies the token and returns its claims.
 *
 * Throws {@link UnauthorizedError} when the token is absent, expired, signed by
 * another app or otherwise invalid, and {@link ConfigurationError} when we are
 * not set up to verify at all — the caller must not conflate the two, since one
 * is the user's problem and the other is ours.
 */
export async function verifyPrivyAccessToken(token: string): Promise<PrivyAccessTokenClaims> {
  if (!config.PRIVY_APP_ID) {
    throw new ConfigurationError('Privy access tokens cannot be verified: PRIVY_APP_ID is not set');
  }

  const key = await getVerificationKey();

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, key, {
      algorithms: [PRIVY_ALGORITHM],
      issuer: PRIVY_ISSUER,
      audience: config.PRIVY_APP_ID,
    }));
  } catch {
    // The reason is not surfaced to the caller: an attacker probing tokens
    // learns nothing, and the client's remedy is the same either way.
    throw new UnauthorizedError('Invalid Privy access token');
  }

  if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') {
    throw new UnauthorizedError('Privy access token is missing its validity window');
  }

  const sessionId = payload.sid;

  return {
    did: requireStringClaim(payload, 'sub'),
    privySessionId: typeof sessionId === 'string' ? sessionId : null,
    issuedAt: new Date(payload.iat * 1000),
    expiresAt: new Date(payload.exp * 1000),
  };
}

export function resetPrivyVerificationKeyCache(): void {
  cachedKey = null;
  cachedKeySource = null;
}
