import { LedgerEvent } from '../../types/index.js';
import { query } from '../client.js';
import { mapLedgerEvent } from '../mappers.js';

export type AppendLedgerRow = Omit<LedgerEvent, 'id' | 'createdAt'>;

export class LedgerRepository {
  async append(input: AppendLedgerRow): Promise<LedgerEvent> {
    const result = await query(
      `INSERT INTO ledger_events (
         session_id, user_id, integrator_id, account_id, order_id, transfer_id,
         chain_transaction_id, wallet_action_id, rail_order_id, event_type, asset, amount, amount_base,
         amount_decimals, direction, counterparty, reference_id, tx_hash,
         status, metadata
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15, $16, $17, $18, $19, $20
       )
       RETURNING *`,
      [
        input.sessionId,
        input.userId,
        input.integratorId,
        input.accountId,
        input.orderId,
        input.transferId,
        input.chainTransactionId,
        input.walletActionId ?? null,
        input.railOrderId ?? null,
        input.eventType,
        input.asset,
        input.amount,
        input.amountBase?.toString() ?? null,
        input.amountDecimals,
        input.direction,
        input.counterparty,
        input.referenceId,
        input.txHash,
        input.status,
        JSON.stringify(input.metadata),
      ],
    );
    return mapLedgerEvent(result.rows[0]);
  }

  async findByRailOrderId(railOrderId: string): Promise<LedgerEvent | null> {
    const result = await query('SELECT * FROM ledger_events WHERE rail_order_id = $1', [railOrderId]);
    return result.rowCount === 0 ? null : mapLedgerEvent(result.rows[0]);
  }

  async findByWalletActionId(walletActionId: string): Promise<LedgerEvent | null> {
    const result = await query(
      'SELECT * FROM ledger_events WHERE wallet_action_id = $1',
      [walletActionId],
    );
    return result.rowCount === 0 ? null : mapLedgerEvent(result.rows[0]);
  }

  async findBySessionId(sessionId: string): Promise<LedgerEvent[]> {
    const result = await query(
      `SELECT * FROM ledger_events WHERE session_id = $1 ORDER BY created_at ASC`,
      [sessionId],
    );
    return result.rows.map(mapLedgerEvent);
  }

  async findByAccountId(accountId: string, limit = 50): Promise<LedgerEvent[]> {
    const result = await query(
      `SELECT * FROM ledger_events
       WHERE account_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [accountId, limit],
    );
    return result.rows.map(mapLedgerEvent);
  }
}

export const ledgerRepo = new LedgerRepository();
