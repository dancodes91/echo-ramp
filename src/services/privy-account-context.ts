/**
 * Shared gates for Privy money paths: provider enabled, account access,
 * capability, and a provisioned embedded wallet.
 */
import { AppError } from '../errors/app.error.js';
import { isProviderEnabled } from '../adapters/registry.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { AccountAccessRole, MovementCapability } from '../types/index.js';
import { accountService } from './account.service.js';
import { verificationService } from './verification.service.js';

const PROVIDER = 'privy';

export class PrivyContextError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'PrivyContextError';
  }
}

export function assertPrivyReady(): void {
  if (!isStubMode() && !isProviderEnabled(PROVIDER)) {
    throw new PrivyContextError('provider_disabled', 'Privy is not enabled for this deployment', 503);
  }
}

export async function requirePrivyMoneyContext(input: {
  readonly userId: string;
  readonly accountId: string;
  readonly capability: MovementCapability;
}): Promise<{
  wallet: NonNullable<Awaited<ReturnType<typeof walletsRepo.findPrimaryEvmByAccountId>>> & {
    externalWalletId: string;
  };
}> {
  assertPrivyReady();
  await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
  await accountService.requireActiveAccount(input.accountId);
  await verificationService.assertCapability({
    userId: input.userId,
    accountId: input.accountId,
    capability: input.capability,
  });
  const wallet = await walletsRepo.findPrimaryEvmByAccountId(input.accountId);
  if (!wallet?.externalWalletId) {
    throw new PrivyContextError(
      'wallet_missing',
      'A Privy embedded wallet must be provisioned before this action',
      409,
    );
  }
  const identity = await privyIdentitiesRepo.findByUserId(input.userId);
  if (!identity) {
    throw new PrivyContextError('privy_identity_missing', 'Privy identity is not linked', 409);
  }
  return { wallet: { ...wallet, externalWalletId: wallet.externalWalletId } };
}
