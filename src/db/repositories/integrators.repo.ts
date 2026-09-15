import { IntegratorAccount, IntegratorStatus } from '../../types/index.js';
import { query } from '../client.js';
import { mapIntegrator } from '../mappers.js';
import { decryptSecret } from '../../lib/secret-box.js';

export class IntegratorsRepository {
  async findById(id: string): Promise<IntegratorAccount | null> {
    const result = await query('SELECT * FROM integrator_accounts WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapIntegrator(result.rows[0]);
  }

  async findByApiKeyHash(apiKeyHash: string): Promise<(IntegratorAccount & { apiSecret: string }) | null> {
    const result = await query(
      'SELECT * FROM integrator_accounts WHERE api_key_hash = $1 AND status = $2',
      [apiKeyHash, IntegratorStatus.Active],
    );
    if (result.rowCount === 0) {
      return null;
    }
    const row = result.rows[0];
    try {
      return {
        ...mapIntegrator(row),
        apiSecret: decryptSecret(String(row.api_secret_encrypted ?? '')),
      };
    } catch {
      return null;
    }
  }

  async create(input: {
    id?: string;
    name: string;
    apiKeyHash: string;
    apiSecretEncrypted: string;
    apiKeyPrefix: string;
    revenueShareBps: number;
    status?: IntegratorStatus;
  }): Promise<IntegratorAccount> {
    const result = input.id
      ? await query(
          `INSERT INTO integrator_accounts
             (id, name, api_key_hash, api_secret_encrypted, api_key_prefix, revenue_share_bps, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            input.id,
            input.name,
            input.apiKeyHash,
            input.apiSecretEncrypted,
            input.apiKeyPrefix,
            input.revenueShareBps,
            input.status ?? IntegratorStatus.Active,
          ],
        )
      : await query(
          `INSERT INTO integrator_accounts
             (name, api_key_hash, api_secret_encrypted, api_key_prefix, revenue_share_bps, status)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [
            input.name,
            input.apiKeyHash,
            input.apiSecretEncrypted,
            input.apiKeyPrefix,
            input.revenueShareBps,
            input.status ?? IntegratorStatus.Active,
          ],
        );
    return mapIntegrator(result.rows[0]);
  }

  async replaceCredentials(input: {
    id: string;
    apiKeyHash: string;
    apiSecretEncrypted: string;
    apiKeyPrefix: string;
  }): Promise<IntegratorAccount | null> {
    const result = await query(
      `UPDATE integrator_accounts
       SET api_key_hash = $2,
           api_secret_encrypted = $3,
           api_key_prefix = $4,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.apiKeyHash, input.apiSecretEncrypted, input.apiKeyPrefix],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapIntegrator(result.rows[0]);
  }

  async updateStatus(id: string, status: IntegratorStatus): Promise<IntegratorAccount | null> {
    const result = await query(
      `UPDATE integrator_accounts
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, status],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapIntegrator(result.rows[0]);
  }

  async listSummaries(): Promise<IntegratorAccount[]> {
    const result = await query(
      `SELECT id, name, api_key_hash, api_key_prefix, revenue_share_bps, status, created_at, updated_at
       FROM integrator_accounts
       ORDER BY created_at DESC`,
    );
    return result.rows.map(mapIntegrator);
  }

  async ping(): Promise<boolean> {
    await query('SELECT 1');
    return true;
  }
}

export const integratorsRepo = new IntegratorsRepository();
