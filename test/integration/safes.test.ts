/**
 * Safe API and database checks.
 *
 * The live two-wallet Sepolia transfer is not this file. It stays pending
 * until ETHEREUM_SEPOLIA_RPC_URL, two funded Privy wallets, and Sepolia USDC
 * are available. These tests use the local test database and a chain reader
 * that does not send a transaction.
 */
import { createHash, randomUUID } from 'node:crypto';
import { encodeAbiParameters, encodeEventTopics, getAddress, keccak256, parseAbiItem, toBytes } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { SafeProtocolAdapter } from '../../src/adapters/safe/safe-protocol.adapter.js';
import type { SafeEscrowProvider, SafeReceiptSnapshot } from '../../src/adapters/safe/safe.provider.js';
import { buildApp } from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { accountsRepo } from '../../src/db/repositories/accounts.repo.js';
import { safesRepo } from '../../src/db/repositories/safes.repo.js';
import { workspacesRepo } from '../../src/db/repositories/workspaces.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { AccountStatus } from '../../src/types/index.js';
import { markBusinessKybVerified } from '../helpers/mark-business-kyb.js';
import { assertSafeChain } from '../../src/domain/safe-escrow.js';
import { CHAIN_ETHEREUM, CHAIN_ETHEREUM_SEPOLIA } from '../../src/lib/chains.js';
import { createSafeService } from '../../src/services/safe.service.js';
import { ValidationError } from '../../src/errors/validation.error.js';

