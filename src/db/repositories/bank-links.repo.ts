import {
  BankLinkProvider,
  BankLinkStatus,
  UserBankLink,
} from '../../types/index.js';
import { query } from '../client.js';
import { mapUserBankLink } from '../mappers.js';

export class BankLinksRepository {
  async findById(id: string): Promise<UserBankLink | null> {
    const result = await query('SELECT * FROM user_bank_links WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserBankLink(result.rows[0]);
  }

  async findByUserId(userId: string, status?: BankLinkStatus): Promise<UserBankLink[]> {
    if (status) {
      const result = await query(
        'SELECT * FROM user_bank_links WHERE user_id = $1 AND status = $2 ORDER BY created_at DESC',
        [userId, status],
      );
      return result.rows.map(mapUserBankLink);
    }

    const result = await query(
      'SELECT * FROM user_bank_links WHERE user_id = $1 ORDER BY created_at DESC',
      [userId],
    );
    return result.rows.map(mapUserBankLink);
  }

  async findByAccountId(accountId: string, status?: BankLinkStatus): Promise<UserBankLink[]> {
    if (status) {
      const result = await query(
        'SELECT * FROM user_bank_links WHERE account_id = $1 AND status = $2 ORDER BY created_at DESC',
        [accountId, status],
      );
      return result.rows.map(mapUserBankLink);
    }

    const result = await query(
      'SELECT * FROM user_bank_links WHERE account_id = $1 ORDER BY created_at DESC',
      [accountId],
    );
    return result.rows.map(mapUserBankLink);
  }

  async findPrimaryLinkedByAccountId(accountId: string): Promise<UserBankLink | null> {
    const result = await query(
      `SELECT * FROM user_bank_links
       WHERE account_id = $1 AND status = 'linked'
       ORDER BY linked_at DESC NULLS LAST, created_at DESC
       LIMIT 1`,
      [accountId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserBankLink(result.rows[0]);
  }

  async findPrimaryLinked(userId: string): Promise<UserBankLink | null> {
    const result = await query(
      `SELECT * FROM user_bank_links
       WHERE user_id = $1 AND status = 'linked'
       ORDER BY linked_at DESC NULLS LAST, created_at DESC
       LIMIT 1`,
      [userId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserBankLink(result.rows[0]);
  }

  async createPending(input: {
    userId: string;
    accountId: string;
    provider: BankLinkProvider;
  }): Promise<UserBankLink> {
    const result = await query(
      `INSERT INTO user_bank_links (user_id, account_id, provider, status)
       VALUES ($1, $2, $3, 'pending')
       RETURNING *`,
      [input.userId, input.accountId, input.provider],
    );
    return mapUserBankLink(result.rows[0]);
  }

  async findByProviderItemId(itemId: string): Promise<UserBankLink | null> {
    const result = await query(
      'SELECT * FROM user_bank_links WHERE provider_item_id = $1 LIMIT 1',
      [itemId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapUserBankLink(result.rows[0]);
  }

  async markLinked(
    id: string,
    input: {
      providerTokenEncrypted: string;
      providerItemId: string;
      providerAccountId: string;
      maskedAccountNumber: string;
      institutionName: string | null;
    },
  ): Promise<UserBankLink> {
    const result = await query(
      `UPDATE user_bank_links
       SET provider_token_encrypted = $2,
           provider_item_id = $3,
           provider_account_id = $4,
           masked_account_number = $5,
           institution_name = $6,
           status = 'linked',
           linked_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        input.providerTokenEncrypted,
        input.providerItemId,
        input.providerAccountId,
        input.maskedAccountNumber,
        input.institutionName,
      ],
    );
    if (result.rowCount === 0) {
      throw new Error(`Bank link not found: ${id}`);
    }
    return mapUserBankLink(result.rows[0]);
  }

  async updateStatus(id: string, status: BankLinkStatus): Promise<UserBankLink> {
    const result = await query(
      `UPDATE user_bank_links SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id, status],
    );
    if (result.rowCount === 0) {
      throw new Error(`Bank link not found: ${id}`);
    }
    return mapUserBankLink(result.rows[0]);
  }
}

export const bankLinksRepo = new BankLinksRepository();
