import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { TEMPLATE_MODULES } from '../../src/domain/trade-catalogue.js';
import { setInvitationEmailReaderForTests } from '../../src/services/invitation-recipient.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  await getPool().query(`
    TRUNCATE
      trade_escrow_transfers,
      trade_ramp_records,
      trade_private_finance,
      trade_activity,
      trade_documents,
      trade_messages,
      trade_participants,
      trade_milestones,
      trade_terms_versions,
      trades,
      workspace_messages,
      workspace_invitations,
      workspace_members,
      counterparty_workspaces,
      safe_proposals,
      safes,
      account_access,
      accounts,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

async function sessionFor(integratorUserId: string) {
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
  const token = (response.json() as { client_token: string }).client_token;
  const user = await app.inject({
    method: 'POST',
    url: '/v1/server/users/lookup',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { integrator_user_id: integratorUserId },
  });
  expect(user.statusCode).toBe(200);
  return { token, userId: (user.json() as { id: string }).id };
}

async function businessFor(userId: string, name: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/accounts',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { owner_user_id: userId, type: 'business', display_name: name },
  });
  expect(response.statusCode).toBe(201);
  const accountId = (response.json() as { account_id: string }).account_id;
  await markBusinessKybVerified(accountId, userId);
  return accountId;
}

function auth(token: string) {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'idempotency-key': randomUUID(),
  };
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  await resetDatabase();
  await seedDevIntegrator();
  setInvitationEmailReaderForTests(async () => []);
});

afterAll(async () => {
  setInvitationEmailReaderForTests(null);
  if (app) await app.close();
  await closePool();
});

