import { businessKybRepo } from '../db/repositories/business-kyb.repo.js';
import { AccountStatus, AccountType, BusinessKybStatus } from '../types/index.js';
import { AccountError, accountService } from './account.service.js';

export type BusinessVerification = 'unverified' | 'kyb_verified';
export type FinancialAccess = 'unavailable' | 'eligible';

export interface BusinessStanding {
  verification: BusinessVerification;
  financial_access: FinancialAccess;
}

export function isKybVerifiedStatus(status: string | null | undefined): boolean {
  return status === BusinessKybStatus.SumsubApproved || status === BusinessKybStatus.Approved;
}

/** KYB verification and Rheza financial eligibility are separate. Active does not imply KYB. */
export function standingFor(
  accountStatus: string | null | undefined,
  kybStatus: string | null | undefined,
): BusinessStanding {
  const verification: BusinessVerification = isKybVerifiedStatus(kybStatus) ? 'kyb_verified' : 'unverified';
  const financial_access: FinancialAccess =
    accountStatus === AccountStatus.Active && verification === 'kyb_verified' ? 'eligible' : 'unavailable';
  return { verification, financial_access };
}

export const businessStandingService = {
  async forAccount(accountId: string): Promise<BusinessStanding> {
    const account = await accountService.requireAccount(accountId);
    const application = await businessKybRepo.findByAccountId(accountId);
    return standingFor(account.status, application?.status ?? null);
  },

  async requireKybVerified(accountId: string): Promise<void> {
    const application = await businessKybRepo.findByAccountId(accountId);
    if (!isKybVerifiedStatus(application?.status)) {
      throw new AccountError(
        'business_unverified',
        'Binding commercial terms require completed company verification.',
        403,
        { account_id: accountId },
      );
    }
  },

  async requireFinancialAccess(accountId: string): Promise<void> {
    await accountService.requireActiveAccount(accountId);
    const application = await businessKybRepo.findByAccountId(accountId);
    if (!isKybVerifiedStatus(application?.status)) {
      throw new AccountError(
        'business_unverified',
        'This financial action requires an active Rheza account and completed company verification.',
        403,
        { account_id: accountId },
      );
    }
  },

  /** Personal accounts keep their existing checks. A business also needs Rheza financial eligibility. */
  async requireBusinessMovement(accountId: string): Promise<void> {
    const account = await accountService.requireAccount(accountId);
    if (account.type !== AccountType.Business) {
      return;
    }
    await this.requireFinancialAccess(accountId);
  },
};
