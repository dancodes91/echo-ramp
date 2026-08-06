import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { integratorWebhooksRepo } from '../../src/db/repositories/integrator-webhooks.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../src/db/seed.js';
import { verifyWebhookPayload } from '../../src/lib/webhook-signature.js';
import { integratorWebhookService } from '../../src/services/integrator-webhook.service.js';
import { WebhookDispatcherService } from '../../src/services/webhook-dispatcher.service.js';

const WEBHOOK_SECRET = 'test_webhook_secret_abcdef12';

let app: FastifyInstance;
let integratorId: string;
let mockServer: Server | undefined;
let mockPort = 0;
let requestCount = 0;
const receivedRequests: Array<{
  body: string;
  signature: string | undefined;
  idempotencyKey: string | undefined;
}> = [];

async function resetDatabase(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    TRUNCATE
      webhook_deliveries,
      webhook_subscriptions,
      ledger_events,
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

  mockServer = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requestCount += 1;
      receivedRequests.push({
        body,
        signature: req.headers['x-echo-signature'] as string | undefined,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
      });

      if (requestCount === 1) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('temporary failure');
        return;
      }

      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
    });
  });

  await new Promise<void>((resolve) => {
    mockServer.listen(0, '127.0.0.1', () => resolve());
  });
  mockPort = (mockServer.address() as AddressInfo).port;
});

beforeEach(async () => {
  await resetDatabase();
  await seedDevIntegrator();
  WebhookDispatcherService.clearDeliveryLog();
  requestCount = 0;
  receivedRequests.length = 0;

  const pool = getPool();
  const row = await pool.query('SELECT id FROM integrator_accounts LIMIT 1');
  integratorId = row.rows[0].id as string;
});

afterAll(async () => {
  if (app) await app.close();
  if (mockServer) {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  }
  await closePool();
});

describe('outbound integrator webhooks', () => {
  it('registers endpoint, delivers signed webhook, and retries after HTTP 500', async () => {
    const registerResponse = await app.inject({
      method: 'POST',
      url: '/v1/server/webhooks/endpoints',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: {
        url: `http://127.0.0.1:${mockPort}/echo-webhook`,
        events: ['order.submitted'],
        secret: WEBHOOK_SECRET,
      },
    });

    expect(registerResponse.statusCode).toBe(201);
    const { webhook_subscription_id: subscriptionId } = registerResponse.json();

    const sessionId = randomUUID();
    await integratorWebhookService.dispatchTestEvent(integratorId, sessionId, 'compliance_pending', {
      order_id: randomUUID(),
      compliance_status: 'pending',
    });

    expect(requestCount).toBe(2);
    expect(receivedRequests.length).toBe(2);

    const lastRequest = receivedRequests[1]!;
    expect(lastRequest.signature).toBeDefined();
    expect(verifyWebhookPayload(WEBHOOK_SECRET, lastRequest.body, lastRequest.signature!)).toBe(
      true,
    );

    const payload = JSON.parse(lastRequest.body) as {
      event: string;
      session_id: string;
      idempotency_key: string;
      data: Record<string, unknown>;
    };
    expect(payload.event).toBe('order.submitted');
    expect(payload.session_id).toBe(sessionId);
    expect(payload.idempotency_key).toMatch(/^echo_wh_/);
    expect(lastRequest.idempotencyKey).toBe(payload.idempotency_key);

    const deliveries = await integratorWebhooksRepo.listDeliveries(subscriptionId, integratorId, {
      limit: 10,
    });
    expect(deliveries[0]?.status).toBe('delivered');
    expect(deliveries[0]?.attempts).toBe(2);
    expect(deliveries[0]?.responseCode).toBe(200);
    expect(deliveries[0]?.idempotencyKey).toBe(payload.idempotency_key);
  });

  it('dedupes duplicate dispatch with the same outbound idempotency key', async () => {
    await app.inject({
      method: 'POST',
      url: '/v1/server/webhooks/endpoints',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: {
        url: `http://127.0.0.1:${mockPort}/echo-webhook`,
        events: ['order.submitted'],
        secret: WEBHOOK_SECRET,
      },
    });

    const sessionId = randomUUID();
    const data = { order_id: randomUUID(), compliance_status: 'pending' };

    await integratorWebhookService.dispatchTestEvent(integratorId, sessionId, 'compliance_pending', data);
    const afterFirst = requestCount;

    await integratorWebhookService.dispatchTestEvent(integratorId, sessionId, 'compliance_pending', data);

    // Second dispatch must not create another HTTP delivery (same idempotency key).
    expect(requestCount).toBe(afterFirst);

    const pool = getPool();
    const count = await pool.query(
      `SELECT COUNT(*)::int AS count FROM webhook_deliveries WHERE event_type = 'order.submitted'`,
    );
    expect(count.rows[0].count).toBe(1);
  });

  it('lists webhook endpoints for the integrator', async () => {
    await app.inject({
      method: 'POST',
      url: '/v1/server/webhooks/endpoints',
      headers: {
        'x-api-key': DEV_INTEGRATOR.apiKey,
        'content-type': 'application/json',
      },
      payload: {
        url: `http://127.0.0.1:${mockPort}/echo-webhook`,
        events: ['order.filled'],
      },
    });

    const listResponse = await app.inject({
      method: 'GET',
      url: '/v1/server/webhooks/endpoints',
      headers: { 'x-api-key': DEV_INTEGRATOR.apiKey },
    });

    expect(listResponse.statusCode).toBe(200);
    const body = listResponse.json() as { endpoints: Array<{ url: string; events: string[] }> };
    expect(body.endpoints.length).toBe(1);
    expect(body.endpoints[0]?.events).toContain('order.filled');
  });
});
