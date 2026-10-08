import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { resetPrivyKycAdapter } from '../../src/adapters/privy/privy-kyc.adapter.js';
import { resetPrivyFiatAdapter } from '../../src/adapters/privy/privy-fiat.adapter.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { LedgerEventType, VerificationStatus } from '../../src/types/index.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      wallet_actions,
      fiat_deposit_accounts,
      fiat_payout_accounts,
      provider_connections,
      privy_identities,
      webhook_inbox,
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

async function provisionVerifiedAccount(integratorUserId: string) {
  const session = await createSession(integratorUserId);
  const accountId = await personalAccountId(session.client_token);
  const user = await lookupUser(integratorUserId);
  const did = `did:privy:${integratorUserId}`;
  await getPool().query(`INSERT INTO privy_identities (user_id, privy_did) VALUES ($1, $2)`, [
    user.id,
    did,
  ]);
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
    headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
    payload: {},
  });
  const webhook = await app.inject({
    method: 'POST',
    url: '/v1/webhooks/privy',
    headers: { 'content-type': 'application/json' },
    payload: {
      type: 'user.kyc.updated',
      user_id: did,
      data: {
        status: 'active',
        kyc: { status: 'approved' },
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

  await getPool().query(
    `INSERT INTO user_wallets (
       user_id, account_id, address, chain, asset, provider, external_wallet_id, external_id
     ) VALUES ($1, $2, $3, $4, 'USDC', 'privy', $5, $6)`,
    [
      user.id,
      accountId,
      '0x1111111111111111111111111111111111111111',
      CHAIN_BASE,
      `wal_${integratorUserId}`,
      accountId,
    ],
  );

  return { accountId, platformToken, userId: user.id, walletId: `wal_${integratorUserId}` };
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  resetPrivyKycAdapter();
  resetPrivyFiatAdapter();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('Privy fiat rails', () => {
  it('provisions a standing deposit account and credits the ledger once', async () => {
    const { accountId, platformToken, walletId } = await provisionVerifiedAccount('cust_privy_fiat');

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/fiat/deposit-accounts`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { currency: 'USD' },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().instruction).toMatchObject({
      kind: 'bank_transfer',
      reusable: true,
      bank_name: 'Sample bank',
      routing_number: '000000000',
      account_number: 'NOTPAYABLE0000',
    });
    expect(created.json().instruction.reference).toBeNull();

    const depositAccountId = created.json().id as string;
    const providerRef = (
      await getPool().query<{ provider_ref: string }>(
        'SELECT provider_ref FROM fiat_deposit_accounts WHERE id = $1',
        [depositAccountId],
      )
    ).rows[0]!.provider_ref;

    const payload = {
      type: 'wallet.deposit_account.deposit_completed',
      provider_deposit_id: 'dep-stable-1',
      deposit_account_id: providerRef,
      wallet_id: walletId,
      data: {
        source: { amount: '1970.00', currency: 'usd', payment_rail: 'ach_push' },
        destination: {
          asset: 'usdc',
          chain: 'base',
          amount: '1968.40',
          transaction_hash: '0xabc123',
        },
      },
    };
    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_deposit_1' },
      payload,
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_deposit_2' },
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);

    const ledger = await getPool().query<{ event_type: string; n: number }>(
      `SELECT event_type, COUNT(*)::int AS n
       FROM ledger_events
       WHERE account_id = $1 AND event_type = $2
       GROUP BY event_type`,
      [accountId, LedgerEventType.FiatDeposit],
    );
    expect(ledger.rows).toEqual([{ event_type: LedgerEventType.FiatDeposit, n: 1 }]);
  });

  it('registers a payout destination and records a succeeded payout once', async () => {
    const { accountId, platformToken, walletId } = await provisionVerifiedAccount('cust_privy_payout');

    const destination = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/fiat/payout-accounts`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        rail: 'us_ach',
        currency: 'USD',
        country: 'USA',
        account_holder_name: 'Jane Doe',
        bank_name: 'Chase',
        details: {
          account_number: '1234567899',
          routing_number: '121212121',
          checking_or_savings: 'checking',
        },
        address: {
          street_line_1: '123 Washington St',
          city: 'New York',
          state: 'NY',
          postal_code: '10001',
          country: 'USA',
        },
      },
    });
    expect(destination.statusCode).toBe(201);
    expect(destination.json()).toMatchObject({
      masked_identifier: '····7899',
      status: 'active',
      verification_status: VerificationStatus.Approved,
    });

    const payout = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/fiat/payouts`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        payout_account_id: destination.json().id,
        amount: '25.50',
        user_token: 'privy-user-access-token',
        idempotency_key: 'payout-int-1',
      },
    });
    expect(payout.statusCode).toBe(201);
    expect(payout.json().status).toBe('pending');
    expect(payout.json().retryable).toBe(false);

    const action = await getPool().query<{ provider_action_id: string }>(
      'SELECT provider_action_id FROM wallet_actions WHERE id = $1',
      [payout.json().id],
    );
    const payload = {
      type: 'wallet_action.payout.succeeded',
      id: action.rows[0]!.provider_action_id,
      wallet_id: walletId,
      source_asset: 'usdc',
      source_chain: 'base',
      source_amount: '25.50',
    };
    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_payout_1' },
      payload,
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_payout_2' },
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);

    const ledger = await getPool().query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ledger_events
       WHERE account_id = $1 AND event_type = $2`,
      [accountId, LedgerEventType.FiatWithdrawal],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });

  it('returns a Base mainnet card-onramp destination', async () => {
    const { accountId, platformToken } = await provisionVerifiedAccount('cust_privy_card');
    const response = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/fiat/card-onramp`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().destination).toMatchObject({
      chain: CHAIN_BASE,
      asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      address: '0x1111111111111111111111111111111111111111',
    });
  });
});
