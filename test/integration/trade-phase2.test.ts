import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import type { EvmTransferObservation } from '../../src/adapters/evm-monitor.adapter.js';
import { LocalDocumentStorage, LocalStorageRefusal } from '../../src/adapters/storage/local-document-storage.adapter.js';
import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { requireToken } from '../../src/lib/tokens.js';
import { auditService } from '../../src/services/audit.service.js';
import { setInvitationEmailReaderForTests } from '../../src/services/invitation-recipient.js';
import { createTradeDirectFundingService } from '../../src/services/trade-direct-funding.service.js';
import { createTradeDocumentService } from '../../src/services/trade-document.service.js';
import type { ChainTransaction } from '../../src/types/index.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';

const IMPORTER_SIGNER = '0x1111111111111111111111111111111111111111';
const EXPORTER_SIGNER = '0x2222222222222222222222222222222222222222';
const THIRD_SIGNER = '0x3333333333333333333333333333333333333333';
const TRADE_SAFE = '0x4444444444444444444444444444444444444444';
const IMPORTER_TREASURY = '0x5555555555555555555555555555555555555555';
const SEPOLIA = 'eip155:11155111';

let app: FastifyInstance;
let storageDir: string;

async function resetDatabase(): Promise<void> {
  await getPool().query(`
    TRUNCATE
      outbound_emails,
      trade_direct_fundings,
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
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'idempotency-key': randomUUID(), 'content-type': 'application/json' },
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
  const user = await app.inject({
    method: 'POST',
    url: '/v1/server/users/lookup',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { integrator_user_id: integratorUserId },
  });
  return { token: response.json().client_token as string, userId: user.json().id as string };
}

async function businessFor(userId: string, name: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/server/accounts',
    headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
    payload: { owner_user_id: userId, type: 'business', display_name: name },
  });
  expect(response.statusCode).toBe(201);
  const accountId = response.json().account_id as string;
  await markBusinessKybVerified(accountId, userId);
  return accountId;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() };
}

/** Two verified businesses with locked terms for $1,000.00. */
async function lockedTrade(suffix: string) {
  const northgate = await sessionFor(`northgate_${suffix}`);
  const harbour = await sessionFor(`harbour_${suffix}`);
  const outsider = await sessionFor(`outsider_${suffix}`);
  const northgateId = await businessFor(northgate.userId, 'Northgate Foods Ltd');
  const harbourId = await businessFor(harbour.userId, 'Harbour Export Co.');
  const opened = await app.inject({
    method: 'POST',
    url: '/v1/client/workspaces',
    headers: auth(northgate.token),
    payload: { account_id: northgateId, counterparty_account_id: harbourId },
  });
  expect(opened.statusCode).toBe(200);
  expect(opened.json().email_sent).toBe(false);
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
      reference: `RH-${suffix}`,
      reviewer_name: 'Mara Okonkwo',
      milestones: [{ title: 'Shipment', usd_cents: '100000', evidence_kind: 'shipment' }],
    },
  });
  const tradeId = created.json().trade_id as string;
  const detail = await app.inject({ method: 'GET', url: `/v1/client/trades/${tradeId}`, headers: auth(northgate.token) });
  const versionId = detail.json().trade.terms_versions[0].id as string;
  for (const party of [northgate, harbour]) {
    await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${tradeId}/signatures`,
      headers: auth(party.token),
      payload: { terms_version_id: versionId },
    });
  }
  return { northgate, harbour, outsider, northgateId, harbourId, workspaceId, tradeId, versionId };
}

