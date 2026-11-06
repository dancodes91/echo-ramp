import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { setInvitationEmailReaderForTests } from '../../src/services/invitation-recipient.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';

const verifiedEmails = new Map<string, string[]>();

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
  verifiedEmails.clear();
  setInvitationEmailReaderForTests(async (userId) => verifiedEmails.get(userId) ?? []);
});

afterAll(async () => {
  setInvitationEmailReaderForTests(null);
  if (app) await app.close();
  await closePool();
});

describe('shared counterparty workspaces', () => {
  it('keeps an invited person off the next trade and hides the other business finance', async () => {
    const northgate = await sessionFor('northgate_owner');
    const harbour = await sessionFor('harbour_owner');
    const messageGuest = await sessionFor('coastline_guest');
    const attachGuest = await sessionFor('docs_guest');
    const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
    const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');

    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    expect(opened.statusCode).toBe(200);
    const workspaceId = opened.json().workspace.id as string;
    const harbourToken = opened.json().invitation_token as string;

    const accepted = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${harbourToken}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().status).toBe('active');

    const first = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Cocoa butter',
        usd_cents: '18600000',
        reference: 'RH-24091',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance' }],
      },
    });
    expect(first.statusCode).toBe(200);
    const firstTradeId = first.json().trade_id as string;

    const guestInvite = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'lena@example.com' },
    });
    expect(guestInvite.statusCode).toBe(200);
    expect(guestInvite.json().email_sent).toBe(false);
    const guestToken = guestInvite.json().invitation_token as string;
    verifiedEmails.set(messageGuest.userId, ['lena@example.com']);
    const guestJoined = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${guestToken}/accept`,
      headers: auth(messageGuest.token),
      payload: { terms_version_id: '00000000-0000-4000-8000-000000000000' },
    });
    expect(guestJoined.statusCode).toBe(200);
    const beforeMembershipTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${firstTradeId}`,
      headers: { authorization: `Bearer ${messageGuest.token}` },
    });
    expect(beforeMembershipTrade.statusCode).toBe(404);

    const added = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/participants`,
      headers: auth(northgate.token),
      payload: {
        user_id: messageGuest.userId,
        name: 'Lena Brandt',
        organization: 'Coastline Freight',
        access: 'view_message',
      },
    });
    expect(added.statusCode).toBe(200);
    expect(added.json().participant.can_sign_terms).toBe(false);
    expect(added.json().participant.can_sign_safe).toBe(false);

    const attachInvite = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'ama@example.com' },
    });
    const attachToken = attachInvite.json().invitation_token as string;
    verifiedEmails.set(attachGuest.userId, ['ama@example.com']);
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${attachToken}/accept`,
      headers: auth(attachGuest.token),
      payload: { terms_version_id: '00000000-0000-4000-8000-000000000000' },
    });
    const attachAdded = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/participants`,
      headers: auth(northgate.token),
      payload: {
        user_id: attachGuest.userId,
        name: 'Ama Mensah',
        organization: 'Harbour Export Co.',
        access: 'view_message_attach',
      },
    });
    expect(attachAdded.json().participant.can_sign_terms).toBe(false);

    const second = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Sesame seed',
        usd_cents: '9600000',
        reference: 'RH-24088',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Order agreed', usd_cents: '9600000', evidence_kind: 'acceptance' }],
      },
    });
    const secondTradeId = second.json().trade_id as string;

    const guestList = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: { authorization: `Bearer ${messageGuest.token}` },
    });
    expect(guestList.statusCode).toBe(200);
    expect(guestList.json().trades.map((trade: { id: string }) => trade.id)).toEqual([firstTradeId]);
    expect(guestList.json().trades[0].your_role).toBe('guest');
    expect(JSON.stringify(guestList.json())).not.toMatch(/tenor_days|advance_cents|private_finance|"bridge"|"factoring"/);

    const hidden = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${secondTradeId}`,
      headers: { authorization: `Bearer ${messageGuest.token}` },
    });
    expect(hidden.statusCode).toBe(404);

    const posted = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/messages`,
      headers: auth(messageGuest.token),
      payload: { body: 'The booking copy is ready.' },
    });
    expect(posted.statusCode).toBe(200);

    const deniedAttach = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/documents`,
      headers: auth(messageGuest.token),
      payload: { name: 'booking.pdf', media_type: 'application/pdf', size_bytes: 1200, milestone_id: null },
    });
    expect(deniedAttach.statusCode).toBe(403);

    const tradeView = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${firstTradeId}`,
      headers: { authorization: `Bearer ${attachGuest.token}` },
    });
    const milestoneId = tradeView.json().trade.milestones[0].id as string;
    const attached = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/documents`,
      headers: auth(attachGuest.token),
      payload: { name: 'booking.pdf', media_type: 'application/pdf', size_bytes: 1200, milestone_id: milestoneId },
    });
    expect(attached.statusCode).toBe(200);
    expect(attached.json().milestone_id).toBe(milestoneId);

    const messageSign = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/signatures`,
      headers: auth(messageGuest.token),
      payload: { terms_version_id: '00000000-0000-4000-8000-000000000000' },
    });
    const attachSign = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/signatures`,
      headers: auth(attachGuest.token),
      payload: { terms_version_id: '00000000-0000-4000-8000-000000000000' },
    });
    expect(messageSign.statusCode).toBe(403);
    expect(attachSign.statusCode).toBe(403);

    const recorded = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/private-finance`,
      headers: auth(northgate.token),
      payload: { account_id: northgateId, kind: 'bridge', payload: { tenor_days: 60 } },
    });
    expect(recorded.statusCode).toBe(200);

    const importerView = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${firstTradeId}`,
      headers: { authorization: `Bearer ${northgate.token}` },
    });
    const exporterView = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${firstTradeId}`,
      headers: { authorization: `Bearer ${harbour.token}` },
    });
    const guestView = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${firstTradeId}`,
      headers: { authorization: `Bearer ${messageGuest.token}` },
    });
    expect(importerView.json().trade.finance.payload.tenor_days).toBe(60);
    expect(exporterView.json().trade.finance).toBeNull();
    expect(guestView.json().trade.finance).toBeNull();
    expect(JSON.stringify(exporterView.json())).not.toMatch(/tenor_days/);
    expect(JSON.stringify(guestView.json())).not.toMatch(/tenor_days/);
    expect(guestView.json().trade.messages.map((message: { body: string }) => message.body)).toContain('The booking copy is ready.');
    expect(guestView.json().trade.documents.map((document: { name: string }) => document.name)).toContain('booking.pdf');

    const currentTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${firstTradeId}`,
      headers: auth(northgate.token),
    });
    const versionId = currentTrade.json().trade.terms_versions[0].id as string;

    const importerSigned = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versionId },
    });
    expect(importerSigned.statusCode).toBe(200);
    expect(importerSigned.json().escrow_status).toBe('agreed');

    const exporterSigned = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${firstTradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: versionId },
    });
    expect(exporterSigned.statusCode).toBe(200);
    expect(exporterSigned.json()).toMatchObject({
      commercial_phase: 'terms_locked',
      escrow_status: 'awaiting_funds',
    });
    expect(exporterSigned.json().escrow_status).not.toBe('released');

    const listed = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: { authorization: `Bearer ${northgate.token}` },
    });
    const listedTrade = listed.json().trades.find((trade: { id: string }) => trade.id === firstTradeId);
    expect(listedTrade.importer_signed_at).toEqual(expect.any(String));
    expect(listedTrade.exporter_signed_at).toEqual(expect.any(String));
    expect(listedTrade.escrow_status).toBe('awaiting_funds');
    expect(JSON.stringify(listed.json())).not.toMatch(/tenor_days|advance_cents|private_finance/);
  });
});