const CHAIN = CHAIN_ETHEREUM_SEPOLIA;
const OTHER = `0x${'22'.repeat(32)}` as const;
const TX = `0x${'ab'.repeat(32)}`;

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  await getPool().query(`
    TRUNCATE
      safe_proposals,
      safes,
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
  return response.json() as { client_token: string };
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

function addressFor(owners: readonly string[]): string {
  return getAddress(`0x${keccak256(toBytes(owners.join(','))).slice(-40)}`);
}

function failureReceipt(safeAddress: string): SafeReceiptSnapshot {
  const event = parseAbiItem('event ExecutionFailure(bytes32 indexed txHash, uint256 payment)');
  const topics = encodeEventTopics({
    abi: [event],
    eventName: 'ExecutionFailure',
    args: { txHash: OTHER, payment: 0n },
  });
  const data = encodeAbiParameters([{ type: 'uint256' }], [0n]);
  return {
    state: 'success',
    confirmations: 2,
    logs: [{ address: getAddress(safeAddress), topics, data }],
  };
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

describe('Safe API against the local test database', () => {
  it('keeps Ethereum mainnet and production N3XT money movement disabled', () => {
    expect(config.SAFE_CHAIN).toBe(CHAIN_ETHEREUM_SEPOLIA);
    expect(config.N3XT_ENVIRONMENT).not.toBe('production');
    expect(config.N3XT_MONEY_MOVEMENT_ENABLED && config.N3XT_ENVIRONMENT === 'production').toBe(false);
    expect(() => assertSafeChain(CHAIN_ETHEREUM, CHAIN_ETHEREUM)).toThrow(ValidationError);
  });

  it('rejects unauthenticated, unauthorized, and invalid Safe requests', async () => {
    const ownerSession = await createSession('safe_owner');
    const owner = await lookupUser('safe_owner');
    const viewerSession = await createSession('safe_viewer');
    const viewer = await lookupUser('safe_viewer');
    const strangerSession = await createSession('safe_stranger');

    const business = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: { owner_user_id: owner.id, type: 'business', display_name: 'Safe Co' },
    });
    expect(business.statusCode).toBe(201);
    const businessId = business.json().account_id as string;

    const granted = await app.inject({
      method: 'POST',
      url: `/v1/server/accounts/${businessId}/access`,
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: { user_id: viewer.id, role: 'viewer' },
    });
    expect(granted.statusCode).toBe(201);

    const accounts = await app.inject({
      method: 'GET',
      url: '/v1/client/accounts',
      headers: { authorization: `Bearer ${ownerSession.client_token}` },
    });
    const personalId = (accounts.json().accounts as { account_id: string; type: string }[]).find(
      (account) => account.type === 'personal',
    )?.account_id;
    expect(personalId).toBeTruthy();

    const missingToken = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/safes`,
    });
    expect(missingToken.statusCode).toBe(401);

    const listed = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: { authorization: `Bearer ${ownerSession.client_token}` },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().safes).toEqual([]);
    expect(listed.json().organization_wallet).toMatch(/Privy organization wallet/i);

    const viewerDenied = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: {
        authorization: `Bearer ${viewerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {
        kind: 'treasury',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    expect(viewerDenied.statusCode).toBe(403);

    const strangerDenied = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: { authorization: `Bearer ${strangerSession.client_token}` },
    });
    expect(strangerDenied.statusCode).toBe(403);

    const personalDenied = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${personalId}/safes`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {
        kind: 'treasury',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    expect(personalDenied.statusCode).toBe(400);
    expect(personalDenied.json().detail).toMatch(/business account/);

    const unverified = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {
        kind: 'treasury',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    expect(unverified.statusCode).toBe(403);
    expect(unverified.json().error_code).toBe('business_unverified');
    await markBusinessKybVerified(businessId, owner.id);

    const badTrade = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {
        kind: 'trade',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    expect(badTrade.statusCode).toBe(400);
    expect(badTrade.json().detail).toMatch(/exactly three/);

    const missingRpc = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {
        kind: 'treasury',
        owners: [
          '0x0000000000000000000000000000000000000001',
          '0x0000000000000000000000000000000000000002',
        ],
        threshold: 2,
      },
    });
    if (!config.ETHEREUM_SEPOLIA_RPC_URL) {
      expect(missingRpc.statusCode).toBe(500);
      expect(missingRpc.json().error_code).toBe('configuration_error');
      expect(missingRpc.json().detail).toMatch(/no RPC URL configured for Safe/);
      const rows = await getPool().query('SELECT COUNT(*)::int AS n FROM safes');
      expect(rows.rows[0].n).toBe(0);
    } else {
      expect(missingRpc.statusCode).toBe(200);
      expect(missingRpc.json().error_code).toBeUndefined();
    }
  });

  it('persists treasury and trade Safes, signatures, invalidation, and nonce reconciliation', async () => {
    const ownerSession = await createSession('safe_persist');
    const owner = await lookupUser('safe_persist');
    const business = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: { owner_user_id: owner.id, type: 'business', display_name: 'Persist Co' },
    });
    const businessId = business.json().account_id as string;
    await markBusinessKybVerified(businessId, owner.id);
    const signerA = privateKeyToAccount(generatePrivateKey());
    const signerB = privateKeyToAccount(generatePrivateKey());
    const signerC = privateKeyToAccount(generatePrivateKey());
    const code = new Set<string>();
    const nonces = new Map<string, number>();
    let receipt: SafeReceiptSnapshot = { state: 'success', confirmations: 2, logs: [] };
    const known = new Map<string, { owners: string[]; threshold: number }>();
    const adapter = new SafeProtocolAdapter();
    const provider = {
      async predictAddress(input: { owners: readonly string[]; threshold: number }) {
        const address = addressFor(input.owners);
        known.set(address.toLowerCase(), { owners: [...input.owners], threshold: input.threshold });
        nonces.set(address.toLowerCase(), 1);
        return address;
      },
      async deploymentCall() {
        return { to: signerA.address, data: '0x', value: '0', chainId: 11155111 };
      },
      prepare: (input: { chain: string; safeAddress: string; safeTx: never }) => adapter.prepare(input),
      recoverSigner: (prepared: never, signature: string) => adapter.recoverSigner(prepared, signature),
      async executionCall() {
        throw new Error('Sepolia execution is pending');
      },
      async publish() {
        throw new Error('transaction service is not configured');
      },
      async readAccount(_chain: string, address: string) {
        const row = known.get(address.toLowerCase());
        if (!row || !code.has(address.toLowerCase())) {
          return { codePresent: false, owners: [], threshold: null, nonce: null };
        }
        return {
          codePresent: true,
          owners: row.owners,
          threshold: row.threshold,
          nonce: nonces.get(address.toLowerCase()) ?? 1,
        };
      },
      async readReceipt() {
        return receipt;
      },
    } as unknown as SafeEscrowProvider;

    const service = createSafeService({
      provider,
      repo: safesRepo,
      async requireManager() {},
      async requireReader() {},
      audit: { async record() {} },
      selectedChain: () => CHAIN,
      now: () => Date.parse('2026-11-03T22:00:00Z'),
    });

    const treasury = await service.createSafe({
      userId: owner.id,
      accountId: businessId,
      kind: 'treasury',
      owners: [signerB.address, signerA.address],
      threshold: 2,
    });
    expect(treasury.safe.deploymentStatus).toBe('predicted');
    expect(treasury.deployment?.chainId).toBe(11155111);
    await service.recordDeployment({
      userId: owner.id,
      accountId: businessId,
      safeId: treasury.safe.id,
      txHash: TX,
    });
    code.add(treasury.safe.predictedAddress.toLowerCase());
    const deployedTreasury = await service.getSafe(owner.id, businessId, treasury.safe.id);
    expect(deployedTreasury.deploymentStatus).toBe('deployed');

    const trade = await service.createSafe({
      userId: owner.id,
      accountId: businessId,
      kind: 'trade',
      owners: [signerC.address, signerA.address, signerB.address],
      threshold: 2,
    });
    await service.recordDeployment({
      userId: owner.id,
      accountId: businessId,
      safeId: trade.safe.id,
      txHash: TX,
    });
    code.add(trade.safe.predictedAddress.toLowerCase());
    const deployedTrade = await service.getSafe(owner.id, businessId, trade.safe.id);
    expect(deployedTrade.deploymentStatus).toBe('deployed');
    expect(deployedTrade.kind).toBe('trade');
    expect(deployedTrade.threshold).toBe(2);
    expect(deployedTrade.owners).toHaveLength(3);

    const stored = await getPool().query(
      `SELECT kind, chain, account_id FROM safes WHERE account_id = $1 ORDER BY kind`,
      [businessId],
    );
    expect(stored.rows.map((row) => row.kind).sort()).toEqual(['trade', 'treasury']);
    expect(stored.rows.every((row) => row.chain === CHAIN)).toBe(true);

    const again = await service.createSafe({
      userId: owner.id,
      accountId: businessId,
      kind: 'treasury',
      owners: [signerA.address, signerB.address],
      threshold: 2,
    });
    expect(again.safe.id).toBe(treasury.safe.id);

    const proposal = await service.createProposal({
      userId: owner.id,
      accountId: businessId,
      safeId: treasury.safe.id,
      draft: {
        kind: 'transfer',
        recipient: signerC.address,
        amountCents: '100',
      },
    });
    expect(proposal.status).toBe('proposed');
    expect(proposal.tokenSymbol).toBe('USDC');
    expect(proposal.displayCurrency).toBe('USD');
    expect(proposal.amountBase).toBe('1000000');
    expect(proposal.chain).toBe(CHAIN);

    const prepared = await adapter.prepare({
      chain: proposal.chain,
      safeAddress: deployedTreasury.predictedAddress,
      safeTx: proposal.safeTx,
    });
    const first = await signerA.signTypedData({
      domain: prepared.typedData.domain,
      types: prepared.typedData.types,
      primaryType: prepared.typedData.primaryType,
      message: prepared.typedData.message,
    });
    const signed = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes/${treasury.safe.id}/proposals/${proposal.id}/signatures`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: { signature: first, publish: false },
    });
    expect(signed.statusCode).toBe(200);
    expect(signed.json().proposal.status).toBe('proposed');
    expect(signed.json().proposal.signatures).toHaveLength(1);

    const rejected = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes/${treasury.safe.id}/proposals/${proposal.id}/signatures`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: { signature: `0x${'12'.repeat(65)}`, publish: false },
    });
    expect(rejected.statusCode).toBe(400);

    const second = await signerB.signTypedData({
      domain: prepared.typedData.domain,
      types: prepared.typedData.types,
      primaryType: prepared.typedData.primaryType,
      message: prepared.typedData.message,
    });
    const fullySigned = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes/${treasury.safe.id}/proposals/${proposal.id}/signatures`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: { signature: second, publish: true },
    });
    if (!config.SAFE_TX_SERVICE_API_KEY) {
      expect(fullySigned.statusCode).toBe(500);
      expect(fullySigned.json().detail).toMatch(/SAFE_TX_SERVICE_API_KEY/);
      const stillOne = await safesRepo.findProposal(proposal.id);
      expect(stillOne?.signatures).toHaveLength(1);
      expect(stillOne?.status).toBe('proposed');
    } else {
      expect(fullySigned.statusCode).toBe(502);
      expect(fullySigned.json().error_code).toBe('safe_provider_error');
    }

    const storedSecond = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes/${treasury.safe.id}/proposals/${proposal.id}/signatures`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: { signature: second, publish: false },
    });
    expect(storedSecond.statusCode).toBe(200);
    expect(storedSecond.json().proposal.status).toBe('signed');
    expect(storedSecond.json().proposal.signatures).toHaveLength(2);

    const invalidated = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes/${treasury.safe.id}/proposals/${proposal.id}/invalidate`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: { confirm: true },
    });
    expect(invalidated.statusCode).toBe(200);
    expect(invalidated.json().proposal.status).toBe('invalidated');
    expect(invalidated.json().settlement).toBe('funded');
    expect(invalidated.json().settlement_changed).toBe(false);
    expect(invalidated.json().proposal.signatures).toHaveLength(2);
    expect(invalidated.json().proposal.notice).toMatch(/not an on-chain cancellation/i);

    const execute = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${businessId}/safes/${treasury.safe.id}/proposals/${proposal.id}/execution-call`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      payload: {},
    });
    expect(execute.statusCode).toBe(400);
    expect(execute.json().detail).toMatch(/not an on-chain cancellation/i);

    nonces.set(deployedTreasury.predictedAddress.toLowerCase(), 2);
    receipt = failureReceipt(deployedTreasury.predictedAddress);
    const reconciled = await service.reconcile({
      userId: owner.id,
      accountId: businessId,
      safeId: treasury.safe.id,
      proposalId: proposal.id,
      txHash: TX,
    });
    expect(reconciled.proposal.status).toBe('nonce_consumed');
    expect(reconciled.reconciliation.settlesTrade).toBe(false);
    const persisted = await safesRepo.findProposal(proposal.id);
    expect(persisted?.status).toBe('nonce_consumed');
    expect(persisted?.signatures).toHaveLength(2);

    const listed = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${businessId}/safes`,
      headers: { authorization: `Bearer ${ownerSession.client_token}` },
    });
    if (!config.ETHEREUM_SEPOLIA_RPC_URL) {
      expect(listed.statusCode).toBe(500);
      expect(listed.json().detail).toMatch(/no RPC URL configured for Safe/);
    } else {
      expect(listed.statusCode).not.toBe(403);
      expect(listed.json().error_code).not.toBe('business_unverified');
    }
    const unchanged = await safesRepo.findProposal(proposal.id);
    expect(unchanged?.status).toBe('nonce_consumed');
  });

  it('lets an independent owner sign a trade Safe only while both businesses stay financially eligible', async () => {
    await createSession('trade_importer');
    await createSession('trade_exporter');
    await createSession('independent_signer');
    const importer = await lookupUser('trade_importer');
    const exporter = await lookupUser('trade_exporter');
    const independent = await lookupUser('independent_signer');
    const importerBusiness = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
      payload: { owner_user_id: importer.id, type: 'business', display_name: 'Importer Safe Co' },
    });
    const exporterBusiness = await app.inject({
      method: 'POST',
      url: '/v1/server/accounts',
      headers: { 'x-api-key': DEV_INTEGRATOR.apiKey, 'content-type': 'application/json' },
      payload: { owner_user_id: exporter.id, type: 'business', display_name: 'Exporter Safe Co' },
    });
    const importerId = importerBusiness.json().account_id as string;
    const exporterId = exporterBusiness.json().account_id as string;
    await markBusinessKybVerified(importerId, importer.id);
    await markBusinessKybVerified(exporterId, exporter.id);

    const integrator = await getPool().query<{ integrator_id: string }>(
      'SELECT integrator_id FROM accounts WHERE id = $1',
      [importerId],
    );
    const workspace = await workspacesRepo.insertWorkspace({
      integratorId: integrator.rows[0]!.integrator_id,
      initiatorAccountId: importerId,
      counterpartyAccountId: exporterId,
    });
    await workspacesRepo.setWorkspaceStatus(workspace.id, 'active', exporterId);
    const trade = await workspacesRepo.insertTrade({
      workspaceId: workspace.id,
      importerAccountId: importerId,
      exporterAccountId: exporterId,
      reference: 'RH-OWNER',
      goods: 'Cocoa',
      usdCents: '100',
      reviewerName: 'Reviewer',
      fundingDeadline: null,
      performanceDeadline: null,
      createdBy: importer.id,
    });
    const termsBody = { goods: 'Cocoa', usd_cents: '100' };
    const terms = await workspacesRepo.insertTermsVersion({
      tradeId: trade.id,
      accountId: importerId,
      note: 'Locked for the owner-proof check',
      body: termsBody,
      bodySha256: createHash('sha256').update(JSON.stringify(termsBody)).digest('hex'),
    });
    await workspacesRepo.applyEffectiveTerms({
      tradeId: trade.id,
      versionId: terms.id,
      goods: 'Cocoa',
      usdCents: '100',
      reviewerName: 'Reviewer',
      fundingDeadline: null,
      performanceDeadline: null,
      commercialPhase: 'terms_locked',
      escrowStatus: 'awaiting_funds',
    });

    const importerOwner = privateKeyToAccount(generatePrivateKey());
    const exporterOwner = privateKeyToAccount(generatePrivateKey());
    const thirdOwner = privateKeyToAccount(generatePrivateKey());
    const owners = [importerOwner.address, exporterOwner.address, thirdOwner.address];
    const code = new Set<string>();
    const nonces = new Map<string, number>();
    let receipt: SafeReceiptSnapshot = { state: 'success', confirmations: 2, logs: [] };
    const known = new Map<string, { owners: string[]; threshold: number }>();
    const adapter = new SafeProtocolAdapter();
    const provider = {
      async predictAddress(input: { owners: readonly string[]; threshold: number }) {
        const address = addressFor(input.owners);
        known.set(address.toLowerCase(), { owners: [...input.owners], threshold: input.threshold });
        nonces.set(address.toLowerCase(), 1);
        return address;
      },
      async deploymentCall() {
        return { to: thirdOwner.address, data: '0x', value: '0', chainId: 11155111 };
      },
      prepare: (input: { chain: string; safeAddress: string; safeTx: never }) => adapter.prepare(input),
      recoverSigner: (prepared: never, signature: string) => adapter.recoverSigner(prepared, signature),
      async executionCall() {
        throw new Error('Sepolia execution is pending');
      },
      async publish() {
        throw new Error('transaction service is not configured');
      },
      async readAccount(_chain: string, address: string) {
        const row = known.get(address.toLowerCase());
        if (!row || !code.has(address.toLowerCase())) {
          return { codePresent: false, owners: [], threshold: null, nonce: null };
        }
        return {
          codePresent: true,
          owners: row.owners,
          threshold: row.threshold,
          nonce: nonces.get(address.toLowerCase()) ?? 1,
        };
      },
      async readReceipt() {
        return receipt;
      },
    } as unknown as SafeEscrowProvider;
    const service = createSafeService({
      provider,
      repo: safesRepo,
      selectedChain: () => CHAIN,
      now: () => Date.parse('2026-11-06T12:00:00Z'),
    });
    const created = await service.createSafe({
      userId: importer.id,
      accountId: importerId,
      kind: 'trade',
      owners,
      threshold: 2,
    });
    await service.recordDeployment({
      userId: importer.id,
      accountId: importerId,
      safeId: created.safe.id,
      txHash: TX,
    });
    code.add(created.safe.predictedAddress.toLowerCase());
    const deployed = await service.getSafe(importer.id, importerId, created.safe.id);
    expect(deployed.deploymentStatus).toBe('deployed');
    await workspacesRepo.saveTradeSigners({
      tradeId: trade.id,
      termsVersionId: terms.id,
      importerOwner: importerOwner.address,
      exporterOwner: exporterOwner.address,
      thirdOwner: thirdOwner.address,
    });
    await workspacesRepo.attachTradeSafe(trade.id, deployed.id);
    const proposal = await service.createLinkedProposal(deployed.id, {
      kind: 'transfer',
      recipient: thirdOwner.address,
      amountCents: '100',
      tradeId: trade.id,
      termsVersionId: terms.id,
    });

    async function ownerProof(account: ReturnType<typeof privateKeyToAccount>) {
      const issued = service.issueViewChallenge(deployed.id, account.address);
      const viewSignature = await account.signMessage({ message: issued.challenge });
      return { challenge: issued.challenge, viewSignature };
    }

    const proof = await ownerProof(thirdOwner);
    const prepared = await service.proveAndTypedData({
      safeId: deployed.id,
      address: thirdOwner.address,
      challenge: proof.challenge,
      viewSignature: proof.viewSignature,
      proposalId: proposal.id,
    });
    const safeSignature = await thirdOwner.signTypedData({
      domain: prepared.typedData.domain,
      types: prepared.typedData.types,
      primaryType: prepared.typedData.primaryType,
      message: prepared.typedData.message,
    });
    const signed = await service.proveAndSign({
      safeId: deployed.id,
      address: thirdOwner.address,
      challenge: proof.challenge,
      viewSignature: proof.viewSignature,
      proposalId: proposal.id,
      safeSignature,
      publish: false,
      userId: independent.id,
    });
    expect(signed.signatures).toHaveLength(1);
    expect(signed.signatures[0]?.signer).toBe(thirdOwner.address);

    await getPool().query('DELETE FROM business_kyb_applications WHERE account_id = $1', [exporterId]);
    const unverifiedProof = await ownerProof(exporterOwner);
    await expect(service.proveAndSign({
      safeId: deployed.id,
      address: exporterOwner.address,
      challenge: unverifiedProof.challenge,
      viewSignature: unverifiedProof.viewSignature,
      proposalId: proposal.id,
      safeSignature: `0x${'22'.repeat(65)}`,
      publish: false,
      userId: independent.id,
    })).rejects.toMatchObject({ code: 'business_unverified', statusCode: 403 });

    await markBusinessKybVerified(exporterId, exporter.id);
    await accountsRepo.updateStatus(exporterId, AccountStatus.Suspended);
    const suspendedProof = await ownerProof(thirdOwner);
    await expect(service.proveAndExecutionCall({
      safeId: deployed.id,
      address: thirdOwner.address,
      challenge: suspendedProof.challenge,
      viewSignature: suspendedProof.viewSignature,
      proposalId: proposal.id,
    })).rejects.toMatchObject({ code: 'account_not_active', statusCode: 422 });

    nonces.set(deployed.predictedAddress.toLowerCase(), 2);
    receipt = failureReceipt(deployed.predictedAddress);
    const reconciled = await service.reconcile({
      userId: importer.id,
      accountId: importerId,
      safeId: deployed.id,
      proposalId: proposal.id,
      txHash: TX,
    });
    expect(reconciled.proposal.status).toBe('nonce_consumed');
    const persisted = await safesRepo.findProposal(proposal.id);
    expect(persisted?.status).toBe('nonce_consumed');
    expect(persisted?.signatures).toHaveLength(1);
  });

  it.skip('two Privy wallets execute one Ethereum Sepolia USDC transfer', () => {
    // Mandatory prerequisite before any production escrow use. Leave this
    // skipped in development. Do not use production funds, and do not describe
    // escrow settlement as verified on Sepolia until this test passes.
    //
    // Configuration, all in the development environment:
    // - SAFE_CHAIN=eip155:11155111
    // - ETHEREUM_SEPOLIA_RPC_URL set to an Ethereum Sepolia endpoint
    // - Ethereum mainnet and N3XT_MONEY_MOVEMENT_ENABLED stay off
    //
    // Wallets and funds, testnet only:
    // - Two Privy wallets on Ethereum Sepolia, each with a little Sepolia ETH
    //   for gas
    // - Circle Sepolia USDC 0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238 in the
    //   sending wallet
    // - Rheza waits for 2 confirmations on Sepolia
    //
    // Execution, once those are present:
    // 1. Remove this it.skip and run only this test against echo_ramp_test.
    // 2. Deploy one 2-of-2 or use the two wallets as owners of one Sepolia Safe.
    // 3. Propose a USDC transfer, collect both owner signatures, execute it,
    //    and reconcile the receipt.
    // 4. Pass only when the ERC-20 Transfer log matches the Safe, token,
    //    recipient, and amount, and the receipt has at least 2 confirmations.
  });
});
