import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { businessKybRepo } from '../db/repositories/business-kyb.repo.js';
import { AccountStatus, AccountType, EchoAccount } from '../types/index.js';
import { AccountError, accountService } from './account.service.js';
import { auditService } from './audit.service.js';
import { isKybVerifiedStatus } from './business-standing.service.js';

export interface AccountStatusChange {
  account: EchoAccount;
  previousStatus: AccountStatus;
  changed: boolean;
}

interface OperatorAction {
  accountId: string;
  actorId: string;
  ipAddress: string | null;
  reason: string | null;
}

const ACTIVATABLE_FROM: readonly AccountStatus[] = [AccountStatus.Pending, AccountStatus.Suspended];
const SUSPENDABLE_FROM: readonly AccountStatus[] = [AccountStatus.Pending, AccountStatus.Active];

/**
 * Operator-driven business account status changes. Activation is what grants Rheza
 * financial access, so it is explicit, KYB-gated, and audited. Partner approval
 * (N3XT, pool, Lydiam) is tracked separately and never flips this status.
 */
export class AccountLifecycleService {
  async activateBusinessAccount(input: OperatorAction): Promise<AccountStatusChange> {
    const account = await this.requireOpenBusinessAccount(input.accountId);
    if (account.status === AccountStatus.Active) {
      return { account, previousStatus: account.status, changed: false };
    }

    const application = await businessKybRepo.findByAccountId(account.id);
    if (!isKybVerifiedStatus(application?.status)) {
      throw new AccountError(
        'business_unverified',
        'A business account can only be activated after company verification is approved.',
        403,
        { account_id: account.id, kyb_status: application?.status ?? null },
      );
    }

    const updated = await accountsRepo.transitionStatus(account.id, ACTIVATABLE_FROM, AccountStatus.Active);
    if (!updated) {
      throw this.statusChangedError(account.id);
    }

    await auditService.record({
      actorType: 'admin',
      actorId: input.actorId,
      ipAddress: input.ipAddress,
      action: 'account.activated',
      resourceType: 'account',
      resourceId: account.id,
      changes: {
        from_status: account.status,
        to_status: updated.status,
        kyb_status: application?.status ?? null,
        reason: input.reason,
      },
    });
    return { account: updated, previousStatus: account.status, changed: true };
  }

  async suspendBusinessAccount(input: OperatorAction & { reason: string }): Promise<AccountStatusChange> {
    const account = await this.requireOpenBusinessAccount(input.accountId);
    if (account.status === AccountStatus.Suspended) {
      return { account, previousStatus: account.status, changed: false };
    }

    const updated = await accountsRepo.transitionStatus(account.id, SUSPENDABLE_FROM, AccountStatus.Suspended);
    if (!updated) {
      throw this.statusChangedError(account.id);
    }

    await auditService.record({
      actorType: 'admin',
      actorId: input.actorId,
      ipAddress: input.ipAddress,
      action: 'account.suspended',
      resourceType: 'account',
      resourceId: account.id,
      changes: {
        from_status: account.status,
        to_status: updated.status,
        reason: input.reason,
      },
    });
    return { account: updated, previousStatus: account.status, changed: true };
  }

  private async requireOpenBusinessAccount(accountId: string): Promise<EchoAccount> {
    const account = await accountService.requireAccount(accountId);
    if (account.type !== AccountType.Business) {
      throw new AccountError(
        'not_business_account',
        'Only business accounts use operator activation',
        422,
        { account_id: accountId, type: account.type },
      );
    }
    if (account.status === AccountStatus.Closed) {
      throw new AccountError('account_closed', 'This account is closed', 409, { account_id: accountId });
    }
    return account;
  }

  private statusChangedError(accountId: string): AccountError {
    return new AccountError(
      'account_status_changed',
      'The account status changed while this request was running. Reload and try again.',
      409,
      { account_id: accountId },
    );
  }
}

export const accountLifecycleService = new AccountLifecycleService();
