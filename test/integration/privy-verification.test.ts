import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { resetPrivyKycAdapter } from '../../src/adapters/privy/privy-kyc.adapter.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { MovementCapability, VerificationStatus } from '../../src/types/index.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      provider_connections,
      privy_identities,
      webhook_inbox,
      ledger_events,
      user_wallets,
      account_access,
      accounts,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts,
      audit_logs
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

async function lookupUser(integratorUserId: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/users/lookup',
    headers: {
      'x-api-key': DEV_INTEGRATOR.apiKey,
      'content-type': 'application/json',
    },
    payload: { integrator_user_id: integratorUserId },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as { id: string };
}

async function personalAccountId(token: string): Promise<string> {
  const listed = await app.inject({
    method: 'GET',
    url: '/v1/client/accounts',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(listed.statusCode).toBe(200);
  const personal = (listed.json().accounts as Array<{ account_id: string; type: string }>).find(
    (account) => account.type === 'personal',
  );
  expect(personal).toBeTruthy();
  return personal!.account_id;
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  resetPrivyKycAdapter();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('Privy verification', () => {
  it('starts hosted TOS/KYC and applies a user.kyc.updated webhook', async () => {
    const session = await createSession('cust_privy_kyc');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_privy_kyc');
    const did = 'did:privy:cust_privy_kyc';
    await getPool().query(
      `INSERT INTO privy_identities (user_id, privy_did) VALUES ($1, $2)`,
      [user.id, did],
    );
    const account = await getPool().query<{ integrator_id: string }>(
      'SELECT integrator_id FROM accounts WHERE id = $1',
      [accountId],
    );
    const platformToken = await signPlatformToken({
      userId: user.id,
      integratorId: account.rows[0]!.integrator_id,
      accountId,
    });

    const tos = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/verification/tos`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
      },
      payload: { email: 'user@example.com' },
    });
    expect(tos.statusCode).toBe(200);
    expect(tos.json()).toMatchObject({
      subject_type: 'individual',
      tos_accepted: true,
    });
    expect(tos.json().tos_url).toContain('accept-tos');

    const started = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/verification`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
      },
      payload: { redirect_uri: 'https://echo.example/kyc/complete' },
    });
    expect(started.statusCode).toBe(200);
    expect(started.json().status).toBe(VerificationStatus.Pending);
    expect(started.json().hosted_url).toContain('verify');

    const webhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'user.kyc.updated',
        user_id: did,
        provider: 'bridge',
        environment: 'sandbox',
        data: {
          status: 'active',
          tos: { status: 'approved' },
          kyc: { status: 'approved' },
          endorsements: [{ name: 'base', status: 'approved', missing: null }],
          capabilities: {
            payin_fiat: 'active',
            payout_fiat: 'active',
            payin_crypto: 'active',
            payout_crypto: 'active',
          },
        },
      },
    });
    expect(webhook.statusCode).toBe(200);
    expect(webhook.json()).toMatchObject({ received: true, processed: true });

    const status = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/verification`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({
      status: VerificationStatus.Approved,
    });
    expect(status.json().capabilities).toEqual(
      expect.arrayContaining([
        MovementCapability.FiatIn,
        MovementCapability.FiatOut,
      ]),
    );

    const inbox = await getPool().query(
      `SELECT source, signature_verified, processed_at IS NOT NULL AS processed
       FROM webhook_inbox WHERE source = 'privy'`,
    );
    expect(inbox.rows[0]).toMatchObject({
      source: 'privy',
      signature_verified: true,
      processed: true,
    });
  });

  it('acknowledges duplicate Privy webhooks without a second transition', async () => {
    const session = await createSession('cust_privy_kyc_dup');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_privy_kyc_dup');
    const did = 'did:privy:cust_privy_kyc_dup';
    await getPool().query(
      `INSERT INTO privy_identities (user_id, privy_did) VALUES ($1, $2)`,
      [user.id, did],
    );
    const account = await getPool().query<{ integrator_id: string }>(
      'SELECT integrator_id FROM accounts WHERE id = $1',
      [accountId],
    );
    const platformToken = await signPlatformToken({
      userId: user.id,
      integratorId: account.rows[0]!.integrator_id,
      accountId,
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/verification/tos`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
      },
      payload: {},
    });

    const payload = {
      type: 'user.kyc.updated',
      user_id: did,
      data: {
        status: 'active',
        kyc: { status: 'approved' },
        capabilities: { payin_fiat: 'active' },
      },
    };
    const headers = {
      'content-type': 'application/json',
      'svix-id': 'msg_dup_1',
    };

    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers,
      payload,
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers,
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json().duplicate).toBe(true);

    const count = await getPool().query(
      `SELECT COUNT(*)::int AS n FROM webhook_inbox WHERE source = 'privy' AND external_event_id = 'msg_dup_1'`,
    );
    expect(count.rows[0].n).toBe(1);
  });
});
