import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { hashApiKey } from '../../src/lib/crypto.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_inbox,
      orders,
      quotes,
      user_wallets,
      user_named_fiat_accounts,
      compliance_submissions,
      compliance_packs,
      sumsub_kyc_profiles,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

beforeAll(async () => {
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

describe('POST /v1/server/sessions', () => {
  it('creates a session and persists to the database', async () => {
    const idempotencyKey = randomUUID();

    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_xyz',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.session_id).toBeDefined();
    expect(body.client_token).toBeDefined();
    expect(body.state).toBe('kyc_pending');
    expect(body.required_actions).toEqual(['kyc']);
    expect(body.status).toBe('kyc_pending');
    expect(body.sub_status).toEqual({});

    const getResponse = await app.inject({
      method: 'GET',
      url: `/v1/server/sessions/${body.session_id}`,
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
      },
    });

    expect(getResponse.statusCode).toBe(200);
    expect(getResponse.json().session_id).toBe(body.session_id);
  });

  it('replays the same response for duplicate idempotency keys', async () => {
    const idempotencyKey = randomUUID();

    const first = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_xyz',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
      },
    });

    const second = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_xyz',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
      },
    });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json().session_id).toBe(first.json().session_id);
  });

  it('rejects requests without a valid API key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': 'invalid',
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_xyz',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
      },
    });

    expect(response.statusCode).toBe(401);
  });

  it('persists a host settlement destination and rejects a widget mismatch', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_settle',
        direction: 'on_ramp',
        source_asset: 'USD',
        target_asset: 'USDC',
        amount: '100.00',
        currency: 'USD',
        settlement: {
          on_ramp_mode: 'straight_through',
          destination_address: '0x2222222222222222222222222222222222222222',
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().settlement.on_ramp_mode).toBe('straight_through');
    expect(created.json().settlement.destination_address).toMatch(/^0x2222/i);
    expect(created.json().settlement.locked).toBe(true);

    const detail = await app.inject({
      method: 'GET',
      url: `/v1/server/sessions/${created.json().session_id}`,
      headers: { 'x-api-key': DEV_INTEGRATOR.apiKey },
    });
    expect(detail.json().settlement.source).toBe('session');

    const listed = await app.inject({
      method: 'GET',
      url: '/v1/client/accounts',
      headers: { authorization: `Bearer ${created.json().client_token}` },
    });
    const accountId = (listed.json().accounts as Array<{ account_id: string }>)[0]!.account_id;

    const mismatch = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/settlement-destination`,
      headers: {
        authorization: `Bearer ${created.json().client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        destination_address: '0x3333333333333333333333333333333333333333',
      },
    });
    expect(mismatch.statusCode).toBe(409);
  });

  it('requires a destination address when settlement is sent', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_settle_bad',
        direction: 'on_ramp',
        source_asset: 'USD',
        target_asset: 'USDC',
        settlement: { on_ramp_mode: 'straight_through' },
      },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('dev integrator seed', () => {
  it('stores a hashed API key', async () => {
    const pool = getPool();
    const result = await pool.query('SELECT api_key_hash FROM integrator_accounts LIMIT 1');
    expect(result.rows[0]?.api_key_hash).toBe(hashApiKey(DEV_INTEGRATOR.apiKey));
  });
});

