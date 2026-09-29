import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { accountAccessRepo } from '../../src/db/repositories/accounts.repo.js';
import { ordersRepo } from '../../src/db/repositories/orders.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { sessionStateMachine } from '../../src/services/session-state-machine.service.js';
import { walletService } from '../../src/services/wallet.service.js';
import {
  AccountAccessRole,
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
      account_access,
      accounts,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

async function createOnRampSession(integratorUserId: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/sessions',
    headers: {
      'x-api-key': DEV_INTEGRATOR.apiKey,
      'idempotency-key': randomUUID(),
      'content-type': 'application/json',
    },
    payload: {
      integrator_user_id: integratorUserId,
      direction: 'on_ramp',
      source_asset: 'USD',
      target_asset: 'RLUSD',
      amount: '100.00',
      currency: 'USD',
      corridor: 'US',
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { session_id: string };
}

/** Platform (Privy login) token for the session user's account — no ramp session attached. */
async function platformTokenForSessionUser(sessionId: string) {
  const row = (
    await getPool().query<{ user_id: string; account_id: string; integrator_id: string }>(
      'SELECT user_id, account_id, integrator_id FROM sessions WHERE id = $1',
      [sessionId],
    )
  ).rows[0]!;
  const token = await signPlatformToken({
    userId: row.user_id,
    integratorId: row.integrator_id,
    accountId: row.account_id,
  });
  return { token, userId: row.user_id, accountId: row.account_id, integratorId: row.integrator_id };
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

  it('links a bank with a platform token that has no ramp session', async () => {
    const { session_id: sessionId } = await createOnRampSession('cust_platform_bank');
    const owner = await platformTokenForSessionUser(sessionId);

    const initiateResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/bank/links',
      headers: {
        authorization: `Bearer ${owner.token}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(initiateResponse.statusCode).toBe(200);
    const { link_id: linkId, link_token: linkToken, provider } = initiateResponse.json();
    expect(linkToken).toContain('link-sandbox-stub');
    expect(provider).toBe('plaid_us');

    const completeResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/bank/links/${linkId}/complete`,
      headers: {
        authorization: `Bearer ${owner.token}`,
        'content-type': 'application/json',
      },
      payload: { public_token: 'public-sandbox-platform' },
    });
    expect(completeResponse.statusCode).toBe(200);
    expect(completeResponse.json().status).toBe('linked');

    const linkRow = await getPool().query('SELECT account_id FROM user_bank_links WHERE id = $1', [
      linkId,
    ]);
    expect(linkRow.rows[0]?.account_id).toBe(owner.accountId);

    const accountsResponse = await app.inject({
      method: 'GET',
      url: '/v1/client/bank/accounts',
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(accountsResponse.statusCode).toBe(200);
    expect(accountsResponse.json().accounts).toHaveLength(1);
  });

  it('rejects bank linking for a platform viewer on the account', async () => {
    const { session_id: ownerSessionId } = await createOnRampSession('cust_platform_owner');
    const owner = await platformTokenForSessionUser(ownerSessionId);
    const { session_id: viewerSessionId } = await createOnRampSession('cust_platform_viewer');
    const viewerUserId = (await platformTokenForSessionUser(viewerSessionId)).userId;

    await accountAccessRepo.grant({
      accountId: owner.accountId,
      userId: viewerUserId,
      role: AccountAccessRole.Viewer,
      grantedBy: owner.userId,
    });
    const viewerToken = await signPlatformToken({
      userId: viewerUserId,
      integratorId: owner.integratorId,
      accountId: owner.accountId,
    });

    const initiateResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/bank/links',
      headers: {
        authorization: `Bearer ${viewerToken}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(initiateResponse.statusCode).toBe(403);
    expect(initiateResponse.json().error_code).toBe('insufficient_account_role');

    const listResponse = await app.inject({
      method: 'GET',
      url: '/v1/client/bank/accounts',
      headers: { authorization: `Bearer ${viewerToken}` },
    });
    expect(listResponse.statusCode).toBe(200);
    expect(listResponse.json().accounts).toHaveLength(0);
  });
});
