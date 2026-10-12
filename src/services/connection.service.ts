/**
 * Account-scoped provider connections.
 *
 * Each (provider, capability) is independent. Opening or failing Avenia KYC
 * must not change a live Privy wallet or Honeycoin corridor row.
 */
import { getProviderDescriptor, hasCredentials, isProviderEnabled } from '../adapters/registry.js';
import { HUB_OFFERINGS, type HubOffering } from '../domain/hub-catalog.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { providerConnectionsRepo } from '../db/repositories/provider-connections.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { fiatDepositAccountsRepo } from '../db/repositories/fiat-deposit-accounts.repo.js';
import { fiatPayoutAccountsRepo } from '../db/repositories/fiat-payout-accounts.repo.js';
import { AppError } from '../errors/app.error.js';
import {
  AccountAccessRole,
  ProviderCapability,
  ProviderConnectionStatus,
  VerificationStatus,
  type ProviderConnection,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { aveniaKycService } from './avenia-kyc.service.js';
import { onmetaKycService } from './onmeta-kyc.service.js';
import { auditService } from './audit.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { AccountCapability } from '../domain/account-eligibility.js';

export class ConnectionError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'ConnectionError';
  }
}

export type ConnectionOfferStatus =
  | 'coming_soon'
  | 'not_configured'
  | 'not_started'
  | 'pending'
  | 'active'
  | 'failed'
  | 'suspended'
  | 'disconnected';

export interface ConnectionView {
  readonly provider: string;
  readonly display_name: string;
  readonly capability: ProviderCapability;
  readonly region: string;
  readonly status: ConnectionOfferStatus;
  readonly verification_status: VerificationStatus;
  readonly provider_status: string | null;
  readonly fee_band: string;
  readonly settlement_hint: string;
  readonly href: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly configured: boolean;
  readonly outstanding_requirements: readonly string[];
}

function offeringConfigured(offering: HubOffering): boolean {
  if (offering.availability === 'coming_soon') {
    return false;
  }
  if (isStubMode()) {
    return true;
  }
  if (!getProviderDescriptor(offering.provider)) {
    return false;
  }
  return hasCredentials(offering.provider);
}

function offeringEnabled(offering: HubOffering): boolean {
  if (offering.availability === 'coming_soon') {
    return false;
  }
  if (!getProviderDescriptor(offering.provider)) {
    return false;
  }
  return isStubMode() || isProviderEnabled(offering.provider);
}

function statusFromRow(row: ProviderConnection | undefined): ConnectionOfferStatus {
  if (!row) {
    return 'not_started';
  }
  return row.status;
}

export class ConnectionService {
  async list(userId: string, accountId: string): Promise<ConnectionView[]> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    const [rows, wallet, identity, deposits, payouts] = await Promise.all([
      providerConnectionsRepo.listByAccountId(accountId),
      walletsRepo.findPrimaryEvmByAccountId(accountId),
      privyIdentitiesRepo.findByUserId(userId),
      fiatDepositAccountsRepo.listByAccountId(accountId),
      fiatPayoutAccountsRepo.listByAccountId(accountId),
    ]);
    const byKey = new Map(rows.map((row) => [`${row.provider}:${row.capability}`, row]));

