import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { LydiamComplianceAdapter } from '../../src/adapters/compliance-handoff.adapter.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';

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
  LydiamComplianceAdapter.clearTestStore();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('Sumsub KYC path', () => {
  it('initiate → webhook → compliance handoff → named account pending without manual KYC seed', async () => {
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
        integrator_user_id: 'cust_kyc_flow',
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

    const pool = getPool();
    const sessionRow = await pool.query('SELECT user_id FROM sessions WHERE id = $1', [
      createResponse.json().session_id,
    ]);
    const userId = sessionRow.rows[0].user_id as string;

    const initiateResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/kyc/initiate',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { level: 'basic' },
    });
    expect(initiateResponse.statusCode).toBe(200);
    const initiateBody = initiateResponse.json();
    expect(initiateBody.kyc_provider).toBe('sumsub');
    expect(initiateBody.external_token).toBeTruthy();
    expect(initiateBody.applicant_id).toBeTruthy();
    expect(initiateBody.redirect_url).toContain('sumsub.com');

    const kycProfile = await pool.query(
      'SELECT status, sumsub_applicant_id FROM sumsub_kyc_profiles WHERE user_id = $1',
      [userId],
    );
    expect(kycProfile.rows[0]?.status).toBe('pending');

    const webhookPayload = {
      type: 'applicantReviewed',
      applicantId: initiateBody.applicant_id,
      externalUserId: userId,
      correlationId: `corr-${randomUUID()}`,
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
    };

    const webhookResponse = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: webhookPayload,
    });
    expect(webhookResponse.statusCode).toBe(200);
    expect(webhookResponse.json().processed).toBe(true);

    const duplicateWebhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: webhookPayload,
    });
    expect(duplicateWebhook.statusCode).toBe(200);
    expect(duplicateWebhook.json().duplicate).toBe(true);

    const sessionState = await pool.query('SELECT state FROM sessions WHERE user_id = $1', [userId]);
    expect(sessionState.rows[0]?.state).toBe('wallet_required');

    const namedAccount = await pool.query(
      'SELECT status FROM user_named_fiat_accounts WHERE user_id = $1',
      [userId],
    );
    expect(namedAccount.rows[0]?.status).toBe('active');

    const submissionRow = await pool.query(
      'SELECT status FROM compliance_submissions WHERE user_id = $1',
      [userId],
    );
    expect(submissionRow.rows[0]?.status).toBe('approved');

    const sessionView = await app.inject({
      method: 'GET',
      url: '/v1/client/session',
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(sessionView.json().kyc.status).toBe('approved');
    expect(sessionView.json().required_actions).toContain('register_wallet');
  });
});
