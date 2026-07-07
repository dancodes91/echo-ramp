import { EchoTransfer, TransferStatus } from '../../types/index.js';
import { query } from '../client.js';
import type { QueryResultRow } from 'pg';

function mapTransfer(row: QueryResultRow): EchoTransfer {
  return {
    id: row.id,
    sessionId: row.session_id,
    sourceWalletId: row.source_wallet_id,
    destinationWalletId: row.destination_wallet_id,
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

  async create(input: Omit<EchoTransfer, 'id' | 'createdAt' | 'updatedAt'>): Promise<EchoTransfer> {
    const result = await query(
      `INSERT INTO transfers (
         session_id, source_wallet_id, destination_wallet_id,
         asset, amount, tx_hash, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        input.sessionId,
        input.sourceWalletId,
        input.destinationWalletId,
        input.asset,
        input.amount,
        input.txHash,
        input.status,
      ],
    );
    return mapTransfer(result.rows[0]);
  }
}

export const transfersRepo = new TransfersRepository();
