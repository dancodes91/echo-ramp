import { AppError } from '../errors/app.error.js';
import { accountAccessRepo, accountsRepo } from '../db/repositories/accounts.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { auditService } from './audit.service.js';
import {
  AccessibleAccount,
  AccountAccess,
  AccountAccessRole,
  AccountStatus,
  AccountType,
  EchoAccount,
} from '../types/index.js';

const ROLE_RANK: Record<AccountAccessRole, number> = {
  [AccountAccessRole.Viewer]: 0,
  [AccountAccessRole.Admin]: 1,
  [AccountAccessRole.Owner]: 2,
};

export const MONEY_MOVING_ROLES: AccountAccessRole[] = [
  AccountAccessRole.Owner,
  AccountAccessRole.Admin,
];

export class AccountError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'AccountError';
  }
}

export class AccountService {
  roleMeets(role: AccountAccessRole, minimum: AccountAccessRole): boolean {
    return ROLE_RANK[role] >= ROLE_RANK[minimum];
  }

  async ensurePersonalAccount(userId: string, integratorId: string): Promise<EchoAccount> {
    const existing = await accountsRepo.findPersonalByOwner(userId);
    if (existing) {
      return existing;
    }

    const account = await accountsRepo.create({
      integratorId,
      type: AccountType.Personal,
      displayName: 'Personal',
      ownerUserId: userId,
    });
    await accountAccessRepo.grant({
      accountId: account.id,
      userId,
      role: AccountAccessRole.Owner,
      grantedBy: userId,
    });
    return account;
  }

  async createAccount(input: {
    integratorId: string;
    ownerUserId: string;
    type: AccountType;
    displayName: string;
  }): Promise<EchoAccount> {
    const owner = await usersRepo.findById(input.ownerUserId);
    if (!owner || owner.integratorId !== input.integratorId) {
      throw new AccountError('user_not_found', 'End user not found for this integrator', 404);
    }

    if (input.type === AccountType.Personal) {
      const existing = await accountsRepo.findPersonalByOwner(input.ownerUserId);
      if (existing) {
        throw new AccountError(
          'personal_account_exists',
          'This person already has a personal account',
          409,
        );
      }
    }

    const account = await accountsRepo.create({
      integratorId: input.integratorId,
      type: input.type,
      displayName: input.displayName,
      ownerUserId: input.ownerUserId,
    });
    await accountAccessRepo.grant({
      accountId: account.id,
      userId: input.ownerUserId,
      role: AccountAccessRole.Owner,
      grantedBy: input.ownerUserId,
    });
    await auditService.record({
      actorType: 'integrator',
      actorId: input.integratorId,
      action: 'account.created',
      resourceType: 'account',
      resourceId: account.id,
      changes: {
        type: account.type,
        owner_user_id: account.ownerUserId,
        display_name: account.displayName,
      },
    });
    return account;
  }

  async createPendingBusinessAccount(input: {
    integratorId: string;
    ownerUserId: string;
    displayName: string;
  }): Promise<EchoAccount> {
    const owner = await usersRepo.findById(input.ownerUserId);
    if (!owner || owner.integratorId !== input.integratorId) {
      throw new AccountError('user_not_found', 'End user not found for this integrator', 404);
    }

    const account = await accountsRepo.create({
      integratorId: input.integratorId,
      type: AccountType.Business,
      displayName: input.displayName,
      ownerUserId: input.ownerUserId,
      status: AccountStatus.Pending,
    });
    await accountAccessRepo.grant({
      accountId: account.id,
      userId: input.ownerUserId,
      role: AccountAccessRole.Owner,
      grantedBy: input.ownerUserId,
    });
    await auditService.record({
      actorType: 'user',
      actorId: input.ownerUserId,
      action: 'account.created',
      resourceType: 'account',
      resourceId: account.id,
      changes: {
        type: account.type,
        status: account.status,
        owner_user_id: account.ownerUserId,
        display_name: account.displayName,
      },
    });
    return account;
  }

