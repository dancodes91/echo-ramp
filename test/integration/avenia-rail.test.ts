import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { resetAveniaAdapter, stubSettleAvenia } from '../../src/adapters/avenia/avenia.adapter.js';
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

async function provisionAveniaAccount(integratorUserId: string) {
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

function ticketWebhook(input: {
  eventId: string;
  ticketId: string;
  status: string;
  externalId: string;
  subAccountId?: string;
}) {
  return {
    event: {
      id: input.eventId,
      accountId: input.subAccountId ?? 'sub_test',
      subscription: 'TICKET',
      data: {
        ticket: {
          id: input.ticketId,
          status: input.status,
          externalId: input.externalId,
        },
      },
    },
  };
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  resetAveniaAdapter();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('Avenia LATAM corridor', () => {
  it('creates a PIX on-ramp and credits the ledger once after a re-fetched webhook', async () => {
    const { accountId, platformToken } = await provisionAveniaAccount('cust_av_onramp');

    const started = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/avenia/kyc`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {},
    });
    expect(started.statusCode).toBe(201);
    expect(started.json().status).toBe('pending');
    const subAccountId = started.json().sub_account_id as string;

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/avenia/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { direction: 'onramp', amount: '110' },
    });
    expect(quoted.statusCode).toBe(200);
    expect(quoted.json().provider).toBe('avenia');
    expect(quoted.json().fiat_currency).toBe('BRL');

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/avenia/orders`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: randomUUID(),
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().instruction.kind).toBe('pix');
    expect(created.json().status).toBe('pending');

    const ignored = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/avenia',
      headers: { 'content-type': 'application/json' },
      payload: ticketWebhook({
        eventId: 'evt_premature',
        ticketId: created.json().provider_ref,
        status: 'PAID',
        externalId: created.json().external_reference,
        subAccountId,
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

    stubSettleAvenia(created.json().provider_ref, 'PAID', '0xabc123');
    const first = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/avenia',
      headers: { 'content-type': 'application/json' },
      payload: ticketWebhook({
        eventId: 'evt_paid',
        ticketId: created.json().provider_ref,
        status: 'PAID',
        externalId: created.json().external_reference,
        subAccountId,
      }),
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/avenia',
      headers: { 'content-type': 'application/json' },
      payload: ticketWebhook({
        eventId: 'evt_paid',
        ticketId: created.json().provider_ref,
        status: 'PAID',
        externalId: created.json().external_reference,
        subAccountId,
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

  it('creates an off-ramp with a stub permit and writes one OffRamp ledger row', async () => {
    const { accountId, platformToken } = await provisionAveniaAccount('cust_av_offramp');

    await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/avenia/kyc`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {},
    });

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/avenia/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { direction: 'offramp', amount: '20' },
    });
    expect(quoted.statusCode).toBe(200);
    expect(quoted.json().permit?.spender).toBeTruthy();

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/corridors/avenia/orders`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: {
        quote_id: quoted.json().id,
        idempotency_key: randomUUID(),
        pix_key: 'ada@pix.example',
        permit: {
          r: '0x1111111111111111111111111111111111111111111111111111111111111111',
          s: '0x2222222222222222222222222222222222222222222222222222222222222222',
          v: 27,
          nonce: 0,
          deadline: quoted.json().permit.deadline,
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().status).toBe('submitted');

    stubSettleAvenia(created.json().provider_ref, 'PAID', '0xofframp');
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/avenia',
      headers: { 'content-type': 'application/json' },
      payload: ticketWebhook({
        eventId: 'evt_off_paid',
        ticketId: created.json().provider_ref,
        status: 'PAID',
        externalId: created.json().external_reference,
      }),
    });
    await app.inject({
      method: 'POST',
      url: '/v1/webhooks/avenia',
      headers: { 'content-type': 'application/json' },
      payload: ticketWebhook({
        eventId: 'evt_off_paid',
        ticketId: created.json().provider_ref,
        status: 'PAID',
        externalId: created.json().external_reference,
      }),
    });

    const ledger = await getPool().query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM ledger_events WHERE account_id = $1 AND event_type = $2',
      [accountId, LedgerEventType.OffRamp],
    );
    expect(ledger.rows[0]!.n).toBe(1);
  });
});
