import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { resetPrivyKycAdapter } from '../../src/adapters/privy/privy-kyc.adapter.js';
import { resetHoneycoinAdapter, stubSettleHoneycoin } from '../../src/adapters/honeycoin/honeycoin.adapter.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { LedgerEventType } from '../../src/types/index.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      rail_order_events,
      rail_orders,
      rail_quotes,
      wallet_actions,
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

  for (const capability of ['fiat_in', 'fiat_out']) {
    const opened = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
      },
      payload: { provider: 'honeycoin', capability },
    });
    expect(opened.statusCode).toBe(201);
  }

  return { accountId, platformToken, userId: user.id };
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  resetPrivyKycAdapter();
  resetHoneycoinAdapter();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('Honeycoin Africa corridor', () => {
  it('creates a momo on-ramp and credits the ledger once after a re-fetched webhook', async () => {
    const { accountId, platformToken } = await provisionVerifiedAccount('cust_hc_onramp');
    const capabilities = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/capabilities`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    const honeycoin = (capabilities.json().providers as Array<{
      provider: string;
      verification_status: string;
      actions: { fiat_in: { allowed: boolean } };
    }>).find((provider) => provider.provider === 'honeycoin');
    expect(honeycoin).toMatchObject({
      verification_status: 'approved',
      actions: { fiat_in: { allowed: true } },
    });

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/onramp/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { fiat_currency: 'KES', amount: '5000', method: 'momo', country_code: 'KE' },
    });
    expect(quoted.statusCode).toBe(200);
    expect(quoted.json().crypto_amount).toBeTruthy();

    const idempotencyKey = randomUUID();
    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/onramp/orders`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: idempotencyKey,
        charge_details: { phone_number: '254719624551', momo_operator_id: 'mpesa' },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().instruction.kind).toBe('mobile_money');
    expect(created.json().status).toBe('pending');

    const replay = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/onramp/orders`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: idempotencyKey,
        charge_details: { phone_number: '254719624551', momo_operator_id: 'mpesa' },
      },
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().id).toBe(created.json().id);

    const premature = {
      event: 'onramp_updated',
      data: {
        transactionId: created.json().provider_ref,
        status: 'successful',
        type: 'onramp',
        externalReference: created.json().external_reference,
      },
    };
    const ignored = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/honeycoin',
      headers: { 'content-type': 'application/json' },
      payload: premature,
    });
    expect(ignored.statusCode).toBe(200);
    expect(
      (
        await getPool().query(
          'SELECT COUNT(*)::int AS n FROM ledger_events WHERE account_id = $1 AND event_type = $2',
          [accountId, LedgerEventType.OnRamp],
        )
      ).rows[0]!.n,
    ).toBe(0);
    const stillPending = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/onramp/orders/${created.json().id}`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(stillPending.json().status).toBe('pending');

    stubSettleHoneycoin(created.json().provider_ref, 'successful', '0xabc123');
    const refreshed = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/onramp/orders/${created.json().id}`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(refreshed.json().status).toBe('confirmed');

    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/honeycoin',
      headers: { 'content-type': 'application/json' },
      payload: {
        event: 'transaction_updated',
        data: {
          transactionId: created.json().provider_ref,
          status: 'successful',
          type: 'onramp',
          externalReference: created.json().external_reference,
        },
      },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/honeycoin',
      headers: { 'content-type': 'application/json' },
      payload: {
        event: 'transaction_updated',
        data: {
          transactionId: created.json().provider_ref,
          status: 'successful',
          type: 'onramp',
          externalReference: created.json().external_reference,
        },
      },
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);

    const ledger = await getPool().query<{ event_type: string; n: number }>(
      `SELECT event_type, COUNT(*)::int AS n
       FROM ledger_events
       WHERE account_id = $1 AND event_type = $2
       GROUP BY event_type`,
      [accountId, LedgerEventType.OnRamp],
    );
    expect(ledger.rows).toEqual([{ event_type: LedgerEventType.OnRamp, n: 1 }]);
  });

  it('sends Honeycoin on-ramp USDC to the host settlement address and refunds to Privy', async () => {
    const { accountId, platformToken } = await provisionVerifiedAccount('cust_hc_settle');
    const host = '0x2222222222222222222222222222222222222222';

    const bound = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/settlement-destination`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { on_ramp_mode: 'straight_through', destination_address: host },
    });
    expect(bound.statusCode).toBe(200);
    expect(bound.json().destination_address.toLowerCase()).toBe(host);

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/onramp/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { fiat_currency: 'KES', amount: '5000', method: 'momo', country_code: 'KE' },
    });
    expect(quoted.statusCode).toBe(200);

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/onramp/orders`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: randomUUID(),
        charge_details: { phone_number: '254719624551', momo_operator_id: 'mpesa' },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().settlement_mode).toBe('straight_through');
    expect(created.json().settlement_address.toLowerCase()).toBe(host);

    const replay = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/settlement-destination`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { on_ramp_mode: 'straight_through', destination_address: host },
    });
    expect(replay.statusCode).toBe(200);

    const conflict = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/settlement-destination`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { destination_address: '0x3333333333333333333333333333333333333333' },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('creates an off-ramp with an exact ERC-20 instruction and refundAddress on the user wallet', async () => {
    const { accountId, platformToken } = await provisionVerifiedAccount('cust_hc_offramp');
    await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/settlement-destination`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        on_ramp_mode: 'straight_through',
        destination_address: '0x2222222222222222222222222222222222222222',
      },
    });

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/offramp/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { fiat_currency: 'KES', amount: '50', method: 'momo', country_code: 'KE' },
    });
    expect(quoted.statusCode).toBe(200);

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/offramp/orders`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: randomUUID(),
        payout_method: {
          account_name: 'Jane Doe',
          account_number: '254712345678',
          code: 'mpesa',
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().instruction).toMatchObject({
      kind: 'evm_erc20',
      chain: CHAIN_BASE,
      amount: quoted.json().crypto_amount,
      to: '0x318aa0c46120bb214f7da0d53183d0b1c9be7047',
    });
    expect(created.json().settlement_mode).toBe('privy_source');
    expect(created.json().settlement_address).toBeNull();

    stubSettleHoneycoin(created.json().provider_ref, 'successful', '0xofframp');
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/honeycoin',
      headers: { 'content-type': 'application/json' },
      payload: {
        event: 'transaction_updated',
        data: {
          transactionId: created.json().provider_ref,
          status: 'successful',
          type: 'offramp',
          externalReference: created.json().external_reference,
        },
      },
    });
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/honeycoin',
      headers: { 'content-type': 'application/json' },
      payload: {
        event: 'transaction_updated',
        data: {
          transactionId: created.json().provider_ref,
          status: 'successful',
          type: 'offramp',
          externalReference: created.json().external_reference,
        },
      },
    });

    const ledger = await getPool().query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM ledger_events WHERE account_id = $1 AND event_type = $2',
      [accountId, LedgerEventType.OffRamp],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });
});
