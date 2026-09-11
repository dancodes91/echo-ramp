import type { Money } from '../../domain/money.js';
import { toBaseUnitsString } from '../../domain/money.js';
import { MovementDirection, MovementStatus, RailOrder, RailOrderEvent } from '../../types/index.js';
import { query } from '../client.js';
import { mapRailOrder, mapRailOrderEvent } from '../mappers.js';

export class RailOrdersRepository {
  async findById(id: string): Promise<RailOrder | null> {
    const result = await query('SELECT * FROM rail_orders WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapRailOrder(result.rows[0]);
  }

  async findByIdempotencyKey(provider: string, idempotencyKey: string): Promise<RailOrder | null> {
    const result = await query(
      `SELECT * FROM rail_orders
       WHERE provider = $1 AND idempotency_key = $2`,
      [provider, idempotencyKey],
    );
    return result.rowCount === 0 ? null : mapRailOrder(result.rows[0]);
  }

  async findByExternalReference(provider: string, externalReference: string): Promise<RailOrder | null> {
    const result = await query(
      `SELECT * FROM rail_orders
       WHERE provider = $1 AND external_reference = $2`,
      [provider, externalReference],
    );
    return result.rowCount === 0 ? null : mapRailOrder(result.rows[0]);
  }

  async findByProviderRef(provider: string, providerRef: string): Promise<RailOrder | null> {
    const result = await query(
      `SELECT * FROM rail_orders
       WHERE provider = $1 AND provider_ref = $2`,
      [provider, providerRef],
    );
    return result.rowCount === 0 ? null : mapRailOrder(result.rows[0]);
  }

  async findByQuoteId(quoteId: string): Promise<RailOrder | null> {
    const result = await query(
      `SELECT * FROM rail_orders
       WHERE rail_quote_id = $1
       ORDER BY created_at ASC
       LIMIT 1`,
      [quoteId],
    );
    return result.rowCount === 0 ? null : mapRailOrder(result.rows[0]);
  }

  async listByAccountId(accountId: string, direction?: MovementDirection): Promise<RailOrder[]> {
    const result = direction
      ? await query(
          `SELECT * FROM rail_orders
           WHERE account_id = $1 AND direction = $2
           ORDER BY created_at DESC`,
          [accountId, direction],
        )
      : await query(
          `SELECT * FROM rail_orders
           WHERE account_id = $1
           ORDER BY created_at DESC`,
          [accountId],
        );
    return result.rows.map(mapRailOrder);
  }

  async listOpen(provider: string, limit = 500): Promise<RailOrder[]> {
    const result = await query(
      `SELECT * FROM rail_orders
       WHERE provider = $1
         AND status IN ('created', 'pending', 'submitted', 'partially_confirmed')
       ORDER BY created_at ASC
       LIMIT $2`,
      [provider, limit],
    );
    return result.rows.map(mapRailOrder);
  }

  async countOpen(): Promise<number> {
    const result = await query(
      `SELECT COUNT(*)::int AS count FROM rail_orders
       WHERE status IN ('created', 'pending', 'submitted', 'partially_confirmed')`,
    );
    return result.rows[0]?.count ?? 0;
  }

  async listFiltered(input: {
    provider?: string;
    status?: MovementStatus;
    limit: number;
  }): Promise<RailOrder[]> {
    const clauses = ['TRUE'];
    const values: unknown[] = [];
    if (input.provider) {
      values.push(input.provider);
      clauses.push(`provider = $${values.length}`);
    }
    if (input.status) {
      values.push(input.status);
      clauses.push(`status = $${values.length}`);
    }
    values.push(input.limit);
    const result = await query(
      `SELECT * FROM rail_orders
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT $${values.length}`,
      values,
    );
    return result.rows.map(mapRailOrder);
  }

  async create(input: {
    accountId: string;
    userId: string;
    railQuoteId?: string | null;
    provider: string;
    direction: MovementDirection;
    corridor: string;
    fiat: Money;
    crypto: Money;
    asset: string;
    chain: string;
    walletId?: string | null;
    providerRef?: string | null;
    externalReference: string;
    idempotencyKey?: string | null;
    instructions?: Record<string, unknown>;
    instructionsExpireAt?: Date | null;
    status?: MovementStatus;
    providerStatus?: string | null;
    failureReason?: string | null;
    settlementMode?: string | null;
    settlementAddress?: string | null;
  }): Promise<RailOrder> {
    const result = await query(
      `INSERT INTO rail_orders (
         account_id, user_id, rail_quote_id, provider, direction, corridor,
         fiat_currency, fiat_amount, fiat_decimals,
         asset, chain, crypto_amount, crypto_decimals,
         wallet_id, provider_ref, external_reference, idempotency_key,
         instructions, instructions_expire_at, status, provider_status, failure_reason,
         settlement_mode, settlement_address
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9,
         $10, $11, $12, $13,
         $14, $15, $16, $17,
         $18::jsonb, $19, $20, $21, $22,
         $23, $24
       )
       RETURNING *`,
      [
        input.accountId,
        input.userId,
        input.railQuoteId ?? null,
        input.provider,
        input.direction,
        input.corridor,
        input.fiat.asset,
        toBaseUnitsString(input.fiat),
        input.fiat.decimals,
        input.asset,
        input.chain,
        toBaseUnitsString(input.crypto),
        input.crypto.decimals,
        input.walletId ?? null,
        input.providerRef ?? null,
        input.externalReference,
        input.idempotencyKey ?? null,
        JSON.stringify(input.instructions ?? {}),
        input.instructionsExpireAt ?? null,
        input.status ?? MovementStatus.Created,
        input.providerStatus ?? null,
        input.failureReason ?? null,
        input.settlementMode ?? null,
        input.settlementAddress ?? null,
      ],
    );
    return mapRailOrder(result.rows[0]);
  }

  async update(input: {
    id: string;
    providerRef?: string | null;
    status: MovementStatus;
    providerStatus?: string | null;
    instructions?: Record<string, unknown>;
    instructionsExpireAt?: Date | null;
    failureReason?: string | null;
    refundTxHash?: string | null;
    submittedAt?: Date | null;
    confirmedAt?: Date | null;
    failedAt?: Date | null;
  }): Promise<RailOrder> {
    const result = await query(
      `UPDATE rail_orders SET
         provider_ref = COALESCE($2, provider_ref),
         status = $3,
         provider_status = COALESCE($4, provider_status),
         instructions = COALESCE($5::jsonb, instructions),
         instructions_expire_at = COALESCE($6, instructions_expire_at),
         failure_reason = $7,
         refund_tx_hash = COALESCE($8, refund_tx_hash),
         submitted_at = COALESCE($9, submitted_at),
         confirmed_at = COALESCE($10, confirmed_at),
         failed_at = COALESCE($11, failed_at),
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.providerRef ?? null,
        input.status,
        input.providerStatus ?? null,
        input.instructions ? JSON.stringify(input.instructions) : null,
        input.instructionsExpireAt ?? null,
        input.failureReason ?? null,
        input.refundTxHash ?? null,
        input.submittedAt ?? null,
        input.confirmedAt ?? null,
        input.failedAt ?? null,
      ],
    );
    return mapRailOrder(result.rows[0]);
  }

  async appendEvent(input: {
    railOrderId: string;
    fromStatus: MovementStatus | null;
    toStatus: MovementStatus;
    reason: string;
    providerStatus?: string | null;
    webhookInboxId?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<RailOrderEvent> {
    const result = await query(
      `INSERT INTO rail_order_events (
         rail_order_id, from_status, to_status, reason, provider_status,
         webhook_inbox_id, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING *`,
      [
        input.railOrderId,
        input.fromStatus,
        input.toStatus,
        input.reason,
        input.providerStatus ?? null,
        input.webhookInboxId ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapRailOrderEvent(result.rows[0]);
  }
}

export const railOrdersRepo = new RailOrdersRepository();
