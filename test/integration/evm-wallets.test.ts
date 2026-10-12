import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { evmMonitorAdapter } from '../../src/adapters/evm-monitor.adapter.js';
import { processEvmConfirmationJob } from '../../src/queue/processors/evm-confirm.processor.js';
import { signPlatformToken } from '../../src/lib/jwt.js';

const XRPL_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const EVM_WALLET = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
const EVM_TX =
  '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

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

async function approveWalletEligibility(userId: string, accountId: string): Promise<void> {
  const did = `did:privy:${userId}`;
  await getPool().query(
    `INSERT INTO privy_identities (user_id, privy_did, kyc_status, capabilities)
     VALUES ($1, $2, 'approved', $3::jsonb)
     ON CONFLICT (user_id) DO UPDATE
       SET kyc_status = 'approved', capabilities = EXCLUDED.capabilities`,
    [userId, did, JSON.stringify({ granted: ['fiat_in', 'fiat_out', 'crypto_in', 'crypto_out'] })],
  );
  await getPool().query(
    `INSERT INTO provider_connections (
       account_id, provider, capability, external_ref, status,
       verification_status, provider_status, metadata
     ) VALUES ($1, 'privy', 'kyc', $2, 'active', 'approved', 'approved', $3::jsonb)
     ON CONFLICT (account_id, provider, capability) DO UPDATE
       SET status = 'active', verification_status = 'approved', metadata = EXCLUDED.metadata`,
    [accountId, did, JSON.stringify({ granted: ['fiat_in', 'fiat_out', 'crypto_in', 'crypto_out'] })],
  );
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDatabase();
  await seedDevIntegrator();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('EVM / Privy account wallets', () => {
  it('synchronizes a client-owned Privy wallet and assigns its entity', async () => {
    const session = await createSession('cust_privy_sync');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_privy_sync');
    await approveWalletEligibility(user.id, accountId);
    const did = `did:privy:${user.id}`;
    const account = await getPool().query<{ integrator_id: string }>(
      'SELECT integrator_id FROM accounts WHERE id = $1',
      [accountId],
    );
    const platformToken = await signPlatformToken({
      userId: user.id,
      integratorId: account.rows[0]!.integrator_id,
      accountId,
    });

    const synchronized = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/privy`,
      headers: {
        authorization: `Bearer ${platformToken}`,
        'content-type': 'application/json',
      },
      payload: { chain: 'eip155:8453' },
    });

    expect(synchronized.statusCode).toBe(200);
    expect(synchronized.json()).toMatchObject({
      chain: 'eip155:8453',
      provider: 'privy',
      external_id: accountId,
      entity_type: 'individual',
      entity_id: did,
    });

    const row = await getPool().query(
      `SELECT external_id, entity_id, entity_type, entity_assigned_at
       FROM user_wallets WHERE account_id = $1`,
      [accountId],
    );
    expect(row.rows[0]).toMatchObject({
      external_id: accountId,
      entity_id: did,
      entity_type: 'individual',
    });
    expect(row.rows[0].entity_assigned_at).toBeInstanceOf(Date);
  });

  it('registers a Sepolia Privy wallet on the active Echo account', async () => {
    const session = await createSession('cust_evm');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_evm');
    await approveWalletEligibility(user.id, accountId);

    const created = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        address: EVM_WALLET,
        chain: 'SEPOLIA',
        asset: 'USDC',
        provider: 'privy',
        external_wallet_id: 'privy-wallet-1',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      address: EVM_WALLET.toLowerCase(),
      chain: 'EIP155:11155111',
      asset: 'USDC',
      provider: 'privy',
      external_wallet_id: 'privy-wallet-1',
      status: 'approved',
    });

    const again = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        address: EVM_WALLET,
        chain: 'EIP155:11155111',
        provider: 'privy',
      },
    });
    expect(again.statusCode).toBe(201);
    expect(again.json().id).toBe(created.json().id);

    const listed = await app.inject({
      method: 'GET',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: { authorization: `Bearer ${session.client_token}` },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().wallets).toHaveLength(1);
    expect(listed.json().wallets[0].provider).toBe('privy');
  });

  it('rejects invalid EVM addresses and unsupported chains', async () => {
    const session = await createSession('cust_evm_bad');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_evm_bad');
    await approveWalletEligibility(user.id, accountId);

    const badAddress = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: '0x1234', chain: 'EIP155:11155111', provider: 'privy' },
    });
    expect(badAddress.statusCode).toBe(422);
    expect(badAddress.json().error_code).toBe('invalid_address');

    const xrplOnEvm = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: XRPL_WALLET, chain: 'EIP155:1', provider: 'privy' },
    });
    expect(xrplOnEvm.statusCode).toBe(422);
    expect(xrplOnEvm.json().error_code).toBe('invalid_address');

    const badChain = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: EVM_WALLET, chain: 'EIP155:137', provider: 'privy' },
    });
    expect(badChain.statusCode).toBe(422);
    expect(badChain.json().error_code).toBe('unsupported_chain');
  });

  it('keeps session XRPL registration working', async () => {
    const session = await createSession('cust_xrpl_still');
    const xrpl = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: XRPL_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(xrpl.statusCode).toBe(201);
    expect(xrpl.json()).toMatchObject({
      address: XRPL_WALLET,
      chain: 'XRPL',
      asset: 'RLUSD',
      provider: null,
    });
  });

  it('allows EVM registration through the session wallet route', async () => {
    const session = await createSession('cust_evm_session');
    const evm = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: EVM_WALLET, chain: 'EIP155:1', asset: 'USDC', provider: 'privy' },
    });
    expect(evm.statusCode).toBe(201);
    expect(evm.json().chain).toBe('EIP155:1');
    expect(evm.json().address).toBe(EVM_WALLET.toLowerCase());
  });

  it('blocks viewers from registering an account wallet', async () => {
    const ownerSession = await createSession('cust_evm_owner');
    const ownerAccountId = await personalAccountId(ownerSession.client_token);
    const viewerSession = await createSession('cust_evm_viewer');
    const viewer = await lookupUser('cust_evm_viewer');
    const owner = await lookupUser('cust_evm_owner');
    await approveWalletEligibility(owner.id, ownerAccountId);

    const grant = await app.inject({
      method: 'POST',
      url: `/v1/server/accounts/${ownerAccountId}/access`,
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: { user_id: viewer.id, role: 'viewer' },
    });
    expect(grant.statusCode).toBe(201);

    const denied = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${ownerAccountId}/wallets`,
      headers: {
        authorization: `Bearer ${viewerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: EVM_WALLET, chain: 'EIP155:11155111', provider: 'privy' },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error_code).toBe('insufficient_account_role');
  });

  it('records an EVM transfer audit event', async () => {
    const session = await createSession('cust_evm_send');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_evm_send');
    await approveWalletEligibility(user.id, accountId);

    const wallet = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: EVM_WALLET, chain: 'EIP155:11155111', provider: 'privy' },
    });
    expect(wallet.statusCode).toBe(201);

    const recorded = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/evm-transfers`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: wallet.json().id,
        tx_hash: EVM_TX,
        to_address: '0x0000000000000000000000000000000000000001',
        amount: '1.25',
        chain: 'EIP155:11155111',
        asset: 'USDC',
      },
    });
    expect(recorded.statusCode).toBe(204);

    const pool = getPool();
    const audit = await pool.query(
      `SELECT action, changes FROM audit_logs WHERE action = 'wallet.evm_transfer_submitted'`,
    );
    expect(audit.rowCount).toBe(1);
    expect(audit.rows[0].changes.tx_hash).toBe(EVM_TX);

    const watched = await pool.query(
      `SELECT chain, tx_hash, token_address, amount, decimals, confirmations, status
       FROM chain_transactions WHERE tx_hash = $1`,
      [EVM_TX],
    );
    expect(watched.rowCount).toBe(1);
    expect(watched.rows[0]).toMatchObject({
      chain: 'eip155:11155111',
      tx_hash: EVM_TX,
      amount: '1250000',
      decimals: 6,
      confirmations: 0,
      status: 'pending',
    });

    vi.spyOn(evmMonitorAdapter, 'observe').mockResolvedValue({
      state: 'confirmed',
      confirmations: 2,
      blockNumber: 1_234,
      logIndex: 7,
    });
    const chainTransactionId = audit.rows[0].changes.chain_transaction_id as string;
    await processEvmConfirmationJob({ chainTransactionId });
    // A duplicate job must not duplicate the immutable ledger event.
    await processEvmConfirmationJob({ chainTransactionId });

    const confirmed = await pool.query(
      `SELECT status, confirmations, block_number, log_index
       FROM chain_transactions WHERE id = $1`,
      [chainTransactionId],
    );
    expect(confirmed.rows[0]).toMatchObject({
      status: 'confirmed',
      confirmations: 2,
      block_number: '1234',
      log_index: 7,
    });

    const ledger = await pool.query(
      `SELECT session_id, chain_transaction_id, amount, amount_base,
              amount_decimals, event_type, status
       FROM ledger_events WHERE chain_transaction_id = $1`,
      [chainTransactionId],
    );
    expect(ledger.rowCount).toBe(1);
    expect(ledger.rows[0]).toMatchObject({
      session_id: null,
      chain_transaction_id: chainTransactionId,
      amount: '1.25000000',
      amount_base: '1250000',
      amount_decimals: 6,
      event_type: 'crypto_withdrawal',
      status: 'completed',
    });
  });

  it('records Stripe/Bridge funding and cash-out audit events', async () => {
    const session = await createSession('cust_evm_funding');
    const accountId = await personalAccountId(session.client_token);
    const user = await lookupUser('cust_evm_funding');
    await approveWalletEligibility(user.id, accountId);

    const wallet = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: EVM_WALLET, chain: 'EIP155:11155111', provider: 'privy' },
    });
    expect(wallet.statusCode).toBe(201);

    const funded = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/funding`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: wallet.json().id,
        direction: 'on_ramp',
        method: 'stripe_card',
        amount: '100.00',
        chain: 'EIP155:1',
        asset: 'USDC',
        status: 'submitted',
        provider_status: 'submitted',
      },
    });
    expect(funded.statusCode).toBe(204);

    const cashOut = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/funding`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: wallet.json().id,
        direction: 'off_ramp',
        method: 'bridge_bank',
        amount: '50.00',
        chain: 'EIP155:1',
        asset: 'USDC',
      },
    });
    expect(cashOut.statusCode).toBe(204);

    const stripeCashOut = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/funding`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: wallet.json().id,
        direction: 'off_ramp',
        method: 'stripe_card',
        amount: '50.00',
        chain: 'EIP155:1',
      },
    });
    expect(stripeCashOut.statusCode).toBe(422);
    expect(stripeCashOut.json().error_code).toBe('unsupported_funding_method');

    const missingAmount = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${accountId}/wallets/funding`,
      headers: {
        authorization: `Bearer ${session.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: wallet.json().id,
        direction: 'off_ramp',
        method: 'bridge_bank',
        chain: 'EIP155:1',
      },
    });
    expect(missingAmount.statusCode).toBe(422);
    expect(missingAmount.json().error_code).toBe('invalid_amount');

    const pool = getPool();
    const fundingAudit = await pool.query(
      `SELECT action, changes FROM audit_logs WHERE action = 'wallet.funding_submitted'`,
    );
    expect(fundingAudit.rowCount).toBe(1);
    expect(fundingAudit.rows[0].changes.method).toBe('stripe_card');
    expect(fundingAudit.rows[0].changes.chain).toBe('EIP155:1');
    expect(fundingAudit.rows[0].changes.fee_band).toBe('interim_privy_bridge_stripe');

    const cashOutAudit = await pool.query(
      `SELECT action, changes FROM audit_logs WHERE action = 'wallet.cashout_requested'`,
    );
    expect(cashOutAudit.rowCount).toBe(1);
    expect(cashOutAudit.rows[0].changes.method).toBe('bridge_bank');
    expect(cashOutAudit.rows[0].changes.status).toBe('requested');
  });

  it('blocks viewers from recording wallet funding', async () => {
    const ownerSession = await createSession('cust_fund_owner');
    const ownerAccountId = await personalAccountId(ownerSession.client_token);
    const viewerSession = await createSession('cust_fund_viewer');
    const viewer = await lookupUser('cust_fund_viewer');
    const owner = await lookupUser('cust_fund_owner');
    await approveWalletEligibility(owner.id, ownerAccountId);

    const wallet = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${ownerAccountId}/wallets`,
      headers: {
        authorization: `Bearer ${ownerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: { address: EVM_WALLET, chain: 'EIP155:1', provider: 'privy' },
    });
    expect(wallet.statusCode).toBe(201);

    const grant = await app.inject({
      method: 'POST',
      url: `/v1/server/accounts/${ownerAccountId}/access`,
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: { user_id: viewer.id, role: 'viewer' },
    });
    expect(grant.statusCode).toBe(201);

    const denied = await app.inject({
      method: 'POST',
      url: `/v1/client/accounts/${ownerAccountId}/wallets/funding`,
      headers: {
        authorization: `Bearer ${viewerSession.client_token}`,
        'content-type': 'application/json',
      },
      payload: {
        wallet_id: wallet.json().id,
        direction: 'on_ramp',
        method: 'bridge_bank',
        chain: 'EIP155:1',
      },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error_code).toBe('insufficient_account_role');
  });
});
