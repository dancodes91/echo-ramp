import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { computeRequestSignature } from '../../src/lib/crypto.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { sessionsRepo } from '../../src/db/repositories/sessions.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';

let app: FastifyInstance;
let buildApp: () => Promise<FastifyInstance>;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_inbox,
      orders,
      quotes,
      user_wallets,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

describe('server HMAC authentication', () => {
  beforeAll(async () => {
    vi.resetModules();
    process.env.DEV_SKIP_HMAC = 'false';
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ?? 'postgresql://echo:echo@localhost:5432/echo_ramp_test';
    process.env.HMAC_SECRET_SALT = process.env.HMAC_SECRET_SALT ?? 'test-secret';

    const appModule = await import('../../src/app.js');
    buildApp = appModule.buildApp;
    await runMigrations();
    app = await buildApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedDevIntegrator();
  });

  afterAll(async () => {
    if (app) await app.close();
    await closePool();
    process.env.DEV_SKIP_HMAC = 'true';
  });

  it('rejects requests with missing signature when HMAC is enforced', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_hmac',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '100.00',
        currency: 'USD',
        corridor: 'US',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('unauthorized');
  });

  it('rejects requests with invalid signature', async () => {
    const body = JSON.stringify({
      integrator_user_id: 'cust_hmac_bad_sig',
      direction: 'off_ramp',
      source_asset: 'RLUSD',
      target_asset: 'USD',
      amount: '100.00',
      currency: 'USD',
      corridor: 'US',
    });
    const timestamp = String(Date.now());

    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'x-timestamp': timestamp,
        'x-signature': 'deadbeef'.repeat(8),
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toMatch(/signature/i);
  });

  it('rejects requests with expired timestamp', async () => {
    const body = JSON.stringify({
      integrator_user_id: 'cust_hmac_expired',
      direction: 'off_ramp',
      source_asset: 'RLUSD',
      target_asset: 'USD',
      amount: '100.00',
      currency: 'USD',
      corridor: 'US',
    });
    const expiredTimestamp = String(Date.now() - 10 * 60 * 1000);
    const signature = computeRequestSignature(
      DEV_INTEGRATOR.apiSecret,
      'POST',
      '/v1/server/sessions',
      expiredTimestamp,
      body,
    );

    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'x-timestamp': expiredTimestamp,
        'x-signature': signature,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toMatch(/timestamp/i);
  });

  it('accepts requests with valid HMAC signature', async () => {
    const body = JSON.stringify({
      integrator_user_id: 'cust_hmac_ok',
      direction: 'off_ramp',
      source_asset: 'RLUSD',
      target_asset: 'USD',
      amount: '100.00',
      currency: 'USD',
      corridor: 'US',
    });
    const timestamp = String(Date.now());
    const signature = computeRequestSignature(
      DEV_INTEGRATOR.apiSecret,
      'POST',
      '/v1/server/sessions',
      timestamp,
      body,
    );

    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'x-timestamp': timestamp,
        'x-signature': signature,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: body,
    });

    expect(response.statusCode).toBe(201);
  });
});

describe('client JWT revocation', () => {
  beforeAll(async () => {
    vi.resetModules();
    process.env.DEV_SKIP_HMAC = 'true';
    const appModule = await import('../../src/app.js');
    buildApp = appModule.buildApp;
    await runMigrations();
    app = await buildApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedDevIntegrator();
  });

  afterAll(async () => {
    if (app) await app.close();
    await closePool();
  });

  it('rejects revoked client tokens after client_token_version increment', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_revoke',
        direction: 'wallet_to_wallet',
        source_asset: 'RLUSD',
        target_asset: 'RLUSD',
        amount: '100.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    expect(createResponse.statusCode).toBe(201);
    const { client_token: clientToken, session_id: sessionId } = createResponse.json();

    const okResponse = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(okResponse.statusCode).toBe(200);

    await sessionsRepo.incrementClientTokenVersion(sessionId);

    const revokedResponse = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(revokedResponse.statusCode).toBe(401);
    expect(revokedResponse.json().error.message).toMatch(/revoked/i);
  });
});
