import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { LydiamComplianceAdapter } from '../../src/adapters/compliance-handoff.adapter.js';
import { RoutingAdapterFactory, LydiamRoutingAdapter } from '../../src/adapters/routing.adapter.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';

const TEST_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const TX_HASH = 'RECONXRPLTXHASH1234567890';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_inbox,
      user_payment_authorisations,
      user_bank_links,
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
  LydiamComplianceAdapter.clearTestStore();
  LydiamRoutingAdapter.clearTestStore();
  RoutingAdapterFactory.reset();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('UAT: ledger reconciliation', () => {
  it('ledger events align with completed off-ramp order state', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_recon',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    const { client_token: clientToken, session_id: sessionId } = createResponse.json();
    const pool = getPool();

    const sessionRow = await pool.query('SELECT user_id, account_id FROM sessions WHERE id = $1', [sessionId]);
    const userId = sessionRow.rows[0].user_id as string;
    const accountId = sessionRow.rows[0].account_id as string;

    await pool.query(
      `INSERT INTO sumsub_kyc_profiles (user_id, sumsub_applicant_id, level, status, raw_snapshot)
       VALUES ($1, 'app-recon', 'basic', 'approved', '{"firstName":"Recon","lastName":"User"}')`,
      [userId],
    );
    await pool.query(
      `UPDATE sessions SET state = 'onboarding', sub_status = '{"wallet":"required"}'::jsonb WHERE id = $1`,
      [sessionId],
    );
    await pool.query(
      `INSERT INTO user_named_fiat_accounts (user_id, account_id, account_identifier, currency, bcb_correlation_id, status)
       VALUES ($1, $2, 'GB00RECON123', 'USD', 'echo-recon', 'active')`,
      [userId, accountId],
    );

    const walletResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'application/json' },
      payload: { address: TEST_WALLET, chain: 'XRPL' },
    });
    expect(walletResponse.statusCode).toBe(201);

    const quoteResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/quotes',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(quoteResponse.statusCode).toBe(201);
    const quoteId = quoteResponse.json().quote_id as string;

    const orderResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/orders',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: { quote_id: quoteId },
    });
    expect(orderResponse.statusCode).toBe(201);
    const orderId = orderResponse.json().order_id as string;

    await app.inject({
      method: 'POST',
      url: `/v1/client/orders/${orderId}/confirm-send`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: { tx_hash: TX_HASH },
    });

    const orderRow = await pool.query('SELECT provider_order_id FROM orders WHERE id = $1', [orderId]);
    const providerOrderId = orderRow.rows[0].provider_order_id as string;

    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/lydiam',
      payload: {
        event_type: 'order_compliance_cleared',
        provider_order_id: providerOrderId,
      },
    });

    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/bcb',
      headers: { 'x-bcb-signature': 'test', 'content-type': 'application/json' },
      payload: {
        transactions: [
          {
            id: 'bcb-recon-txn',
            amount_actual: 25000,
            currency: 'USD',
            credit: true,
            iban: 'GB00RECON123',
            reference: 'echo-recon',
          },
        ],
      },
    });

    const ledger = await pool.query(
      `SELECT event_type, reference_id FROM ledger_events WHERE session_id = $1 ORDER BY created_at`,
      [sessionId],
    );
    const eventTypes = ledger.rows.map((r) => r.event_type as string);

    expect(eventTypes).toContain('crypto_deposit');
    expect(eventTypes).toContain('off_ramp');
    expect(ledger.rows.some((r) => r.reference_id === TX_HASH)).toBe(true);

    const sessionState = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(['settling', 'completed']).toContain(sessionState.rows[0].state);
  });
});
