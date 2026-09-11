import { UserWallet, VerificationSubjectType } from '../../types/index.js';
import { query } from '../client.js';
import { mapUserWallet } from '../mappers.js';

export class WalletsRepository {
  async findById(id: string): Promise<UserWallet | null> {
    const result = await query('SELECT * FROM user_wallets WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserWallet(result.rows[0]);
  }

  async findByUserId(userId: string): Promise<UserWallet[]> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE user_id = $1 ORDER BY created_at ASC',
      [userId],
    );
    return result.rows.map(mapUserWallet);
  }

  async findByAccountId(accountId: string): Promise<UserWallet[]> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE account_id = $1 ORDER BY created_at ASC',
      [accountId],
    );
    return result.rows.map(mapUserWallet);
  }

  async findPrimaryByAccountId(accountId: string): Promise<UserWallet | null> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE account_id = $1 ORDER BY created_at ASC LIMIT 1',
      [accountId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserWallet(result.rows[0]);
  }

  async findPrimaryEvmByAccountId(accountId: string): Promise<UserWallet | null> {
    const result = await query(
      `SELECT * FROM user_wallets
       WHERE account_id = $1 AND LOWER(chain) LIKE 'eip155:%'
       ORDER BY (provider = 'privy') DESC, created_at ASC
       LIMIT 1`,
      [accountId],
    );
    return result.rowCount === 0 ? null : mapUserWallet(result.rows[0]);
  }

  async findPrimaryByUserId(userId: string): Promise<UserWallet | null> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1',
      [userId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserWallet(result.rows[0]);
  }

  async create(input: {
    userId: string;
    accountId: string;
    address: string;
    chain: string;
    asset: string;
    provider?: string | null;
    externalWalletId?: string | null;
    externalId?: string | null;
    entityType?: VerificationSubjectType | null;
    entityId?: string | null;
  }): Promise<UserWallet> {
    const result = await query(
      `INSERT INTO user_wallets (
         user_id, account_id, address, chain, asset, provider,
         external_wallet_id, external_id, entity_type, entity_id, entity_assigned_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::verification_subject_type, $10,
         CASE WHEN $9::text IS NOT NULL THEN NOW() ELSE NULL END)
       RETURNING *`,
      [
        input.userId,
        input.accountId,
        input.address,
        input.chain,
        input.asset,
        input.provider ?? null,
        input.externalWalletId ?? null,
        input.externalId ?? null,
        input.entityType ?? null,
        input.entityId ?? null,
      ],
    );
    return mapUserWallet(result.rows[0]);
  }

  async findByExternalWalletId(externalWalletId: string): Promise<UserWallet | null> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE external_wallet_id = $1',
      [externalWalletId],
    );
    return result.rowCount === 0 ? null : mapUserWallet(result.rows[0]);
  }

  async findByExternalId(externalId: string): Promise<UserWallet | null> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE external_id = $1',
      [externalId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserWallet(result.rows[0]);
  }

  /**
   * Persist a wallet verified against Privy. The partial unique index on
   * external_id makes concurrent synchronization idempotent.
   */
  async upsertPrivyWallet(input: {
    userId: string;
    accountId: string;
    address: string;
    chain: string;
    asset: string;
    externalWalletId: string;
    externalId: string;
    entityType: VerificationSubjectType;
    entityId: string;
  }): Promise<UserWallet> {
    const result = await query(
      `INSERT INTO user_wallets (
         user_id, account_id, address, chain, asset, provider,
         external_wallet_id, external_id, entity_type, entity_id, entity_assigned_at
       )
       VALUES ($1, $2, $3, $4, $5, 'privy', $6, $7, $8, $9, NOW())
       ON CONFLICT (external_id) WHERE external_id IS NOT NULL
       DO UPDATE SET
         external_wallet_id = EXCLUDED.external_wallet_id,
         address = EXCLUDED.address,
         chain = EXCLUDED.chain,
         asset = EXCLUDED.asset,
         entity_type = EXCLUDED.entity_type,
         entity_id = EXCLUDED.entity_id,
         entity_assigned_at = COALESCE(user_wallets.entity_assigned_at, NOW())
       RETURNING *`,
      [
        input.userId,
        input.accountId,
        input.address,
        input.chain,
        input.asset,
        input.externalWalletId,
        input.externalId,
        input.entityType,
        input.entityId,
      ],
    );
    return mapUserWallet(result.rows[0]);
  }

  async findByAccountAndAddress(
    accountId: string,
    address: string,
    chain: string,
  ): Promise<UserWallet | null> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE account_id = $1 AND address = $2 AND chain = $3',
      [accountId, address, chain],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserWallet(result.rows[0]);
  }

  async findEvmByAccountAndAddress(
    accountId: string,
    address: string,
  ): Promise<UserWallet | null> {
    const result = await query(
      `SELECT * FROM user_wallets
       WHERE account_id = $1 AND LOWER(address) = LOWER($2) AND address LIKE '0x%'
       ORDER BY created_at ASC
       LIMIT 1`,
      [accountId, address],
    );
    return result.rowCount === 0 ? null : mapUserWallet(result.rows[0]);
  }

  async findByUserAndAddress(
    userId: string,
    address: string,
    chain: string,
  ): Promise<UserWallet | null> {
    const result = await query(
      'SELECT * FROM user_wallets WHERE user_id = $1 AND address = $2 AND chain = $3',
      [userId, address, chain],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserWallet(result.rows[0]);
  }
}

export const walletsRepo = new WalletsRepository();
