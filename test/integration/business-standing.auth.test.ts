import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { accountsRepo } from '../../src/db/repositories/accounts.repo.js';
import { walletsRepo } from '../../src/db/repositories/wallets.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { AccountStatus } from '../../src/types/index.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  await getPool().query(`
    TRUNCATE
      chain_transactions,
      transfers,
      user_wallets,
      account_access,
      accounts,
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
  return response.json() as { client_token: string };
}

async function lookupUser(integratorUserId: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/users/lookup',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { integrator_user_id: integratorUserId },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as { id: string };
}

async function businessFor(userId: string, name: string, kyb: boolean) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/accounts',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { owner_user_id: userId, type: 'business', display_name: name },
  });
  expect(response.statusCode).toBe(201);
  const accountId = response.json().account_id as string;
  if (kyb) {
    await markBusinessKybVerified(accountId, userId);
  }
  return accountId;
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

describe('Rheza financial eligibility for new movement', () => {
  it('denies a new order, payout, and transfer for an active business with no KYB', async () => {
    const session = await createSession('movement_owner');
    const owner = await lookupUser('movement_owner');
    const accountId = await businessFor(owner.id, 'Movement Co', false);
    const switched = await app.inject({
      method: 'POST',
      url: '/v1/client/session/account',
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { account_id: accountId },
    });
    expect(switched.statusCode).toBe(200);

    const order = await app.inject({
      method: 'POST',
      url: '/v1/client/orders',
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { quote_id: randomUUID() },
    });
    expect(order.statusCode).toBe(403);
    expect(order.json().error_code).toBe('business_unverified');

    const payout = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/fiat/payouts`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        payout_account_id: randomUUID(),
        amount: '10.00',
        user_token: 'user-token-value-1',
        idempotency_key: randomUUID(),
      },
    });
    expect(payout.statusCode).toBe(403);
    expect(payout.json().error_code).toBe('business_unverified');

    const transfer = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/transfers`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {
        source_wallet_id: randomUUID(),
        destination_wallet_id: randomUUID(),
        amount: '1.00',
      },
    });
    expect(transfer.statusCode).toBe(403);
    expect(transfer.json().error_code).toBe('business_unverified');
  });

  it('still confirms a submitted transfer, records an EVM hash, and accepts a provider webhook after suspension', async () => {
    const session = await createSession('observer_owner');
    const owner = await lookupUser('observer_owner');
    const accountId = await businessFor(owner.id, 'Observer Co', true);
    const source = await walletsRepo.create({
      userId: owner.id,
      accountId,
      address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
      chain: 'XRPL',
      asset: 'RLUSD',
    });
    const destination = await walletsRepo.create({
      userId: owner.id,
      accountId,
      address: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      chain: 'XRPL',
      asset: 'RLUSD',
    });
    const inserted = await getPool().query<{ id: string }>(
      `INSERT INTO transfers (
         source_wallet_id, destination_wallet_id, source_account_id, destination_account_id,
         asset, amount, status, idempotency_key, request_fingerprint
       ) VALUES ($1, $2, $3, $3, 'RLUSD', 10, 'submitted', $4, $5)
       RETURNING id`,
      [source.id, destination.id, accountId, randomUUID(), 'a'.repeat(64)],
    );
    const evm = await walletsRepo.create({
      userId: owner.id,
      accountId,
      address: '0x1111111111111111111111111111111111111111',
      chain: 'eip155:8453',
      asset: 'USDC',
    });
    await accountsRepo.updateStatus(accountId, AccountStatus.Suspended);

    const confirmed = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/transfers/${inserted.rows[0]!.id}/confirm`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { tx_hash: 'XRPLHASH1234' },
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().tx_hash).toBe('XRPLHASH1234');
    expect(confirmed.json().error_code).toBeUndefined();

    const recorded = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/evm-transfers`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: evm.id,
        tx_hash: `0x${'ab'.repeat(32)}`,
        to_address: '0x2222222222222222222222222222222222222222',
        amount: '1.00',
        chain: 'eip155:8453',
        asset: 'USDC',
      },
    });
    if (recorded.statusCode !== 204) {
      expect(recorded.json().error_code).not.toBe('account_not_active');
      expect(recorded.json().error_code).not.toBe('business_unverified');
    }
    const rows = await getPool().query('SELECT COUNT(*)::int AS n FROM chain_transactions WHERE account_id = $1', [
      accountId,
    ]);
    expect(rows.rows[0].n).toBe(1);

    const webhook = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json' },
      payload: {
        type: 'user.kyc.updated',
        user_id: `did:privy:${owner.id}`,
        data: { status: 'active', kyc: { status: 'approved' } },
      },
    });
    expect(webhook.statusCode).toBe(200);
    const status = await getPool().query<{ status: string }>('SELECT status FROM accounts WHERE id = $1', [accountId]);
    expect(status.rows[0]?.status).toBe('suspended');
  });
});
