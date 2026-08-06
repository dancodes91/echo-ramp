import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';

let app: FastifyInstance;

const SESSION_PAYLOAD = {
  integrator_user_id: 'cust_idempotency',
  direction: 'off_ramp',
  source_asset: 'RLUSD',
  target_asset: 'USD',
  amount: '5000.00',
  currency: 'USD',
  corridor: 'US',
};

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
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

describe('UAT: idempotency replay', () => {
  it('replays identical server session create response for duplicate Idempotency-Key', async () => {
    const idempotencyKey = randomUUID();

    const first = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: SESSION_PAYLOAD,
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: SESSION_PAYLOAD,
    });
    expect(second.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());

    const pool = getPool();
    const sessionCount = await pool.query('SELECT COUNT(*)::int AS count FROM sessions');
    expect(sessionCount.rows[0].count).toBe(1);
  });

  it('rejects mutating server requests without Idempotency-Key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: SESSION_PAYLOAD,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('missing_idempotency_key');
  });

  it('returns 409 when the same Idempotency-Key is reused with a different body', async () => {
    const idempotencyKey = randomUUID();

    const first = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: SESSION_PAYLOAD,
    });
    expect(first.statusCode).toBe(201);

    const conflict = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: { ...SESSION_PAYLOAD, amount: '9999.00' },
    });

    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe('idempotency_key_reuse');

    const pool = getPool();
    const sessionCount = await pool.query('SELECT COUNT(*)::int AS count FROM sessions');
    expect(sessionCount.rows[0].count).toBe(1);
  });

  it('rejects non-UUID Idempotency-Key values', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': 'not-a-uuid',
        'content-type': 'application/json',
      },
      payload: SESSION_PAYLOAD,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('invalid_idempotency_key');
  });
});
