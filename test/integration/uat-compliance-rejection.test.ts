import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { LydiamComplianceAdapter } from '../../src/adapters/compliance-handoff.adapter.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { WebhookDispatcherService } from '../../src/services/webhook-dispatcher.service.js';

let app: FastifyInstance;

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      ledger_events,
      webhook_deliveries,
      webhook_subscriptions,
      webhook_inbox,
      orders,
      quotes,
      user_wallets,
      user_named_fiat_accounts,
      compliance_submissions,
      compliance_packs,
      sumsub_kyc_profiles,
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
  LydiamComplianceAdapter.clearTestStore();
  WebhookDispatcherService.clearDeliveryLog();
});

afterAll(async () => {
  if (app) await app.close();
  await closePool();
});

describe('UAT: compliance rejection path', () => {
  it('fails active sessions and dispatches integrator webhook on Lydiam rejection', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/sessions',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      payload: {
        integrator_user_id: 'cust_compliance_reject',
        direction: 'off_ramp',
        source_asset: 'RLUSD',
        target_asset: 'USD',
        amount: '10000.00',
        currency: 'USD',
        corridor: 'US',
      },
    });
    expect(createResponse.statusCode).toBe(201);
    const { session_id: sessionId } = createResponse.json();

    const pool = getPool();
    const sessionRow = await pool.query('SELECT user_id, integrator_id FROM sessions WHERE id = $1', [
      sessionId,
    ]);
    const userId = sessionRow.rows[0].user_id as string;

    await pool.query(
      `INSERT INTO sumsub_kyc_profiles (user_id, sumsub_applicant_id, level, status, raw_snapshot)
       VALUES ($1, 'app-reject', 'basic', 'approved', '{"firstName":"Test","lastName":"User"}')`,
      [userId],
    );

    await pool.query(
      `UPDATE sessions SET state = 'onboarding', sub_status = '{"compliance_handoff":"pending"}'::jsonb WHERE id = $1`,
      [sessionId],
    );

    const packResult = await pool.query(
      `INSERT INTO compliance_packs (user_id, pack) VALUES ($1, '{}') RETURNING id`,
      [userId],
    );
    const packId = packResult.rows[0].id as string;

    const externalRef = 'lydiam-stub-reject01';
    await pool.query(
      `INSERT INTO compliance_submissions (pack_id, user_id, partner, external_ref, status)
       VALUES ($1, $2, 'lydiam', $3, 'pending')`,
      [packId, userId, externalRef],
    );

    const webhookResponse = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/lydiam',
      headers: { 'content-type': 'application/json' },
      payload: {
        event_type: 'compliance_submission_updated',
        external_ref: externalRef,
        status: 'rejected',
      },
    });
    expect(webhookResponse.statusCode).toBe(200);

    const updatedSession = await pool.query('SELECT state FROM sessions WHERE id = $1', [sessionId]);
    expect(updatedSession.rows[0].state).toBe('failed');

    const deliveryLog = WebhookDispatcherService.getDeliveryLog();
    expect(deliveryLog.some((e) => e.eventType === 'failed' && e.sessionId === sessionId)).toBe(true);
  });
});
