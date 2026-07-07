import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';

let app: FastifyInstance;
let previousRelaxGuards: boolean;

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
  previousRelaxGuards = config.RELAX_STATE_GUARDS;
  config.RELAX_STATE_GUARDS = false;
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  config.RELAX_STATE_GUARDS = previousRelaxGuards;
  if (app) await app.close();
  await closePool();
});

describe('quote guards with strict session state machine', () => {
  it('rejects quote request from kyc_required with RFC 7807 problem details', async () => {
    const idempotencyKey = randomUUID();

    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': idempotencyKey,
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_strict',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });

    expect(createResponse.statusCode).toBe(201);
    const { client_token: clientToken } = createResponse.json();

    const quoteResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/quotes',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { pair: 'RLUSD/USD', fiat_amount: '25000.00' },
    });

    expect(quoteResponse.statusCode).toBe(409);
    const body = quoteResponse.json();
    expect(body.error_code).toBe('invalid_session_state');
    expect(body.type).toContain('invalid_session_state');
    expect(body.detail).toContain('kyc_required');
  });
});
