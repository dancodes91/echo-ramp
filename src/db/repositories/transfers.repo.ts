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

  async create(input: Omit<EchoTransfer, 'id' | 'createdAt' | 'updatedAt'>): Promise<EchoTransfer> {
    const result = await query(
      `INSERT INTO transfers (
         session_id, source_wallet_id, destination_wallet_id,
         source_account_id, destination_account_id,
         asset, amount, tx_hash, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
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
