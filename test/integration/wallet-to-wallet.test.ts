import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { WebhookDispatcherService } from '../../src/services/webhook-dispatcher.service.js';

const SOURCE_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const DEST_WALLET = 'rPT1Sjq2YGrB5ok1vD4RjfHWzaf7Ue6cht';
const TX_HASH = 'W2WTXHASH1234567890ABCDEF';

let app: FastifyInstance;

async function approveSessionUser(sessionId: string): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO privy_identities (user_id, privy_did, kyc_status)
     SELECT user_id, 'did:privy:' || user_id::text, 'approved'
     FROM sessions WHERE id = $1`,
    [sessionId],
  );
}

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_deliveries,
      webhook_subscriptions,
      transfers,
      webhook_inbox,
      orders,
      quotes,
      user_wallets,
      idempotency_keys,
      sessions,
      end_users,
      integrator_accounts
    CASCADE
  `);
}

beforeAll(async () => {
  await runMigrations();
  app = await buildApp();
});

beforeEach(async () => {
  await resetDatabase();
  await seedDevIntegrator();
  WebhookDispatcherService.clearDeliveryLog();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('wallet-to-wallet corridor E2E', () => {
  it('initiates transfer, confirms on-chain tx, completes session', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_w2w_full',
        direction: 'wallet_to_wallet',
        source_asset: 'RLUSD',
        target_asset: 'RLUSD',
        amount: '1000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    expect(createResponse.statusCode).toBe(201);
    const { client_token: clientToken, session_id: sessionId } = createResponse.json();
    await approveSessionUser(sessionId);

    const sourceWalletResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { address: SOURCE_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(sourceWalletResponse.statusCode).toBe(201);
    const sourceWalletId = sourceWalletResponse.json().id as string;

    const destWalletResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { address: DEST_WALLET, chain: 'XRPL', asset: 'RLUSD' },
    });
    expect(destWalletResponse.statusCode).toBe(201);
    const destWalletId = destWalletResponse.json().id as string;

    const initiateResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/transfers',
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: {
        source_wallet_id: sourceWalletId,
        destination_wallet_id: destWalletId,
        amount: '1000.00',
      },
    });
    expect(initiateResponse.statusCode).toBe(201);
    const initiateBody = initiateResponse.json();
    expect(initiateBody.status).toBe('screening_passed');
    expect(initiateBody.transfer_id).toBeTruthy();

    const instructionsResponse = await app.inject({
      method: 'GET',
      url: `/v1/client/transfers/${initiateBody.transfer_id}/payment-instructions`,
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(instructionsResponse.statusCode).toBe(200);
    const instructions = instructionsResponse.json();
    expect(instructions.source_address).toBe(SOURCE_WALLET);
    expect(instructions.destination).toBe(DEST_WALLET);
    expect(instructions.amount).toMatch(/^1000(\.0+)?$/);
    expect(instructions.asset).toBe('RLUSD');
    expect(instructions.issuer).toBeTruthy();
    expect(instructions.ws_url).toMatch(/^wss:\/\//);
    expect(instructions.memo).toBe(initiateBody.transfer_id);

    const deliveryLog = WebhookDispatcherService.getDeliveryLog();
    expect(deliveryLog.some((e) => e.eventType === 'transfer_screening_passed')).toBe(true);

    const confirmResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/transfers/${initiateBody.transfer_id}/confirm`,
      headers: {
        authorization: `Bearer ${clientToken}`,
        'content-type': 'application/json',
      },
      payload: { tx_hash: TX_HASH },
    });
    expect(confirmResponse.statusCode).toBe(200);
    expect(confirmResponse.json().status).toBe('completed');
    expect(confirmResponse.json().tx_hash).toBe(TX_HASH);

    const getResponse = await app.inject({
      method: 'GET',
      url: `/v1/client/transfers/${initiateBody.transfer_id}`,
      headers: { authorization: `Bearer ${clientToken}` },
    });
    expect(getResponse.statusCode).toBe(200);
    expect(getResponse.json().status).toBe('completed');

    const pool = getPool();
    const sessionRow = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(sessionRow.rows[0].state).toBe('completed');

    const ledgerRow = await pool.query(
      `SELECT event_type, reference_id FROM ledger_events
       WHERE session_id = $1 AND event_type = 'internal_transfer'`,
      [sessionId],
    );
    expect(ledgerRow.rowCount).toBe(1);
    expect(ledgerRow.rows[0].reference_id).toBe(TX_HASH);

    expect(deliveryLog.some((e) => e.eventType === 'transfer_completed')).toBe(true);
  });

  it('rejects transfer confirm with invalid tx hash', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_w2w_fail',
        direction: 'wallet_to_wallet',
        source_asset: 'RLUSD',
        target_asset: 'RLUSD',
        amount: '500.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    const { client_token: clientToken, session_id: sessionId } = createResponse.json();
    await approveSessionUser(sessionId);

    const sourceWallet = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'application/json' },
      payload: { address: SOURCE_WALLET, chain: 'XRPL' },
    });
    const destWallet = await app.inject({
      method: 'POST',
      url: '/v1/client/wallets',
      headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'application/json' },
      payload: { address: DEST_WALLET, chain: 'XRPL' },
    });

    const initiateResponse = await app.inject({
      method: 'POST',
      url: '/v1/client/transfers',
      headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'application/json' },
      payload: {
        source_wallet_id: sourceWallet.json().id,
        destination_wallet_id: destWallet.json().id,
        amount: '500.00',
      },
    });
    const transferId = initiateResponse.json().transfer_id as string;

    const confirmResponse = await app.inject({
      method: 'POST',
      url: `/v1/client/transfers/${transferId}/confirm`,
      headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'application/json' },
      payload: { tx_hash: 'INVALID_TX_HASH_12345' },
    });
    expect(confirmResponse.statusCode).toBe(200);
    expect(confirmResponse.json().status).toBe('failed');
  });
});
