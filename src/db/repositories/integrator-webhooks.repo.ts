import type { QueryResultRow } from 'pg';

import { query } from '../client.js';

export type WebhookDeliveryStatus = 'pending' | 'delivered' | 'failed';

export interface WebhookSubscription {
  id: string;
  integratorId: string;
  url: string;
  events: string[];
  secretEncrypted: string | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookDelivery {
  id: string;
  subscriptionId: string;
  eventType: string;
  idempotencyKey: string;
  payload: unknown;
  status: WebhookDeliveryStatus;
  attempts: number;
  lastAttemptAt: Date | null;
  responseCode: number | null;
  responseBody: string | null;
  lastError: string | null;
  dlqAt: Date | null;
  createdAt: Date;
}

function mapSubscription(row: QueryResultRow): WebhookSubscription {
  return {
    id: row.id,
    integratorId: row.integrator_id,
    url: row.url,
    events: row.events ?? [],
    secretEncrypted: row.secret_encrypted,
    enabled: row.enabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDelivery(row: QueryResultRow): WebhookDelivery {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    eventType: row.event_type,
    idempotencyKey: row.idempotency_key,
    payload: row.payload,
    status: row.status,
    attempts: row.attempts,
    lastAttemptAt: row.last_attempt_at,
    responseCode: row.response_code,
    responseBody: row.response_body,
    lastError: row.last_error ?? null,
    dlqAt: row.dlq_at ?? null,
    createdAt: row.created_at,
  };
}

export class IntegratorWebhooksRepository {
  async createSubscription(input: {
    integratorId: string;
    url: string;
    events: string[];
    secretEncrypted: string | null;
  }): Promise<WebhookSubscription> {
    const result = await query(
      `INSERT INTO webhook_subscriptions (integrator_id, url, events, secret_encrypted)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [input.integratorId, input.url, input.events, input.secretEncrypted],
    );
    return mapSubscription(result.rows[0]);
  }

  async findSubscriptionById(
    id: string,
    integratorId?: string,
  ): Promise<WebhookSubscription | null> {
    const result = integratorId
      ? await query(
          'SELECT * FROM webhook_subscriptions WHERE id = $1 AND integrator_id = $2',
          [id, integratorId],
        )
      : await query('SELECT * FROM webhook_subscriptions WHERE id = $1', [id]);

    if (result.rowCount === 0) {
      return null;
    }
    return mapSubscription(result.rows[0]);
  }

  async listSubscriptionsByIntegrator(integratorId: string): Promise<WebhookSubscription[]> {
    const result = await query(
      `SELECT * FROM webhook_subscriptions
       WHERE integrator_id = $1
       ORDER BY created_at DESC`,
      [integratorId],
    );
    return result.rows.map(mapSubscription);
  }

  async listActiveSubscriptionsForIntegrator(integratorId: string): Promise<WebhookSubscription[]> {
    const result = await query(
      `SELECT * FROM webhook_subscriptions
       WHERE integrator_id = $1 AND enabled = TRUE
       ORDER BY created_at ASC`,
      [integratorId],
    );
    return result.rows.map(mapSubscription);
  }

  async updateSubscription(
    id: string,
    integratorId: string,
    input: {
      url?: string;
      events?: string[];
      enabled?: boolean;
      secretEncrypted?: string | null;
    },
  ): Promise<WebhookSubscription | null> {
    const result = await query(
      `UPDATE webhook_subscriptions
       SET url = COALESCE($3, url),
           events = COALESCE($4, events),
           enabled = COALESCE($5, enabled),
           secret_encrypted = COALESCE($6, secret_encrypted),
           updated_at = NOW()
       WHERE id = $1 AND integrator_id = $2
       RETURNING *`,
      [
        id,
        integratorId,
        input.url ?? null,
        input.events ?? null,
        input.enabled ?? null,
        input.secretEncrypted !== undefined ? input.secretEncrypted : null,
      ],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapSubscription(result.rows[0]);
  }

  async deleteSubscription(id: string, integratorId: string): Promise<boolean> {
    const result = await query(
      'DELETE FROM webhook_subscriptions WHERE id = $1 AND integrator_id = $2',
      [id, integratorId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Create a delivery, or return the existing row for the same
   * (subscription_id, idempotency_key). `created` is false on dedupe.
   */
  async createDelivery(input: {
    subscriptionId: string;
    eventType: string;
    idempotencyKey: string;
    payload: unknown;
  }): Promise<{ delivery: WebhookDelivery; created: boolean }> {
    const inserted = await query(
      `INSERT INTO webhook_deliveries (subscription_id, event_type, idempotency_key, payload, status)
       VALUES ($1, $2, $3, $4, 'pending')
       ON CONFLICT (subscription_id, idempotency_key) DO NOTHING
       RETURNING *`,
      [
        input.subscriptionId,
        input.eventType,
        input.idempotencyKey,
        JSON.stringify(input.payload),
      ],
    );

    if ((inserted.rowCount ?? 0) > 0) {
      return { delivery: mapDelivery(inserted.rows[0]), created: true };
    }

    const existing = await query(
      `SELECT * FROM webhook_deliveries
       WHERE subscription_id = $1 AND idempotency_key = $2`,
      [input.subscriptionId, input.idempotencyKey],
    );
    return { delivery: mapDelivery(existing.rows[0]), created: false };
  }

  async findDeliveryById(id: string): Promise<WebhookDelivery | null> {
    const result = await query('SELECT * FROM webhook_deliveries WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapDelivery(result.rows[0]);
  }

  async recordDeliveryAttempt(
    id: string,
    input: {
      attempts: number;
      responseCode: number | null;
      responseBody: string | null;
      lastError: string | null;
    },
  ): Promise<void> {
    await query(
      `UPDATE webhook_deliveries
       SET attempts = $2,
           last_attempt_at = NOW(),
           response_code = $3,
           response_body = $4,
           last_error = $5
       WHERE id = $1`,
      [id, input.attempts, input.responseCode, input.responseBody, input.lastError],
    );
  }

  async markDeliveryDelivered(id: string): Promise<void> {
    await query(
      `UPDATE webhook_deliveries
       SET status = 'delivered',
           last_attempt_at = NOW(),
           last_error = NULL
       WHERE id = $1`,
      [id],
    );
  }

  async markDeliveryFailed(id: string, lastError: string): Promise<void> {
    await query(
      `UPDATE webhook_deliveries
       SET status = 'failed',
           last_error = $2,
           dlq_at = NOW(),
           last_attempt_at = NOW()
       WHERE id = $1`,
      [id, lastError],
    );
  }

  async listDeliveries(
    subscriptionId: string,
    integratorId: string,
    options: { startingAfter?: string; limit: number },
  ): Promise<WebhookDelivery[]> {
    const params: unknown[] = [subscriptionId, integratorId, options.limit];
    let startingAfterClause = '';

    if (options.startingAfter) {
      startingAfterClause = `
        AND wd.created_at < (
          SELECT created_at FROM webhook_deliveries WHERE id = $4
        )`;
      params.push(options.startingAfter);
    }

    const result = await query(
      `SELECT wd.*
       FROM webhook_deliveries wd
       INNER JOIN webhook_subscriptions ws ON ws.id = wd.subscription_id
       WHERE wd.subscription_id = $1
         AND ws.integrator_id = $2
         ${startingAfterClause}
       ORDER BY wd.created_at DESC
       LIMIT $3`,
      params,
    );
    return result.rows.map(mapDelivery);
  }

  /** Recent deliveries whose payload mentions a session id (demo /debug). */
  async listRecentForSession(sessionId: string, limit = 20): Promise<WebhookDelivery[]> {
    const result = await query(
      `SELECT wd.*
       FROM webhook_deliveries wd
       WHERE wd.payload::text LIKE '%' || $1 || '%'
       ORDER BY wd.created_at DESC
       LIMIT $2`,
      [sessionId, limit],
    );
    return result.rows.map(mapDelivery);
  }
}

export const integratorWebhooksRepo = new IntegratorWebhooksRepository();
