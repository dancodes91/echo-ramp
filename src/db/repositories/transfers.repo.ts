import { EchoTransfer, TransferStatus } from '../../types/index.js';
import { query } from '../client.js';
import type { QueryResultRow } from 'pg';

function mapTransfer(row: QueryResultRow): EchoTransfer {
  return {
    id: row.id,
    sessionId: row.session_id,
    sourceWalletId: row.source_wallet_id,
    destinationWalletId: row.destination_wallet_id,
    sourceAccountId: row.source_account_id ?? null,
    destinationAccountId: row.destination_account_id ?? null,
    asset: row.asset,
    amount: row.amount,
    txHash: row.tx_hash,
    status: row.status as TransferStatus,
    idempotencyKey: row.idempotency_key ?? null,
    requestFingerprint: row.request_fingerprint ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class TransfersRepository {
  async findById(id: string): Promise<EchoTransfer | null> {
    const result = await query('SELECT * FROM transfers WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapTransfer(result.rows[0]);
  }

  async findByIdForSession(id: string, sessionId: string): Promise<EchoTransfer | null> {
    const result = await query(
      'SELECT * FROM transfers WHERE id = $1 AND session_id = $2',
      [id, sessionId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapTransfer(result.rows[0]);
  }

  async findByIdForSourceAccount(id: string, accountId: string): Promise<EchoTransfer | null> {
    const result = await query(
      `SELECT * FROM transfers
       WHERE id = $1 AND session_id IS NULL AND source_account_id = $2`,
      [id, accountId],
    );
    return result.rowCount === 0 ? null : mapTransfer(result.rows[0]);
  }

  async findByAccountId(accountId: string, limit = 50): Promise<EchoTransfer[]> {
    const result = await query(
      `SELECT * FROM transfers
       WHERE source_account_id = $1 OR destination_account_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [accountId, limit],
    );
    return result.rows.map(mapTransfer);
  }

  async findBySessionId(sessionId: string): Promise<EchoTransfer | null> {
    const result = await query(
      `SELECT * FROM transfers WHERE session_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [sessionId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapTransfer(result.rows[0]);
  }

  async findBySourceAccountAndIdempotencyKey(
    sourceAccountId: string,
    idempotencyKey: string,
  ): Promise<EchoTransfer | null> {
    const result = await query(
      `SELECT * FROM transfers
       WHERE session_id IS NULL
         AND source_account_id = $1
         AND idempotency_key = $2`,
      [sourceAccountId, idempotencyKey],
    );
    return result.rowCount === 0 ? null : mapTransfer(result.rows[0]);
  }

  async createAccountScoped(input: {
    sourceWalletId: string;
    destinationWalletId: string;
    sourceAccountId: string;
    asset: string;
    amount: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{ transfer: EchoTransfer; created: boolean } | null> {
    const result = await query(
      `WITH wallet_pair AS (
         SELECT sw.id AS source_wallet_id,
                sw.account_id AS source_account_id,
                dw.id AS destination_wallet_id,
                dw.account_id AS destination_account_id
         FROM user_wallets sw
         CROSS JOIN user_wallets dw
         WHERE sw.id = $1
           AND sw.account_id = $3
           AND dw.id = $2
       ),
       inserted AS (
         INSERT INTO transfers (
           session_id, source_wallet_id, destination_wallet_id,
           source_account_id, destination_account_id,
           asset, amount, tx_hash, status, idempotency_key, request_fingerprint
         )
         SELECT NULL, source_wallet_id, destination_wallet_id,
                source_account_id, destination_account_id,
                $4, $5, NULL, $6, $7, $8
         FROM wallet_pair
         ON CONFLICT (source_account_id, idempotency_key)
           WHERE session_id IS NULL
         DO NOTHING
         RETURNING *
       )
       SELECT inserted.*, TRUE AS was_created FROM inserted
       UNION ALL
       SELECT transfers.*, FALSE AS was_created FROM transfers
       WHERE session_id IS NULL
         AND source_account_id = $3
         AND idempotency_key = $7
       LIMIT 1`,
      [
        input.sourceWalletId,
        input.destinationWalletId,
        input.sourceAccountId,
        input.asset,
        input.amount,
        TransferStatus.Pending,
        input.idempotencyKey,
        input.requestFingerprint,
      ],
    );
    return result.rowCount === 0
      ? null
      : { transfer: mapTransfer(result.rows[0]), created: result.rows[0].was_created === true };
  }

  async create(input: Omit<EchoTransfer, 'id' | 'createdAt' | 'updatedAt'>): Promise<EchoTransfer> {
    const result = await query(
      `INSERT INTO transfers (
         session_id, source_wallet_id, destination_wallet_id,
         source_account_id, destination_account_id,
         asset, amount, tx_hash, status, idempotency_key, request_fingerprint
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        input.sessionId,
        input.sourceWalletId,
        input.destinationWalletId,
        input.sourceAccountId,
        input.destinationAccountId,
        input.asset,
        input.amount,
        input.txHash,
        input.status,
        input.idempotencyKey,
        input.requestFingerprint,
      ],
    );
    return mapTransfer(result.rows[0]);
  }

  async updateStatus(
    id: string,
    status: TransferStatus,
    txHash?: string | null,
  ): Promise<EchoTransfer> {
    const result = await query(
      `UPDATE transfers
       SET status = $2,
           tx_hash = COALESCE($3, tx_hash),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, status, txHash ?? null],
    );
    if (result.rowCount === 0) {
      throw new Error(`Transfer not found: ${id}`);
    }
    return mapTransfer(result.rows[0]);
  }
}

export const transfersRepo = new TransfersRepository();
