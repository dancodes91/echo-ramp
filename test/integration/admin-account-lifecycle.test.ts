import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { accountsRepo } from '../../src/db/repositories/accounts.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { accountService } from '../../src/services/account.service.js';
import { AccountStatus } from '../../src/types/index.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';

const TEST_ADMIN_KEY = 'test-admin-key-for-lifecycle-0123456789';

let app: FastifyInstance;
let previousAdminKey: string | undefined;

async function resetDatabase(): Promise<void> {
  await getPool().query(`
    TRUNCATE
      audit_logs,
      business_kyb_applications,
      account_access,
      accounts,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

async function createUser(integratorUserId: string): Promise<string> {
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
  const lookup = await app.inject({
    method: 'POST',
    url: '/v1/server/users/lookup',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { integrator_user_id: integratorUserId },
  });
  expect(lookup.statusCode).toBe(200);
  return lookup.json().id as string;
}

async function pendingBusiness(name: string, kyb: boolean): Promise<string> {
  const userId = await createUser(`owner_${randomUUID()}`);
  const integrator = await getPool().query<{ id: string }>(
    'SELECT integrator_id AS id FROM end_users WHERE id = $1',
    [userId],
  );
  const account = await accountService.createPendingBusinessAccount({
    integratorId: integrator.rows[0]!.id,
    ownerUserId: userId,
    displayName: name,
  });
  if (kyb) {
    await markBusinessKybVerified(account.id, userId);
  }
  return account.id;
}

function adminPost(path: string, payload: Record<string, unknown>, key: string | null = TEST_ADMIN_KEY) {
  return app.inject({
    method: 'POST',
    url: path,
    headers: {
      'content-type': 'application/json',
      ...(key ? { 'x-admin-key': key } : {}),
    },
    payload,
  });
}

async function auditActions(accountId: string): Promise<string[]> {
  const rows = await getPool().query<{ action: string }>(
    `SELECT action FROM audit_logs
     WHERE resource_type = 'account' AND resource_id = $1 AND actor_type = 'admin'
     ORDER BY created_at ASC`,
    [accountId],
  );
  return rows.rows.map((row) => row.action);
}

beforeAll(async () => {
  previousAdminKey = config.ADMIN_API_KEY;
  config.ADMIN_API_KEY = TEST_ADMIN_KEY;
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  config.ADMIN_API_KEY = previousAdminKey;
  if (app) await app.close();
  await closePool();
});

describe('admin business account activation', () => {
  it('rejects calls without the admin key', async () => {
    const accountId = await pendingBusiness('No Key Co', true);
    const response = await adminPost(`/v1/admin/accounts/${accountId}/activate`, { confirm: true }, null);
    expect(response.statusCode).toBe(401);
    expect((await accountsRepo.findById(accountId))?.status).toBe(AccountStatus.Pending);
  });

  it('requires explicit confirmation', async () => {
    const accountId = await pendingBusiness('Unconfirmed Co', true);
    const response = await adminPost(`/v1/admin/accounts/${accountId}/activate`, {});
    expect(response.statusCode).toBe(400);
    expect((await accountsRepo.findById(accountId))?.status).toBe(AccountStatus.Pending);
  });

  it('refuses to activate a business whose KYB is not approved', async () => {
    const accountId = await pendingBusiness('Unverified Co', false);
    const response = await adminPost(`/v1/admin/accounts/${accountId}/activate`, { confirm: true });
    expect(response.statusCode).toBe(403);
    expect(response.json().error_code).toBe('business_unverified');
    expect((await accountsRepo.findById(accountId))?.status).toBe(AccountStatus.Pending);
    expect(await auditActions(accountId)).toEqual([]);
  });

  it('activates a KYB-approved pending business once and audits it', async () => {
    const accountId = await pendingBusiness('Verified Co', true);

    const first = await adminPost(`/v1/admin/accounts/${accountId}/activate`, {
      confirm: true,
      reason: 'KYB approved, policy check passed',
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      account_id: accountId,
      status: 'active',
      previous_status: 'pending',
      changed: true,
    });

    const repeat = await adminPost(`/v1/admin/accounts/${accountId}/activate`, { confirm: true });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json().changed).toBe(false);

    expect(await auditActions(accountId)).toEqual(['account.activated']);
    const audit = await getPool().query<{ changes: Record<string, unknown>; actor_id: string | null }>(
      `SELECT changes, actor_id FROM audit_logs WHERE resource_id = $1 AND action = 'account.activated'`,
      [accountId],
    );
    expect(audit.rows[0]?.actor_id).toBeNull();
    expect(audit.rows[0]?.changes).toMatchObject({
      from_status: 'pending',
      to_status: 'active',
      kyb_status: 'sumsub_approved',
      reason: 'KYB approved, policy check passed',
      actor_label: 'admin-api-key',
    });
  });

  it('rejects personal and closed accounts', async () => {
    const userId = await createUser('personal_owner');
    const integrator = await getPool().query<{ id: string }>(
      'SELECT integrator_id AS id FROM end_users WHERE id = $1',
      [userId],
    );
    const personal = await accountService.ensurePersonalAccount(userId, integrator.rows[0]!.id);
    const response = await adminPost(`/v1/admin/accounts/${personal.id}/activate`, { confirm: true });
    expect(response.statusCode).toBe(422);
    expect(response.json().error_code).toBe('not_business_account');

    const closedId = await pendingBusiness('Closed Co', true);
    await accountsRepo.updateStatus(closedId, AccountStatus.Closed);
    const closed = await adminPost(`/v1/admin/accounts/${closedId}/activate`, { confirm: true });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error_code).toBe('account_closed');
  });

  it('returns 404 for an unknown account', async () => {
    const response = await adminPost(`/v1/admin/accounts/${randomUUID()}/activate`, { confirm: true });
    expect(response.statusCode).toBe(404);
  });
});

describe('admin business account suspension', () => {
  it('requires a reason', async () => {
    const accountId = await pendingBusiness('Reasonless Co', true);
    const response = await adminPost(`/v1/admin/accounts/${accountId}/suspend`, { confirm: true });
    expect(response.statusCode).toBe(400);
    expect((await accountsRepo.findById(accountId))?.status).toBe(AccountStatus.Pending);
  });

  it('suspends an active business, then reinstates it, auditing each change', async () => {
    const accountId = await pendingBusiness('Lifecycle Co', true);
    await adminPost(`/v1/admin/accounts/${accountId}/activate`, { confirm: true });

    const suspended = await adminPost(`/v1/admin/accounts/${accountId}/suspend`, {
      confirm: true,
      reason: 'Compliance hold',
    });
    expect(suspended.statusCode).toBe(200);
    expect(suspended.json()).toMatchObject({ status: 'suspended', previous_status: 'active', changed: true });

    const again = await adminPost(`/v1/admin/accounts/${accountId}/suspend`, {
      confirm: true,
      reason: 'Compliance hold',
    });
    expect(again.json().changed).toBe(false);

    const reinstated = await adminPost(`/v1/admin/accounts/${accountId}/activate`, {
      confirm: true,
      reason: 'Hold cleared',
    });
    expect(reinstated.json()).toMatchObject({ status: 'active', previous_status: 'suspended', changed: true });

    expect(await auditActions(accountId)).toEqual([
      'account.activated',
      'account.suspended',
      'account.activated',
    ]);
  });
});
