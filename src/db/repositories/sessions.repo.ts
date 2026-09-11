import { EchoSession, SessionState } from '../../types/index.js';
import { query } from '../client.js';
import { mapSession } from '../mappers.js';

export class SessionsRepository {
  async findById(id: string): Promise<EchoSession | null> {
    const result = await query('SELECT * FROM sessions WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapSession(result.rows[0]);
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<EchoSession | null> {
    const result = await query('SELECT * FROM sessions WHERE idempotency_key = $1', [
      idempotencyKey,
    ]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapSession(result.rows[0]);
  }

  async create(input: {
    integratorId: string;
    userId: string;
    accountId: string;
    direction: EchoSession['direction'];
    sourceAsset: string;
    targetAsset: string;
    amountNumeric?: string | null;
    amountCurrency?: string | null;
    state: SessionState;
    subStatus?: EchoSession['subStatus'];
    corridor: string;
    metadata: Record<string, unknown>;
    idempotencyKey: string;
    expiresAt: Date;
  }): Promise<EchoSession> {
    const result = await query(
      `INSERT INTO sessions (
         integrator_id, user_id, account_id, direction, source_asset, target_asset,
         amount_numeric, amount_currency, state, sub_status, corridor, metadata,
         idempotency_key, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14)
       RETURNING *`,
      [
        input.integratorId,
        input.userId,
        input.accountId,
        input.direction,
        input.sourceAsset,
        input.targetAsset,
        input.amountNumeric ?? null,
        input.amountCurrency ?? null,
        input.state,
        JSON.stringify(input.subStatus ?? {}),
        input.corridor,
        JSON.stringify(input.metadata),
        input.idempotencyKey,
        input.expiresAt,
      ],
    );
    return mapSession(result.rows[0]);
  }

  async updateAccount(
    id: string,
    accountId: string,
    subStatus: EchoSession['subStatus'],
  ): Promise<EchoSession> {
    const result = await query(
      `UPDATE sessions
       SET account_id = $2, sub_status = $3::jsonb, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, accountId, JSON.stringify(subStatus)],
    );
    if (result.rowCount === 0) {
      throw new Error(`Session not found: ${id}`);
    }
    return mapSession(result.rows[0]);
  }

  /**
   * @internal Only SessionStateMachineService should call this directly.
   */
  async updateState(
    id: string,
    state: SessionState,
    subStatus: EchoSession['subStatus'] = {},
  ): Promise<EchoSession> {
    const result = await query(
      `UPDATE sessions
       SET state = $2, sub_status = $3::jsonb, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, state, JSON.stringify(subStatus)],
    );
    if (result.rowCount === 0) {
      throw new Error(`Session not found: ${id}`);
    }
    return mapSession(result.rows[0]);
  }

  /**
   * @internal Deprecated — use SessionStateMachineService.transitionEligibleSessionsForUser.
   */
  async updateStateForUser(userId: string, state: SessionState): Promise<void> {
    await query(
      `UPDATE sessions SET state = $2, updated_at = NOW()
       WHERE user_id = $1 AND state NOT IN ('completed', 'failed', 'cancelled')`,
      [userId, state],
    );
  }

  async findActiveByUserId(userId: string): Promise<EchoSession[]> {
    const result = await query(
      `SELECT * FROM sessions
       WHERE user_id = $1 AND state NOT IN ('completed', 'failed', 'cancelled')
       ORDER BY created_at DESC`,
      [userId],
    );
    return result.rows.map(mapSession);
  }

  async mergeMetadata(id: string, patch: Record<string, unknown>): Promise<void> {
    await query(
      `UPDATE sessions
       SET metadata = metadata || $2::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [id, JSON.stringify(patch)],
    );
  }

  async mergeMetadataForUser(userId: string, patch: Record<string, unknown>): Promise<void> {
    await query(
      `UPDATE sessions
       SET metadata = metadata || $2::jsonb, updated_at = NOW()
       WHERE user_id = $1 AND state NOT IN ('completed', 'failed', 'cancelled')`,
      [userId, JSON.stringify(patch)],
    );
  }

  async incrementClientTokenVersion(id: string): Promise<EchoSession> {
    const result = await query(
      `UPDATE sessions
       SET client_token_version = client_token_version + 1, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    if (result.rowCount === 0) {
      throw new Error(`Session not found: ${id}`);
    }
    return mapSession(result.rows[0]);
  }

  async listRecent(limit = 50): Promise<EchoSession[]> {
    const result = await query(
      `SELECT * FROM sessions ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return result.rows.map(mapSession);
  }
}

export const sessionsRepo = new SessionsRepository();
