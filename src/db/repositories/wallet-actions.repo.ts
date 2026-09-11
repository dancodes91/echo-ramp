import { MovementStatus, WalletAction, WalletActionKind } from '../../types/index.js';
import type { Money } from '../../domain/money.js';
import { toBaseUnitsString } from '../../domain/money.js';
import { query } from '../client.js';
import { mapWalletAction } from '../mappers.js';

export class WalletActionsRepository {
  async findById(id: string): Promise<WalletAction | null> {
    const result = await query('SELECT * FROM wallet_actions WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapWalletAction(result.rows[0]);
  }

  async findByProviderActionId(
    provider: string,
    providerActionId: string,
  ): Promise<WalletAction | null> {
    const result = await query(
      `SELECT * FROM wallet_actions
       WHERE provider = $1 AND provider_action_id = $2`,
      [provider, providerActionId],
    );
    return result.rowCount === 0 ? null : mapWalletAction(result.rows[0]);
  }

  async findByIdempotencyKey(provider: string, idempotencyKey: string): Promise<WalletAction | null> {
    const result = await query(
      `SELECT * FROM wallet_actions
       WHERE provider = $1 AND idempotency_key = $2`,
      [provider, idempotencyKey],
    );
    return result.rowCount === 0 ? null : mapWalletAction(result.rows[0]);
  }

  async listByAccountId(accountId: string, kind?: WalletActionKind): Promise<WalletAction[]> {
    const result = kind
      ? await query(
          `SELECT * FROM wallet_actions
           WHERE account_id = $1 AND kind = $2
           ORDER BY created_at DESC`,
          [accountId, kind],
        )
      : await query(
          `SELECT * FROM wallet_actions
           WHERE account_id = $1
           ORDER BY created_at DESC`,
          [accountId],
        );
    return result.rows.map(mapWalletAction);
  }

  async listOpen(provider: string, limit = 200): Promise<WalletAction[]> {
    const result = await query(
      `SELECT * FROM wallet_actions
       WHERE provider = $1
         AND status IN ('created', 'pending', 'submitted')
       ORDER BY created_at ASC
       LIMIT $2`,
      [provider, limit],
    );
    return result.rows.map(mapWalletAction);
  }

  async listOpenByKind(provider: string, kind: WalletActionKind): Promise<WalletAction[]> {
    const result = await query(
      `SELECT * FROM wallet_actions
       WHERE provider = $1 AND kind = $2
         AND status IN ('created', 'pending', 'submitted')
       ORDER BY created_at ASC`,
      [provider, kind],
    );
    return result.rows.map(mapWalletAction);
  }

  async create(input: {
    accountId: string;
    userId: string;
    walletId?: string | null;
    provider: string;
    providerActionId?: string | null;
    kind: WalletActionKind;
    chain?: string | null;
    amount?: Money | null;
    targetAmount?: Money | null;
    targetChain?: string | null;
    status?: MovementStatus;
    providerStatus?: string | null;
    txHash?: string | null;
    fiatDepositAccountId?: string | null;
    fiatPayoutAccountId?: string | null;
    earnPositionId?: string | null;
    idempotencyKey?: string | null;
    failureReason?: string | null;
    metadata?: Record<string, unknown>;
    submittedAt?: Date | null;
  }): Promise<WalletAction> {
    const result = await query(
      `INSERT INTO wallet_actions (
         account_id, user_id, wallet_id, provider, provider_action_id, kind,
         chain, asset, amount, decimals, target_asset, target_chain, target_amount,
         target_decimals, status, provider_status, tx_hash, fiat_deposit_account_id,
         fiat_payout_account_id, earn_position_id, idempotency_key, failure_reason,
         metadata, submitted_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
         $17, $18, $19, $20, $21, $22, $23::jsonb, $24
       )
       RETURNING *`,
      [
        input.accountId,
        input.userId,
        input.walletId ?? null,
        input.provider,
        input.providerActionId ?? null,
        input.kind,
        input.chain ?? null,
        input.amount?.asset ?? null,
        input.amount ? toBaseUnitsString(input.amount) : null,
        input.amount?.decimals ?? null,
        input.targetAmount?.asset ?? null,
        input.targetChain ?? null,
        input.targetAmount ? toBaseUnitsString(input.targetAmount) : null,
        input.targetAmount?.decimals ?? null,
        input.status ?? MovementStatus.Created,
        input.providerStatus ?? null,
        input.txHash ?? null,
        input.fiatDepositAccountId ?? null,
        input.fiatPayoutAccountId ?? null,
        input.earnPositionId ?? null,
        input.idempotencyKey ?? null,
        input.failureReason ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.submittedAt ?? null,
      ],
    );
    return mapWalletAction(result.rows[0]);
  }

  async update(input: {
    id: string;
    providerActionId?: string | null;
    status: MovementStatus;
    providerStatus?: string | null;
    amount?: Money | null;
    targetAmount?: Money | null;
    txHash?: string | null;
    failureReason?: string | null;
    metadata?: Record<string, unknown>;
    submittedAt?: Date | null;
    confirmedAt?: Date | null;
  }): Promise<WalletAction> {
    const result = await query(
      `UPDATE wallet_actions SET
         provider_action_id = COALESCE($2, provider_action_id),
         status = $3,
         provider_status = COALESCE($4, provider_status),
         asset = COALESCE($5, asset),
         amount = COALESCE($6, amount),
         decimals = COALESCE($7, decimals),
         target_asset = COALESCE($8, target_asset),
         target_amount = COALESCE($9, target_amount),
         target_decimals = COALESCE($10, target_decimals),
         tx_hash = COALESCE($11, tx_hash),
         failure_reason = $12,
         metadata = COALESCE($13::jsonb, metadata),
         submitted_at = COALESCE($14, submitted_at),
         confirmed_at = COALESCE($15, confirmed_at),
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.providerActionId ?? null,
        input.status,
        input.providerStatus ?? null,
        input.amount?.asset ?? null,
        input.amount ? toBaseUnitsString(input.amount) : null,
        input.amount?.decimals ?? null,
        input.targetAmount?.asset ?? null,
        input.targetAmount ? toBaseUnitsString(input.targetAmount) : null,
        input.targetAmount?.decimals ?? null,
        input.txHash ?? null,
        input.failureReason ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
        input.submittedAt ?? null,
        input.confirmedAt ?? null,
      ],
    );
    return mapWalletAction(result.rows[0]);
  }
}

export const walletActionsRepo = new WalletActionsRepository();
