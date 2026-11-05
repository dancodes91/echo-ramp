/**
 * Turns a verified Privy login into a Rheza platform session.
 *
 * The Privy DID is an external reference, never Rheza's identifier for the
 * person (rule 4): `privy_identities` owns the DID-to-user link and the
 * internal `end_users.id` stays primary throughout. Swapping Privy for another
 * IdP later replaces that link table and nothing else.
 */
import { config } from '../config/index.js';
import { ConfigurationError } from '../errors/configuration.error.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { namedAccountsRepo } from '../db/repositories/named-accounts.repo.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { toWalletClientPayload } from '../lib/session-response.js';
import { signPlatformToken } from '../lib/jwt.js';
import type { AuthenticatedPrincipal } from '../middleware/auth.js';
import { accountService } from './account.service.js';
import { workspaceService } from './workspace.service.js';
import { auditService } from './audit.service.js';
import {
  AccountAccessRole,
  AccountStatus,
  EndUserStatus,
  KycStatus,
  VerificationStatus,
  type AccessibleAccount,
} from '../types/index.js';
import { AppError } from '../errors/app.error.js';

export interface PlatformSession {
  readonly token: string;
  readonly userId: string;
  readonly integratorId: string;
  readonly activeAccountId: string;
  readonly accounts: readonly AccessibleAccount[];
  readonly invitationJoined: boolean;
  readonly invitationError: string | null;
}

function requirePlatformIntegratorId(): string {
  if (!config.PLATFORM_INTEGRATOR_ID) {
    throw new ConfigurationError(
      'Platform logins are not available: PLATFORM_INTEGRATOR_ID is not set',
    );
  }
  return config.PLATFORM_INTEGRATOR_ID;
}

/**
 * Chooses which account a fresh login lands on: the personal account if it is
 * usable, otherwise the first active account the user has access to. Never an
 * account the user cannot use, and never a pending one when a live one exists.
 */
function pickActiveAccount(
  accounts: readonly AccessibleAccount[],
  personalAccountId: string,
): string {
  const personal = accounts.find((account) => account.id === personalAccountId);
  if (personal && personal.status === AccountStatus.Active) {
    return personal.id;
  }
  const firstActive = accounts.find((account) => account.status === AccountStatus.Active);
  return firstActive?.id ?? personalAccountId;
}

export class PlatformAuthService {
  /**
   * Resolves the Rheza user behind a Privy DID, creating them and their personal
   * account on first login, and issues a platform token.
   */
  async signIn(input: {
    privyDid: string;
    ipAddress?: string | null;
    invitationToken?: string | null;
  }): Promise<PlatformSession> {
    const integratorId = requirePlatformIntegratorId();

    const identity = await privyIdentitiesRepo.findByDid(input.privyDid);

    // The integrator-scoped uniqueness on end_users doubles as a guard against
    // two concurrent first logins creating two users for one DID.
    const user = identity
      ? await usersRepo.findById(identity.userId)
      : await usersRepo.upsert({ integratorId, integratorUserId: input.privyDid });

    if (!user) {
      throw new AppError(
        'identity_orphaned',
        'Privy identity references a user that no longer exists',
        500,
      );
    }

    if (user.status === EndUserStatus.Blocked) {
      throw new AppError('user_blocked', 'This account has been blocked', 403);
    }

    if (!identity) {
      await privyIdentitiesRepo.link({ userId: user.id, privyDid: input.privyDid });
    }

    const personalAccount = await accountService.ensurePersonalAccount(user.id, integratorId);
    let invitationJoined = false;
    let invitationError: string | null = null;
    const invitationToken = input.invitationToken?.trim();
    if (invitationToken) {
      try {
        await workspaceService.acceptInvitation({
          userId: user.id,
          integratorId,
          token: invitationToken,
          accountId: personalAccount.id,
        });
        invitationJoined = true;
      } catch (error) {
        invitationError = error instanceof Error ? error.message : 'The invitation could not be accepted';
      }
    }
    const accounts = await accountService.listAccessible(user.id);
    const activeAccountId = pickActiveAccount(accounts, personalAccount.id);

    if (!identity) {
      await auditService.record({
        actorType: 'user',
        actorId: user.id,
        action: 'platform.user_registered',
        resourceType: 'end_user',
        resourceId: user.id,
        // The DID is a provider reference, not personal data.
        changes: { provider: 'privy' },
        ipAddress: input.ipAddress ?? null,
      });
    }

    await auditService.record({
      actorType: 'user',
      actorId: user.id,
      action: 'platform.signed_in',
      resourceType: 'end_user',
      resourceId: user.id,
      changes: { provider: 'privy', active_account_id: activeAccountId },
      ipAddress: input.ipAddress ?? null,
    });

    return {
      token: await signPlatformToken({
        userId: user.id,
        integratorId,
        accountId: activeAccountId,
      }),
      userId: user.id,
      integratorId,
      activeAccountId,
      accounts,
      invitationJoined,
      invitationError,
    };
  }

