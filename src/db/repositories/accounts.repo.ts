import {
  AccountAccess,
  AccountAccessRole,
  AccessibleAccount,
  AccountStatus,
  AccountType,
  EchoAccount,
} from '../../types/index.js';
import { query } from '../client.js';
import { mapAccount, mapAccountAccess } from '../mappers.js';

export class AccountsRepository {
  async findById(id: string): Promise<EchoAccount | null> {
    const result = await query('SELECT * FROM accounts WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapAccount(result.rows[0]);
  }

  async findPersonalByOwner(userId: string): Promise<EchoAccount | null> {
    const result = await query(
      `SELECT * FROM accounts WHERE owner_user_id = $1 AND type = 'personal' LIMIT 1`,
      [userId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapAccount(result.rows[0]);
  }

  async create(input: {
    integratorId: string;
    type: AccountType;
    displayName: string;
    ownerUserId: string;
    status?: AccountStatus;
  }): Promise<EchoAccount> {
    const result = await query(
      `INSERT INTO accounts (integrator_id, type, display_name, owner_user_id, status)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        input.integratorId,
        input.type,
        input.displayName,
        input.ownerUserId,
        input.status ?? AccountStatus.Active,
      ],
    );
    return mapAccount(result.rows[0]);
  }

  async listAccessibleByUserId(userId: string): Promise<AccessibleAccount[]> {
    const result = await query(
      `SELECT a.*, aa.role AS access_role
       FROM accounts a
       INNER JOIN account_access aa ON aa.account_id = a.id
       WHERE aa.user_id = $1 AND aa.status = 'active' AND a.status <> 'closed'
       ORDER BY a.type ASC, a.created_at ASC`,
      [userId],
    );
    return result.rows.map((row) => ({
      ...mapAccount(row),
      role: row.access_role as AccountAccessRole,
    }));
  }

  async updateSettlement(id: string, settlement: Record<string, unknown> | null): Promise<EchoAccount> {
    const result = await query(
      `UPDATE accounts
       SET settlement = $2::jsonb, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, settlement ? JSON.stringify(settlement) : null],
    );
    if (result.rowCount === 0) {
      throw new Error(`Account not found: ${id}`);
    }
    return mapAccount(result.rows[0]);
  }

  async updateStatus(id: string, status: AccountStatus): Promise<EchoAccount> {
    const result = await query(
      `UPDATE accounts
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, status],
    );
    if (result.rowCount === 0) {
      throw new Error(`Account not found: ${id}`);
    }
    return mapAccount(result.rows[0]);
  }

  /** Compare-and-set: returns null when the row is no longer in one of `from`. */
  async transitionStatus(
    id: string,
    from: readonly AccountStatus[],
    to: AccountStatus,
  ): Promise<EchoAccount | null> {
    const result = await query(
      `UPDATE accounts
       SET status = $2, updated_at = NOW()
       WHERE id = $1 AND status = ANY($3::account_status[])
       RETURNING *`,
      [id, to, from],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapAccount(result.rows[0]);
  }
}

export class AccountAccessRepository {
  async listActivePrivyAdministrators(accountId: string): Promise<Array<{
    userId: string;
    role: AccountAccessRole;
    privyUserId: string;
  }>> {
    const result = await query(
      `SELECT aa.user_id, aa.role, COALESCE(pi.privy_user_id, pi.privy_did) AS privy_user_id
       FROM account_access aa
       INNER JOIN privy_identities pi ON pi.user_id = aa.user_id
       WHERE aa.account_id = $1
         AND aa.status = 'active'
         AND aa.role IN ('owner', 'admin')
       ORDER BY
         CASE aa.role WHEN 'owner' THEN 0 ELSE 1 END,
         aa.user_id ASC`,
      [accountId],
    );
    return result.rows.map((row) => ({
      userId: row.user_id,
      role: row.role as AccountAccessRole,
      privyUserId: row.privy_user_id,
    }));
  }

  async findActive(accountId: string, userId: string): Promise<AccountAccess | null> {
    const result = await query(
      `SELECT * FROM account_access
       WHERE account_id = $1 AND user_id = $2 AND status = 'active'`,
      [accountId, userId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapAccountAccess(result.rows[0]);
  }

  async grant(input: {
    accountId: string;
    userId: string;
    role: AccountAccessRole;
    grantedBy?: string | null;
  }): Promise<AccountAccess> {
    const result = await query(
      `INSERT INTO account_access (account_id, user_id, role, status, granted_by)
       VALUES ($1, $2, $3, 'active', $4)
       ON CONFLICT (account_id, user_id) DO UPDATE SET
         role = EXCLUDED.role,
         status = 'active',
         granted_at = NOW(),
         granted_by = EXCLUDED.granted_by,
         updated_at = NOW()
       RETURNING *`,
      [input.accountId, input.userId, input.role, input.grantedBy ?? null],
    );
    return mapAccountAccess(result.rows[0]);
  }

  async revoke(accountId: string, userId: string): Promise<AccountAccess | null> {
    const result = await query(
      `UPDATE account_access
       SET status = 'revoked', updated_at = NOW()
       WHERE account_id = $1 AND user_id = $2
       RETURNING *`,
      [accountId, userId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapAccountAccess(result.rows[0]);
  }
}

export const accountsRepo = new AccountsRepository();
export const accountAccessRepo = new AccountAccessRepository();
