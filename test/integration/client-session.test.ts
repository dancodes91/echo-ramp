import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { namedAccountsRepo } from '../../src/db/repositories/named-accounts.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { sessionStateMachine } from '../../src/services/session-state-machine.service.js';
import { NamedAccountStatus, SessionState } from '../../src/types/index.js';

const TEST_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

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

async function createOffRampSession(): Promise<{
  sessionId: string;
  clientToken: string;
  userId: string;
}> {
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
      integrator_user_id: `cust_${randomUUID().slice(0, 8)}`,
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

  return { sessionId, clientToken, userId };
}

async function simulateKycApproved(userId: string): Promise<void> {
  const kycWebhook = await app.inject({
    method: 'POST',
    url: '/v1/webhooks/sumsub',
    headers: { 'content-type': 'application/json' },
    payload: {
      type: 'applicantReviewed',
      applicantId: 'sumsub-app-001',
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
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  previousRelaxGuards = config.RELAX_STATE_GUARDS;
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  config.RELAX_STATE_GUARDS = previousRelaxGuards;
  if (app) await app.close();
  await closePool();
});

describe('client session and wallet prerequisites', () => {
  it('GET /client/session reflects KYC approval after Sumsub webhook', async () => {
    const { sessionId, clientToken, userId } = await createOffRampSession();

    const beforeSession = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(beforeSession.statusCode).toBe(200);
    expect(beforeSession.json().state).toBe('kyc_pending');
    expect(beforeSession.json().kyc.status).toBeNull();

    await simulateKycApproved(userId);

    const afterSession = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(afterSession.statusCode).toBe(200);
    const body = afterSession.json();
    expect(body.kyc.status).toBe('approved');
    expect(body.session_id).toBe(sessionId);
    // In stub mode the compliance handoff and named-account provisioning
    // complete synchronously inside the webhook, so the session lands on
    // wallet registration (see kyc-flow.test.ts for the same chain).
    expect(body.state).toBe('onboarding');
    expect(body.sub_status?.wallet).toBe('required');
    expect(body.required_actions).toContain('register_wallet');
  });

  it('wallet registration unlocks quote when state guards are strict', async () => {
    config.RELAX_STATE_GUARDS = false;

    const { sessionId, clientToken, userId } = await createOffRampSession();
    await simulateKycApproved(userId);

    const pool = getPool();
    const sessionRow = await pool.query('SELECT account_id FROM sessions WHERE id = $1', [sessionId]);
    await namedAccountsRepo.create({
      userId,
      accountId: sessionRow.rows[0].account_id as string,
      accountIdentifier: 'GB00ECHO1234567890',
      currency: 'USD',
      bcbCorrelationId: `echo-${userId.slice(0, 8)}`,
      status: NamedAccountStatus.Active,
    });

    await sessionStateMachine.transition(sessionId, SessionState.Onboarding, 'named_account_active', {
      subStatus: { named_account: 'active', wallet: 'required' },
      mergeSubStatus: true,
      relaxStateGuards: true,
    });

    const blockedQuote = await app.inject({
      method: 'POST',
      url: '/v1/client/quotes',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { pair: 'RLUSD/USD', fiat_amount: '25000.00' },
    });
    expect(blockedQuote.statusCode).toBe(409);
    expect(blockedQuote.json().error_code).toBe('invalid_session_state');

    const walletResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: {
        address: TEST_WALLET,
        chain: 'XRPL',
        label: 'Off-ramp source',
      },
    });
    expect(walletResponse.statusCode).toBe(201);

    const sessionAfterWallet = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(sessionAfterWallet.json().state).toBe('quote_pending');
    expect(sessionAfterWallet.json().wallets).toHaveLength(1);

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
    expect(quoteResponse.json().status).toBe('ready');
  });
});
