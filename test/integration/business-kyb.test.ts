import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { LydiamComplianceAdapter } from '../../src/adapters/compliance-handoff.adapter.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';

const SOURCE_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

let app: FastifyInstance;

const applyPayload = {
  legal_name: 'Echo Test Ltd',
  registration_number: '99999999',
  country: 'GBR',
  applicant_relationship: 'director',
  activity: 'payments',
  intended_use: ['treasury'],
  source_of_funds: 'operating revenue',
  expected_volume: '100000',
  currencies: ['USD', 'GBP'],
  regions: ['UK', 'US'],
};

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_inbox,
      orders,
      quotes,
      transfers,
      user_wallets,
      user_bank_links,
      user_named_fiat_accounts,
      compliance_submissions,
      compliance_packs,
      business_kyb_applications,
      sumsub_kyc_profiles,
      account_access,
      accounts,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

async function createSession(integratorUserId: string) {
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
      direction: 'wallet_to_wallet',
      source_asset: 'RLUSD',
      target_asset: 'RLUSD',
      amount: '100.00',
      currency: 'USD',
      corridor: 'US',
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { session_id: string; client_token: string };
}

async function approvePersonKyc(clientToken: string, userId: string): Promise<string> {
  const initiate = await app.inject({
    method: 'POST',
    url: '/v1/client/kyc/initiate',
    headers: {
      authorization: `Bearer ${clientToken}`,
      'content-type': 'application/json',
    },
    payload: { level: 'basic' },
  });
  expect(initiate.statusCode).toBe(200);
  const body = initiate.json() as { applicant_id: string };

  const webhook = await app.inject({
    method: 'POST',
    url: '/v1/webhooks/sumsub',
    headers: { 'content-type': 'application/json' },
    payload: {
      type: 'applicantReviewed',
      applicantId: body.applicant_id,
      externalUserId: userId,
      correlationId: `kyc-${randomUUID()}`,
      reviewResult: { reviewAnswer: 'GREEN' },
      fixedInfo: {
        firstName: 'Jane',
        lastName: 'Doe',
        dob: '1990-05-15',
        nationality: 'US',
        country: 'US',
      },
    },
  });
  expect(webhook.statusCode).toBe(200);
  return body.applicant_id;
}

