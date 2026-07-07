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
    address: string;
    chain: string;
    asset: string;
  }): Promise<UserWallet> {
    const result = await query(
      `INSERT INTO user_wallets (user_id, address, chain, asset)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [input.userId, input.address, input.chain, input.asset],
    );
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
