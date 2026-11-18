import type pg from 'pg';

import { getPool } from '../client.js';

export type EscrowEffect = 'funding' | 'release' | 'refund' | 'unmatched';

export interface EscrowLedgerSums {
  fundedCents: bigint;
  settledOutCents: bigint;
}

function centsOf(value: string | number | null): bigint {
  return BigInt(String(value ?? '0').split('.')[0] || '0');
}

export const tradeEscrowRepo = {
  async settledOutCents(tradeId: string): Promise<bigint> {
    const sums = await this.sums(tradeId);
    return sums.settledOutCents;
  },

  async sums(tradeId: string, db: pg.Pool | pg.PoolClient = getPool()): Promise<EscrowLedgerSums> {
    const result = await db.query<{ funded: string; settled: string }>(
      `SELECT
         COALESCE(SUM(usd_cents) FILTER (WHERE effect = 'funding'), 0)::text AS funded,
         COALESCE(SUM(usd_cents) FILTER (WHERE effect IN ('release', 'refund')), 0)::text AS settled
       FROM trade_escrow_transfers
       WHERE trade_id = $1`,
      [tradeId],
    );
    return {
      fundedCents: centsOf(result.rows[0]?.funded ?? '0'),
      settledOutCents: centsOf(result.rows[0]?.settled ?? '0'),
    };
  },

  async claimTransfer(
    client: pg.PoolClient,
    input: {
      tradeId: string;
      /** Null for a direct wallet transfer, which has no Safe proposal. */
      proposalId: string | null;
      directFundingId?: string | null;
      chain: string;
      txHash: string;
      logIndex: number;
      fromAddress: string;
      toAddress: string;
    },
  ): Promise<{ id: string } | null> {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO trade_escrow_transfers (
         trade_id, proposal_id, direct_funding_id, chain, tx_hash, log_index, effect, usd_cents, from_address, to_address
       ) VALUES ($1, $2, $3, $4, $5, $6, 'unmatched', 0, $7, $8)
       ON CONFLICT (chain, tx_hash, log_index) DO NOTHING
       RETURNING id`,
      [
        input.tradeId,
        input.proposalId,
        input.directFundingId ?? null,
        input.chain,
        input.txHash.toLowerCase(),
        input.logIndex,
        input.fromAddress,
        input.toAddress,
      ],
    );
    return inserted.rows[0] ?? null;
  },

  async flagUnmatched(
    client: pg.PoolClient,
    input: {
      tradeId: string;
      proposalId: string;
      chain: string;
      txHash: string;
      logIndex: number;
      fromAddress: string | null;
      toAddress: string | null;
    },
  ): Promise<boolean> {
    const result = await client.query(
      `INSERT INTO trade_escrow_transfers (
         trade_id, proposal_id, chain, tx_hash, log_index, effect, usd_cents,
         from_address, to_address, reconciliation_required
       ) VALUES ($1, $2, $3, $4, $5, 'unmatched', 0, $6, $7, true)
       ON CONFLICT (chain, tx_hash, log_index) DO UPDATE
         SET reconciliation_required = true
         WHERE trade_escrow_transfers.effect = 'unmatched'
       RETURNING id`,
      [
        input.tradeId,
        input.proposalId,
        input.chain,
        input.txHash.toLowerCase(),
        input.logIndex,
        input.fromAddress,
        input.toAddress,
      ],
    );
    return (result.rowCount ?? 0) > 0;
  },

  async sumsExcluding(client: pg.PoolClient, tradeId: string, transferId: string): Promise<EscrowLedgerSums> {
    const result = await client.query<{ funded: string; settled: string }>(
      `SELECT
         COALESCE(SUM(usd_cents) FILTER (WHERE effect = 'funding'), 0)::text AS funded,
         COALESCE(SUM(usd_cents) FILTER (WHERE effect IN ('release', 'refund')), 0)::text AS settled
       FROM trade_escrow_transfers
       WHERE trade_id = $1 AND id <> $2`,
      [tradeId, transferId],
    );
    return {
      fundedCents: centsOf(result.rows[0]?.funded ?? '0'),
      settledOutCents: centsOf(result.rows[0]?.settled ?? '0'),
    };
  },

  async finishTransfer(
    client: pg.PoolClient,
    input: {
      transferId: string;
      proposalId: string | null;
      txHash: string;
      logIndex: number;
      effect: EscrowEffect;
      usdCents: bigint;
      tradeId: string;
      milestoneId: string | null;
      tradeCents: bigint;
    },
  ): Promise<void> {
    const needsReconciliation = input.effect === 'unmatched';
    await client.query(
      `UPDATE trade_escrow_transfers
       SET effect = $2, usd_cents = $3, reconciliation_required = $4
       WHERE id = $1`,
      [input.transferId, input.effect, input.usdCents.toString(), needsReconciliation],
    );
    if (!needsReconciliation && input.proposalId) {
      await client.query(
        `UPDATE safe_proposals
         SET settlement_applied_at = NOW(),
             settlement_tx_hash = $2,
             settlement_log_index = $3
         WHERE id = $1`,
        [input.proposalId, input.txHash.toLowerCase(), input.logIndex],
      );
    }
    if (input.effect === 'funding') {
      const funded = await client.query<{ confirmed: string }>(
        `UPDATE trades
         SET confirmed_funded_cents = (
           SELECT COALESCE(SUM(usd_cents), 0)
           FROM trade_escrow_transfers
           WHERE trade_id = $1 AND effect = 'funding'
         ),
         updated_at = NOW()
         WHERE id = $1
         RETURNING confirmed_funded_cents::text AS confirmed`,
        [input.tradeId],
      );
      if (centsOf(funded.rows[0]?.confirmed ?? '0') >= input.tradeCents) {
        await client.query(
          `UPDATE trades
           SET commercial_phase = 'executing', escrow_status = 'funded', updated_at = NOW()
           WHERE id = $1 AND commercial_phase <> 'frozen'`,
          [input.tradeId],
        );
      }
    }
    if ((input.effect === 'release' || input.effect === 'refund') && input.milestoneId) {
      const task = input.effect === 'release' ? 'released' : 'refunded';
      await client.query(
        'UPDATE trade_milestones SET task_status = $3 WHERE trade_id = $1 AND id = $2',
        [input.tradeId, input.milestoneId, task],
      );
      const milestones = await client.query<{ task_status: string }>(
        'SELECT task_status FROM trade_milestones WHERE trade_id = $1',
        [input.tradeId],
      );
      const closed = milestones.rows.length > 0 && milestones.rows.every((row) => row.task_status === task);
      if (closed) {
        await client.query(
          `UPDATE trades
           SET commercial_phase = 'closed', escrow_status = $2, updated_at = NOW()
           WHERE id = $1 AND commercial_phase <> 'frozen'`,
          [input.tradeId, task === 'released' ? 'released' : 'refunded'],
        );
      }
    }
  },
};
