import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { LydiamComplianceAdapter } from '../../src/adapters/compliance-handoff.adapter.js';
import { RoutingAdapterFactory, LydiamRoutingAdapter } from '../../src/adapters/routing.adapter.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { WebhookDispatcherService } from '../../src/services/webhook-dispatcher.service.js';

const TEST_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const TX_HASH = 'ABC123DEF4567890XRPLTXHASH';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_deliveries,
      webhook_subscriptions,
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
  WebhookDispatcherService.clearDeliveryLog();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('off-ramp corridor E2E (mocked Lydiam/BCB/Plaid)', () => {
  it('runs full off-ramp path through client APIs to completed', async () => {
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
        integrator_user_id: 'cust_offramp_full',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    expect(createResponse.statusCode).toBe(201);
    const { session_id: sessionId, client_token: clientToken } = createResponse.json();

    const pool = getPool();
    const sessionRow = await pool.query('SELECT user_id FROM sessions WHERE id = $1', [sessionId]);
    const userId = sessionRow.rows[0].user_id as string;

    const kycInit = await app.inject({
      method: 'POST',
      url: '/v1/client/kyc/initiate',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { level: 'basic' },
    });
    expect(kycInit.statusCode).toBe(200);
    const applicantId = kycInit.json().applicant_id as string;

    const kycWebhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'applicantReviewed',
        applicantId,
        externalUserId: userId,
        reviewResult: { reviewAnswer: 'GREEN' },
        fixedInfo: {
          firstName: 'Jane',
          lastName: 'Doe',
          dob: '1990-05-15',
          nationality: 'US',
          addressLine1: '1 Main St',
          city: 'New York',
          postcode: '10001',
          country: 'US',
        },
      },
    });
    expect(kycWebhook.statusCode).toBe(200);

    const namedAccountRow = await pool.query(
      'SELECT account_identifier, status FROM user_named_fiat_accounts WHERE user_id = $1',
      [userId],
    );
    expect(namedAccountRow.rows[0]?.status).toBe('active');
    const iban = namedAccountRow.rows[0]?.account_identifier as string;

    const sessionAfterKyc = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionAfterKyc.rows[0]?.state).toBe('wallet_required');

    const walletResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { address: TEST_WALLET, chain: 'XRPL' },
    });
    expect(walletResponse.statusCode).toBe(201);

    const quoteResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/quotes',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { pair: 'RLUSD/USD', fiat_amount: '25000.00' },
    });
    expect(quoteResponse.statusCode).toBe(201);
    const quoteId = quoteResponse.json().quote_id;

    await app.inject({
      method: 'POST',
      url: `/v1/client/quotes/${quoteId}/accept`,
      headers: { authorization: `Bearer ${clientToken}` },
    });

    const orderResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/orders',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { quote_id: quoteId },
    });
    expect(orderResponse.statusCode).toBe(201);
    const orderBody = orderResponse.json();
    const orderId = orderBody.order_id as string;
    const providerOrderId = orderBody.provider_order_id as string;

    const confirmSend = await app.inject({
      method: 'POST',
      url: `/v1/client/orders/${orderId}/confirm-send`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { tx_hash: TX_HASH },
    });
    expect(confirmSend.statusCode).toBe(200);
    expect(confirmSend.json().tx_hash).toBe(TX_HASH);

    const complianceWebhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/lydiam',
      headers: { 'content-type': 'application/json' },
      payload: {
        event_type: 'order_compliance_cleared',
        provider_order_id: providerOrderId,
      },
    });
    expect(complianceWebhook.statusCode).toBe(200);

    const bcbWebhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/bcb',
      headers: {
        'content-type': 'application/json',
        'x-bcb-signature': 'test',
      },
      payload: {
        transactions: [
          {
            id: 'bcb-tx-001',
            amount_actual: 25000,
            currency: 'USD',
            credit: true,
            iban,
            reference: `echo-${userId.slice(0, 8)}`,
          },
        ],
      },
    });
    expect(bcbWebhook.statusCode).toBe(202);

    const sessionFilled = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionFilled.rows[0]?.state).toBe('order_filled');

    const linkInit = await app.inject({
      method: 'POST',
      url: '/v1/client/bank/links',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { provider: 'plaid_us' },
    });
    const { link_id: linkId } = linkInit.json();

    await app.inject({
      method: 'POST',
      url: `/v1/client/bank/links/${linkId}/complete`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { public_token: 'public-sandbox-offramp' },
    });

    const payoutResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/orders/${orderId}/bank-payout`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { bank_link_id: linkId },
    });
    expect(payoutResponse.statusCode).toBe(200);
    const paymentIntentId = (
      await pool.query(
        'SELECT payment_intent_id FROM user_payment_authorisations WHERE order_id = $1',
        [orderId],
      )
    ).rows[0]?.payment_intent_id as string;

    const plaidWebhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/bank-aggregator',
      headers: { 'content-type': 'application/json' },
      payload: {
        webhook_type: 'TRANSFER',
        webhook_code: 'TRANSFER_COMPLETED',
        transfer_id: paymentIntentId,
      },
    });
    expect(plaidWebhook.statusCode).toBe(200);

    const sessionCompleted = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionCompleted.rows[0]?.state).toBe('completed');

    const orderRow = await pool.query('SELECT status, tx_hash FROM orders WHERE id = $1', [orderId]);
    expect(orderRow.rows[0]?.status).toBe('settled');
    expect(orderRow.rows[0]?.tx_hash).toBe(TX_HASH);

    const ledger = await pool.query('SELECT event_type FROM ledger_events WHERE session_id = $1', [
      sessionId,
    ]);
    const eventTypes = ledger.rows.map((r) => r.event_type);
    expect(eventTypes).toContain('crypto_deposit');
    expect(eventTypes).toContain('fiat_deposit');
    expect(eventTypes).toContain('fiat_withdrawal');
    expect(eventTypes).toContain('off_ramp');
    expect(eventTypes).toContain('state_change');

    const completedEvents = WebhookDispatcherService.getDeliveryLog().filter(
      (e) => e.eventType === 'completed',
    );
    expect(completedEvents.length).toBeGreaterThan(0);
  });
});