async function userIdForSession(sessionId: string): Promise<string> {
  const pool = getPool();
  const result = await pool.query('SELECT user_id FROM sessions WHERE id = $1', [sessionId]);
  return result.rows[0].user_id as string;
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

describe('business KYB onboarding', () => {
  it('requires person KYC before apply', async () => {
    const { client_token } = await createSession('kyb_no_kyc');
    const response = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: applyPayload,
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().error_code).toBe('person_kyc_required');
  });

  it('creates a pending business account idempotently and keeps money gates locked', async () => {
    const { session_id, client_token } = await createSession('kyb_apply');
    const userId = await userIdForSession(session_id);
    await approvePersonKyc(client_token, userId);

    const created = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: applyPayload,
    });
    expect(created.statusCode).toBe(201);
    const application = created.json() as { account_id: string; status: string };
    expect(application.status).toBe('collecting');

    const replay = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: { ...applyPayload, legal_name: 'Different Ltd' },
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().account_id).toBe(application.account_id);

    const accounts = await app.inject({
      method: 'GET',
      url: '/v1/client/accounts',
      headers: { authorization: `Bearer ${client_token}` },
    });
    const listed = accounts.json() as {
      accounts: Array<{ account_id: string; type: string; status: string; active: boolean }>;
    };
    const pending = listed.accounts.find((account) => account.account_id === application.account_id);
    expect(pending?.type).toBe('business');
    expect(pending?.status).toBe('pending');
    expect(pending?.active).toBe(true);

    const wallet = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: SOURCE_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(wallet.statusCode).toBe(422);
    expect(wallet.json().error_code).toBe('account_not_active');
  });

  it('starts and reads provider verification while the business remains pending', async () => {
    const { session_id, client_token } = await createSession('kyb_pending_providers');
    const userId = await userIdForSession(session_id);
    await approvePersonKyc(client_token, userId);
    await getPool().query(
      `INSERT INTO privy_identities (user_id, privy_did, kyc_status)
       VALUES ($1, $2, 'approved')`,
      [userId, `did:privy:${userId}`],
    );

    const created = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: { authorization: `Bearer ${client_token}`, 'content-type': 'application/json' },
      payload: applyPayload,
    });
    const accountId = created.json().account_id as string;

    const bridge = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/verification`,
      headers: { authorization: `Bearer ${client_token}`, 'content-type': 'application/json' },
      payload: { email: 'ops@pending.example' },
    });
    expect(bridge.statusCode).toBe(409);
    expect(bridge.json().error_code).toBe('organization_quorum_setup_required');

    const account = await getPool().query<{ integrator_id: string }>(
      'SELECT integrator_id FROM accounts WHERE id = $1',
      [accountId],
    );
    const admin = await getPool().query<{ id: string }>(
      `INSERT INTO end_users (integrator_id, integrator_user_id)
       VALUES ($1, $2)
       RETURNING id`,
      [account.rows[0]!.integrator_id, `business-admin-${randomUUID()}`],
    );
    await getPool().query(
      `INSERT INTO account_access (account_id, user_id, role, status, granted_by)
       VALUES ($1, $2, 'admin', 'active', $3)`,
      [accountId, admin.rows[0]!.id, userId],
    );
    await getPool().query(
      `INSERT INTO privy_identities (user_id, privy_did, privy_user_id)
       VALUES ($1, $2, $3)`,
      [
        admin.rows[0]!.id,
        `did:privy:${admin.rows[0]!.id}`,
        `did:privy:${admin.rows[0]!.id}`,
      ],
    );

    const retriedBridge = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/verification`,
      headers: { authorization: `Bearer ${client_token}`, 'content-type': 'application/json' },
      payload: { email: 'ops@pending.example' },
    });
    expect(retriedBridge.statusCode).toBe(200);

    const provisioning = await getPool().query(
      `SELECT key_quorum_id, organization_id, authorization_threshold,
              roster_metadata, status
       FROM privy_organization_provisioning
       WHERE account_id = $1`,
      [accountId],
    );
    expect(provisioning.rows[0]).toMatchObject({
      authorization_threshold: 2,
      status: 'active',
    });
    expect(provisioning.rows[0].key_quorum_id).toMatch(/^stub_key_quorum_/);
    expect(provisioning.rows[0].organization_id).toMatch(/^stub_org_/);
    expect(provisioning.rows[0].roster_metadata).toMatchObject({
      member_count: 2,
      members: expect.arrayContaining([
        expect.objectContaining({ account_role: 'owner' }),
        expect.objectContaining({ account_role: 'admin' }),
      ]),
    });

    for (const provider of ['avenia', 'onmeta']) {
      const opened = await app.inject({
        method: 'POST',
        url: `/v1/client/accounts/${accountId}/connections`,
        headers: { authorization: `Bearer ${client_token}`, 'content-type': 'application/json' },
        payload: {
          provider,
          capability: 'kyc',
          email: 'ops@pending.example',
        },
      });
      expect(opened.statusCode).toBe(201);
    }

    const listed = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: { authorization: `Bearer ${client_token}` },
    });
    expect(listed.statusCode).toBe(200);
    const providers = (listed.json().connections as Array<{ provider: string; capability: string }>)
      .filter((connection) => connection.capability === 'kyc')
      .map((connection) => connection.provider);
    expect(providers).toEqual(expect.arrayContaining(['privy', 'avenia', 'onmeta']));

    const accountStatus = await getPool().query('SELECT status FROM accounts WHERE id = $1', [accountId]);
    expect(accountStatus.rows[0].status).toBe('pending');
  });

  it('keeps Echo pack, Sumsub, and optional Lydiam decisions independent', async () => {
    const { session_id, client_token } = await createSession('kyb_webhooks');
    const userId = await userIdForSession(session_id);
    await approvePersonKyc(client_token, userId);

    const created = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: applyPayload,
    });
    const accountId = created.json().account_id as string;

    const token = await app.inject({
      method: 'POST',
      url: `/v1/client/business-applications/${accountId}/token`,
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(token.statusCode).toBe(200);
    expect(token.json().external_token).toMatch(/^stub-sumsub-token-business:/);
    expect(token.json().status).toBe('submitted');

    const pool = getPool();
    const row = await pool.query(
      'SELECT sumsub_applicant_id, sumsub_external_user_id FROM business_kyb_applications WHERE account_id = $1',
      [accountId],
    );
    const applicantId = row.rows[0].sumsub_applicant_id as string;
    const externalUserId = row.rows[0].sumsub_external_user_id as string;
    expect(externalUserId).toBe(`business:${accountId}`);

    const awaiting = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'applicantAwaitingUser',
        applicantType: 'company',
        applicantId,
        externalUserId,
        correlationId: `await-${randomUUID()}`,
      },
    });
    expect(awaiting.statusCode).toBe(200);
    expect(
      (
        await pool.query('SELECT status FROM business_kyb_applications WHERE account_id = $1', [accountId])
      ).rows[0].status,
    ).toBe('awaiting_user');

    const retry = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'applicantReviewed',
        applicantType: 'company',
        applicantId,
        externalUserId,
        correlationId: `retry-${randomUUID()}`,
        reviewResult: { reviewAnswer: 'RED', reviewRejectType: 'RETRY' },
      },
    });
    expect(retry.statusCode).toBe(200);
    expect(
      (
        await pool.query('SELECT status FROM business_kyb_applications WHERE account_id = $1', [accountId])
      ).rows[0].status,
    ).toBe('retry_required');

    const retryToken = await app.inject({
      method: 'POST',
      url: `/v1/client/business-applications/${accountId}/retry`,
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(retryToken.statusCode).toBe(200);

    const approvedPayload = {
      type: 'applicantReviewed',
      applicantType: 'company',
      applicantId,
      externalUserId,
      correlationId: `green-${randomUUID()}`,
      reviewResult: { reviewAnswer: 'GREEN' },
    };
    const approved = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: approvedPayload,
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().processed).toBe(true);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: approvedPayload,
    });
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json().duplicate).toBe(true);

    const afterSumsub = await pool.query(
      `SELECT status, partner_status FROM business_kyb_applications WHERE account_id = $1`,
      [accountId],
    );
    expect(afterSumsub.rows[0].status).toBe('sumsub_approved');
    expect(afterSumsub.rows[0].partner_status).toBe('pending');

    const noImplicitSubmission = await pool.query(
      `SELECT id FROM compliance_submissions WHERE account_id = $1`,
      [accountId],
    );
    expect(noImplicitSubmission.rowCount).toBe(0);

    const canonicalPack = {
      legalBusinessName: 'Echo Test Ltd',
      businessRegistrationNumber: '99999999',
      countryOfRegistration: 'GB',
      registeredAddress: {
        country: 'GB',
        city: 'London',
        addressLine1: '1 Test Street',
        postcode: 'EC1A 1BB',
      },
      directors: [{ name: 'Jane Doe', email: 'jane@example.com' }],
      beneficialOwners: [
        { name: 'Jane Doe', email: 'jane@example.com', ownershipPercentage: '100' },
      ],
      contactEmail: 'ops@example.com',
      businessActivityDescription: 'Treasury and payments',
      acceptTerms: true,
    };
    const submittedPack = await app.inject({
      method: 'PUT',
      url: `/v1/client/accounts/${accountId}/kyb-pack`,
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: { submit: true, pack: canonicalPack },
    });
    expect(submittedPack.statusCode).toBe(200);
    expect(submittedPack.json().status).toBe('submitted');

    const stillPending = await pool.query('SELECT status FROM accounts WHERE id = $1', [accountId]);
    expect(stillPending.rows[0].status).toBe('pending');
    const namedBefore = await pool.query(
      'SELECT id FROM user_named_fiat_accounts WHERE account_id = $1',
      [accountId],
    );
    expect(namedBefore.rowCount).toBe(0);

    const historicalPack = await pool.query(
      `INSERT INTO compliance_packs (user_id, account_id, pack, version)
       VALUES ($1, $2, $3::jsonb, 1)
       RETURNING id`,
      [userId, accountId, JSON.stringify({ kind: 'business', accountId })],
    );
    const externalRef = `lydiam-existing-${randomUUID()}`;
    await pool.query(
      `INSERT INTO compliance_submissions (
         pack_id, user_id, account_id, partner, external_ref, status
       ) VALUES ($1, $2, $3, 'lydiam', $4, 'pending')`,
      [historicalPack.rows[0].id, userId, accountId, externalRef],
    );

    const partner = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/lydiam',
      headers: { 'content-type': 'application/json' },
      payload: {
        event_type: 'compliance_submission_updated',
        external_ref: externalRef,
        status: 'approved',
      },
    });
    expect(partner.statusCode).toBe(200);

    const unchangedLifecycle = await pool.query(
      `SELECT a.status AS account_status, k.status AS kyb_status, k.partner_status
       FROM accounts a
       JOIN business_kyb_applications k ON k.account_id = a.id
       WHERE a.id = $1`,
      [accountId],
    );
    expect(unchangedLifecycle.rows[0].account_status).toBe('pending');
    expect(unchangedLifecycle.rows[0].kyb_status).toBe('sumsub_approved');
    expect(unchangedLifecycle.rows[0].partner_status).toBe('approved');

    const named = await pool.query(
      'SELECT account_id, status FROM user_named_fiat_accounts WHERE account_id = $1',
      [accountId],
    );
    expect(named.rowCount).toBe(0);

    const preservedSubmission = await pool.query(
      `SELECT external_ref, status FROM compliance_submissions
       WHERE account_id = $1 AND partner = 'lydiam'`,
      [accountId],
    );
    expect(preservedSubmission.rows[0]).toMatchObject({
      external_ref: externalRef,
      status: 'approved',
    });
  });

  it('rejects FINAL Sumsub decisions and blocks Isle of Man until enabled', async () => {
    const { session_id, client_token } = await createSession('kyb_final');
    const userId = await userIdForSession(session_id);
    await approvePersonKyc(client_token, userId);

    const iom = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: { ...applyPayload, country: 'IMN' },
    });
    expect(iom.statusCode).toBe(422);
    expect(iom.json().error_code).toBe('country_not_enabled');

    const created = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: applyPayload,
    });
    const accountId = created.json().account_id as string;
    await app.inject({
      method: 'POST',
      url: `/v1/client/business-applications/${accountId}/token`,
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    const pool = getPool();
    const row = await pool.query(
      'SELECT sumsub_applicant_id, sumsub_external_user_id FROM business_kyb_applications WHERE account_id = $1',
      [accountId],
    );

    const rejected = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/sumsub',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'applicantReviewed',
        applicantType: 'company',
        applicantId: row.rows[0].sumsub_applicant_id,
        externalUserId: row.rows[0].sumsub_external_user_id,
        correlationId: `final-${randomUUID()}`,
        reviewResult: { reviewAnswer: 'RED', reviewRejectType: 'FINAL' },
      },
    });
    expect(rejected.statusCode).toBe(200);
    expect(
      (
        await pool.query('SELECT status FROM business_kyb_applications WHERE account_id = $1', [accountId])
      ).rows[0].status,
    ).toBe('rejected');

    const retry = await app.inject({
      method: 'POST',
      url: `/v1/client/business-applications/${accountId}/retry`,
      headers: {
        authorization: `Bearer ${client_token}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(retry.statusCode).toBe(422);
  });

  it('denies another person access to the application', async () => {
    const first = await createSession('kyb_owner');
    const ownerId = await userIdForSession(first.session_id);
    await approvePersonKyc(first.client_token, ownerId);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/client/business-applications',
      headers: {
        authorization: `Bearer ${first.client_token}`,
        'content-type': 'application/json',
      },
      payload: applyPayload,
    });
    const accountId = created.json().account_id as string;

    const other = await createSession('kyb_other');
    const peek = await app.inject({
      method: 'GET',
      url: `/v1/client/business-applications/${accountId}`,
      headers: { authorization: `Bearer ${other.client_token}` },
    });
    expect(peek.statusCode).toBe(403);
  });
});
