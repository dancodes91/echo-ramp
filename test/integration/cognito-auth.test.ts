import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type KeyLike } from 'jose';

import { buildApp } from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedDevIntegrator } from '../../src/db/seed.js';
import { setCognitoJwksOverrideForTests } from '../../src/lib/cognito-jwt.js';

const POOL_ID = 'eu-west-1_AuthIntPool';
const CLIENT_ID = 'auth-int-client-id';
const REGION = 'eu-west-1';
const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${POOL_ID}`;

let app: FastifyInstance;
let privateKey: KeyLike;
const previous = {
  pool: config.COGNITO_USER_POOL_ID,
  client: config.COGNITO_CLIENT_ID,
  region: config.COGNITO_REGION,
};

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_inbox,
      orders,
      quotes,
      transfers,
      user_wallets,
      user_bank_links,
      user_named_fiat_accounts,
      compliance_submissions,
      compliance_packs,
      business_kyb_applications,
      sumsub_kyc_profiles,
      account_access,
      accounts,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

async function signIdToken(sub: string, email: string): Promise<string> {
  return new SignJWT({ token_use: 'id', email })
    .setProtectedHeader({ alg: 'RS256', kid: 'auth-int-kid' })
    .setIssuer(ISSUER)
    .setAudience(CLIENT_ID)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);
}

describe('client auth (Cognito exchange)', () => {
  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwk.kid = 'auth-int-kid';
    jwk.alg = 'RS256';
    setCognitoJwksOverrideForTests(createLocalJWKSet({ keys: [jwk] }));

    config.COGNITO_USER_POOL_ID = POOL_ID;
    config.COGNITO_CLIENT_ID = CLIENT_ID;
    config.COGNITO_REGION = REGION;

    await runMigrations();
    app = await buildApp();
    await app.ready();
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedDevIntegrator();
  });

  afterAll(async () => {
    setCognitoJwksOverrideForTests(null);
    config.COGNITO_USER_POOL_ID = previous.pool;
    config.COGNITO_CLIENT_ID = previous.client;
    config.COGNITO_REGION = previous.region;
    if (app) {
      await app.close();
    }
    await closePool();
  });

  it('GET /v1/client/auth/config reports configured', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/client/auth/config' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      configured: true,
      client_id: CLIENT_ID,
      user_pool_id: POOL_ID,
      region: REGION,
    });
  });

  it('exchanges a Cognito ID token into a Client session and upserts end_users by sub', async () => {
    const sub = `cognito-${randomUUID()}`;
    const email = `user-${randomUUID().slice(0, 8)}@example.com`;
    const idToken = await signIdToken(sub, email);

    const exchange = await app.inject({
      method: 'POST',
      url: '/v1/client/auth/session',
      headers: { 'content-type': 'application/json' },
      payload: { id_token: idToken },
    });
    expect(exchange.statusCode).toBe(200);
    const body = exchange.json();
    expect(body.client_token).toBeTruthy();
    expect(body.session_id).toBeTruthy();
    expect(body.user_id).toBeTruthy();

    const pool = getPool();
    const user = await pool.query(
      'SELECT integrator_user_id, email FROM end_users WHERE id = $1',
      [body.user_id],
    );
    expect(user.rows[0].integrator_user_id).toBe(sub);
    expect(user.rows[0].email).toBe(email);

    const accounts = await pool.query(
      'SELECT type FROM accounts WHERE owner_user_id = $1',
      [body.user_id],
    );
    expect(accounts.rows.some((row: { type: string }) => row.type === 'personal')).toBe(true);

    const session = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${body.client_token}` },
    });
    expect(session.statusCode).toBe(200);
  });

  it('second exchange is idempotent for the same Cognito sub', async () => {
    const sub = `cognito-${randomUUID()}`;
    const idToken = await signIdToken(sub, `${sub}@example.com`);

    const first = await app.inject({
      method: 'POST',
      url: '/v1/client/auth/session',
      headers: { 'content-type': 'application/json' },
      payload: { id_token: idToken },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/client/auth/session',
      headers: { 'content-type': 'application/json' },
      payload: { id_token: idToken },
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json().session_id).toBe(first.json().session_id);
    expect(second.json().user_id).toBe(first.json().user_id);

    const pool = getPool();
    const users = await pool.query(
      'SELECT count(*)::int AS n FROM end_users WHERE integrator_user_id = $1',
      [sub],
    );
    expect(users.rows[0].n).toBe(1);
  });

  it('rejects an invalid Cognito token with 401', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/client/auth/session',
      headers: { 'content-type': 'application/json' },
      payload: { id_token: 'not-a-jwt' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('logout bumps client_token_version and invalidates the token', async () => {
    const sub = `cognito-${randomUUID()}`;
    const idToken = await signIdToken(sub, `${sub}@example.com`);
    const exchange = await app.inject({
      method: 'POST',
      url: '/v1/client/auth/session',
      headers: { 'content-type': 'application/json' },
      payload: { id_token: idToken },
    });
    const { client_token: clientToken } = exchange.json();

    const logout = await app.inject({
      method: 'POST',
      url: '/v1/client/auth/logout',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(logout.statusCode).toBe(204);

    const session = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(session.statusCode).toBe(401);
  });
});
