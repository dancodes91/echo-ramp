import type pg from 'pg';

import { getPool } from '../client.js';

export type DirectFundingStatus = 'submitted' | 'confirmed' | 'unmatched' | 'rejected' | 'reverted';

export type DirectFundingRecord = {
  id: string;
  tradeId: string;
  reportedByUserId: string;
  chain: string;
  txHash: string;
  fromAddress: string;
  toAddress: string;
  tokenSymbol: string;
  tokenAddress: string;
  decimals: number;
  usdCents: string;
  amountBase: string;
  status: DirectFundingStatus;
  confirmations: number;
  logIndex: number | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Confirmed, unmatched, and reverted reports describe a final receipt and never change. */
export const TERMINAL_DIRECT_FUNDING = new Set<DirectFundingStatus>(['confirmed', 'unmatched', 'reverted']);

function whole(value: unknown): string {
  return String(value ?? '0').split('.')[0] || '0';
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function map(row: Record<string, unknown>): DirectFundingRecord {
  return {
    id: String(row.id),
    tradeId: String(row.trade_id),
    reportedByUserId: String(row.reported_by_user_id),
    chain: String(row.chain),
    txHash: String(row.tx_hash),
    fromAddress: String(row.from_address),
    toAddress: String(row.to_address),
    tokenSymbol: String(row.token_symbol),
    tokenAddress: String(row.token_address),
    decimals: Number(row.decimals),
    usdCents: whole(row.usd_cents),
    amountBase: whole(row.amount_base),
    status: row.status as DirectFundingStatus,
    confirmations: Number(row.confirmations ?? 0),
    logIndex: row.log_index == null ? null : Number(row.log_index),
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

type Db = pg.Pool | pg.PoolClient;

export const tradeDirectFundingsRepo = {
  async findByTx(chain: string, txHash: string, db: Db = getPool()): Promise<DirectFundingRecord | null> {
    const result = await db.query('SELECT * FROM trade_direct_fundings WHERE chain = $1 AND tx_hash = $2', [
      chain,
      txHash.toLowerCase(),
    ]);
    return result.rows[0] ? map(result.rows[0]) : null;
  },

  async lock(client: pg.PoolClient, id: string): Promise<DirectFundingRecord | null> {
    const result = await client.query('SELECT * FROM trade_direct_fundings WHERE id = $1 FOR UPDATE', [id]);
    return result.rows[0] ? map(result.rows[0]) : null;
  },

  async listForTrade(tradeId: string): Promise<DirectFundingRecord[]> {
    const result = await getPool().query(
      'SELECT * FROM trade_direct_fundings WHERE trade_id = $1 ORDER BY created_at ASC',
      [tradeId],
    );
    return result.rows.map(map);
  },

  /** Cents already claimed by reports whose receipts are not final yet. */
  async submittedCents(tradeId: string, excludingId: string | null): Promise<bigint> {
    const result = await getPool().query<{ total: string }>(
      `SELECT COALESCE(SUM(usd_cents), 0)::text AS total
       FROM trade_direct_fundings
       WHERE trade_id = $1 AND status = 'submitted' AND ($2::uuid IS NULL OR id <> $2::uuid)`,
      [tradeId, excludingId],
    );
    return BigInt(whole(result.rows[0]?.total));
  },

  /** Returns null when another report already owns this transaction hash. */
  async insert(input: {
    tradeId: string;
    reportedByUserId: string;
    chain: string;
    txHash: string;
    fromAddress: string;
    toAddress: string;
    tokenSymbol: string;
    tokenAddress: string;
    decimals: number;
    usdCents: bigint;
    amountBase: bigint;
  }): Promise<DirectFundingRecord | null> {
    const result = await getPool().query(
      `INSERT INTO trade_direct_fundings (
         trade_id, reported_by_user_id, chain, tx_hash, from_address, to_address,
         token_symbol, token_address, decimals, usd_cents, amount_base
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (chain, tx_hash) DO NOTHING
       RETURNING *`,
      [
        input.tradeId,
        input.reportedByUserId,
        input.chain,
        input.txHash.toLowerCase(),
        input.fromAddress,
        input.toAddress,
        input.tokenSymbol,
        input.tokenAddress,
        input.decimals,
        input.usdCents.toString(),
        input.amountBase.toString(),
      ],
    );
    return result.rows[0] ? map(result.rows[0]) : null;
  },

  /** A report that is not final may be corrected before its receipt is booked. */
  async redeclare(id: string, input: { fromAddress: string; usdCents: bigint; amountBase: bigint }): Promise<DirectFundingRecord | null> {
    const result = await getPool().query(
      `UPDATE trade_direct_fundings
       SET from_address = $2, usd_cents = $3, amount_base = $4, status = 'submitted',
           failure_reason = NULL, updated_at = NOW()
       WHERE id = $1 AND status IN ('submitted', 'rejected')
       RETURNING *`,
      [id, input.fromAddress, input.usdCents.toString(), input.amountBase.toString()],
    );
    return result.rows[0] ? map(result.rows[0]) : null;
  },

  async setObservation(
    id: string,
    input: {
      status: DirectFundingStatus;
      confirmations: number;
      logIndex: number | null;
      failureReason: string | null;
    },
    db: Db = getPool(),
  ): Promise<DirectFundingRecord | null> {
    const result = await db.query(
      `UPDATE trade_direct_fundings
       SET status = $2, confirmations = $3, log_index = $4, failure_reason = $5, updated_at = NOW()
       WHERE id = $1 AND status IN ('submitted', 'rejected')
       RETURNING *`,
      [id, input.status, input.confirmations, input.logIndex, input.failureReason],
    );
    return result.rows[0] ? map(result.rows[0]) : null;
  },
};
