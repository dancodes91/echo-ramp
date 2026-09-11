import { FiatAccountStatus, FiatDepositAccount } from '../../types/index.js';
import { query } from '../client.js';
import { mapFiatDepositAccount } from '../mappers.js';

export class FiatDepositAccountsRepository {
  async findById(id: string): Promise<FiatDepositAccount | null> {
    const result = await query('SELECT * FROM fiat_deposit_accounts WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapFiatDepositAccount(result.rows[0]);
  }

  async findByProviderRef(provider: string, providerRef: string): Promise<FiatDepositAccount | null> {
    const result = await query(
      'SELECT * FROM fiat_deposit_accounts WHERE provider = $1 AND provider_ref = $2',
      [provider, providerRef],
    );
    return result.rowCount === 0 ? null : mapFiatDepositAccount(result.rows[0]);
  }

  async findStanding(
    accountId: string,
    currency: string,
    destinationChain: string,
  ): Promise<FiatDepositAccount | null> {
    const result = await query(
      `SELECT * FROM fiat_deposit_accounts
       WHERE account_id = $1 AND currency = $2 AND destination_chain = $3
         AND reusable = TRUE AND status IN ('pending', 'active')
       ORDER BY created_at ASC
       LIMIT 1`,
      [accountId, currency, destinationChain],
    );
    return result.rowCount === 0 ? null : mapFiatDepositAccount(result.rows[0]);
  }

  async listByAccountId(accountId: string): Promise<FiatDepositAccount[]> {
    const result = await query(
      `SELECT * FROM fiat_deposit_accounts
       WHERE account_id = $1
       ORDER BY created_at DESC`,
      [accountId],
    );
    return result.rows.map(mapFiatDepositAccount);
  }

  async upsert(input: {
    accountId: string;
    userId: string;
    walletId: string | null;
    provider: string;
    providerRef: string;
    currency: string;
    rail: string;
    destinationAsset: string;
    destinationChain: string;
    displaySummary: Record<string, unknown>;
    detailsEncrypted: string | null;
    reusable?: boolean;
    expiresAt?: Date | null;
    status: FiatAccountStatus;
    failureReason?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<FiatDepositAccount> {
    const result = await query(
      `INSERT INTO fiat_deposit_accounts (
         account_id, user_id, wallet_id, provider, provider_ref, currency, rail,
         destination_asset, destination_chain, display_summary, details_encrypted,
         reusable, expires_at, status, failure_reason, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16::jsonb)
       ON CONFLICT (provider, provider_ref)
       DO UPDATE SET
         display_summary = EXCLUDED.display_summary,
         details_encrypted = COALESCE(EXCLUDED.details_encrypted, fiat_deposit_accounts.details_encrypted),
         status = EXCLUDED.status,
         failure_reason = EXCLUDED.failure_reason,
         metadata = EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        input.userId,
        input.walletId,
        input.provider,
        input.providerRef,
        input.currency,
        input.rail,
        input.destinationAsset,
        input.destinationChain,
        JSON.stringify(input.displaySummary),
        input.detailsEncrypted,
        input.reusable ?? true,
        input.expiresAt ?? null,
        input.status,
        input.failureReason ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapFiatDepositAccount(result.rows[0]);
  }
}

export const fiatDepositAccountsRepo = new FiatDepositAccountsRepository();
