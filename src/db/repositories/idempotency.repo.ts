import { IdempotencyRecord } from '../../types/index.js';
import { query } from '../client.js';

interface IdempotencyRow {
  key: string;
  method: string;
  path: string;
  request_hash: string | null;
  response_status: number;
  response_body: unknown;
  created_at: Date;
  expires_at: Date;
}

function mapIdempotency(row: IdempotencyRow): IdempotencyRecord {
  return {
    key: row.key,
    method: row.method,
    path: row.path,
    requestHash: row.request_hash ?? null,
    responseStatus: row.response_status,
    responseBody: row.response_body,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export type IdempotencyBeginResult =
  | { outcome: 'acquired' }
  | { outcome: 'replay'; record: IdempotencyRecord }
  | { outcome: 'conflict'; record: IdempotencyRecord }
  | { outcome: 'in_progress' };

export class IdempotencyRepository {
  async findByKey(key: string): Promise<IdempotencyRecord | null> {
    const result = await query(
      'SELECT * FROM idempotency_keys WHERE key = $1 AND expires_at > NOW()',
      [key],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapIdempotency(result.rows[0] as IdempotencyRow);
  }

  /**
   * Claim an idempotency key for a new request, or detect replay / conflict.
   * Pending claims use response_status = 0 until complete() or release().
   */
  async begin(input: {
    key: string;
    method: string;
    path: string;
    requestHash: string;
    expiresAt: Date;
  }): Promise<IdempotencyBeginResult> {
    const inserted = await query(
      `INSERT INTO idempotency_keys (
         key, method, path, request_hash, response_status, response_body, expires_at
       )
       VALUES ($1, $2, $3, $4, 0, '{"pending":true}'::jsonb, $5)
       ON CONFLICT (key) DO NOTHING
       RETURNING *`,
      [input.key, input.method, input.path, input.requestHash, input.expiresAt],
    );

    if ((inserted.rowCount ?? 0) > 0) {
      return { outcome: 'acquired' };
    }

    const existing = await this.findByKey(input.key);
    if (!existing) {
      // Expired between conflict and select — treat as free; retry insert once
      const retry = await query(
        `INSERT INTO idempotency_keys (
           key, method, path, request_hash, response_status, response_body, expires_at
         )
         VALUES ($1, $2, $3, $4, 0, '{"pending":true}'::jsonb, $5)
         ON CONFLICT (key) DO NOTHING
         RETURNING *`,
        [input.key, input.method, input.path, input.requestHash, input.expiresAt],
      );
      if ((retry.rowCount ?? 0) > 0) {
        return { outcome: 'acquired' };
      }
      const again = await this.findByKey(input.key);
      if (!again) {
        return { outcome: 'in_progress' };
      }
      return this.classifyExisting(again, input);
    }

    return this.classifyExisting(existing, input);
  }

  private classifyExisting(
    existing: IdempotencyRecord,
    input: { method: string; path: string; requestHash: string },
  ): IdempotencyBeginResult {
    const hashMismatch =
      existing.requestHash != null &&
      existing.requestHash !== '' &&
      existing.requestHash !== input.requestHash;
    const routeMismatch =
      existing.method.toUpperCase() !== input.method.toUpperCase() ||
      existing.path !== input.path;

    if (hashMismatch || routeMismatch) {
      return { outcome: 'conflict', record: existing };
    }

    if (existing.responseStatus === 0) {
      return { outcome: 'in_progress' };
    }

    return { outcome: 'replay', record: existing };
  }

  async complete(input: {
    key: string;
    responseStatus: number;
    responseBody: unknown;
    expiresAt: Date;
  }): Promise<void> {
    await query(
      `UPDATE idempotency_keys
       SET response_status = $2,
           response_body = $3,
           expires_at = $4
       WHERE key = $1`,
      [input.key, input.responseStatus, JSON.stringify(input.responseBody), input.expiresAt],
    );
  }

  async release(key: string): Promise<void> {
    await query(`DELETE FROM idempotency_keys WHERE key = $1 AND response_status = 0`, [key]);
  }
}

export const idempotencyRepo = new IdempotencyRepository();
