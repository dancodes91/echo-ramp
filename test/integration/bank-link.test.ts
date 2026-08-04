import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { ordersRepo } from '../../src/db/repositories/orders.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { sessionStateMachine } from '../../src/services/session-state-machine.service.js';
import { walletService } from '../../src/services/wallet.service.js';
import {
  ComplianceCheckpointStatus,
  OrderStatus,
  SessionDirection,
  SessionState,
} from '../../src/types/index.js';

const TEST_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_inbox,
      webhook_deliveries,
      webhook_subscriptions,
      user_payment_authorisations,
      transfers,
      orders,
      quotes,
      user_bank_links,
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

describe('bank linking and payout', () => {
  it('completes bank link stub and advances on-ramp session to wallet capture', async () => {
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
        integrator_user_id: 'cust_bank_onramp',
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

    await sessionStateMachine.transition(sessionId, SessionState.Onboarding, 'named_account_active', {
      subStatus: { named_account: 'active', bank_link: 'required' },
      mergeSubStatus: true,
      relaxStateGuards: true,
    });

    const initiateResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/bank/links',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { provider: 'plaid_us' },
    });
    expect(initiateResponse.statusCode).toBe(200);
    const { link_id: linkId, link_token: linkToken } = initiateResponse.json();
    expect(linkToken).toContain('link-sandbox-stub');

    const completeResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/bank/links/${linkId}/complete`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { public_token: 'public-sandbox-test-token' },
    });
    expect(completeResponse.statusCode).toBe(200);
    expect(completeResponse.json().status).toBe('linked');
    expect(completeResponse.json().masked_account_number).toBe('****1234');

    const sessionRow = await getPool().query('SELECT state, sub_status FROM sessions WHERE id = $1', [
      sessionId,
    ]);
    expect(sessionRow.rows[0]?.state).toBe('onboarding');
    expect(sessionRow.rows[0]?.sub_status?.wallet).toBe('required');

    const accountsResponse = await app.inject({
      method: 'GET',
      url: '/v1/client/bank/accounts',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(accountsResponse.json().accounts).toHaveLength(1);
  });

  it('returns payment authorisation session for filled off-ramp order', async () => {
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
        integrator_user_id: 'cust_bank_payout',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '25000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    const { session_id: sessionId, client_token: clientToken } = createResponse.json();
    const userId = (
      await getPool().query('SELECT user_id FROM sessions WHERE id = $1', [sessionId])
    ).rows[0].user_id as string;

    await sessionStateMachine.transition(sessionId, SessionState.Onboarding, 'named_account_active', {
      subStatus: { named_account: 'active', bank_link: 'required' },
      mergeSubStatus: true,
      relaxStateGuards: true,
    });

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
      payload: { public_token: 'public-sandbox-payout' },
    });

    await walletService.registerWallet({
      userId,
      sessionId,
      address: TEST_WALLET,
      chain: 'XRPL',
    });

    const order = await ordersRepo.create({
      sessionId,
      quoteId: null,
      providerOrderId: 'provider-order-payout',
      direction: SessionDirection.OffRamp,
      fiatAmount: '25000.00',
      cryptoAmount: '25062.56',
      userWalletId: null,
      routingProvider: null,
      complianceStatus: ComplianceCheckpointStatus.Cleared,
      programmeDepositAddress: 'rProgrammeAddress',
      status: OrderStatus.Filled,
      txHash: null,
      filledAt: new Date(),
      settledAt: null,
      failureReason: null,
    });

    await sessionStateMachine.transition(sessionId, SessionState.Settling, 'fiat_deposit_matched', {
      relaxStateGuards: true,
    });

    const payoutResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/orders/${order.id}/bank-payout`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { bank_link_id: linkId },
    });

    expect(payoutResponse.statusCode).toBe(200);
    const body = payoutResponse.json();
    expect(body.provider).toBe('plaid_us');
    expect(body.link_token).toBeTruthy();
    expect(body.payment_authorisation_id).toBeTruthy();
    expect(body.status).toBe('initiated');

    const ledger = await getPool().query(
      `SELECT metadata FROM ledger_events WHERE session_id = $1 AND event_type = 'fiat_withdrawal'`,
      [sessionId],
    );
    expect(ledger.rows[0]?.metadata?.executed_by).toBe('user');
  });
});
