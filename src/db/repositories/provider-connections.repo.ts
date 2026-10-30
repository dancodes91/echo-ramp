import type {
  ProviderCapability,
  ProviderConnection,
  ProviderConnectionStatus,
  VerificationStatus,
} from '../../types/index.js';
import { query } from '../client.js';
import { mapProviderConnection } from '../mappers.js';

export class ProviderConnectionsRepository {
  async find(
    accountId: string,
    provider: string,
    capability: string,
  ): Promise<ProviderConnection | null> {
    const result = await query(
      `SELECT * FROM provider_connections
       WHERE account_id = $1 AND provider = $2 AND capability = $3`,
      [accountId, provider, capability],
    );
    return result.rowCount === 0 ? null : mapProviderConnection(result.rows[0]);
  }

  async findByExternalRef(
    provider: string,
    capability: string,
    externalRef: string,
  ): Promise<ProviderConnection[]> {
    const result = await query(
      `SELECT * FROM provider_connections
       WHERE provider = $1 AND capability = $2 AND external_ref = $3`,
      [provider, capability, externalRef],
    );
    return result.rows.map(mapProviderConnection);
  }

  async listByAccountId(accountId: string): Promise<ProviderConnection[]> {
    const result = await query(
      `SELECT * FROM provider_connections
       WHERE account_id = $1
       ORDER BY created_at ASC`,
      [accountId],
    );
    return result.rows.map(mapProviderConnection);
  }

  async upsert(input: {
    accountId: string;
    provider: string;
    capability: ProviderCapability | string;
    externalRef: string | null;
    status: ProviderConnectionStatus;
    verificationStatus: VerificationStatus;
    providerStatus?: string | null;
    feeBand?: string | null;
    metadata?: Record<string, unknown>;
    connectedAt?: Date | null;
    failureReason?: string | null;
  }): Promise<ProviderConnection> {
    const result = await query(
      `INSERT INTO provider_connections (
         account_id, provider, capability, external_ref, status,
         verification_status, provider_status, fee_band, metadata, connected_at, failure_reason
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
       ON CONFLICT (account_id, provider, capability)
       DO UPDATE SET
         external_ref = COALESCE(EXCLUDED.external_ref, provider_connections.external_ref),
         status = EXCLUDED.status,
         verification_status = EXCLUDED.verification_status,
         provider_status = EXCLUDED.provider_status,
         fee_band = COALESCE(EXCLUDED.fee_band, provider_connections.fee_band),
         metadata = EXCLUDED.metadata,
         connected_at = COALESCE(provider_connections.connected_at, EXCLUDED.connected_at),
         failure_reason = EXCLUDED.failure_reason,
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        input.provider,
        input.capability,
        input.externalRef,
        input.status,
        input.verificationStatus,
        input.providerStatus ?? null,
        input.feeBand ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.connectedAt ?? null,
        input.failureReason ?? null,
      ],
    );
    return mapProviderConnection(result.rows[0]);
  }

  async findActiveByExternalRef(
    provider: string,
    capability: string,
    externalRef: string,
  ): Promise<ProviderConnection | null> {
    const result = await query(
      `SELECT * FROM provider_connections
       WHERE provider = $1 AND capability = $2 AND external_ref = $3 AND status = 'active'
       LIMIT 1`,
      [provider, capability, externalRef],
    );
    return result.rowCount === 0 ? null : mapProviderConnection(result.rows[0]);
  }

  async listActive(provider: string, capability: string): Promise<ProviderConnection[]> {
    const result = await query(
      `SELECT * FROM provider_connections
       WHERE provider = $1 AND capability = $2 AND status = 'active'
       ORDER BY created_at ASC`,
      [provider, capability],
    );
    return result.rows.map(mapProviderConnection);
  }
}

export const providerConnectionsRepo = new ProviderConnectionsRepository();
