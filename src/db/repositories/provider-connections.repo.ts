import type { ProviderConnection } from '../../types/index.js';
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
}

export const providerConnectionsRepo = new ProviderConnectionsRepository();