    return HUB_OFFERINGS.map((offering) => {
      const stored = byKey.get(`${offering.provider}:${offering.capability}`);
      return this.toView(offering, stored, {
        hasWallet: Boolean(wallet),
        privyKyc: identity?.kycStatus ?? VerificationStatus.NotStarted,
        hasDeposit: deposits.length > 0,
        hasPayout: payouts.length > 0,
      });
    });
  }

  async open(input: {
    userId: string;
    accountId: string;
    provider: string;
    capability: ProviderCapability;
    email?: string;
    redirectUrl?: string;
  }): Promise<ConnectionView> {
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.SetupFiatProvider,
    });
    const offering = HUB_OFFERINGS.find(
      (row) => row.provider === input.provider && row.capability === input.capability,
    );
    if (!offering) {
      throw new ConnectionError('unknown_connection', 'That provider capability is not offered', 404);
    }
    if (offering.availability === 'coming_soon') {
      throw new ConnectionError(
        'coming_soon',
        `${offering.displayName} is listed for explicit choice later and cannot be opened yet`,
        409,
      );
    }
    if (!offeringEnabled(offering) || !offeringConfigured(offering)) {
      throw new ConnectionError(
        'not_configured',
        `${offering.displayName} is not configured on this deployment`,
        503,
      );
    }

    if (offering.provider === 'avenia' && offering.capability === ProviderCapability.Kyc) {
      await aveniaKycService.startVerification({
        userId: input.userId,
        accountId: input.accountId,
        redirectUrl: input.redirectUrl,
      });
    } else if (offering.provider === 'onmeta' && offering.capability === ProviderCapability.Kyc) {
      if (!input.email) {
        throw new ConnectionError('email_required', 'OnMeta KYC requires the user email', 422);
      }
      await onmetaKycService.startVerification({
        userId: input.userId,
        accountId: input.accountId,
        email: input.email,
        redirectUrl: input.redirectUrl,
      });
    } else {
      await this.persistLocal(input.accountId, offering);
    }

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'connection.opened',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { provider: offering.provider, capability: offering.capability },
    });

    const views = await this.list(input.userId, input.accountId);
    const view = views.find(
      (row) => row.provider === offering.provider && row.capability === offering.capability,
    );
    if (!view) {
      throw new ConnectionError('unknown_connection', 'Connection was not found after open', 500);
    }
    return view;
  }

  private async persistLocal(accountId: string, offering: HubOffering): Promise<void> {
    const wallet = await walletsRepo.findPrimaryEvmByAccountId(accountId);
    const existing = await providerConnectionsRepo.find(accountId, offering.provider, offering.capability);
    let status = ProviderConnectionStatus.Pending;
    let verification = existing?.verificationStatus ?? VerificationStatus.NotStarted;
    if (offering.provider === 'privy' && offering.capability === ProviderCapability.Wallet && wallet) {
      status = ProviderConnectionStatus.Active;
    }
    if (offering.provider === 'privy' && offering.capability === ProviderCapability.Earn && wallet) {
      status = ProviderConnectionStatus.Active;
    }
    if (offering.provider === 'honeycoin' && wallet) {
      status = ProviderConnectionStatus.Active;
    }
    if (offering.provider === 'privy' && offering.capability === ProviderCapability.FiatIn) {
      const deposits = await fiatDepositAccountsRepo.listByAccountId(accountId);
      status = deposits.length > 0 ? ProviderConnectionStatus.Active : ProviderConnectionStatus.Pending;
    }
    if (offering.provider === 'privy' && offering.capability === ProviderCapability.FiatOut) {
      const payouts = await fiatPayoutAccountsRepo.listByAccountId(accountId);
      status = payouts.length > 0 ? ProviderConnectionStatus.Active : ProviderConnectionStatus.Pending;
    }
    await providerConnectionsRepo.upsert({
      accountId,
      provider: offering.provider,
      capability: offering.capability,
      externalRef: existing?.externalRef ?? wallet?.address ?? null,
      status,
      verificationStatus: verification,
      feeBand: offering.feeBand,
      metadata: { ...(existing?.metadata ?? {}), href: offering.href, region: offering.region },
      connectedAt: status === ProviderConnectionStatus.Active ? new Date() : existing?.connectedAt ?? null,
    });
  }

  private toView(
    offering: HubOffering,
    stored: ProviderConnection | undefined,
    facts: {
      hasWallet: boolean;
      privyKyc: VerificationStatus;
      hasDeposit: boolean;
      hasPayout: boolean;
    },
  ): ConnectionView {
    const enabled = offeringEnabled(offering);
    const configured = offeringConfigured(offering);
    const outstanding: string[] = [];
    let status: ConnectionOfferStatus = statusFromRow(stored);
    let verification = stored?.verificationStatus ?? VerificationStatus.NotStarted;

    if (offering.availability === 'coming_soon') {
      status = 'coming_soon';
      outstanding.push('This rail is listed for later explicit choice');
    } else if (!enabled) {
      status = stored ? status : 'not_started';
      outstanding.push('Provider is not enabled on this deployment');
    } else if (!configured) {
      status = stored ? status : 'not_configured';
      outstanding.push('Provider credentials are not configured');
    } else if (!stored) {
      if (offering.provider === 'privy' && offering.capability === ProviderCapability.Wallet && facts.hasWallet) {
        status = 'active';
      } else if (offering.provider === 'privy' && offering.capability === ProviderCapability.Kyc) {
        verification = facts.privyKyc;
        status = facts.privyKyc === VerificationStatus.Approved ? 'active' : facts.privyKyc === VerificationStatus.NotStarted ? 'not_started' : 'pending';
      } else if (offering.provider === 'privy' && offering.capability === ProviderCapability.FiatIn && facts.hasDeposit) {
        status = 'active';
      } else if (offering.provider === 'privy' && offering.capability === ProviderCapability.FiatOut && facts.hasPayout) {
        status = 'active';
      } else if (offering.provider === 'privy' && offering.capability === ProviderCapability.Earn && facts.hasWallet) {
        status = 'active';
      } else {
        status = 'not_started';
        outstanding.push('Open this connection to start onboarding');
      }
    }

    if (
      (offering.provider === 'honeycoin' ||
        offering.provider === 'avenia' ||
        offering.provider === 'onmeta') &&
      offering.capability !== ProviderCapability.Kyc &&
      !facts.hasWallet
    ) {
      outstanding.push('Provision a Privy wallet first');
    }

    return {
      provider: offering.provider,
      display_name: offering.displayName,
      capability: offering.capability,
      region: offering.region,
      status,
      verification_status: verification,
      provider_status: stored?.providerStatus ?? null,
      fee_band: stored?.feeBand ?? offering.feeBand,
      settlement_hint: offering.settlementHint,
      href: offering.href,
      description: offering.description,
      enabled,
      configured,
      outstanding_requirements: outstanding,
    };
  }
}

export const connectionService = new ConnectionService();
