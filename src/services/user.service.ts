import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { accountService } from './account.service.js';
import { AppError } from '../errors/app.error.js';
import { EndUser, EndUserStatus, KycLevel, KycStatus } from '../types/index.js';

export interface UserKycSummary {
  level: KycLevel | null;
  status: KycStatus | null;
}

export interface UserWalletSummary {
  id: string;
  address: string;
  chain: string;
  asset: string;
  status: 'approved';
  provider: string | null;
  external_wallet_id: string | null;
}

export interface UserDetailResponse {
  id: string;
  integrator_user_id: string;
  status: EndUserStatus;
  kyc: UserKycSummary;
  wallets: UserWalletSummary[];
  compliance_submission_status: string | null;
}

export class UserService {
  async lookupOrCreate(integratorId: string, integratorUserId: string): Promise<EndUser> {
    const user = await usersRepo.upsert({ integratorId, integratorUserId });
    await accountService.ensurePersonalAccount(user.id, integratorId);
    return user;
  }

  async getUserDetail(integratorId: string, userId: string): Promise<UserDetailResponse | null> {
    const user = await usersRepo.findById(userId);
    if (!user || user.integratorId !== integratorId) {
      return null;
    }

    const [kycProfile, wallets, submission] = await Promise.all([
      complianceRepo.findKycProfileByUserId(userId),
      walletsRepo.findByUserId(userId),
      complianceRepo.findLatestSubmissionByUserId(userId),
    ]);

    return {
      id: user.id,
      integrator_user_id: user.integratorUserId,
      status: user.status,
      kyc: {
        level: kycProfile?.level ?? null,
        status: kycProfile?.status ?? null,
      },
      wallets: wallets.map((wallet) => ({
        id: wallet.id,
        address: wallet.address,
        chain: wallet.chain,
        asset: wallet.asset,
        status: 'approved',
        provider: wallet.provider ?? null,
        external_wallet_id: wallet.externalWalletId ?? null,
      })),
      compliance_submission_status: submission?.status ?? null,
    };
  }
}

export class UserError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'UserError';
  }
}

export const userService = new UserService();