  async activateAccount(accountId: string): Promise<EchoAccount> {
    return accountsRepo.updateStatus(accountId, AccountStatus.Active);
  }

  async requireAccount(accountId: string): Promise<EchoAccount> {
    const account = await accountsRepo.findById(accountId);
    if (!account) {
      throw new AccountError('account_not_found', 'Account not found', 404);
    }
    return account;
  }

  async requireActiveAccount(accountId: string): Promise<EchoAccount> {
    const account = await this.requireAccount(accountId);
    if (account.status !== AccountStatus.Active) {
      throw new AccountError(
        'account_not_active',
        'This account must be fully approved before it can move money or open financial instruments',
        422,
        { account_id: accountId, status: account.status },
      );
    }
    return account;
  }

  async grantAccess(input: {
    integratorId: string;
    accountId: string;
    userId: string;
    role: AccountAccessRole;
    grantedBy?: string | null;
  }): Promise<AccountAccess> {
    const account = await this.requireIntegratorAccount(input.integratorId, input.accountId);
    const user = await usersRepo.findById(input.userId);
    if (!user || user.integratorId !== input.integratorId) {
      throw new AccountError('user_not_found', 'End user not found for this integrator', 404);
    }

    if (input.role !== AccountAccessRole.Owner && user.id === account.ownerUserId) {
      throw new AccountError(
        'owner_role_required',
        'The account owner must retain the owner role',
        422,
      );
    }

    const access = await accountAccessRepo.grant({
      accountId: input.accountId,
      userId: input.userId,
      role: input.role,
      grantedBy: input.grantedBy ?? null,
    });
    await auditService.record({
      actorType: 'integrator',
      actorId: input.integratorId,
      action: 'account.access_granted',
      resourceType: 'account',
      resourceId: account.id,
      changes: { user_id: input.userId, role: input.role },
    });
    return access;
  }

  async revokeAccess(input: {
    integratorId: string;
    accountId: string;
    userId: string;
  }): Promise<void> {
    const account = await this.requireIntegratorAccount(input.integratorId, input.accountId);
    if (input.userId === account.ownerUserId) {
      throw new AccountError('cannot_revoke_owner', 'Cannot revoke the account owner', 422);
    }

    const revoked = await accountAccessRepo.revoke(input.accountId, input.userId);
    if (!revoked) {
      throw new AccountError('access_not_found', 'Access row not found', 404);
    }
    await auditService.record({
      actorType: 'integrator',
      actorId: input.integratorId,
      action: 'account.access_revoked',
      resourceType: 'account',
      resourceId: account.id,
      changes: { user_id: input.userId },
    });
  }

  async listAccessible(userId: string): Promise<AccessibleAccount[]> {
    return accountsRepo.listAccessibleByUserId(userId);
  }

  async requireAccess(
    userId: string,
    accountId: string,
    minimumRole: AccountAccessRole = AccountAccessRole.Viewer,
  ): Promise<AccountAccess> {
    const access = await accountAccessRepo.findActive(accountId, userId);
    if (!access) {
      throw new AccountError('account_access_denied', 'No access to this account', 403);
    }
    if (!this.roleMeets(access.role, minimumRole)) {
      throw new AccountError(
        'insufficient_account_role',
        `This action requires ${minimumRole} access`,
        403,
        { role: access.role, required: minimumRole },
      );
    }
    return access;
  }

  async requireIntegratorAccount(integratorId: string, accountId: string): Promise<EchoAccount> {
    const account = await accountsRepo.findById(accountId);
    if (!account || account.integratorId !== integratorId) {
      throw new AccountError('account_not_found', 'Account not found', 404);
    }
    return account;
  }

  canMoveMoney(role: AccountAccessRole): boolean {
    return MONEY_MOVING_ROLES.includes(role);
  }
}

export const accountService = new AccountService();