  /**
   * Re-issues a token bound to a different account, after checking the caller
   * actually has access. Authorization is enforced here rather than in the UI
   * (rule 19) — the browser choosing an account id proves nothing.
   */
  async switchAccount(input: {
    userId: string;
    integratorId: string;
    accountId: string;
  }): Promise<PlatformSession> {
    await accountService.requireIntegratorAccount(input.integratorId, input.accountId);
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);

    const accounts = await accountService.listAccessible(input.userId);

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'platform.account_switched',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { account_id: input.accountId },
    });

    return {
      token: await signPlatformToken({
        userId: input.userId,
        integratorId: input.integratorId,
        accountId: input.accountId,
      }),
      userId: input.userId,
      integratorId: input.integratorId,
      activeAccountId: input.accountId,
      accounts,
      invitationJoined: false,
      invitationError: null,
    };
  }

  /**
   * Account-scoped view for `/v1/client/session` when the caller holds a
   * platform token rather than a ramp session JWT.
   */
  async getClientView(principal: AuthenticatedPrincipal) {
    const [user, account, kycProfile, identity, namedAccount, wallets] = await Promise.all([
      usersRepo.findById(principal.userId),
      accountsRepo.findById(principal.accountId),
      complianceRepo.findKycProfileByUserId(principal.userId),
      privyIdentitiesRepo.findByUserId(principal.userId),
      namedAccountsRepo.findByAccountId(principal.accountId),
      walletsRepo.findByAccountId(principal.accountId),
    ]);

    const kycStatus = kycFromProviders(kycProfile?.status ?? null, identity?.kycStatus ?? null);

    return {
      session_id: `platform:${principal.userId}`,
      account_id: principal.accountId,
      direction: 'wallet_to_wallet',
      integrator_user_id: user?.integratorUserId,
      account: account
        ? {
            id: account.id,
            type: account.type,
            display_name: account.displayName,
          }
        : null,
      kyc: {
        level: kycProfile?.level ?? null,
        status: kycStatus,
      },
      named_account: namedAccount
        ? {
            id: namedAccount.id,
            account_identifier: namedAccount.accountIdentifier,
            currency: namedAccount.currency,
            provider: namedAccount.provider,
            status: namedAccount.status,
            available_balance: null,
            pending_balance: null,
            payment_reference:
              namedAccount.bcbCorrelationId ??
              `ECHO-${namedAccount.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`,
          }
        : null,
      wallets: wallets.map(toWalletClientPayload),
    };
  }
}

function kycFromProviders(
  sumsub: string | null,
  privy: VerificationStatus | null,
): string | null {
  if (sumsub === KycStatus.Approved || privy === VerificationStatus.Approved) {
    return KycStatus.Approved;
  }
  if (sumsub === KycStatus.Rejected || privy === VerificationStatus.Rejected) {
    return KycStatus.Rejected;
  }
  if (sumsub) {
    return sumsub;
  }
  if (privy && privy !== VerificationStatus.NotStarted) {
    return privy;
  }
  return sumsub;
}

export const platformAuthService = new PlatformAuthService();
