import { query } from '../client.js';

export type PrivyOrganizationProvisioningStatus =
  | 'pending_quorum'
  | 'quorum_created'
  | 'active'
  | 'failed';

export interface PrivyOrganizationProvisioningRecord {
  readonly accountId: string;
  readonly keyQuorumId: string | null;
  readonly organizationId: string | null;
  readonly authorizationThreshold: number;
  readonly rosterMetadata: Record<string, unknown>;
  readonly status: PrivyOrganizationProvisioningStatus;
  readonly lastErrorCode: string | null;
}

function mapRecord(row: Record<string, any>): PrivyOrganizationProvisioningRecord {
  return {
    accountId: row.account_id,
    keyQuorumId: row.key_quorum_id ?? null,
    organizationId: row.organization_id ?? null,
    authorizationThreshold: Number(row.authorization_threshold),
    rosterMetadata: row.roster_metadata ?? {},
    status: row.status,
    lastErrorCode: row.last_error_code ?? null,
  };
}

export class PrivyOrganizationProvisioningRepository {
  async find(accountId: string): Promise<PrivyOrganizationProvisioningRecord | null> {
    const result = await query(
      'SELECT * FROM privy_organization_provisioning WHERE account_id = $1',
      [accountId],
    );
    return result.rowCount === 0 ? null : mapRecord(result.rows[0]);
  }

  async prepare(input: {
    accountId: string;
    authorizationThreshold: number;
    rosterMetadata: Record<string, unknown>;
  }): Promise<PrivyOrganizationProvisioningRecord> {
    const result = await query(
      `INSERT INTO privy_organization_provisioning (
         account_id, authorization_threshold, roster_metadata, status
       )
       VALUES ($1, $2, $3::jsonb, 'pending_quorum')
       ON CONFLICT (account_id) DO UPDATE SET
         authorization_threshold = CASE
           WHEN privy_organization_provisioning.key_quorum_id IS NULL
             THEN EXCLUDED.authorization_threshold
           ELSE privy_organization_provisioning.authorization_threshold
         END,
         roster_metadata = CASE
           WHEN privy_organization_provisioning.key_quorum_id IS NULL
             THEN EXCLUDED.roster_metadata
           ELSE privy_organization_provisioning.roster_metadata
         END,
         updated_at = NOW()
       RETURNING *`,
      [input.accountId, input.authorizationThreshold, JSON.stringify(input.rosterMetadata)],
    );
    return mapRecord(result.rows[0]);
  }

  async recordQuorum(accountId: string, keyQuorumId: string): Promise<void> {
    await query(
      `UPDATE privy_organization_provisioning
       SET key_quorum_id = COALESCE(key_quorum_id, $2),
           status = 'quorum_created',
           last_error_code = NULL,
           updated_at = NOW()
       WHERE account_id = $1`,
      [accountId, keyQuorumId],
    );
  }

  async recordOrganization(accountId: string, organizationId: string): Promise<void> {
    await query(
      `UPDATE privy_organization_provisioning
       SET organization_id = COALESCE(organization_id, $2),
           status = 'active',
           last_error_code = NULL,
           updated_at = NOW()
       WHERE account_id = $1`,
      [accountId, organizationId],
    );
  }

  async recordFailure(accountId: string, errorCode: string): Promise<void> {
    await query(
      `UPDATE privy_organization_provisioning
       SET status = 'failed', last_error_code = $2, updated_at = NOW()
       WHERE account_id = $1`,
      [accountId, errorCode],
    );
  }
}

export const privyOrganizationProvisioningRepo =
  new PrivyOrganizationProvisioningRepository();
