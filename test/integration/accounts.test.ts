import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { signPlatformToken } from '../../src/lib/jwt.js';

const SOURCE_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const DEST_WALLET = 'rPT1Sjq2YGrB5ok1vD4RjfHWzaf7Ue6cht';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      transfers,
      quotes,
      user_wallets,
      user_bank_links,
      user_named_fiat_accounts,
      account_access,
      accounts,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

async function createSession(integratorUserId: string, direction = 'wallet_to_wallet') {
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
      direction,
      source_asset: 'RLUSD',
      target_asset: direction === 'wallet_to_wallet' ? 'RLUSD' : 'USD',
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

describe('UBO accounts and access', () => {
  it('backfills one personal account and owner access for a new user', async () => {
    const created = await createSession('cust_personal');
    const user = await lookupUser('cust_personal');
    const pool = getPool();

    const accounts = await pool.query(
      `SELECT * FROM accounts WHERE owner_user_id = $1 AND type = 'personal'`,
      [user.id],
    );
    expect(accounts.rowCount).toBe(1);

    const access = await pool.query(
      `SELECT * FROM account_access WHERE account_id = $1 AND user_id = $2 AND role = 'owner' AND status = 'active'`,
      [accounts.rows[0].id, user.id],
    );
    expect(access.rowCount).toBe(1);

    const session = await pool.query(`SELECT account_id FROM sessions WHERE id = $1`, [
      created.session_id,
    ]);
    expect(session.rows[0].account_id).toBe(accounts.rows[0].id);

    const orphans = await pool.query(
      `SELECT COUNT(*)::int AS n FROM user_wallets WHERE account_id IS NULL`,
    );
    expect(orphans.rows[0].n).toBe(0);
  });

  it('lists accessible accounts and rejects reads without an access row', async () => {
    const ownerSession = await createSession('cust_owner');
    const owner = await lookupUser('cust_owner');
    const strangerSession = await createSession('cust_stranger');

    const createAccount = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: {
        owner_user_id: owner.id,
        type: 'business',
        display_name: 'Company A',
      },
    });
    expect(createAccount.statusCode).toBe(201);
    const businessId = createAccount.json().account_id as string;

    const listed = await app.inject({
      method: 'GET',
      url: '/v1/client/accounts',
      headers: { authorization: `Bearer ${ownerSession.client_token}` },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().accounts).toHaveLength(2);

    const capabilities = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/capabilities`,
      headers: { authorization: `Bearer ${ownerSession.client_token}` },
    });
    expect(capabilities.statusCode).toBe(200);
    expect(capabilities.json()).toMatchObject({
      account_id: businessId,
      policy: 'current_eligibility',
      capabilities: {
        'account.read': { allowed: true, denial_codes: [] },
        'setup.wallet': { allowed: true, denial_codes: [] },
        'money.move': { allowed: true, denial_codes: [] },
      },
      eligibility: {
        personal_verification: 'not_started',
        kyb_pack_submitted: false,
        sanctions: 'unknown',
        personal_identity_capture: { status: 'not_started' },
        echo_kyb_pack: { status: 'draft' },
        wallet: {
          allowed: false,
          denial_codes: expect.arrayContaining([
            'personal_verification_required',
            'kyb_pack_submission_required',
          ]),
        },
        privy_business_quorum: {
          status: 'not_started',
          available_members: 0,
          required_members: 2,
        },
      },
      providers: expect.arrayContaining([
        expect.objectContaining({
          provider: 'lydiam',
          status: 'not_started',
          actions: expect.objectContaining({
            connect: { allowed: true, denial_codes: [] },
          }),
        }),
        expect.objectContaining({
          provider: 'privy',
          status: 'not_started',
        }),
      ]),
    });

    const denied = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/wallets`,
      headers: { authorization: `Bearer ${strangerSession.client_token}` },
    });
    expect(denied.statusCode).toBe(403);

    const deniedCapabilities = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/capabilities`,
      headers: { authorization: `Bearer ${strangerSession.client_token}` },
    });
    expect(deniedCapabilities.statusCode).toBe(403);
  });

  it('allows account switch before funding and rejects it after funding', async () => {
    const created = await createSession('cust_switch', 'off_ramp');
    const user = await lookupUser('cust_switch');

    const business = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: {
        owner_user_id: user.id,
        type: 'business',
        display_name: 'HoldCo',
      },
    });
    const businessId = business.json().account_id as string;

    const pool = getPool();
    await pool.query(
      `INSERT INTO quotes (
         session_id, provider_quote_id, routing_provider, pair, direction,
         desk_rate, fee_echo_bps, fee_integrator_bps, total_rate,
         fiat_amount, crypto_amount, expires_at, status
       ) VALUES ($1, 'q1', 'lydiam', 'RLUSD/USD', 'off_ramp', 1, 0, 0, 1, 100, 100, NOW() + INTERVAL '10 minutes', 'ready')`,
      [created.session_id],
    );
    await pool.query(
      `UPDATE sessions SET sub_status = $2::jsonb WHERE id = $1`,
      [created.session_id, JSON.stringify({ wallet: 'registered', bank_link: 'linked', named_account: 'active' })],
    );

    const switched = await app.inject({
      method: 'POST',
      url: '/v1/client/session/account',
      headers: {
        authorization: `Bearer ${created.client_token}`,
        'content-type': 'application/json',
      },
      payload: { account_id: businessId },
    });
    expect(switched.statusCode).toBe(200);
    expect(switched.json().account_id).toBe(businessId);
    expect(switched.json().sub_status.wallet).toBeUndefined();
    expect(switched.json().sub_status.bank_link).toBeUndefined();
    expect(switched.json().sub_status.named_account).toBeUndefined();

    const quotes = await pool.query(`SELECT status FROM quotes WHERE session_id = $1`, [
      created.session_id,
    ]);
    expect(quotes.rows[0].status).toBe('expired');

    await pool.query(`UPDATE sessions SET state = 'funding_pending' WHERE id = $1`, [
      created.session_id,
    ]);
    const rejected = await app.inject({
      method: 'POST',
      url: '/v1/client/session/account',
      headers: {
        authorization: `Bearer ${created.client_token}`,
        'content-type': 'application/json',
      },
      payload: { account_id: businessId },
    });
    expect(rejected.statusCode).toBe(409);
  });

  it('transfers between two accessible accounts and blocks viewer or no-access', async () => {
    const ownerSession = await createSession('cust_transfer');
    const owner = await lookupUser('cust_transfer');
    const viewerSession = await createSession('cust_viewer');
    const viewer = await lookupUser('cust_viewer');

    const business = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: {
        owner_user_id: owner.id,
        type: 'business',
        display_name: 'OpCo',
      },
    });
    const businessId = business.json().account_id as string;

    const grantViewer = await app.inject({
      method: 'POST',
      url: `/v1/server/accounts/${businessId}/access`,
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: { user_id: viewer.id, role: 'viewer' },
    });
    expect(grantViewer.statusCode).toBe(201);

    const sourceWallet = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: SOURCE_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(sourceWallet.statusCode).toBe(201);
    const pool = getPool();
    await pool.query(
      `INSERT INTO privy_identities (user_id, privy_did, kyc_status)
       VALUES ($1, $2, 'approved')`,
      [owner.id, `did:privy:${owner.id}`],
    );
    const sourceAccountId = (
      await pool.query<{ account_id: string }>(
        'SELECT account_id FROM user_wallets WHERE id = $1',
        [sourceWallet.json().id],
      )
    ).rows[0]!.account_id;

    const switched = await app.inject({
      method: 'POST',
      url: '/v1/client/session/account',
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { account_id: businessId },
    });
    expect(switched.statusCode).toBe(200);

    const destWallet = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: DEST_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(destWallet.statusCode).toBe(201);
    const switchedBack = await app.inject({
      method: 'POST',
      url: '/v1/client/session/account',
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { account_id: sourceAccountId },
    });
    expect(switchedBack.statusCode).toBe(200);

    const ok = await app.inject({
      method: 'POST',
      url: '/v1/client/transfers',
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        source_wallet_id: sourceWallet.json().id,
        destination_wallet_id: destWallet.json().id,
        amount: '25.00',
      },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().status).toBe('screening_passed');

    const transferRow = await pool.query(
      `SELECT source_account_id, destination_account_id FROM transfers WHERE id = $1`,
      [ok.json().transfer_id],
    );
    expect(transferRow.rows[0].source_account_id).toBeTruthy();
    expect(transferRow.rows[0].destination_account_id).toBe(businessId);
    expect(transferRow.rows[0].source_account_id).not.toBe(businessId);

    expect(transferRow.rows[0].source_account_id).toBe(sourceAccountId);
    const platformToken = await signPlatformToken({
      userId: owner.id,
      integratorId: (
        await pool.query<{ integrator_id: string }>(
          'SELECT integrator_id FROM accounts WHERE id = $1',
          [sourceAccountId],
        )
      ).rows[0]!.integrator_id,
      accountId: sourceAccountId,
    });
    const sessionCountBefore = await pool.query('SELECT COUNT(*)::int AS count FROM sessions');
    const transferIdempotencyKey = randomUUID();
    const platformTransfer = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${sourceAccountId}/transfers`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
        'idempotency-key': transferIdempotencyKey,
      },
      payload: {
        source_wallet_id: sourceWallet.json().id,
        destination_wallet_id: destWallet.json().id,
        amount: '7.25',
      },
    });
    expect(platformTransfer.statusCode).toBe(201);
    const platformRow = await pool.query(
      `SELECT session_id, amount FROM transfers WHERE id = $1`,
      [platformTransfer.json().transfer_id],
    );
    expect(platformRow.rows[0]).toMatchObject({ session_id: null, amount: '7.25000000' });
    const replay = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${sourceAccountId}/transfers`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
        'idempotency-key': transferIdempotencyKey,
      },
      payload: {
        source_wallet_id: sourceWallet.json().id,
        destination_wallet_id: destWallet.json().id,
        amount: '7.25',
      },
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().transfer_id).toBe(platformTransfer.json().transfer_id);

    const mismatch = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${sourceAccountId}/transfers`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
        'idempotency-key': transferIdempotencyKey,
      },
      payload: {
        source_wallet_id: sourceWallet.json().id,
        destination_wallet_id: destWallet.json().id,
        amount: '8.00',
      },
    });
    expect(mismatch.statusCode).toBe(409);
    const sessionCountAfter = await pool.query('SELECT COUNT(*)::int AS count FROM sessions');
    expect(sessionCountAfter.rows[0].count).toBe(sessionCountBefore.rows[0].count);

    const viewerSwitch = await app.inject({
      method: 'POST',
      url: '/v1/client/session/account',
      headers: {
        authorization: `Bearer ${viewerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { account_id: businessId },
    });
    expect(viewerSwitch.statusCode).toBe(200);

    const viewerTransfer = await app.inject({
      method: 'POST',
      url: '/v1/client/transfers',
      headers: {
        authorization: `Bearer ${viewerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        source_wallet_id: destWallet.json().id,
        destination_wallet_id: sourceWallet.json().id,
        amount: '5.00',
      },
    });
    expect(viewerTransfer.statusCode).toBe(403);

    const strangerSession = await createSession('cust_no_access');
    const noAccess = await app.inject({
      method: 'POST',
      url: '/v1/client/transfers',
      headers: {
        authorization: `Bearer ${strangerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        source_wallet_id: sourceWallet.json().id,
        destination_wallet_id: destWallet.json().id,
        amount: '5.00',
      },
    });
    expect(noAccess.statusCode).toBe(403);
  });

  it('lists activity for the active account', async () => {
    const created = await createSession('cust_activity');
    const wallet = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${created.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: SOURCE_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(wallet.statusCode).toBe(201);

    const activity = await app.inject({
      method: 'GET',
      url: '/v1/client/activity',
      headers: { authorization: `Bearer ${created.client_token}` },
    });
    expect(activity.statusCode).toBe(200);
    const body = activity.json() as { items: Array<{ kind: string; title: string }> };
    expect(body.items.some((item) => item.kind === 'wallet')).toBe(true);
  });

  it('saves an Echo KYB pack without Sumsub', async () => {
    const created = await createSession('cust_kyb_pack');
    const listed = await app.inject({
      method: 'GET',
      url: '/v1/client/accounts',
      headers: { authorization: `Bearer ${created.client_token}` },
    });
    const accountId = (listed.json().accounts as Array<{ account_id: string }>)[0]!.account_id;

    const draft = await app.inject({
      method: 'PUT',
      url: `/v1/client/accounts/${accountId}/kyb-pack`,
      headers: {
        authorization: `Bearer ${created.client_token}`,
        'content-type': 'application/json',
      },
      payload: { pack: { legalBusinessName: 'Echo Draft Ltd', contactEmail: 'ops@example.com' } },
    });
    expect(draft.statusCode).toBe(200);
    expect(draft.json().status).toBe('draft');
    expect(draft.json().pack.contactEmail).toBe('ops@example.com');

    const submit = await app.inject({
      method: 'PUT',
      url: `/v1/client/accounts/${accountId}/kyb-pack`,
      headers: {
        authorization: `Bearer ${created.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        submit: true,
        pack: {
          legalBusinessName: 'Echo Draft Ltd',
          businessRegistrationNumber: '12345678',
          countryOfRegistration: 'GB',
          registeredAddress: {
            country: 'GB',
            city: 'London',
            addressLine1: '1 Test Street',
            postcode: 'EC1A 1BB',
          },
          directors: [{ name: 'Ada Lovelace', email: 'ada@example.com' }],
          beneficialOwners: [
            { name: 'Ada Lovelace', email: 'ada@example.com', ownershipPercentage: '100' },
          ],
          contactEmail: 'ops@example.com',
          businessActivityDescription: 'Treasury',
          acceptTerms: true,
        },
      },
    });
    expect(submit.statusCode).toBe(200);
    expect(submit.json().status).toBe('submitted');

    const attemptedOverwrite = await app.inject({
      method: 'PUT',
      url: `/v1/client/accounts/${accountId}/kyb-pack`,
      headers: {
        authorization: `Bearer ${created.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        pack: { legalBusinessName: 'Overwritten Ltd' },
      },
    });
    expect(attemptedOverwrite.statusCode).toBe(409);
    expect(attemptedOverwrite.json().error_code).toBe('kyb_pack_already_submitted');

    const preserved = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/kyb-pack`,
      headers: { authorization: `Bearer ${created.client_token}` },
    });
    expect(preserved.json().pack.legalBusinessName).toBe('Echo Draft Ltd');
  });
});
