import { UserWallet } from '../../types/index.js';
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
  }): Promise<UserWallet> {
    const result = await query(
      `INSERT INTO user_wallets (user_id, account_id, address, chain, asset, provider, external_wallet_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        input.userId,
        input.accountId,
        input.address,
        input.chain,
        input.asset,
        input.provider ?? null,
        input.externalWalletId ?? null,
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
