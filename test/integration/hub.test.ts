import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { signPlatformToken } from '../../src/lib/jwt.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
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

async function provisionAccount(integratorUserId: string) {
  const session = await app.inject({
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
  expect(session.statusCode).toBe(201);
  const listed = await app.inject({
    method: 'GET',
    url: '/v1/client/accounts',
    headers: { authorization: `Bearer ${session.json().client_token}` },
  });
  const personal = (listed.json().accounts as Array<{ account_id: string; type: string }>).find(
    (account) => account.type === 'personal',
  )!;
  const user = await app.inject({
    method: 'POST',
    url: '/v1/server/users/lookup',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { integrator_user_id: integratorUserId },
  });
  const account = await getPool().query<{ integrator_id: string }>(
    'SELECT integrator_id FROM accounts WHERE id = $1',
    [personal.account_id],
  );
  const platformToken = await signPlatformToken({
    userId: user.json().id,
    integratorId: account.rows[0]!.integrator_id,
    accountId: personal.account_id,
  });
  await getPool().query(`INSERT INTO privy_identities (user_id, privy_did) VALUES ($1, $2)`, [
    user.json().id,
    `did:privy:${integratorUserId}`,
  ]);
  await approveTestIdentityCapture(user.json().id);
  await getPool().query(
    `INSERT INTO user_wallets (
       user_id, account_id, address, chain, asset, provider, external_wallet_id, external_id
     ) VALUES ($1, $2, $3, $4, 'USDC', 'privy', $5, $6)`,
    [
      user.json().id,
      personal.account_id,
      '0x1111111111111111111111111111111111111111',
      CHAIN_BASE,
      `wal_${integratorUserId}`,
      personal.account_id,
    ],
  );
  return { accountId: personal.account_id, platformToken };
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

describe('Phase 4 hub', () => {
  it('lists connections independently and refuses coming-soon opens', async () => {
    const { accountId, platformToken } = await provisionAccount('cust_hub_conn');

    const listed = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(listed.statusCode).toBe(200);
    const connections = listed.json().connections as Array<{
      provider: string;
      capability: string;
      status: string;
    }>;
    expect(connections.some((row) => row.provider === 'privy' && row.capability === 'wallet' && row.status === 'active')).toBe(true);
    expect(connections.some((row) => row.provider === 'lydiam' && row.status === 'coming_soon')).toBe(true);
    expect(connections.some((row) => row.provider === 'ripple_otc' && row.status === 'coming_soon')).toBe(true);

    const blocked = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { provider: 'lydiam', capability: 'fiat_in' },
    });
    expect(blocked.statusCode).toBe(409);

    const opened = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { provider: 'onmeta', capability: 'kyc', email: 'user@example.com' },
    });
    expect(opened.statusCode).toBe(201);
    expect(opened.json().status).toBe('pending');

    const after = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    const privyWallet = (after.json().connections as Array<{ provider: string; capability: string; status: string }>).find(
      (row) => row.provider === 'privy' && row.capability === 'wallet',
    );
    expect(privyWallet?.status).toBe('active');
  });

  it('returns every capable rail without auto-routing and requires an explicit provider to quote', async () => {
    const { accountId, platformToken } = await provisionAccount('cust_hub_rails');

    await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/connections`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { provider: 'avenia', capability: 'kyc' },
    });

    const picker = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/rails?direction=onramp&amount=110&fiat_currency=BRL`,
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(picker.statusCode).toBe(200);
    expect(picker.json().auto_routed).toBe(false);
    const rails = picker.json().rails as Array<{
      provider: string;
      selectable: boolean;
      blocker: string | null;
      quote: { provider?: string; fiat_currency?: string } | null;
      quote_error: string | null;
      uptime: { overall_status?: string } | null;
    }>;
    const providers = rails.map((row) => row.provider);
    expect(providers).toEqual(['privy', 'honeycoin', 'avenia', 'onmeta', 'lydiam', 'bcb']);
    expect(rails.find((row) => row.provider === 'lydiam')?.selectable).toBe(false);
    expect(rails.find((row) => row.provider === 'bcb')?.selectable).toBe(false);
    const avenia = rails.find((row) => row.provider === 'avenia');
    expect(avenia?.selectable).toBe(false);
    expect(avenia?.quote).toBeNull();
    expect(avenia?.blocker).toBe('kyc_required');
    const honeycoin = rails.find((row) => row.provider === 'honeycoin');
    expect(honeycoin).toBeDefined();
    expect(honeycoin?.uptime?.overall_status).toBe('healthy');
    expect(honeycoin?.quote === null || honeycoin?.quote?.fiat_currency === 'KES').toBe(true);

    const missing = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/rails/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { direction: 'onramp', amount: '110' },
    });
    expect(missing.statusCode).toBe(400);

    const quoted = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/rails/quote`,
      headers: { authorization: `Bearer ${platformToken}`, 'content-type': 'application/json' },
      payload: { provider: 'avenia', direction: 'onramp', amount: '110' },
    });
    expect(quoted.statusCode).toBe(200);
    expect(quoted.json().provider).toBe('avenia');
    expect(quoted.json().fiat_currency).toBe('BRL');
  });
});
