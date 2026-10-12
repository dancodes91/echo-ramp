import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { resetOnmetaAdapter, stubSettleOnmeta } from '../../src/adapters/onmeta/onmeta.adapter.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { LedgerEventType } from '../../src/types/index.js';
import { approveTestIdentityCapture } from '../helpers/identity-capture.js';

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

async function provisionOnmetaAccount(integratorUserId: string) {
  const session = await createSession(integratorUserId);
  const accountId = await personalAccountId(session.client_token);
  const user = await lookupUser(integratorUserId);
  await approveTestIdentityCapture(user.id);
  await getPool().query(`INSERT INTO privy_identities (user_id, privy_did) VALUES ($1, $2)`, [
    user.id,
    `did:privy:${integratorUserId}`,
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
  return { accountId, platformToken };
}

function orderWebhook(input: {
  orderId: string;
  status: string;
  externalRef: string;
  eventType?: 'onramp' | 'offramp';
}) {
  return {
    eventType: input.eventType ?? 'onramp',
    orderId: input.orderId,
    status: input.status,
    metaData: { echo_external_ref: input.externalRef },
    customer: { email: 'user@example.com' },
  };
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  resetOnmetaAdapter();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('OnMeta INR corridor', () => {
  it('creates a UPI on-ramp and credits the ledger once after a re-fetched webhook', async () => {
    const { accountId, platformToken } = await provisionOnmetaAccount('cust_om_onramp');

    const started = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/kyc`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { email: 'user@example.com' },
    });
    expect(started.statusCode).toBe(201);
    expect(started.json().status).toBe('pending');
    expect(started.json().email).toBe('user@example.com');
    expect(started.json().hosted_url).toContain('userEmail=user%40example.com');

    const linked = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/upi`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { upi_id: 'user@okaxis' },
    });
    expect(linked.statusCode).toBe(201);
    expect(linked.json().status).toBe('SUCCESS');

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { direction: 'onramp', amount: '500', method: 'INR_UPI' },
    });
    expect(quoted.statusCode).toBe(200);
    expect(quoted.json().provider).toBe('onmeta');
    expect(quoted.json().fiat_currency).toBe('INR');

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/orders`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: randomUUID(),
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().instruction.kind).toBe('upi');
    expect(created.json().instruction.requires_utr).toBe(true);
    expect(created.json().status).toBe('pending');

    const ignored = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/onmeta',
      headers: { 'content-type': 'application/json' },
      payload: orderWebhook({
        orderId: created.json().provider_ref,
        status: 'fiatReceived',
        externalRef: created.json().external_reference,
      }),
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

    stubSettleOnmeta(created.json().provider_ref, 'completed', '0xabc123');
    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/onmeta',
      headers: { 'content-type': 'application/json' },
      payload: orderWebhook({
        orderId: created.json().provider_ref,
        status: 'completed',
        externalRef: created.json().external_reference,
      }),
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/onmeta',
      headers: { 'content-type': 'application/json' },
      payload: orderWebhook({
        orderId: created.json().provider_ref,
        status: 'completed',
        externalRef: created.json().external_reference,
      }),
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

  it('creates an off-ramp, accepts a stub tx hash, and writes one OffRamp ledger row', async () => {
    const { accountId, platformToken } = await provisionOnmetaAccount('cust_om_offramp');

    await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/kyc`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { email: 'user@example.com' },
    });

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { direction: 'offramp', amount: '10' },
    });
    expect(quoted.statusCode).toBe(200);

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/orders`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: randomUUID(),
        bank_details: {
          account_number: '123456789012',
          ifsc: 'HDFC0001234',
          account_name: 'Test User',
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().instruction.kind).toBe('evm_erc20');
    expect(created.json().instruction.requires_tx_hash).toBe(true);

    const attached = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/onmeta/orders/${created.json().id}/tx-hash`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        tx_hash: '0x1111111111111111111111111111111111111111111111111111111111111111',
      },
    });
    expect(attached.statusCode).toBe(200);
    expect(attached.json().status).toBe('submitted');

    stubSettleOnmeta(created.json().provider_ref, 'completed', '0xofframp');
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/onmeta',
      headers: { 'content-type': 'application/json' },
      payload: orderWebhook({
        orderId: created.json().provider_ref,
        status: 'completed',
        externalRef: created.json().external_reference,
        eventType: 'offramp',
      }),
    });
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/onmeta',
      headers: { 'content-type': 'application/json' },
      payload: orderWebhook({
        orderId: created.json().provider_ref,
        status: 'completed',
        externalRef: created.json().external_reference,
        eventType: 'offramp',
      }),
    });

    const ledger = await getPool().query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM ledger_events WHERE account_id = $1 AND event_type = $2',
      [accountId, LedgerEventType.OffRamp],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });
});
