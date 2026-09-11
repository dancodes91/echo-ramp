import { FiatAccountStatus, FiatPayoutAccount, VerificationStatus } from '../../types/index.js';
import { query } from '../client.js';
import { mapFiatPayoutAccount } from '../mappers.js';

export class FiatPayoutAccountsRepository {
  async findById(id: string): Promise<FiatPayoutAccount | null> {
    const result = await query('SELECT * FROM fiat_payout_accounts WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapFiatPayoutAccount(result.rows[0]);
  }

  async findByProviderRef(provider: string, providerRef: string): Promise<FiatPayoutAccount | null> {
    const result = await query(
      `SELECT * FROM fiat_payout_accounts
       WHERE provider = $1 AND provider_ref = $2`,
      [provider, providerRef],
    );
    return result.rowCount === 0 ? null : mapFiatPayoutAccount(result.rows[0]);
  }

  async listByAccountId(accountId: string): Promise<FiatPayoutAccount[]> {
    const result = await query(
      `SELECT * FROM fiat_payout_accounts
       WHERE account_id = $1
       ORDER BY created_at DESC`,
      [accountId],
    );
    return result.rows.map(mapFiatPayoutAccount);
  }

  async upsert(input: {
    accountId: string;
    userId: string;
    provider: string;
    providerRef: string;
    rail: string;
    currency: string;
    country: string | null;
    holderName: string | null;
    maskedIdentifier: string;
    detailsEncrypted: string | null;
    verificationStatus: VerificationStatus;
    status: FiatAccountStatus;
    failureReason?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<FiatPayoutAccount> {
    const result = await query(
      `INSERT INTO fiat_payout_accounts (
         account_id, user_id, provider, provider_ref, rail, currency, country,
         holder_name, masked_identifier, details_encrypted, verification_status,
         status, failure_reason, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
       ON CONFLICT (provider, provider_ref) WHERE provider_ref IS NOT NULL
       DO UPDATE SET
         masked_identifier = EXCLUDED.masked_identifier,
         holder_name = COALESCE(EXCLUDED.holder_name, fiat_payout_accounts.holder_name),
         verification_status = EXCLUDED.verification_status,
         status = EXCLUDED.status,
         failure_reason = EXCLUDED.failure_reason,
         metadata = EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        input.userId,
        input.provider,
        input.providerRef,
        input.rail,
        input.currency,
        input.country,
        input.holderName,
        input.maskedIdentifier,
        input.detailsEncrypted,
        input.verificationStatus,
        input.status,
        input.failureReason ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapFiatPayoutAccount(result.rows[0]);
  }

  async touchLastUsed(id: string): Promise<void> {
    await query(
      'UPDATE fiat_payout_accounts SET last_used_at = NOW(), updated_at = NOW() WHERE id = $1',
      [id],
    );
  }
}

export const fiatPayoutAccountsRepo = new FiatPayoutAccountsRepository();
