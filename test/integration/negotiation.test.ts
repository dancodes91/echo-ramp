import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { safesRepo } from '../../src/db/repositories/safes.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { requireToken } from '../../src/lib/tokens.js';
import { setInvitationEmailReaderForTests } from '../../src/services/invitation-recipient.js';
import { tradeSettlementService } from '../../src/services/trade-settlement.service.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';

const verifiedEmails = new Map<string, string[]>();

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  await getPool().query(`
    TRUNCATE
      trade_escrow_transfers,
      trade_ramp_records,
      trade_safe_signers,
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

async function businessFor(userId: string, name: string, options?: { kyb?: boolean }) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/accounts',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { owner_user_id: userId, type: 'business', display_name: name },
  });
  expect(response.statusCode).toBe(201);
  const accountId = (response.json() as { account_id: string }).account_id;
  if (options?.kyb !== false) {
    await markBusinessKybVerified(accountId, userId);
  }
  return accountId;
}

function auth(token: string) {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'idempotency-key': randomUUID(),
  };
}

async function proposalCount(): Promise<string> {
  const result = await getPool().query<{ count: string }>('SELECT COUNT(*)::text AS count FROM safe_proposals');
  return result.rows[0]?.count ?? '0';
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

describe('trade negotiation between two businesses', () => {
  it('keeps invitations single-use and refuses unauthorized membership or trade access', async () => {
    const northgate = await sessionFor('northgate_owner');
    const harbour = await sessionFor('harbour_owner');
    const outsider = await sessionFor('outsider_owner');
    const viewer = await sessionFor('northgate_viewer');
    const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
    const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');
    const outsiderId = await businessFor(outsider.userId, 'Other Goods Ltd');
    const granted = await app.inject({
      method: 'POST',
      url: `/v1/server/accounts/${northgateId}/access`,
      headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
      payload: { user_id: viewer.userId, role: 'viewer' },
    });
    expect(granted.statusCode).toBe(201);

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
    const second = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${harbourToken}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    expect(second.statusCode).toBe(400);
    expect(second.json().error_code).toBe('invitation_unavailable');

    const expiring = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'expire@example.com' },
    });
    expect(expiring.statusCode).toBe(200);
    await getPool().query('UPDATE workspace_invitations SET expires_at = NOW() - INTERVAL \'1 day\' WHERE id = $1', [
      expiring.json().invitation_id,
    ]);
    const expired = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${expiring.json().invitation_token}/accept`,
      headers: auth(outsider.token),
      payload: {},
    });
    expect(expired.statusCode).toBe(400);
    expect(expired.json().error_code).toBe('invitation_unavailable');

    const revocable = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'revoke@example.com' },
    });
    const revoked = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations/${revocable.json().invitation_id}/revoke`,
      headers: auth(northgate.token),
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);
    const revokedAccept = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${revocable.json().invitation_token}/accept`,
      headers: auth(outsider.token),
      payload: {},
    });
    expect(revokedAccept.statusCode).toBe(400);

    const memberInvite = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'outsider@example.com' },
    });
    verifiedEmails.set(outsider.userId, ['outsider@example.com']);
    const memberJoined = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${memberInvite.json().invitation_token}/accept`,
      headers: auth(outsider.token),
      payload: { account_id: outsiderId },
    });
    expect(memberJoined.statusCode).toBe(200);
    const membership = await app.inject({
      method: 'GET',
      url: '/v1/client/workspaces',
      headers: auth(outsider.token),
    });
    const joined = membership.json().workspaces.find((workspace: { id: string }) => workspace.id === workspaceId);
    expect(joined.counterparty_account_id).toBe(harbourId);
    const claimed = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/association`,
      headers: auth(outsider.token),
      payload: { account_id: outsiderId },
    });
    expect(claimed.statusCode).toBe(403);
    expect(claimed.json().error_code).toBe('business_association_denied');

    const trade = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Cocoa butter',
        usd_cents: '18600000',
        reference: 'RH-24100',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [{ title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance' }],
      },
    });
    expect(trade.statusCode).toBe(200);
    const tradeId = trade.json().trade_id as string;
    const hidden = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(outsider.token),
    });
    expect(hidden.statusCode).toBe(404);
    const missing = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${randomUUID()}`,
      headers: auth(northgate.token),
    });
    expect(missing.statusCode).toBe(404);

    const other = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: outsiderId },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${other.json().invitation_token}/accept`,
      headers: auth(outsider.token),
      payload: { account_id: outsiderId },
    });
    const privateTrade = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${other.json().workspace.id}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Sesame',
        usd_cents: '100',
        reference: 'RH-24101',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Order agreed', usd_cents: '100', evidence_kind: 'acceptance' }],
      },
    });
    const stolen = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${privateTrade.json().trade_id}`,
      headers: auth(harbour.token),
    });
    expect(stolen.statusCode).toBe(404);

    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/participants`,
      headers: auth(northgate.token),
      payload: {
        user_id: outsider.userId,
        name: 'Outside Guest',
        organization: 'Other Goods Ltd',
        access: 'view_message',
      },
    });
    const guestFinance = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/private-finance`,
      headers: auth(outsider.token),
      payload: { account_id: outsiderId, kind: 'bridge', payload: { tenor_days: 30 } },
    });
    expect(guestFinance.statusCode).toBe(403);
    const guestRead = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(outsider.token),
    });
    expect(guestRead.json().trade.finance).toBeNull();
    expect(JSON.stringify(guestRead.json())).not.toMatch(/tenor_days|advance_cents|private_finance|"bridge"|"factoring"/);

    const openedTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    const versionId = openedTrade.json().trade.terms_versions[0].id as string;
    const viewerSign = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(viewer.token),
      payload: { terms_version_id: versionId },
    });
    expect(viewerSign.statusCode).toBe(403);
    const guestSign = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(outsider.token),
      payload: { terms_version_id: versionId },
    });
    expect(guestSign.statusCode).toBe(403);
  });

  it('versions terms, locks them with both commercial signatures, and leaves Safe proposals unchanged', async () => {
    const northgate = await sessionFor('northgate_owner');
    const harbour = await sessionFor('harbour_owner');
    const external = await sessionFor('external_owner');
    const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
    const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');
    const externalId = await businessFor(external.userId, 'External Mill Ltd');

    const emailed = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_email: 'external@example.com' },
    });
    const emailToken = emailed.json().invitation_token as string;
    const emailWorkspace = emailed.json().workspace.id as string;
    verifiedEmails.set(external.userId, ['external@example.com']);
    expect((await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${emailToken}/accept`,
      headers: auth(external.token),
      payload: { account_id: externalId },
    })).statusCode).toBe(200);
    const beforeAssociation = await app.inject({
      method: 'GET',
      url: '/v1/client/workspaces',
      headers: auth(external.token),
    });
    expect(beforeAssociation.json().workspaces.find((workspace: { id: string }) => workspace.id === emailWorkspace).counterparty_account_id).toBeNull();
    const associated = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${emailWorkspace}/association`,
      headers: auth(external.token),
      payload: { account_id: externalId },
    });
    expect(associated.statusCode).toBe(200);
    expect(associated.json().counterparty_account_id).toBe(externalId);

    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    const workspaceId = opened.json().workspace.id as string;
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${opened.json().invitation_token}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Cocoa butter',
        usd_cents: '18600000',
        reference: 'RH-24102',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [
          { title: 'Shipment', usd_cents: '10000000', evidence_kind: 'bill_of_lading' },
          { title: 'Acceptance', usd_cents: '8600000', evidence_kind: 'acceptance' },
        ],
      },
    });
    expect(created.statusCode).toBe(200);
    const tradeId = created.json().trade_id as string;
    const chat = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/messages`,
      headers: auth(harbour.token),
      payload: { body: 'The shipment window works for us.' },
    });
    expect(chat.statusCode).toBe(200);

    const firstRead = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    const firstVersion = firstRead.json().trade.terms_versions[0];
    const importerSigned = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: firstVersion.id },
    });
    expect(importerSigned.statusCode).toBe(200);
    expect(importerSigned.json().effective).toBe(false);
    expect(importerSigned.json().body_sha256).toBe(firstVersion.body_sha256);

    const revised = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/terms`,
      headers: auth(harbour.token),
      payload: {
        note: 'Split the evidence window',
        goods: 'Cocoa butter',
        usd_cents: '18600000',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [
          { title: 'Shipment', usd_cents: '10000000', evidence_kind: 'bill_of_lading', dispute_window_days: 14 },
          { title: 'Acceptance', usd_cents: '8600000', evidence_kind: 'acceptance', dispute_window_days: 7 },
        ],
      },
    });
    expect(revised.statusCode).toBe(200);
    expect(revised.json().version).toBe(2);
    const afterRevision = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    const versions = afterRevision.json().trade.terms_versions;
    expect(versions[0].importer_signed_at).toEqual(expect.any(String));
    expect(versions[0].exporter_signed_at).toBeNull();
    expect(versions[1].importer_signed_at).toBeNull();
    expect(versions[1].exporter_signed_at).toBeNull();
    expect(versions[1].body_sha256).not.toBe(versions[0].body_sha256);
    const reused = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versions[0].id },
    });
    expect(reused.statusCode).toBe(409);

    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versions[1].id },
    });
    const locked = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: versions[1].id },
    });
    expect(locked.statusCode).toBe(200);
    expect(locked.json().escrow_status).toBe('awaiting_funds');
    expect(locked.json().effective).toBe(true);
    const lockedRead = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(harbour.token),
    });
    expect(lockedRead.json().trade.effective_terms_version_id).toBe(versions[1].id);
    expect(lockedRead.json().trade.terms_versions[1].locked_at).toEqual(expect.any(String));
    await expect(getPool().query(
      'UPDATE trade_terms_versions SET body = body || \'{"goods":"changed"}\'::jsonb WHERE id = $1',
      [versions[1].id],
    )).rejects.toThrow(/immutable/);

    const earlyDeploy = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/safe`,
      headers: auth(northgate.token),
      payload: {},
    });
    expect(earlyDeploy.statusCode).toBe(400);
    expect(earlyDeploy.json().error_code).toBe('signers_required');

    const recorded = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/funding-record`,
      headers: auth(northgate.token),
      payload: { amount_cents: '18600000' },
    });
    expect(recorded.statusCode).toBe(200);
    expect(recorded.json().escrow_status).toBe('awaiting_funds');
    expect(recorded.json().on_chain).toBe(false);
    const token = requireToken('eip155:11155111', 'USDC');
    const safeAddress = '0x4444444444444444444444444444444444444444';
    const safeInsert = await getPool().query<{ id: string }>(
      `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status, trade_id)
       VALUES ('trade', $1, 'eip155:11155111', '5', $2, 2, $3::jsonb, 'deployed', $4)
       RETURNING id`,
      [northgateId, safeAddress, JSON.stringify([
        '0x1111111111111111111111111111111111111111',
        '0x2222222222222222222222222222222222222222',
        '0x3333333333333333333333333333333333333333',
      ]), tradeId],
    );
    await getPool().query(
      `INSERT INTO trade_safe_signers (trade_id, terms_version_id, safe_id, importer_owner, exporter_owner, third_owner)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        tradeId,
        versions[1].id,
        safeInsert.rows[0].id,
        '0x1111111111111111111111111111111111111111',
        '0x2222222222222222222222222222222222222222',
        '0x3333333333333333333333333333333333333333',
      ],
    );
    await getPool().query(
      `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status)
       VALUES ('treasury', $1, 'eip155:11155111', '6', '0x5555555555555555555555555555555555555555', 2, $2::jsonb, 'deployed')`,
      [northgateId, JSON.stringify([
        '0x1111111111111111111111111111111111111111',
        '0x2222222222222222222222222222222222222222',
        '0x3333333333333333333333333333333333333333',
      ])],
    );
    const proposalInsert = await getPool().query<{ id: string }>(
      `INSERT INTO safe_proposals (
         safe_id, kind, chain, token_address, token_symbol, recipient, amount_base, decimals,
         nonce, safe_tx_hash, status, safe_tx, trade_id, terms_version_id
       ) VALUES ($1, 'funding', 'eip155:11155111', $2, 'USDC', $3, $4, 6, 0, $5, 'confirmed', '{}'::jsonb, $6, $7)
       RETURNING id`,
      [
        safeInsert.rows[0].id,
        token.address,
        safeAddress,
        (18600000n * 10_000n).toString(),
        `0x${'ab'.repeat(32)}`,
        tradeId,
        versions[1].id,
      ],
    );
    const confirmed = await safesRepo.findProposal(proposalInsert.rows[0].id);
    if (!confirmed) throw new Error('confirmed proposal missing');
    const proof = {
      proposal: confirmed,
      txHash: `0x${'cd'.repeat(32)}`,
      logIndex: 4,
      fromAddress: '0x5555555555555555555555555555555555555555',
    };
    await tradeSettlementService.applyVerifiedTransfer({ ...proof, confirmationsMet: false });
    const beforeProof = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    expect(beforeProof.json().trade.escrow_status).toBe('awaiting_funds');
    expect(beforeProof.json().trade.confirmed_funded_cents).toBe('0');
    await tradeSettlementService.applyVerifiedTransfer({ ...proof, confirmationsMet: true });
    await tradeSettlementService.applyVerifiedTransfer({ ...proof, confirmationsMet: true });
    await getPool().query('UPDATE trade_safe_signers SET safe_id = NULL WHERE trade_id = $1', [tradeId]);
    const afterChain = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    expect(afterChain.json().trade.escrow_status).toBe('funded');
    expect(afterChain.json().trade.escrow_on_chain).toBe(true);
    expect(afterChain.json().trade.confirmed_funded_cents).toBe('18600000');
    const amendment = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/terms`,
      headers: auth(harbour.token),
      payload: {
        note: 'Revise the goods description',
        goods: 'Cocoa butter, revised',
        usd_cents: '18600000',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [
          { title: 'Shipment', usd_cents: '10000000', evidence_kind: 'bill_of_lading', dispute_window_days: 14 },
          { title: 'Acceptance', usd_cents: '8600000', evidence_kind: 'acceptance', dispute_window_days: 7 },
        ],
      },
    });
    expect(amendment.statusCode).toBe(200);
    const oneSided = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: amendment.json().terms_version_id },
    });
    expect(oneSided.statusCode).toBe(200);
    expect(oneSided.json().effective).toBe(false);
    const stillFunded = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    expect(stillFunded.json().trade.goods).toBe('Cocoa butter');
    expect(String(stillFunded.json().trade.usd_cents).split('.')[0]).toBe('18600000');
    expect(stillFunded.json().trade.effective_terms_version_id).toBe(versions[1].id);
    expect(stillFunded.json().trade.escrow_status).toBe('funded');

    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: amendment.json().terms_version_id },
    });
    const adopted = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(harbour.token),
    });
    expect(adopted.json().trade.effective_terms_version_id).toBe(amendment.json().terms_version_id);
    expect(adopted.json().trade.goods).toBe('Cocoa butter, revised');
    expect(adopted.json().trade.escrow_status).toBe('funded');
    expect(adopted.json().trade.terms_versions[1].locked_at).toEqual(expect.any(String));

    const tooSmall = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/terms`,
      headers: auth(harbour.token),
      payload: {
        note: 'Reduce the contract below recorded funding',
        goods: 'Cocoa butter',
        usd_cents: '18000000',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [
          { title: 'Shipment', usd_cents: '10000000', evidence_kind: 'bill_of_lading', dispute_window_days: 14 },
          { title: 'Acceptance', usd_cents: '8000000', evidence_kind: 'acceptance', dispute_window_days: 7 },
        ],
      },
    });
    expect(tooSmall.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: tooSmall.json().terms_version_id },
    });
    const rejected = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: tooSmall.json().terms_version_id },
    });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error_code).toBe('terms_below_funding');
    const unchanged = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    expect(unchanged.json().trade.effective_terms_version_id).toBe(amendment.json().terms_version_id);
    expect(unchanged.json().trade.goods).toBe('Cocoa butter, revised');

    const signers = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/safe-signers`,
      headers: auth(northgate.token),
      payload: {
        owners: [
          '0x1111111111111111111111111111111111111111',
          '0x2222222222222222222222222222222222222222',
          '0x3333333333333333333333333333333333333333',
        ],
      },
    });
    expect(signers.statusCode).toBe(200);
    const proposalsBeforeDeploy = await proposalCount();
    const safesBeforeDeploy = await getPool().query<{ count: string }>('SELECT COUNT(*)::text AS count FROM safes');
    const deploy = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/safe`,
      headers: auth(northgate.token),
      payload: {},
    });
    if (!config.ETHEREUM_SEPOLIA_RPC_URL) {
      expect(deploy.statusCode).toBe(500);
      expect(deploy.json().error_code).toBe('configuration_error');
      const safes = await getPool().query<{ count: string }>('SELECT COUNT(*)::text AS count FROM safes');
      expect(safes.rows[0]?.count).toBe(safesBeforeDeploy.rows[0]?.count);
    }
    expect(await proposalCount()).toBe(proposalsBeforeDeploy);
  });

  it('separates recorded funding from escrow and rechecks Safe proposals', async () => {
    const northgate = await sessionFor('northgate_phase5');
    const harbour = await sessionFor('harbour_phase5');
    const guest = await sessionFor('guest_phase5');
    const arbitrator = await sessionFor('arbitrator_phase5');
    const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
    const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');
    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    const workspaceId = opened.json().workspace.id as string;
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${opened.json().invitation_token}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Cocoa butter',
        usd_cents: '100000',
        reference: 'RH-24110',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Shipment', usd_cents: '100000', evidence_kind: 'shipment' }],
      },
    });
    const tradeId = created.json().trade_id as string;
    const detail = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(northgate.token) });
    const versionId = detail.json().trade.terms_versions[0].id as string;
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versionId },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: versionId },
    });
    const recorded = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/funding-record`,
      headers: auth(northgate.token),
      payload: { amount_cents: '100000' },
    });
    expect(recorded.json().on_chain).toBe(false);
    expect(recorded.json().escrow_status).toBe('awaiting_funds');

    const owners = [
      '0x1111111111111111111111111111111111111111',
      '0x2222222222222222222222222222222222222222',
      '0x3333333333333333333333333333333333333333',
    ];
    const tradeSafe = await getPool().query<{ id: string }>(
      `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status, trade_id)
       VALUES ('trade', $1, 'eip155:11155111', '9', '0x4444444444444444444444444444444444444444', 2, $2::jsonb, 'deployed', $3)
       RETURNING id`,
      [northgateId, JSON.stringify(owners), tradeId],
    );
    await getPool().query(
      `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status)
       VALUES ('treasury', $1, 'eip155:11155111', '10', '0x5555555555555555555555555555555555555555', 2, $2::jsonb, 'deployed')`,
      [northgateId, JSON.stringify(owners)],
    );
    await getPool().query(
      `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status)
       VALUES ('treasury', $1, 'eip155:11155111', '11', '0x6666666666666666666666666666666666666666', 2, $2::jsonb, 'deployed')`,
      [harbourId, JSON.stringify(owners)],
    );
    await getPool().query(
      `INSERT INTO trade_safe_signers (trade_id, terms_version_id, safe_id, importer_owner, exporter_owner, third_owner)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tradeId, versionId, tradeSafe.rows[0].id, owners[0], owners[1], owners[2]],
    );
    const milestoneId = detail.json().trade.milestones[0].id as string;
    const release = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/settlement-proposals`,
      headers: auth(northgate.token),
      payload: { kind: 'release', milestone_id: milestoneId },
    });
    expect(release.statusCode).toBe(409);
    expect(release.json().error_code).toBe('escrow_not_confirmed');
    const stillWaiting = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(harbour.token) });
    expect(stillWaiting.json().trade.escrow_status).toBe('awaiting_funds');

    const revision = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/terms`,
      headers: auth(harbour.token),
      payload: {
        note: 'A later version that is not effective',
        goods: 'Cocoa butter',
        usd_cents: '100000',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Shipment', usd_cents: '100000', evidence_kind: 'shipment', dispute_window_days: 14 }],
      },
    });
    expect(revision.statusCode).toBe(200);
    const stale = await getPool().query<{ id: string }>(
      `INSERT INTO safe_proposals (
         safe_id, kind, chain, token_address, token_symbol, recipient, amount_base, decimals,
         nonce, safe_tx_hash, status, safe_tx, signatures, trade_id, terms_version_id, milestone_id
       ) VALUES ($1, 'release', 'eip155:11155111', $2, 'USDC', $3, $4, 6, 1, $5, 'proposed', '{}'::jsonb, '[]'::jsonb, $6, $7, $8)
       RETURNING id`,
      [
        tradeSafe.rows[0].id,
        requireToken('eip155:11155111', 'USDC').address,
        '0x6666666666666666666666666666666666666666',
        (100000n * 10_000n).toString(),
        `0x${'cd'.repeat(32)}`,
        tradeId,
        revision.json().terms_version_id,
        milestoneId,
      ],
    );
    const signed = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${northgateId}/safes/${tradeSafe.rows[0].id}/proposals/${stale.rows[0].id}/signatures`,
      headers: auth(northgate.token),
      payload: { signature: `0x${'ab'.repeat(65)}` },
    });
    expect(signed.statusCode).toBe(400);
    expect(signed.json().error_code).toBe('validation_error');
    const stored = await safesRepo.findProposal(stale.rows[0].id);
    expect(stored?.status).toBe('invalidated');
    expect(stored?.signatures).toEqual([]);
    const afterStale = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(northgate.token) });
    expect(afterStale.json().trade.escrow_status).toBe('awaiting_funds');

    const importerTreasury = await getPool().query<{ id: string }>(
      `SELECT id FROM safes WHERE account_id = $1 AND kind = 'treasury'`,
      [northgateId],
    );
    const fundingProof = await getPool().query<{ id: string }>(
      `INSERT INTO safe_proposals (
         safe_id, kind, chain, token_address, token_symbol, recipient, amount_base, decimals,
         nonce, safe_tx_hash, status, safe_tx, trade_id, terms_version_id
       ) VALUES ($1, 'funding', 'eip155:11155111', $2, 'USDC', $3, $4, 6, 4, $5, 'replaced', '{}'::jsonb, $6, $7)
       RETURNING id`,
      [
        importerTreasury.rows[0].id,
        requireToken('eip155:11155111', 'USDC').address,
        '0x4444444444444444444444444444444444444444',
        (100000n * 10_000n).toString(),
        `0x${'ef'.repeat(32)}`,
        tradeId,
        versionId,
      ],
    );
    const fundingProposal = await safesRepo.findProposal(fundingProof.rows[0].id);
    if (!fundingProposal) throw new Error('funding proposal missing');
    const fundingLog = {
      proposal: fundingProposal,
      txHash: `0x${'12'.repeat(32)}`,
      logIndex: 7,
      fromAddress: '0x5555555555555555555555555555555555555555',
    };
    await tradeSettlementService.applyVerifiedTransfer({ ...fundingLog, confirmationsMet: false });
    const stillOpen = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(harbour.token) });
    expect(stillOpen.json().trade.escrow_status).toBe('awaiting_funds');
    expect(stillOpen.json().trade.milestones[0].task_status).toBe('open');
    await tradeSettlementService.applyVerifiedTransfer({ ...fundingLog, confirmationsMet: true });
    await tradeSettlementService.applyVerifiedTransfer({ ...fundingLog, confirmationsMet: true });
    await tradeSettlementService.applyVerifiedTransfer({
      ...fundingLog,
      logIndex: 8,
      confirmationsMet: true,
    });
    const excess = await getPool().query<{ effect: string; cents: string; flagged: boolean }>(
      `SELECT effect, usd_cents::text AS cents, reconciliation_required AS flagged
       FROM trade_escrow_transfers
       WHERE trade_id = $1 AND log_index = 8`,
      [tradeId],
    );
    expect(excess.rows[0]).toEqual({ effect: 'unmatched', cents: '0', flagged: true });
    const fundedOnce = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(northgate.token) });
    expect(fundedOnce.json().trade.escrow_status).toBe('funded');
    expect(fundedOnce.json().trade.confirmed_funded_cents).toBe('100000');
    expect(fundedOnce.json().trade.milestones[0].task_status).toBe('open');

    const signedRelease = await getPool().query<{ id: string }>(
      `INSERT INTO safe_proposals (
         safe_id, kind, chain, token_address, token_symbol, recipient, amount_base, decimals,
         nonce, safe_tx_hash, status, safe_tx, signatures, trade_id, terms_version_id, milestone_id
       ) VALUES ($1, 'release', 'eip155:11155111', $2, 'USDC', $3, $4, 6, 5, $5, 'signed', '{}'::jsonb, '[]'::jsonb, $6, $7, $8)
       RETURNING id`,
      [
        tradeSafe.rows[0].id,
        requireToken('eip155:11155111', 'USDC').address,
        '0x6666666666666666666666666666666666666666',
        (100000n * 10_000n).toString(),
        `0x${'13'.repeat(32)}`,
        tradeId,
        versionId,
        milestoneId,
      ],
    );
    const signedReleaseRow = await safesRepo.findProposal(signedRelease.rows[0].id);
    if (!signedReleaseRow) throw new Error('signed release missing');
    await tradeSettlementService.applyVerifiedTransfer({
      proposal: signedReleaseRow,
      txHash: `0x${'14'.repeat(32)}`,
      logIndex: 9,
      fromAddress: '0x4444444444444444444444444444444444444444',
      confirmationsMet: true,
    });
    await getPool().query(`UPDATE safe_proposals SET status = 'invalidated' WHERE id = $1`, [signedRelease.rows[0].id]);
    const reservedRelease = await getPool().query(
      `INSERT INTO safe_proposals (
         safe_id, kind, chain, token_address, token_symbol, recipient, amount_base, decimals,
         nonce, safe_tx_hash, status, safe_tx, signatures, trade_id, terms_version_id, milestone_id
       ) VALUES ($1, 'release', 'eip155:11155111', $2, 'USDC', $3, $4, 6, 6, $5, 'proposed', '{}'::jsonb, '[]'::jsonb, $6, $7, $8)`,
      [
        tradeSafe.rows[0].id,
        requireToken('eip155:11155111', 'USDC').address,
        '0x6666666666666666666666666666666666666666',
        (100000n * 10_000n).toString(),
        `0x${'15'.repeat(32)}`,
        tradeId,
        versionId,
        milestoneId,
      ],
    );
    expect(reservedRelease.rowCount).toBe(1);
    const overlap = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/settlement-proposals`,
      headers: auth(northgate.token),
      payload: { kind: 'release', milestone_id: milestoneId },
    });
    expect(overlap.statusCode).toBe(409);
    expect(overlap.json().error_code).toBe('escrow_reserved');
    const notReleased = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(harbour.token) });
    expect(notReleased.json().trade.milestones[0].task_status).toBe('open');
    expect(notReleased.json().trade.escrow_status).toBe('funded');

    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/participants`,
      headers: auth(northgate.token),
      payload: { user_id: guest.userId, name: 'Guest', organization: 'Guest Co', access: 'view_message' },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/private-finance`,
      headers: auth(northgate.token),
      payload: { account_id: northgateId, kind: 'factoring', payload: { advance_cents: '10' } },
    });
    const noted = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/messages`,
      headers: auth(harbour.token),
      payload: { body: 'The shipment note is in the shared record.' },
    });
    expect(noted.statusCode).toBe(200);
    const filed = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/documents`,
      headers: auth(northgate.token),
      payload: { name: 'bill.pdf', media_type: 'application/pdf', size_bytes: 1200, milestone_id: milestoneId },
    });
    expect(filed.statusCode).toBe(200);
    const importerView = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(northgate.token) });
    const exporterView = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(harbour.token) });
    const guestView = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(guest.token) });
    expect(importerView.json().trade.your_role).toBe('importer');
    expect(exporterView.json().trade.your_role).toBe('exporter');
    expect(guestView.json().trade.your_role).toBe('guest');
    expect(importerView.json().trade.finance).toEqual({ kind: 'factoring', payload: { advance_cents: '10' } });
    expect(exporterView.json().trade.finance).toBeNull();
    expect(guestView.json().trade.finance).toBeNull();
    for (const view of [importerView, exporterView, guestView]) {
      expect(view.json().trade.messages.some((message: { body: string }) => message.body.includes('shipment note'))).toBe(true);
      expect(view.json().trade.documents.some((document: { name: string }) => document.name === 'bill.pdf')).toBe(true);
      expect(view.json().trade.milestones[0].task_status).toBe('open');
    }
    expect(JSON.stringify({ ...guestView.json().trade, finance: null })).not.toMatch(/advance_cents|tenor_days|"factoring"|"bridge"|private_finance/);

    const disputed = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/disputes`,
      headers: auth(harbour.token),
      payload: { reason: 'The shipment does not match the locked terms.' },
    });
    expect(disputed.statusCode).toBe(200);
    const oneLift = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/freeze-lift`,
      headers: auth(harbour.token),
    });
    expect(oneLift.json().frozen).toBe(true);
    const frozenRelease = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/settlement-proposals`,
      headers: auth(northgate.token),
      payload: { kind: 'refund', milestone_id: milestoneId },
    });
    expect(frozenRelease.statusCode).toBe(409);
    expect(frozenRelease.json().error_code).toBe('trade_frozen');
    const both = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/freeze-lift`,
      headers: auth(northgate.token),
    });
    expect(both.json().frozen).toBe(false);

    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/disputes`,
      headers: auth(northgate.token),
      payload: { reason: 'Open the question for the arbitrator.' },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/arbitrator`,
      headers: auth(northgate.token),
      payload: { user_id: arbitrator.userId },
    });
    const named = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/arbitrator`,
      headers: auth(harbour.token),
      payload: { user_id: arbitrator.userId },
    });
    expect(named.json().arbitrator_user_id).toBe(arbitrator.userId);
    const ruled = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/ruling`,
      headers: auth(arbitrator.token),
    });
    expect(ruled.statusCode).toBe(200);
    expect(ruled.json().frozen).toBe(false);
    const guestRuling = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(guest.token) });
    expect(JSON.stringify(guestRuling.json())).not.toMatch(/advance_cents/);
    expect(guestRuling.json().trade.escrow_status).toBe('funded');
    expect(guestRuling.json().trade.milestones[0].task_status).toBe('open');

    const ramp = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/ramp-records`,
      headers: auth(northgate.token),
      payload: { amount_cents: '100000' },
    });
    expect(ramp.statusCode).toBe(200);
    expect(ramp.json().status).toBe('unverified');
    expect(ramp.json().verified).toBe(false);
    expect(ramp.json().provider_payment).toBe(false);
    expect(ramp.json().escrow_funding).toBe(false);
    expect(ramp.json().money_movement).toBe(false);
    expect(ramp.json().on_chain).toBe(false);
    expect(ramp.json().escrow).toBe('safe');
    expect(ramp.json().capabilities.programmable_escrow).toBe('not_used');
    expect(ramp.json().capabilities.withdrawal).toBe('pending_provider_confirmation');
    const guestRamp = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/ramp-records`,
      headers: auth(guest.token),
      payload: { amount_cents: '100000' },
    });
    expect(guestRamp.statusCode).toBe(403);
    const withdrawal = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/ramp-withdrawals`,
      headers: auth(northgate.token),
    });
    expect(withdrawal.statusCode).toBe(409);
    expect(withdrawal.json().error_code).toBe('provider_pending');
    const onboarding = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/ramp-onboarding`,
      headers: auth(harbour.token),
    });
    expect(onboarding.statusCode).toBe(409);
    const nddid = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/ramp-nddid`,
      headers: auth(northgate.token),
    });
    expect(nddid.statusCode).toBe(409);
    const afterRamp = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(harbour.token) });
    expect(afterRamp.json().trade.escrow_status).toBe('funded');
    expect(afterRamp.json().trade.confirmed_funded_cents).toBe('100000');
    expect(afterRamp.json().trade.ramp_records).toEqual([
      expect.objectContaining({
        usd_cents: '100000',
        status: 'unverified',
        verified: false,
        provider_payment: false,
        escrow_funding: false,
        provider: 'n3xt',
      }),
    ]);
    expect(JSON.stringify(afterRamp.json().trade.ramp_records)).not.toMatch(/advance_cents|programmable/);
  });

  it('locks the trade so concurrent release proposals cannot reserve the same escrow', async () => {
    const northgate = await sessionFor('northgate_lock');
    const harbour = await sessionFor('harbour_lock');
    const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
    const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');
    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    const workspaceId = opened.json().workspace.id as string;
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${opened.json().invitation_token}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Cocoa butter',
        usd_cents: '120000',
        reference: 'RH-24111',
        reviewer_name: 'Mara Okonkwo',
        milestones: [
          { title: 'Shipment', usd_cents: '60000', evidence_kind: 'shipment' },
          { title: 'Acceptance', usd_cents: '60000', evidence_kind: 'acceptance' },
        ],
      },
    });
    const tradeId = created.json().trade_id as string;
    const detail = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(northgate.token) });
    const versionId = detail.json().trade.terms_versions[0].id as string;
    const milestoneIds = (detail.json().trade.milestones as { id: string }[]).map((milestone) => milestone.id);
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versionId },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: versionId },
    });
    const safe = await getPool().query<{ id: string }>(
      `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status, trade_id)
       VALUES ('trade', $1, 'eip155:11155111', '21', '0x7777777777777777777777777777777777777777', 2, $2::jsonb, 'deployed', $3)
       RETURNING id`,
      [northgateId, JSON.stringify([
        '0x1111111111111111111111111111111111111111',
        '0x2222222222222222222222222222222222222222',
        '0x3333333333333333333333333333333333333333',
      ]), tradeId],
    );
    await getPool().query(
      `UPDATE trades SET confirmed_funded_cents = 100000, escrow_status = 'funded' WHERE id = $1`,
      [tradeId],
    );
    const token = requireToken('eip155:11155111', 'USDC').address;
    const draft = (milestoneId: string, hashByte: string, nonce: number) => ({
      safeId: safe.rows[0].id,
      kind: 'release' as const,
      chain: 'eip155:11155111',
      tokenAddress: token,
      tokenSymbol: 'USDC',
      recipient: '0x6666666666666666666666666666666666666666',
      amountBase: (60000n * 10_000n).toString(),
      decimals: 6,
      nonce,
      safeTxHash: `0x${hashByte.repeat(32)}`,
      safeTx: {
        to: token,
        value: '0',
        data: '0x',
        operation: 0 as const,
        safeTxGas: '0',
        baseGas: '0',
        gasPrice: '0',
        gasToken: '0x0000000000000000000000000000000000000000',
        refundReceiver: '0x0000000000000000000000000000000000000000',
        nonce,
      },
      tradeId,
      termsVersionId: versionId,
      milestoneId,
    });
    const results = await Promise.allSettled([
      tradeSettlementService.insertReservedProposal(draft(milestoneIds[0], 'aa', 1)),
      tradeSettlementService.insertReservedProposal(draft(milestoneIds[1], 'bb', 2)),
    ]);
    const saved = results.filter((result) => result.status === 'fulfilled');
    const refused = results.filter((result) => result.status === 'rejected');
    expect(saved).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason.code).toBe('escrow_reserved');
    const open = await getPool().query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM safe_proposals
       WHERE trade_id = $1 AND kind IN ('release', 'refund') AND status = 'proposed'`,
      [tradeId],
    );
    expect(open.rows[0]?.count).toBe('1');
    const balance = await getPool().query<{ confirmed: string }>(
      'SELECT confirmed_funded_cents::text AS confirmed FROM trades WHERE id = $1',
      [tradeId],
    );
    expect(balance.rows[0]?.confirmed.split('.')[0]).toBe('100000');
  });

  it('checks invitation recipients, hides trades from mere members, and keeps previews anonymous', async () => {
    const northgate = await sessionFor('northgate_owner');
    const harbour = await sessionFor('harbour_owner');
    const viewer = await sessionFor('harbour_viewer');
    const guest = await sessionFor('workspace_guest');
    const stranger = await sessionFor('workspace_stranger');
    const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
    const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');
    await app.inject({
      method: 'POST',
      url: `/v1/server/accounts/${harbourId}/access`,
      headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
      payload: { user_id: viewer.userId, role: 'viewer' },
    });

    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    expect(opened.statusCode).toBe(200);
    const workspaceId = opened.json().workspace.id as string;
    const harbourToken = opened.json().invitation_token as string;
    const preview = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/invitations/${harbourToken}`,
      headers: auth(harbour.token),
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({
      state: 'pending',
      purpose: 'counterparty',
      inviting_business_name: 'Northgate Foods Ltd',
    });
    expect(JSON.stringify(preview.json())).not.toContain(harbourToken);
    const stillPending = await getPool().query<{ status: string }>(
      'SELECT status FROM workspace_invitations WHERE id = $1',
      [opened.json().invitation_id],
    );
    expect(stillPending.rows[0]?.status).toBe('pending');

    const viewerAccept = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${harbourToken}/accept`,
      headers: auth(viewer.token),
      payload: { account_id: harbourId },
    });
    expect(viewerAccept.statusCode).toBe(403);
    expect(viewerAccept.json().instance ?? '').not.toContain(harbourToken);
    expect((await getPool().query<{ status: string }>(
      'SELECT status FROM workspace_invitations WHERE id = $1',
      [opened.json().invitation_id],
    )).rows[0]?.status).toBe('pending');

    const accepted = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${harbourToken}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    expect(accepted.statusCode).toBe(200);
    const used = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/invitations/${harbourToken}`,
      headers: auth(stranger.token),
    });
    expect(used.statusCode).toBe(200);
    expect(used.json()).toEqual({ state: 'accepted' });
    expect(JSON.stringify(used.json())).not.toContain(harbour.userId);
    expect(JSON.stringify(used.json())).not.toMatch(/email|account/i);

    const trade = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Hidden cocoa',
        usd_cents: '250000',
        reference: 'RH-SECRET-991',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Secret milestone', usd_cents: '250000', evidence_kind: 'acceptance' }],
      },
    });
    expect(trade.statusCode).toBe(200);
    const tradeId = trade.json().trade_id as string;
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/messages`,
      headers: auth(northgate.token),
      payload: { body: 'Trade thread only' },
    });

    const guestInvite = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'guest@example.com' },
    });
    const guestToken = guestInvite.json().invitation_token as string;
    verifiedEmails.set(guest.userId, ['other@example.com']);
    const mismatched = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${guestToken}/accept`,
      headers: auth(guest.token),
      payload: {},
    });
    expect(mismatched.statusCode).toBe(403);
    expect(mismatched.json().error_code).toBe('invitation_recipient_unverified');
    verifiedEmails.set(guest.userId, []);
    const unverified = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${guestToken}/accept`,
      headers: auth(guest.token),
      payload: {},
    });
    expect(unverified.statusCode).toBe(403);
    setInvitationEmailReaderForTests(async () => {
      throw new Error('privy unavailable');
    });
    const lookupFailed = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${guestToken}/accept`,
      headers: auth(guest.token),
      payload: {},
    });
    expect(lookupFailed.statusCode).toBe(403);
    expect(lookupFailed.json().instance ?? '').not.toContain(guestToken);
    setInvitationEmailReaderForTests(async (userId) => verifiedEmails.get(userId) ?? []);
    verifiedEmails.set(stranger.userId, ['guest@example.com']);
    const wrongPerson = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${guestToken}/accept`,
      headers: auth(guest.token),
      payload: {},
    });
    expect(wrongPerson.statusCode).toBe(403);
    const membersBefore = await getPool().query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, guest.userId],
    );
    expect(membersBefore.rows[0]?.count).toBe('0');
    verifiedEmails.set(guest.userId, ['guest@example.com']);
    const guestJoined = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${guestToken}/accept`,
      headers: auth(guest.token),
      payload: {},
    });
    expect(guestJoined.statusCode).toBe(200);

    const hiddenTrades = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(guest.token),
    });
    expect(hiddenTrades.statusCode).toBe(200);
    expect(JSON.stringify(hiddenTrades.json())).not.toContain('RH-SECRET-991');
    expect(JSON.stringify(hiddenTrades.json())).not.toContain('Hidden cocoa');
    expect(JSON.stringify(hiddenTrades.json())).not.toContain('Secret milestone');
    expect(JSON.stringify(hiddenTrades.json())).not.toContain('250000');
    const hiddenTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(guest.token),
    });
    expect(hiddenTrade.statusCode).toBe(404);
    const visibleTrades = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
    });
    expect(JSON.stringify(visibleTrades.json())).toContain('RH-SECRET-991');

    const detail = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}`,
      headers: auth(northgate.token),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().workspace.initiator.display_name).toBe('Northgate Foods Ltd');
    expect(detail.json().workspace.counterparty.display_name).toBe('Harbour Export Co.');
    expect(detail.json().workspace.members.length).toBeGreaterThan(1);
    expect(JSON.stringify(detail.json())).not.toContain(guestToken);
    const strangerDetail = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}`,
      headers: auth(stranger.token),
    });
    expect(strangerDetail.statusCode).toBe(404);

    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/messages`,
      headers: auth(guest.token),
      payload: { body: 'Workspace conversation only' },
    });
    const conversation = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}/messages`,
      headers: auth(northgate.token),
    });
    expect(conversation.statusCode).toBe(200);
    expect(JSON.stringify(conversation.json())).toContain('Workspace conversation only');
    expect(JSON.stringify(conversation.json())).not.toContain('Trade thread only');
    expect(JSON.stringify(conversation.json())).not.toContain(guestToken);
    const strangerMessages = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}/messages`,
      headers: auth(stranger.token),
    });
    expect(strangerMessages.statusCode).toBe(404);

    const emailed = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_email: 'renew@example.com' },
    });
    const oldToken = emailed.json().invitation_token as string;
    await getPool().query(`UPDATE workspace_invitations SET expires_at = NOW() - INTERVAL '1 day' WHERE id = $1`, [
      emailed.json().invitation_id,
    ]);
    const expiredPreview = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/invitations/${oldToken}`,
      headers: auth(northgate.token),
    });
    expect(expiredPreview.json()).toEqual({ state: 'expired' });
    const beforeRenew = await getPool().query<{ count: string }>('SELECT COUNT(*)::text AS count FROM counterparty_workspaces');
    const renewed = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${emailed.json().workspace.id}/invitations/${emailed.json().invitation_id}/renew`,
      headers: auth(northgate.token),
      payload: {},
    });
    expect(renewed.statusCode).toBe(200);
    expect(renewed.json().invitation_token).not.toBe(oldToken);
    expect(JSON.stringify(renewed.json())).not.toContain(oldToken);
    const after = await getPool().query<{ count: string }>('SELECT COUNT(*)::text AS count FROM counterparty_workspaces');
    expect(after.rows[0]?.count).toBe(beforeRenew.rows[0]?.count);
    const renewedDetail = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${emailed.json().workspace.id}`,
      headers: auth(northgate.token),
    });
    const invitations = renewedDetail.json().workspace.invitations as { purpose: string; email: string | null; state: string }[];
    expect(invitations).toEqual(expect.arrayContaining([
      expect.objectContaining({ purpose: 'counterparty', email: 'renew@example.com', state: 'expired' }),
      expect.objectContaining({ purpose: 'counterparty', email: 'renew@example.com', state: 'pending' }),
    ]));
    const freshPreview = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/invitations/${renewed.json().invitation_token}`,
      headers: auth(northgate.token),
    });
    expect(freshPreview.json().purpose).toBe('counterparty');
    expect(freshPreview.json().state).toBe('pending');

    const revocable = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'revoke-preview@example.com' },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations/${revocable.json().invitation_id}/revoke`,
      headers: auth(northgate.token),
      payload: {},
    });
    const revokedPreview = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/invitations/${revocable.json().invitation_token}`,
      headers: auth(northgate.token),
    });
    expect(revokedPreview.json()).toEqual({ state: 'revoked' });
  });

  it('lets a pending business negotiate and withholds binding signatures and money movement until KYB and activation', async () => {
    const northgate = await sessionFor('pending_northgate');
    const harbour = await sessionFor('pending_harbour');
    const northgateId = await businessFor(northgate.userId, 'Pending Northgate', { kyb: false });
    const harbourId = await businessFor(harbour.userId, 'Pending Harbour', { kyb: false });
    await getPool().query(`UPDATE accounts SET status = 'pending' WHERE id = ANY($1::uuid[])`, [
      [northgateId, harbourId],
    ]);

    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    expect(opened.statusCode).toBe(200);
    const workspaceId = opened.json().workspace.id as string;
    const accepted = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${opened.json().invitation_token}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    expect(accepted.statusCode).toBe(200);
    const invited = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/invitations`,
      headers: auth(northgate.token),
      payload: { counterparty_email: 'pending-guest@example.com' },
    });
    expect(invited.statusCode).toBe(200);
    expect(invited.json().email_sent).not.toBe(true);
    const noted = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/messages`,
      headers: auth(harbour.token),
      payload: { body: 'A pending business can keep the conversation in the workspace.' },
    });
    expect(noted.statusCode).toBe(200);

    const workspace = await app.inject({
      method: 'GET',
      url: `/v1/client/workspaces/${workspaceId}`,
      headers: auth(harbour.token),
    });
    expect(workspace.json().workspace.initiator).toMatchObject({
      account_id: northgateId,
      verification: 'unverified',
      financial_access: 'unavailable',
    });
    expect(workspace.json().workspace.counterparty).toMatchObject({
      account_id: harbourId,
      verification: 'unverified',
      financial_access: 'unavailable',
    });

    const trade = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${workspaceId}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Cocoa butter',
        usd_cents: '18600000',
        reference: 'RH-PENDING',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [{ title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance' }],
      },
    });
    expect(trade.statusCode).toBe(200);
    const tradeId = trade.json().trade_id as string;
    const filed = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/documents`,
      headers: auth(northgate.token),
      payload: { name: 'draft.pdf', media_type: 'application/pdf', size_bytes: 1200 },
    });
    expect(filed.statusCode).toBe(200);
    const revised = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/terms`,
      headers: auth(harbour.token),
      payload: {
        note: 'Pending businesses can still propose a version',
        goods: 'Cocoa butter',
        usd_cents: '18600000',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [{ title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance', dispute_window_days: 7 }],
      },
    });
    expect(revised.statusCode).toBe(200);
    const openedTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    const versionId = openedTrade.json().trade.terms_versions.at(-1).id as string;
    expect(openedTrade.json().trade).toMatchObject({
      importer_verification: 'unverified',
      importer_financial_access: 'unavailable',
      exporter_verification: 'unverified',
      exporter_financial_access: 'unavailable',
    });

    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/private-finance`,
      headers: auth(northgate.token),
      payload: { account_id: northgateId, kind: 'factoring', payload: { advance_cents: '10' } },
    });
    const exporterView = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(harbour.token),
    });
    expect(exporterView.json().trade.finance).toBeNull();
    expect(JSON.stringify(exporterView.json())).not.toMatch(/advance_cents/);

    const denied = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versionId },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error_code).toBe('business_unverified');

    await markBusinessKybVerified(northgateId, northgate.userId);
    await markBusinessKybVerified(harbourId, harbour.userId);
    const signed = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versionId },
    });
    expect(signed.statusCode).toBe(200);
    const locked = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(harbour.token),
      payload: { terms_version_id: versionId },
    });
    expect(locked.statusCode).toBe(200);
    expect(locked.json().effective).toBe(true);
    const statuses = await getPool().query<{ status: string }>(
      `SELECT status FROM accounts WHERE id = ANY($1::uuid[])`,
      [[northgateId, harbourId]],
    );
    expect(statuses.rows).toHaveLength(2);
    expect(statuses.rows.every((row) => row.status === 'pending')).toBe(true);
    const verifiedTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(harbour.token),
    });
    expect(verifiedTrade.json().trade).toMatchObject({
      importer_verification: 'kyb_verified',
      importer_financial_access: 'unavailable',
      exporter_verification: 'kyb_verified',
      exporter_financial_access: 'unavailable',
    });

    const funding = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/funding-record`,
      headers: auth(northgate.token),
      payload: { amount_cents: '100' },
    });
    expect(funding.statusCode).toBe(422);
    expect(funding.json().error_code).toBe('account_not_active');
    const settlement = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/settlement-proposals`,
      headers: auth(northgate.token),
      payload: { kind: 'funding' },
    });
    expect(settlement.statusCode).toBe(422);
    expect(settlement.json().error_code).toBe('account_not_active');
    const safe = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${northgateId}/safes`,
      headers: auth(northgate.token),
      payload: {
        kind: 'treasury',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    expect(safe.statusCode).toBe(422);
    expect(safe.json().error_code).toBe('account_not_active');
    const signature = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${northgateId}/safes/${randomUUID()}/proposals/${randomUUID()}/signatures`,
      headers: auth(northgate.token),
      payload: { signature: `0x${'11'.repeat(65)}`, publish: false },
    });
    expect(signature.statusCode).toBe(422);
    expect(signature.json().error_code).toBe('account_not_active');
  });

  it('refuses commercial signatures and Safe creation for an active business with no KYB', async () => {
    const northgate = await sessionFor('active_unverified_importer');
    const harbour = await sessionFor('active_unverified_exporter');
    const northgateId = await businessFor(northgate.userId, 'Active Unverified Importer', { kyb: false });
    const harbourId = await businessFor(harbour.userId, 'Active Unverified Exporter', { kyb: false });
    const opened = await app.inject({
      method: 'POST',
      url: '/v1/client/workspaces',
      headers: auth(northgate.token),
      payload: { account_id: northgateId, counterparty_account_id: harbourId },
    });
    await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/invitations/${opened.json().invitation_token}/accept`,
      headers: auth(harbour.token),
      payload: { account_id: harbourId },
    });
    const trade = await app.inject({
      method: 'POST',
      url: `/v1/client/workspaces/${opened.json().workspace.id}/trades`,
      headers: auth(northgate.token),
      payload: {
        role: 'importer',
        goods: 'Sesame',
        usd_cents: '100',
        reference: 'RH-UNVERIFIED',
        reviewer_name: 'Mara Okonkwo',
        milestones: [{ title: 'Order agreed', usd_cents: '100', evidence_kind: 'acceptance' }],
      },
    });
    const tradeId = trade.json().trade_id as string;
    const openedTrade = await app.inject({
      method: 'GET',
      url: `/v1/client/trades/${tradeId}`,
      headers: auth(northgate.token),
    });
    expect(openedTrade.json().trade.importer_verification).toBe('unverified');
    expect(openedTrade.json().trade.importer_financial_access).toBe('unavailable');
    const versionId = openedTrade.json().trade.terms_versions[0].id as string;
    const denied = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(northgate.token),
      payload: { terms_version_id: versionId },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error_code).toBe('business_unverified');
    const safe = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${northgateId}/safes`,
      headers: auth(northgate.token),
      payload: {
        kind: 'treasury',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    expect(safe.statusCode).toBe(403);
    expect(safe.json().error_code).toBe('business_unverified');
  });
});
