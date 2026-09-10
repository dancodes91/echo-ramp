import {
  PrivyIdentity,
  VerificationStatus,
  VerificationSubjectType,
} from '../../types/index.js';
import { query } from '../client.js';
import { mapPrivyIdentity } from '../mappers.js';

/**
 * The Privy DID to Echo user mapping.
 *
 * Authoritative for that link: Privy webhooks arrive carrying a DID and nothing
 * else, so resolution cannot depend on knowing which integrator the user
 * belongs to. The internal `user_id` remains primary everywhere downstream.
 */
export class PrivyIdentitiesRepository {
  async findByDid(privyDid: string): Promise<PrivyIdentity | null> {
    const result = await query('SELECT * FROM privy_identities WHERE privy_did = $1', [privyDid]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapPrivyIdentity(result.rows[0]);
  }

  async findByUserId(userId: string): Promise<PrivyIdentity | null> {
    const result = await query('SELECT * FROM privy_identities WHERE user_id = $1', [userId]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapPrivyIdentity(result.rows[0]);
  }

  /**
   * Links a DID to a user, or returns the existing link.
   *
   * Deliberately does not touch `kyc_status` or `capabilities`: those are owned
   * by the provider's KYC events, and a login must never reset a verification
   * the user already passed.
   */
  async link(input: {
    userId: string;
    privyDid: string;
    privyUserId?: string | null;
    subjectType?: VerificationSubjectType;
  }): Promise<PrivyIdentity> {
    const result = await query(
      `INSERT INTO privy_identities (user_id, privy_did, privy_user_id, subject_type)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (privy_did)
       DO UPDATE SET
         privy_user_id = COALESCE(EXCLUDED.privy_user_id, privy_identities.privy_user_id),
         updated_at = NOW()
       RETURNING *`,
      [
        input.userId,
        input.privyDid,
        input.privyUserId ?? null,
        input.subjectType ?? VerificationSubjectType.Individual,
      ],
    );
    return mapPrivyIdentity(result.rows[0]);
  }

  /** Records a KYC outcome reported by Privy. The status is normalised already. */
  async updateKycStatus(input: {
    privyDid: string;
    kycStatus: VerificationStatus;
    capabilities?: Record<string, unknown>;
    providerSnapshot?: Record<string, unknown>;
  }): Promise<PrivyIdentity | null> {
    const result = await query(
      `UPDATE privy_identities
       SET kyc_status = $2,
           capabilities = COALESCE($3, capabilities),
           provider_snapshot = COALESCE($4, provider_snapshot),
           kyc_updated_at = NOW(),
           updated_at = NOW()
       WHERE privy_did = $1
       RETURNING *`,
      [
        input.privyDid,
        input.kycStatus,
        input.capabilities ? JSON.stringify(input.capabilities) : null,
        input.providerSnapshot ? JSON.stringify(input.providerSnapshot) : null,
      ],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapPrivyIdentity(result.rows[0]);
  }
}

export const privyIdentitiesRepo = new PrivyIdentitiesRepository();
