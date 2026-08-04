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
const OUTBOUND_TX_HASH = 'ONRAMPXRPLTXHASH9876543210';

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

describe('on-ramp corridor E2E (mocked Lydiam/BCB/Plaid)', () => {
  it('runs full on-ramp path through client APIs to completed', async () => {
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
        integrator_user_id: 'cust_onramp_full',
        direction: 'on_ramp',
        source_asset: 'USD',
        target_asset: 'RLUSD',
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
    const applicantId = kycInit.json().applicant_id as string;

    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'applicantReviewed',
        applicantId,
        externalUserId: userId,
        reviewResult: { reviewAnswer: 'GREEN' },
        fixedInfo: {
          firstName: 'John',
          lastName: 'Smith',
          dob: '1985-03-20',
          nationality: 'US',
          addressLine1: '2 Market St',
          city: 'San Francisco',
          postcode: '94105',
          country: 'US',
        },
      },
    });

    const namedAccountRow = await pool.query(
      'SELECT account_identifier FROM user_named_fiat_accounts WHERE user_id = $1',
      [userId],
    );
    const iban = namedAccountRow.rows[0]?.account_identifier as string;

    const sessionAfterKyc = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionAfterKyc.rows[0]?.state).toBe('onboarding');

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
      payload: { public_token: 'public-sandbox-onramp' },
    });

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
      payload: { pair: 'USD/RLUSD', fiat_amount: '25000.00' },
    });
    expect(quoteResponse.statusCode).toBe(201);
    const quoteId = quoteResponse.json().quote_id;

    const acceptResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/quotes/${quoteId}/accept`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { wallet_id: walletResponse.json().id, bank_link_id: linkId },
    });
    expect(acceptResponse.statusCode).toBe(201);
    const acceptBody = acceptResponse.json();
    expect(acceptBody.order_status).toBe('pending_submission');
    expect(acceptBody.link_token).toBeTruthy();

    const orderId = acceptBody.order_id as string;

    const authRow = await pool.query(
      'SELECT payment_intent_id, status FROM user_payment_authorisations WHERE order_id = $1',
      [orderId],
    );
    expect(authRow.rows[0]?.status).toBe('initiated');
    const paymentIntentId = authRow.rows[0]?.payment_intent_id as string;

    // BCB credit before payment-auth must not submit the programme order.
    const earlyBcb = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/bcb',
      headers: {
        'content-type': 'application/json',
        'x-bcb-signature': 'test',
      },
      payload: {
        transactions: [
          {
            id: 'bcb-onramp-tx-early',
            amount_actual: 25000,
            currency: 'USD',
            credit: true,
            iban,
            reference: `echo-${userId.slice(0, 8)}`,
          },
        ],
      },
    });
    expect(earlyBcb.statusCode).toBe(202);

    const orderBlocked = await pool.query('SELECT status, provider_order_id FROM orders WHERE id = $1', [
      orderId,
    ]);
    expect(orderBlocked.rows[0]?.status).toBe('pending_submission');
    expect(orderBlocked.rows[0]?.provider_order_id).toBeNull();

    const fundingAuth = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/bank-aggregator',
      headers: { 'content-type': 'application/json' },
      payload: {
        webhook_type: 'TRANSFER',
        webhook_code: 'TRANSFER_COMPLETED',
        transfer_id: paymentIntentId,
      },
    });
    expect(fundingAuth.statusCode).toBe(200);

    const authCompleted = await pool.query(
      'SELECT status FROM user_payment_authorisations WHERE order_id = $1',
      [orderId],
    );
    expect(authCompleted.rows[0]?.status).toBe('completed');

    const sessionFunded = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionFunded.rows[0]?.state).toBe('funded');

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
            id: 'bcb-onramp-tx-001',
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

    const orderAfterDeposit = await pool.query(
      'SELECT status, provider_order_id, compliance_status FROM orders WHERE id = $1',
      [orderId],
    );
    expect(orderAfterDeposit.rows[0]?.status).toBe('compliance_pending');
    expect(orderAfterDeposit.rows[0]?.provider_order_id).toBeTruthy();

    const providerOrderId = orderAfterDeposit.rows[0]?.provider_order_id as string;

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

    const cryptoSentWebhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/lydiam',
      headers: { 'content-type': 'application/json' },
      payload: {
        event_type: 'crypto_sent',
        provider_order_id: providerOrderId,
        tx_hash: OUTBOUND_TX_HASH,
      },
    });
    expect(cryptoSentWebhook.statusCode).toBe(200);

    const sessionCompleted = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionCompleted.rows[0]?.state).toBe('completed');

    const orderRow = await pool.query('SELECT status, tx_hash FROM orders WHERE id = $1', [orderId]);
    expect(orderRow.rows[0]?.status).toBe('settled');
    expect(orderRow.rows[0]?.tx_hash).toBe(OUTBOUND_TX_HASH);

    const ledger = await pool.query('SELECT event_type FROM ledger_events WHERE session_id = $1', [
      sessionId,
    ]);
    const eventTypes = ledger.rows.map((r) => r.event_type);
    expect(eventTypes).toContain('fiat_deposit');
    expect(eventTypes).toContain('crypto_withdrawal');
    expect(eventTypes).toContain('on_ramp');
    expect(eventTypes).toContain('state_change');

    const completedEvents = WebhookDispatcherService.getDeliveryLog().filter(
      (e) => e.eventType === 'completed',
    );
    expect(completedEvents.length).toBeGreaterThan(0);
  });
});