describe('catalogue schedule on a server trade', () => {
  it('locks the schedule, keeps the second leg apart, hides shipping, and does not propose a Safe payment', async () => {
    const importer = await sessionFor('catalogue_importer');
    const exporter = await sessionFor('catalogue_exporter');
    const importerId = await businessFor(importer.userId, 'Northgate Foods Ltd');
    const exporterId = await businessFor(exporter.userId, 'Harbour Export Co.');
    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(importer.token),
      payload: { account_id: importerId, counterparty_account_id: exporterId },
    });
    expect(opened.statusCode).toBe(200);
    const workspaceId = opened.json().workspace.id as string;
    const accepted = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${opened.json().invitation_token}/accept`,
      headers: auth(exporter.token),
      payload: { account_id: exporterId },
    });
    expect(accepted.statusCode).toBe(200);
    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(importer.token),
      payload: {
        role: 'importer',
        goods: 'Sulphur',
        usd_cents: '18600000',
        reference: 'RH-CAT-1',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance' }],
      },
    });
    expect(created.statusCode).toBe(200);
    const tradeId = created.json().trade_id as string;

    const rejected = await app.inject({
      method: 'PUT',
      url: `/v1/client/trades/${tradeId}/catalogue`,
      headers: auth(importer.token),
      payload: {
        template: 'C',
        custody_route: 'bank_fiat',
        custody_holder: 'Harbour bank',
        financed: false,
        include_conditional: false,
        modules: TEMPLATE_MODULES.C,
        arbiter_name: 'Independent arbiter',
        arbiter_email: 'arbiter@example.com',
        legs: [
          { position: 1, goods: 'Sulphur', usd_cents: '10.5', quantity: '1 MT', incoterm: 'FOB', load_port: 'Load', discharge_port: 'Store' },
        ],
      },
    });
    expect(rejected.statusCode).toBe(400);

    const saved = await app.inject({
      method: 'PUT',
      url: `/v1/client/trades/${tradeId}/catalogue`,
      headers: auth(importer.token),
      payload: {
        template: 'C',
        custody_route: 'regulated_stablecoin',
        custody_holder: 'Named custodian',
        financed: false,
        include_conditional: true,
        modules: TEMPLATE_MODULES.C,
        arbiter_name: 'Independent arbiter',
        arbiter_email: 'arbiter@example.com',
        legs: [
          { position: 1, goods: 'Sulphur', usd_cents: '100', quantity: '1 MT', incoterm: 'FOB', load_port: 'Load', discharge_port: 'Store' },
          { position: 2, goods: 'Sulphur', usd_cents: '25000000', quantity: '1 MT', incoterm: 'CFR', load_port: 'Store', discharge_port: 'Buyer port' },
        ],
      },
    });
    expect(saved.statusCode).toBe(200);
    const catalogue = saved.json().catalogue;
    expect(catalogue.schedule.version).toBe(1);
    expect(catalogue.schedule.locked_at).toBeNull();
    expect(catalogue.legs.map((leg: { usd_cents: string }) => leg.usd_cents)).toEqual(['100', '25000000']);
    const modules = catalogue.schedule.gates.map((gate: { module: string }) => gate.module);
    expect(modules).not.toContain('E');
    expect(modules).not.toContain('F');
    expect(modules).not.toContain('G');
    expect(modules).toContain('K');

    const trade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: { authorization: `Bearer ${importer.token}` },
    });
    expect(trade.statusCode).toBe(200);
    const body = trade.json().trade;
    expect(body.usd_cents).toBe('18600000');
    expect(body.proposals).toEqual([]);

    const early = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/catalogue/sign`,
      headers: auth(importer.token),
      payload: {},
    });
    expect(early.statusCode).toBe(409);

    for (const checkId of ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07']) {
      const check = await app.inject({
        method: 'POST',
        url: `/v1/client/trades/${tradeId}/catalogue/checks`,
        headers: auth(importer.token),
        payload: { check_id: checkId, status: 'passed', note: 'Checked against the signed set.' },
      });
      expect(check.statusCode).toBe(200);
    }

    const importerSigned = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/catalogue/sign`,
      headers: auth(importer.token),
      payload: {},
    });
    expect(importerSigned.statusCode).toBe(200);
    expect(importerSigned.json().catalogue.schedule.locked_at).toBeNull();
    expect(importerSigned.json().catalogue.schedule.importer_signed_at).toBeTruthy();

    const exporterSigned = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/catalogue/sign`,
      headers: auth(exporter.token),
      payload: {},
    });
    expect(exporterSigned.statusCode).toBe(200);
    const locked = exporterSigned.json().catalogue;
    expect(locked.schedule.locked_at).toBeTruthy();
    const gateId = locked.schedule.gates[0].id as string;
    const otherGateId = locked.schedule.gates[1].id as string;

    const before = await getPool().query('SELECT COUNT(*)::int AS count FROM safe_proposals');
    const objection = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/catalogue/gates/${gateId}/objection`,
      headers: auth(exporter.token),
      payload: { note: 'The warehouse receipt quantity does not match the contract.' },
    });
    expect(objection.statusCode).toBe(200);
    expect(objection.json().catalogue.schedule.gates[0].objection_note).toContain('warehouse receipt');
    expect(objection.json().catalogue.schedule.gates[0].record_notice).toBe('This record is not a transfer.');
    const after = await getPool().query('SELECT COUNT(*)::int AS count FROM safe_proposals');
    expect(after.rows[0].count).toBe(before.rows[0].count);
    const signers = await getPool().query('SELECT COUNT(*)::int AS count FROM trade_safe_signers');
    expect(signers.rows[0].count).toBe(0);

    const direction = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/catalogue/gates/${otherGateId}/direction`,
      headers: auth(importer.token),
      payload: { direction: 'hold', note: 'Hold the disputed lot.', usd_cents: '500' },
    });
    expect(direction.statusCode).toBe(200);
    const still = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: { authorization: `Bearer ${importer.token}` },
    });
    const stillBody = still.json().trade;
    expect(stillBody.usd_cents).toBe('18600000');
    expect(stillBody.proposals).toEqual([]);
    expect(stillBody.catalogue.legs[1].usd_cents).toBe('25000000');

    const revised = await app.inject({
      method: 'PUT',
      url: `/v1/client/trades/${tradeId}/catalogue`,
      headers: auth(importer.token),
      payload: {
        template: 'C',
        custody_route: 'regulated_stablecoin',
        custody_holder: 'Named custodian, revised',
        financed: false,
        include_conditional: true,
        modules: TEMPLATE_MODULES.C,
        arbiter_name: 'Independent arbiter',
        arbiter_email: 'arbiter@example.com',
        legs: [
          { position: 1, goods: 'Sulphur', usd_cents: '100', quantity: '1 MT', incoterm: 'FOB', load_port: 'Load', discharge_port: 'Store' },
          { position: 2, goods: 'Sulphur', usd_cents: '25000000', quantity: '1 MT', incoterm: 'CFR', load_port: 'Store', discharge_port: 'Buyer port' },
        ],
      },
    });
    expect(revised.statusCode).toBe(200);
    const next = revised.json().catalogue;
    expect(next.schedule.version).toBe(2);
    expect(next.schedule.locked_at).toBeNull();
    const carried = next.schedule.gates.find((gate: { catalogue_id: string }) => gate.catalogue_id === locked.schedule.gates[0].catalogue_id);
    expect(carried.frozen).toBe(true);
    const reopened = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/catalogue/gates/${carried.id}/objection`,
      headers: auth(importer.token),
      payload: { note: 'Try to reopen the completed objection.' },
    });
    expect(reopened.statusCode).toBe(409);
  });
});
