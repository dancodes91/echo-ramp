import type { QueryResultRow } from 'pg';
import { query } from '../client.js';

export interface WebhookInboxRecord {
  id: string;
  source: string;
  payload: unknown;
  signatureVerified: boolean;
  externalEventId: string | null;
  processedAt: Date | null;
  createdAt: Date;
}

function mapWebhookInbox(row: QueryResultRow): WebhookInboxRecord {
  return {
    id: row.id,
    source: row.source,
    payload: row.payload,
    signatureVerified: row.signature_verified,
    externalEventId: row.external_event_id ?? null,
    processedAt: row.processed_at,
    createdAt: row.created_at,
  };
}

export class WebhooksRepository {
  async storeInbound(
    source: string,
    payload: unknown,
    signatureVerified = false,
    externalEventId?: string | null,
  ): Promise<{ record: WebhookInboxRecord; duplicate: boolean }> {
    if (externalEventId) {
      const existing = await this.findBySourceAndEventId(source, externalEventId);
      if (existing) {
        return { record: existing, duplicate: true };
      }
    }

    const result = await query(
      `INSERT INTO webhook_inbox (source, payload, signature_verified, external_event_id)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [source, JSON.stringify(payload), signatureVerified, externalEventId ?? null],
    );
    return { record: mapWebhookInbox(result.rows[0]), duplicate: false };
  }

  async markProcessed(id: string): Promise<void> {
    await query(`UPDATE webhook_inbox SET processed_at = NOW() WHERE id = $1`, [id]);
  }

  /**
   * Atomically claims an unprocessed, signature-verified inbox row by setting
   * processed_at. Exactly one concurrent worker wins the claim; the rest get
   * null. Callers must releaseClaim() on failure so redeliveries can retry.
   */
  async claimForProcessing(id: string): Promise<WebhookInboxRecord | null> {
    const result = await query(
      `UPDATE webhook_inbox
       SET processed_at = NOW()
       WHERE id = $1 AND processed_at IS NULL AND signature_verified = TRUE
       RETURNING *`,
      [id],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapWebhookInbox(result.rows[0]);
  }

  async releaseClaim(id: string): Promise<void> {
    await query(`UPDATE webhook_inbox SET processed_at = NULL WHERE id = $1`, [id]);
  }

  async findById(id: string): Promise<WebhookInboxRecord | null> {
    const result = await query('SELECT * FROM webhook_inbox WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapWebhookInbox(result.rows[0]);
  }

  async findBySourceAndEventId(
    source: string,
    externalEventId: string,
  ): Promise<WebhookInboxRecord | null> {
    const result = await query(
      `SELECT * FROM webhook_inbox
       WHERE source = $1 AND external_event_id = $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [source, externalEventId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapWebhookInbox(result.rows[0]);
  }

  async listRecent(limit = 40): Promise<WebhookInboxRecord[]> {
    const result = await query(
      `SELECT * FROM webhook_inbox ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return result.rows.map(mapWebhookInbox);
  }

  /** Prefer inbox rows whose payload mentions the session (demo /debug). */
  async listRecentForSession(sessionId: string, limit = 40): Promise<WebhookInboxRecord[]> {
    const result = await query(
      `SELECT * FROM webhook_inbox
       WHERE payload::text LIKE '%' || $1 || '%'
       ORDER BY created_at DESC
       LIMIT $2`,
      [sessionId, limit],
    );
    if ((result.rowCount ?? 0) > 0) {
      return result.rows.map(mapWebhookInbox);
    }
    // Fallback: recent global inbox so demos still show webhook activity.
    return this.listRecent(limit);
  }
}

export const webhooksRepo = new WebhooksRepository();
