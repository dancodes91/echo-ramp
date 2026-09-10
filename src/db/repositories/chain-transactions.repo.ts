import {
  ChainTransaction,
  ChainTransactionDirection,
  ChainTransactionStatus,
} from '../../types/index.js';
import type { Money } from '../../domain/money.js';
import { toBaseUnitsString } from '../../domain/money.js';
import { query } from '../client.js';
import { mapChainTransaction } from '../mappers.js';

export class ChainTransactionsRepository {
  async findById(id: string): Promise<ChainTransaction | null> {
    const result = await query('SELECT * FROM chain_transactions WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapChainTransaction(result.rows[0]);
  }

  async findByTransfer(
    chain: string,
    txHash: string,
    logIndex: number | null = null,
  ): Promise<ChainTransaction | null> {
    const result = await query(
      `SELECT * FROM chain_transactions
       WHERE chain = $1 AND tx_hash = $2 AND COALESCE(log_index, -1) = COALESCE($3, -1)`,
      [chain, txHash.toLowerCase(), logIndex],
    );
    return result.rowCount === 0 ? null : mapChainTransaction(result.rows[0]);
  }

  async create(input: {
    accountId: string;
    initiatedBy?: string | null;
    chain: string;
    txHash: string;
    direction: ChainTransactionDirection;
    fromAddress: string;
    toAddress: string;
    tokenAddress: string;
    amount: Money;
    requiredConfirmations: number;
    railOrderId?: string | null;
  }): Promise<ChainTransaction> {
    const result = await query(
      `INSERT INTO chain_transactions (
         account_id, initiated_by, chain, tx_hash, direction, from_address,
         to_address, token_address, asset, amount, decimals,
         required_confirmations, rail_order_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (
         chain, tx_hash, account_id, direction, to_address, token_address, amount
       )
       DO UPDATE SET updated_at = chain_transactions.updated_at
       RETURNING *`,
      [
        input.accountId,
        input.initiatedBy ?? null,
        input.chain,
        input.txHash.toLowerCase(),
        input.direction,
        input.fromAddress.toLowerCase(),
        input.toAddress.toLowerCase(),
        input.tokenAddress.toLowerCase(),
        input.amount.asset,
        toBaseUnitsString(input.amount),
        input.amount.decimals,
        input.requiredConfirmations,
        input.railOrderId ?? null,
      ],
    );
    return mapChainTransaction(result.rows[0]);
  }

  async recordObservation(input: {
    id: string;
    status: ChainTransactionStatus;
    confirmations: number;
    blockNumber?: number | null;
    logIndex?: number | null;
    failureReason?: string | null;
    confirmedAt?: Date | null;
  }): Promise<ChainTransaction> {
    const result = await query(
      `UPDATE chain_transactions
       SET status = $2,
           confirmations = $3,
           block_number = COALESCE($4, block_number),
           log_index = COALESCE($5, log_index),
           failure_reason = $6,
           confirmed_at = $7,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.status,
        input.confirmations,
        input.blockNumber ?? null,
        input.logIndex ?? null,
        input.failureReason ?? null,
        input.confirmedAt ?? null,
      ],
    );
    if (result.rowCount === 0) {
      throw new Error(`Chain transaction ${input.id} not found`);
    }
    return mapChainTransaction(result.rows[0]);
  }
}

export const chainTransactionsRepo = new ChainTransactionsRepository();
