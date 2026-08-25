import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type KeyLike } from 'jose';

import { config } from '../../src/config/index.js';
import {
  setCognitoJwksOverrideForTests,
  verifyCognitoIdToken,
} from '../../src/lib/cognito-jwt.js';

const POOL_ID = 'eu-west-1_UnitTestPool';
const CLIENT_ID = 'unit-test-client-id';
const REGION = 'eu-west-1';
const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${POOL_ID}`;

describe('verifyCognitoIdToken', () => {
  let privateKey: KeyLike;
  const previous = {
    pool: config.COGNITO_USER_POOL_ID,
    client: config.COGNITO_CLIENT_ID,
    region: config.COGNITO_REGION,
  };

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwk.kid = 'unit-test-kid';
    jwk.alg = 'RS256';
    setCognitoJwksOverrideForTests(createLocalJWKSet({ keys: [jwk] }));

    config.COGNITO_USER_POOL_ID = POOL_ID;
    config.COGNITO_CLIENT_ID = CLIENT_ID;
    config.COGNITO_REGION = REGION;
  });

  afterAll(() => {
    setCognitoJwksOverrideForTests(null);
    config.COGNITO_USER_POOL_ID = previous.pool;
    config.COGNITO_CLIENT_ID = previous.client;
    config.COGNITO_REGION = previous.region;
  });

  async function signIdToken(claims: Record<string, unknown>, expOffsetSec = 3600): Promise<string> {
    return new SignJWT({
      token_use: 'id',
      email: 'person@example.com',
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'unit-test-kid' })
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setSubject(typeof claims.sub === 'string' ? claims.sub : 'cognito-sub-1')
      .setIssuedAt()
      .setExpirationTime(`${expOffsetSec}s`)
      .sign(privateKey);
  }

  it('accepts a valid Cognito ID token', async () => {
    const token = await signIdToken({ sub: 'sub-good', email: 'good@example.com' });
    const claims = await verifyCognitoIdToken(token);
    expect(claims.sub).toBe('sub-good');
    expect(claims.email).toBe('good@example.com');
  });

  it('rejects a token with the wrong audience', async () => {
    const token = await new SignJWT({ token_use: 'id', email: 'x@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'unit-test-kid' })
      .setIssuer(ISSUER)
      .setAudience('wrong-client')
      .setSubject('sub-bad-aud')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);

    await expect(verifyCognitoIdToken(token)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('rejects an expired token', async () => {
    const token = await new SignJWT({ token_use: 'id', email: 'old@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'unit-test-kid' })
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setSubject('sub-expired')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(privateKey);

    await expect(verifyCognitoIdToken(token)).rejects.toMatchObject({
      statusCode: 401,
    });
  });
});