async function deployTradeSafe(tradeId: string, versionId: string, importerAccountId: string) {
  const owners = [IMPORTER_SIGNER, EXPORTER_SIGNER, THIRD_SIGNER];
  const safe = await getPool().query<{ id: string }>(
    `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status, trade_id)
     VALUES ('trade', $1, $2, '21', $3, 2, $4::jsonb, 'deployed', $5)
     RETURNING id`,
    [importerAccountId, SEPOLIA, TRADE_SAFE, JSON.stringify(owners), tradeId],
  );
  await getPool().query(
    `INSERT INTO safes (kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status)
     VALUES ('treasury', $1, $2, '22', $3, 2, $4::jsonb, 'deployed')`,
    [importerAccountId, SEPOLIA, IMPORTER_TREASURY, JSON.stringify(owners)],
  );
  await getPool().query(
    `INSERT INTO trade_safe_signers (trade_id, terms_version_id, safe_id, importer_owner, exporter_owner, third_owner)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [tradeId, versionId, safe.rows[0].id, ...owners],
  );
}

function txHash(byte: string): string {
  return `0x${byte.repeat(32)}`;
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function tokenOf(url: string): string {
  return url.split('/document-storage/')[1] ?? '';
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
  storageDir = await mkdtemp(join(tmpdir(), 'rheza-documents-'));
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
  await rm(storageDir, { recursive: true, force: true });
});

describe('trade documents with stored bytes', () => {
  it('refuses an upload when no storage is configured', async () => {
    const trade = await lockedTrade('docs_off');
    const refused = await app.inject({
      method: 'POST',
      url: `/v1/client/trades/${trade.tradeId}/documents/uploads`,
      headers: auth(trade.northgate.token),
      payload: { name: 'invoice.pdf', media_type: 'application/pdf', size_bytes: 10, sha256: 'a'.repeat(64) },
    });
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error_code).toBe('document_storage_unavailable');
  });

  it('attaches a document only after the stored bytes match the declared SHA-256', async () => {
    const trade = await lockedTrade('docs_on');
    const storage = new LocalDocumentStorage({
      directory: storageDir,
      publicBaseUrl: 'http://localhost:3000',
      signingSecret: 'test-signing-secret',
      urlTtlSecs: 300,
    });
    const service = createTradeDocumentService({ storage: () => storage, audit: auditService, maxBytes: () => 1024 });
    const bytes = Buffer.from('%PDF-1.4 bill of lading');
    const requested = await service.requestUpload(trade.northgate.userId, trade.tradeId, {
      name: 'bill-of-lading.pdf',
      mediaType: 'application/pdf',
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
      milestoneId: null,
    });
    expect(requested.document.storageStatus).toBe('pending_upload');

    const hidden = await app.inject({ method: 'GET', url: `/v1/client/trades/${trade.tradeId}`, headers: auth(trade.harbour.token) });
    expect(hidden.json().trade.documents).toHaveLength(0);

    await expect(service.completeUpload(trade.northgate.userId, trade.tradeId, requested.document.id))
      .rejects.toMatchObject({ code: 'document_not_uploaded' });
    await expect(storage.acceptUpload(tokenOf(requested.upload.url), Buffer.from('%PDF-1.4 tampered bytes')))
      .rejects.toBeInstanceOf(LocalStorageRefusal);
    await storage.acceptUpload(tokenOf(requested.upload.url), bytes);

    await expect(service.completeUpload(trade.harbour.userId, trade.tradeId, requested.document.id))
      .rejects.toMatchObject({ code: 'document_not_found' });
    const stored = await service.completeUpload(trade.northgate.userId, trade.tradeId, requested.document.id);
    expect(stored.storageStatus).toBe('stored');
    const again = await service.completeUpload(trade.northgate.userId, trade.tradeId, requested.document.id);
    expect(again.storedAt).toEqual(stored.storedAt);

    const shared = await app.inject({ method: 'GET', url: `/v1/client/trades/${trade.tradeId}`, headers: auth(trade.harbour.token) });
    expect(shared.json().trade.documents).toEqual([
      expect.objectContaining({ name: 'bill-of-lading.pdf', sha256: sha256(bytes), stored: true, size_bytes: bytes.length }),
    ]);

    const issued = await service.downloadTarget(trade.harbour.userId, trade.tradeId, requested.document.id);
    const opened = await storage.openDownload(tokenOf(issued.target.url));
    expect(sha256(opened.bytes)).toBe(sha256(bytes));
    expect(opened.fileName).toBe('bill-of-lading.pdf');
    await expect(service.downloadTarget(trade.outsider.userId, trade.tradeId, requested.document.id))
      .rejects.toMatchObject({ statusCode: expect.any(Number) });
  });
});

describe('direct wallet funding into the trade Safe', () => {
  function fakeObserver() {
    const observations = new Map<string, EvmTransferObservation>();
    const seen: ChainTransaction[] = [];
    return {
      observations,
      seen,
      async observe(expected: ChainTransaction): Promise<EvmTransferObservation> {
        seen.push(expected);
        return observations.get(expected.txHash) ?? { state: 'pending', confirmations: 0, blockNumber: null, logIndex: null };
      },
    };
  }

  it('books escrow from confirmed receipts once, and never past the effective terms', async () => {
    const trade = await lockedTrade('direct');
    const observer = fakeObserver();
    const service = createTradeDirectFundingService({ observer, audit: auditService });

    await expect(service.prepareCall(trade.northgate.userId, trade.tradeId, { fromAddress: IMPORTER_SIGNER, usdCents: '100' }))
      .rejects.toMatchObject({ code: 'safe_not_deployed' });
    await deployTradeSafe(trade.tradeId, trade.versionId, trade.northgateId);

    await expect(service.prepareCall(trade.harbour.userId, trade.tradeId, { fromAddress: EXPORTER_SIGNER, usdCents: '100' }))
      .rejects.toMatchObject({ code: 'funding_denied' });
    await expect(service.prepareCall(trade.northgate.userId, trade.tradeId, {
      fromAddress: '0x9999999999999999999999999999999999999999',
      usdCents: '100',
    })).rejects.toMatchObject({ code: 'funding_source_invalid' });
    await expect(service.prepareCall(trade.northgate.userId, trade.tradeId, { fromAddress: IMPORTER_SIGNER, usdCents: '100001' }))
      .rejects.toMatchObject({ code: 'amount_invalid' });

    const usdc = requireToken(SEPOLIA, 'USDC');
    const call = await service.prepareCall(trade.northgate.userId, trade.tradeId, { fromAddress: IMPORTER_SIGNER, usdCents: '60000' });
    expect(call.call.to).toBe(usdc.address);
    expect(call.call.data.startsWith('0xa9059cbb')).toBe(true);
    expect(call.call.chain_id).toBe(11155111);
    expect(call.amount_base).toBe((60000n * 10_000n).toString());
    expect(call.recipient.toLowerCase()).toBe(TRADE_SAFE);

    const pending = await service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('a1'),
      fromAddress: IMPORTER_SIGNER,
      usdCents: '60000',
    });
    expect(pending.status).toBe('submitted');
    expect(observer.seen[0]).toMatchObject({ toAddress: expect.stringMatching(/^0x4444/i), fromAddress: expect.stringMatching(/^0x1111/i) });
    const whilePending = await app.inject({ method: 'GET', url: `/v1/client/trades/${trade.tradeId}`, headers: auth(trade.northgate.token) });
    expect(whilePending.json().trade.funding_open_cents).toBe('40000');
    expect(whilePending.json().trade.confirmed_funded_cents).toBe('0');
    await expect(service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('b2'),
      fromAddress: IMPORTER_TREASURY,
      usdCents: '50000',
    })).rejects.toMatchObject({ code: 'amount_invalid' });

    observer.observations.set(txHash('a1'), { state: 'confirmed', confirmations: 3, blockNumber: 10, logIndex: 4 });
    const confirmed = await service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('a1'),
      fromAddress: IMPORTER_SIGNER,
      usdCents: '60000',
    });
    expect(confirmed.status).toBe('confirmed');
    const repeated = await service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('a1'),
      fromAddress: IMPORTER_SIGNER,
      usdCents: '60000',
    });
    expect(repeated.status).toBe('confirmed');
    const ledger = await getPool().query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM trade_escrow_transfers WHERE direct_funding_id = $1',
      [confirmed.id],
    );
    expect(ledger.rows[0]?.count).toBe('1');

    observer.observations.set(txHash('e5'), { state: 'reverted', confirmations: 1, blockNumber: 12, logIndex: null });
    const reverted = await service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('e5'),
      fromAddress: IMPORTER_SIGNER,
      usdCents: '100',
    });
    expect(reverted.status).toBe('reverted');

    observer.observations.set(txHash('c3'), { state: 'mismatch', confirmations: 3, blockNumber: 11, logIndex: null });
    const mismatched = await service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('c3'),
      fromAddress: IMPORTER_TREASURY,
      usdCents: '40000',
    });
    expect(mismatched.status).toBe('rejected');
    expect(mismatched.failureReason).toMatch(/no USDC transfer/);

    observer.observations.set(txHash('c3'), { state: 'confirmed', confirmations: 3, blockNumber: 11, logIndex: 0 });
    const corrected = await service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('c3'),
      fromAddress: IMPORTER_TREASURY,
      usdCents: '40000',
    });
    expect(corrected.status).toBe('confirmed');

    const funded = await app.inject({ method: 'GET', url: `/v1/client/trades/${trade.tradeId}`, headers: auth(trade.harbour.token) });
    expect(funded.json().trade.confirmed_funded_cents).toBe('100000');
    expect(funded.json().trade.escrow_status).toBe('funded');
    expect(funded.json().trade.funding_open_cents).toBe('0');
    expect(funded.json().trade.direct_fundings.map((row: { status: string }) => row.status).sort()).toEqual(['confirmed', 'confirmed', 'reverted']);

    await expect(service.report(trade.northgate.userId, trade.tradeId, {
      txHash: txHash('d4'),
      fromAddress: IMPORTER_SIGNER,
      usdCents: '1',
    })).rejects.toMatchObject({ code: 'amount_invalid' });
  });

  it('lists every visible trade for the caller', async () => {
    const trade = await lockedTrade('listing');
    const listed = await app.inject({ method: 'GET', url: '/v1/client/trades', headers: auth(trade.harbour.token) });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().trades).toEqual([
      expect.objectContaining({
        id: trade.tradeId,
        workspace_id: trade.workspaceId,
        importer_name: 'Northgate Foods Ltd',
        exporter_name: 'Harbour Export Co.',
      }),
    ]);
    const outsider = await app.inject({ method: 'GET', url: '/v1/client/trades', headers: auth(trade.outsider.token) });
    expect(outsider.json().trades).toEqual([]);
  });
});
