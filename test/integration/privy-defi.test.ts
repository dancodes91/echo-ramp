import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { resetPrivyKycAdapter } from '../../src/adapters/privy/privy-kyc.adapter.js';
import { resetPrivyFiatAdapter } from '../../src/adapters/privy/privy-fiat.adapter.js';
import { resetPrivySwapAdapter } from '../../src/adapters/privy/privy-swap.adapter.js';
import { resetPrivyTransferAdapter } from '../../src/adapters/privy/privy-transfer.adapter.js';
import { resetPrivyEarnAdapter, STUB_EARN_VAULT_ID } from '../../src/adapters/privy/privy-earn.adapter.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { CHAIN_BASE, CHAIN_ETHEREUM } from '../../src/lib/chains.js';
import { LedgerEventType } from '../../src/types/index.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      wallet_actions,
      earn_positions,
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
  resetPrivySwapAdapter();
  resetPrivyTransferAdapter();
  resetPrivyEarnAdapter();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('Privy swap, transfer and Earn', () => {
  it('quotes and executes a swap, then credits the ledger once', async () => {
    const { accountId, platformToken, walletId } = await provisionVerifiedAccount('cust_privy_swap');

    const quote = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/swaps/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        from_asset: 'ETH',
        to_asset: 'USDC',
        amount: '1',
        slippage_bps: 50,
      },
    });
    expect(quote.statusCode).toBe(200);
    expect(quote.json().status).toBe('created');
    expect(quote.json().asset).toBe('ETH');
    expect(quote.json().target_asset).toBe('USDC');

    const executed = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/swaps`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quote.json().id,
        user_token: 'privy-user-access-token',
        idempotency_key: 'swap-int-1',
      },
    });
    expect(executed.statusCode).toBe(201);
    expect(executed.json().status).toBe('pending');

    const action = await getPool().query<{ provider_action_id: string }>(
      'SELECT provider_action_id FROM wallet_actions WHERE id = $1',
      [executed.json().id],
    );
    const payload = {
      type: 'wallet_action.swap.succeeded',
      id: action.rows[0]!.provider_action_id,
      wallet_id: walletId,
      caip2: CHAIN_BASE,
      input_token: 'native',
      output_token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      input_amount: '1000000000000000000',
      output_amount: '3000000000',
    };
    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_swap_1' },
      payload,
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_swap_2' },
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);

    const ledger = await getPool().query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ledger_events
       WHERE account_id = $1 AND event_type = $2`,
      [accountId, LedgerEventType.InternalTransfer],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });

  it('quotes a cross-chain transfer and records it once', async () => {
    const { accountId, platformToken, walletId } = await provisionVerifiedAccount('cust_privy_xfer');

    const quote = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallet-transfers/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        amount: '10.00',
        asset: 'USDC',
        to_address: '0x2222222222222222222222222222222222222222',
        destination_chain: CHAIN_ETHEREUM,
        slippage_bps: 50,
      },
    });
    expect(quote.statusCode).toBe(200);
    expect(quote.json().target_chain).toBe(CHAIN_ETHEREUM);

    const executed = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallet-transfers`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quote.json().id,
        user_token: 'privy-user-access-token',
        idempotency_key: 'xfer-int-1',
      },
    });
    expect(executed.statusCode).toBe(201);

    const action = await getPool().query<{ provider_action_id: string }>(
      'SELECT provider_action_id FROM wallet_actions WHERE id = $1',
      [executed.json().id],
    );
    const payload = {
      type: 'wallet_action.transfer.succeeded',
      id: action.rows[0]!.provider_action_id,
      wallet_id: walletId,
      source_asset: 'usdc',
      source_chain: 'base',
      source_amount: '10.00',
      destination_chain: 'ethereum',
      destination_amount: '9.97',
    };
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_xfer_1' },
      payload,
    });
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_xfer_2' },
      payload,
    });

    const ledger = await getPool().query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ledger_events
       WHERE account_id = $1 AND event_type = $2`,
      [accountId, LedgerEventType.CryptoWithdrawal],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });

  it('deposits into the stub Morpho vault and upserts a position once', async () => {
    const { accountId, platformToken, walletId } = await provisionVerifiedAccount('cust_privy_earn');

    const vaults = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/earn/vaults`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(vaults.statusCode).toBe(200);
    expect(vaults.json().vaults[0].id).toBe(STUB_EARN_VAULT_ID);

    const deposit = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/earn/deposits`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        vault_id: STUB_EARN_VAULT_ID,
        amount: '25.00',
        user_token: 'privy-user-access-token',
        idempotency_key: 'earn-int-1',
      },
    });
    expect(deposit.statusCode).toBe(201);
    expect(deposit.json().status).toBe('pending');

    const action = await getPool().query<{ provider_action_id: string }>(
      'SELECT provider_action_id FROM wallet_actions WHERE id = $1',
      [deposit.json().id],
    );
    const payload = {
      type: 'wallet_action.earn_deposit.succeeded',
      id: action.rows[0]!.provider_action_id,
      wallet_id: walletId,
      vault_id: STUB_EARN_VAULT_ID,
      asset: 'usdc',
      amount: '25.00',
      caip2: CHAIN_BASE,
    };
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_earn_1' },
      payload,
    });
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/privy',
      headers: { 'content-type': 'application/json', 'svix-id': 'msg_earn_2' },
      payload,
    });

    const positions = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/earn/positions`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(positions.statusCode).toBe(200);
    expect(positions.json().positions).toHaveLength(1);
    expect(positions.json().positions[0]).toMatchObject({
      vault_id: STUB_EARN_VAULT_ID,
      principal: '25.000000',
      status: 'active',
    });

    const ledger = await getPool().query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ledger_events
       WHERE account_id = $1 AND event_type = $2`,
      [accountId, LedgerEventType.InternalTransfer],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });
});
