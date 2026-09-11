import { EarnPosition, EarnPositionStatus } from '../../types/index.js';
import type { Money } from '../../domain/money.js';
import { toBaseUnitsString } from '../../domain/money.js';
import { query } from '../client.js';
import { mapEarnPosition } from '../mappers.js';

export class EarnPositionsRepository {
  async findById(id: string): Promise<EarnPosition | null> {
    const result = await query('SELECT * FROM earn_positions WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapEarnPosition(result.rows[0]);
  }

  async findByVault(accountId: string, provider: string, vaultRef: string): Promise<EarnPosition | null> {
    const result = await query(
      `SELECT * FROM earn_positions
       WHERE account_id = $1 AND provider = $2 AND vault_ref = $3`,
      [accountId, provider, vaultRef],
    );
    return result.rowCount === 0 ? null : mapEarnPosition(result.rows[0]);
  }

  async listByAccountId(accountId: string): Promise<EarnPosition[]> {
    const result = await query(
      `SELECT * FROM earn_positions
       WHERE account_id = $1
       ORDER BY updated_at DESC`,
      [accountId],
    );
    return result.rows.map(mapEarnPosition);
  }

  async upsert(input: {
    accountId: string;
    userId: string;
    walletId?: string | null;
    provider: string;
    protocol: string;
    vaultRef: string;
    vaultName?: string | null;
    chain: string;
    principal: Money;
    balance: Money;
    apyBps?: number | null;
    apyObservedAt?: Date | null;
    status?: EarnPositionStatus;
    providerSnapshot?: Record<string, unknown>;
  }): Promise<EarnPosition> {
    const result = await query(
      `INSERT INTO earn_positions (
         account_id, user_id, wallet_id, provider, protocol, vault_ref, vault_name,
         chain, asset, decimals, principal_amount, balance_amount, apy_bps,
         apy_observed_at, status, provider_snapshot, last_synced_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, NOW()
       )
       ON CONFLICT (account_id, provider, vault_ref) DO UPDATE SET
         wallet_id = COALESCE(EXCLUDED.wallet_id, earn_positions.wallet_id),
         protocol = EXCLUDED.protocol,
         vault_name = COALESCE(EXCLUDED.vault_name, earn_positions.vault_name),
         chain = EXCLUDED.chain,
         asset = EXCLUDED.asset,
         decimals = EXCLUDED.decimals,
         principal_amount = EXCLUDED.principal_amount,
         balance_amount = EXCLUDED.balance_amount,
         apy_bps = EXCLUDED.apy_bps,
         apy_observed_at = EXCLUDED.apy_observed_at,
         status = EXCLUDED.status,
         provider_snapshot = EXCLUDED.provider_snapshot,
         last_synced_at = NOW(),
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        input.userId,
        input.walletId ?? null,
        input.provider,
        input.protocol,
        input.vaultRef,
        input.vaultName ?? null,
        input.chain,
        input.principal.asset,
        input.principal.decimals,
        toBaseUnitsString(input.principal),
        toBaseUnitsString(input.balance),
        input.apyBps ?? null,
        input.apyObservedAt ?? null,
        input.status ?? EarnPositionStatus.Active,
        JSON.stringify(input.providerSnapshot ?? {}),
      ],
    );
    return mapEarnPosition(result.rows[0]);
  }
}

export const earnPositionsRepo = new EarnPositionsRepository();
