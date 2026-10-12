/**
 * Privy/Bridge verification for a Rheza account.
 *
 * Rheza records the provider's verdict and granted capabilities. It does not
 * approve anyone itself — those capabilities are what gate fiat UI later.
 */
import { AppError } from '../errors/app.error.js';
import { getPrivyKycAdapter, stubApplySnapshot } from '../adapters/privy/privy-kyc.adapter.js';
import { isProviderEnabled } from '../adapters/registry.js';
import { isStubMode } from '../lib/adapter-mode.js';
import {
  planVerificationReconciliation,
  permitsMovement,
} from '../domain/verification-state.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { providerConnectionsRepo } from '../db/repositories/provider-connections.repo.js';
import {
  AccountAccessRole,
  AccountType,
  MovementCapability,
  ProviderCapability,
  ProviderConnectionStatus,
  VerificationStatus,
  VerificationSubjectType,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { AccountCapability } from '../domain/account-eligibility.js';
import { auditService } from './audit.service.js';
import { kybPackService } from './kyb-pack.service.js';
import { privyOrganizationService } from './privy-organization.service.js';
import type { VerificationSnapshot } from '../adapters/contracts/kyc.provider.js';
import type { VerificationEvent } from '../adapters/contracts/common.js';

export class VerificationError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'VerificationError';
  }
}

export interface AccountVerificationView {
  readonly subjectType: VerificationSubjectType;
  readonly status: VerificationStatus;
  readonly providerStatus: string;
  readonly hostedUrl: string | null;
  readonly tosAccepted: boolean;
  readonly tosUrl: string | null;
  readonly capabilities: readonly MovementCapability[];
  readonly outstandingRequirements: readonly string[];
  readonly rejectionReason: string | null;
  readonly retryable: boolean;
}

export interface VerificationActionInput {
  readonly userId: string;
  readonly accountId: string;
  readonly email?: string;
  readonly businessName?: string;
  readonly redirectUrl?: string;
  readonly endorsements?: readonly string[];
  readonly ipAddress?: string | null;
}

function connectionStatusFor(
  verification: VerificationStatus,
): ProviderConnectionStatus {
  if (verification === VerificationStatus.Approved) {
    return ProviderConnectionStatus.Active;
  }
  if (verification === VerificationStatus.Rejected) {
    return ProviderConnectionStatus.Failed;
  }
  if (verification === VerificationStatus.Expired) {
    return ProviderConnectionStatus.Suspended;
  }
  return ProviderConnectionStatus.Pending;
}

function snapshotCapabilities(snapshot: VerificationSnapshot): Record<string, unknown> {
  return {
    granted: [...snapshot.capabilities],
    outstanding_requirements: [...snapshot.outstandingRequirements],
    provider_status: snapshot.providerStatus,
    rejection_reason: snapshot.rejectionReason,
  };
}

export class VerificationService {
  private requireBusinessEmail(subjectType: VerificationSubjectType, email?: string): void {
    if (subjectType === VerificationSubjectType.Business && !email) {
      throw new VerificationError(
        'email_required',
        'Business KYB requires an email so Bridge can send information requests',
        422,
      );
    }
  }

  async initiateTerms(input: VerificationActionInput): Promise<AccountVerificationView> {
    const { account, subjectId, subjectType } = await this.requireSubject(input);
    const email = input.email?.trim() || (await kybPackService.contactEmail(input.accountId)) || undefined;
    this.requireBusinessEmail(subjectType, email);
    this.assertProviderReady();
    const adapter = getPrivyKycAdapter();
    const tos = await adapter.acceptTerms({
      subjectId,
      subjectType,
      acceptedAt: new Date(),
      ipAddress: input.ipAddress ?? null,
      email,
      businessName: input.businessName ?? account.displayName,
      idempotencyKey: `kyc-tos-${input.accountId}`,
    });

    const snapshot = await this.refreshAndPersist({
      userId: input.userId,
      accountId: input.accountId,
      subjectId,
      subjectType,
      tosAccepted: tos.accepted,
    }).catch(() => null);

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'verification.tos_initiated',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { subject_type: subjectType, accepted: tos.accepted },
    });

    return this.toView({
      subjectType,
      snapshot: snapshot ?? {
        subject: { provider: 'privy', id: subjectId },
        subjectType,
        status: tos.accepted ? VerificationStatus.Pending : VerificationStatus.NotStarted,
        capabilities: [],
        outstandingRequirements: [],
        rejectionReason: null,
        retryable: false,
        expiresAt: null,
        providerStatus: tos.providerStatus,
      },
      tosAccepted: tos.accepted,
      tosUrl: tos.hostedUrl,
      hostedUrl: tos.hostedUrl,
    });
  }

  async startVerification(input: VerificationActionInput): Promise<AccountVerificationView> {
    const { account, subjectId, subjectType } = await this.requireSubject(input);
    const email = input.email?.trim() || (await kybPackService.contactEmail(input.accountId)) || undefined;
    this.requireBusinessEmail(subjectType, email);
    this.assertProviderReady();
    const adapter = getPrivyKycAdapter();
    const session = await adapter.startVerification({
      subjectId,
      subjectType,
      redirectUrl: input.redirectUrl,
      email,
      businessName: input.businessName ?? account.displayName,
      endorsements: input.endorsements,
      idempotencyKey: `kyc-links-${input.accountId}`,
    });

    const snapshot = await this.refreshAndPersist({
      userId: input.userId,
      accountId: input.accountId,
      subjectId,
      subjectType,
      tosAccepted: true,
    });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'verification.started',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { subject_type: subjectType, status: snapshot.status },
    });

    return this.toView({
      subjectType,
      snapshot,
      tosAccepted: true,
      tosUrl: null,
      hostedUrl: session.hostedUrl,
    });
  }

  async getVerification(input: {
    readonly userId: string;
    readonly accountId: string;
  }): Promise<AccountVerificationView> {
    const { subjectId, subjectType } = await this.requireSubject(input, AccountAccessRole.Viewer);
    this.assertProviderReady();
    const snapshot = await this.refreshAndPersist({
      userId: input.userId,
      accountId: input.accountId,
      subjectId,
      subjectType,
    });
    const connection = await providerConnectionsRepo.find(
      input.accountId,
      'privy',
      ProviderCapability.Kyc,
    );
    return this.toView({
      subjectType,
      snapshot,
      tosAccepted:
        connection?.metadata.tos_accepted === true ||
        snapshot.status !== VerificationStatus.NotStarted,
      tosUrl: null,
      hostedUrl: null,
    });
  }

  /**
   * Apply a provider webhook snapshot. Unknown subjects are ignored so a
   * webhook that arrives before login does not retry forever.
   */
  async applyVerificationEvent(event: VerificationEvent): Promise<boolean> {
    if (event.subject.provider !== 'privy' || event.subject.id === 'unknown') {
      return false;
    }

    if (isStubMode()) {
      const capabilities: Record<string, string> = {};
      if (event.capabilities.includes(MovementCapability.FiatIn)) capabilities.payin_fiat = 'active';
      if (event.capabilities.includes(MovementCapability.FiatOut)) capabilities.payout_fiat = 'active';
      if (event.capabilities.includes(MovementCapability.CryptoIn)) capabilities.payin_crypto = 'active';
      if (event.capabilities.includes(MovementCapability.CryptoOut)) capabilities.payout_crypto = 'active';
      stubApplySnapshot({
        subjectId: event.subject.id,
        status: event.status,
        capabilities,
      });
    }

    if (event.subjectType === VerificationSubjectType.Individual) {
      const identity = await privyIdentitiesRepo.findByDid(event.subject.id);
      if (!identity) {
        return false;
      }
      await this.persistStatus({
        accountId: null,
        userId: identity.userId,
        subjectId: event.subject.id,
        subjectType: event.subjectType,
        next: event.status,
        capabilities: event.capabilities,
        providerStatus: event.providerStatus ?? event.status,
        snapshot: { granted: [...event.capabilities] },
      });
      const connections = await providerConnectionsRepo.findByExternalRef(
        'privy',
        ProviderCapability.Kyc,
        event.subject.id,
      );
      for (const connection of connections) {
        await this.persistStatus({
          accountId: connection.accountId,
          userId: identity.userId,
          subjectId: event.subject.id,
          subjectType: event.subjectType,
          next: event.status,
          capabilities: event.capabilities,
          providerStatus: event.providerStatus ?? event.status,
          snapshot: { granted: [...event.capabilities] },
        });
      }
      return true;
    }

    const connections = await providerConnectionsRepo.findByExternalRef(
      'privy',
      ProviderCapability.Kyc,
      event.subject.id,
    );
    if (connections.length === 0) {
      return false;
    }
    for (const connection of connections) {
      await this.persistStatus({
        accountId: connection.accountId,
        userId: null,
        subjectId: event.subject.id,
        subjectType: event.subjectType,
        next: event.status,
        capabilities: event.capabilities,
        providerStatus: event.providerStatus ?? event.status,
        snapshot: { granted: [...event.capabilities] },
      });
    }
    return true;
  }

  permits(status: VerificationStatus, granted: readonly MovementCapability[], required: MovementCapability): boolean {
    return permitsMovement(status, granted, required);
  }

  async assertCapability(input: {
    readonly userId: string;
    readonly accountId: string;
    readonly capability: MovementCapability;
  }): Promise<AccountVerificationView> {
    const view = await this.getVerification(input);
    if (!permitsMovement(view.status, view.capabilities, input.capability)) {
      throw new VerificationError(
        'capability_denied',
        'This account is not permitted to move funds on this rail yet',
        403,
        { capability: input.capability, status: view.status },
      );
    }
    return view;
  }

  private assertProviderReady(): void {
    if (!isStubMode() && !isProviderEnabled('privy')) {
      throw new VerificationError('provider_disabled', 'Privy is not enabled for this deployment', 503);
    }
  }

  private async requireSubject(
    input: { userId: string; accountId: string },
    role: AccountAccessRole = AccountAccessRole.Admin,
  ): Promise<{
    account: Awaited<ReturnType<typeof accountService.requireAccount>>;
    subjectId: string;
    subjectType: VerificationSubjectType;
  }> {
    if (role === AccountAccessRole.Viewer) {
      await accountService.requireAccess(input.userId, input.accountId, role);
    } else {
      await accountCapabilityService.assertAllowed({
        userId: input.userId,
        accountId: input.accountId,
        capability: AccountCapability.SetupFiatProvider,
      });
    }
    const account = await accountService.requireAccount(input.accountId);
    const identity = await privyIdentitiesRepo.findByUserId(input.userId);
    if (!identity) {
      throw new VerificationError('privy_identity_missing', 'Privy identity is not linked', 409);
    }

    if (account.type === AccountType.Personal) {
      return {
        account,
        subjectId: identity.privyDid,
        subjectType: VerificationSubjectType.Individual,
      };
    }

    const existing = await providerConnectionsRepo.find(
      input.accountId,
      'privy',
      ProviderCapability.Kyc,
    );
    if (existing?.externalRef) {
      return {
        account,
        subjectId: existing.externalRef,
        subjectType: VerificationSubjectType.Business,
      };
    }

    const organizationId = await privyOrganizationService.ensureOrganization({
      accountId: input.accountId,
      displayName: account.displayName,
      actorUserId: input.userId,
    });
    await providerConnectionsRepo.upsert({
      accountId: input.accountId,
      provider: 'privy',
      capability: ProviderCapability.Kyc,
      externalRef: organizationId,
      status: ProviderConnectionStatus.Pending,
      verificationStatus: VerificationStatus.NotStarted,
      providerStatus: 'not_started',
      metadata: {},
    });
    return {
      account,
      subjectId: organizationId,
      subjectType: VerificationSubjectType.Business,
    };
  }

  private async refreshAndPersist(input: {
    userId: string;
    accountId: string;
    subjectId: string;
    subjectType: VerificationSubjectType;
    tosAccepted?: boolean;
  }): Promise<VerificationSnapshot> {
    const snapshot = await getPrivyKycAdapter().getVerification({
      provider: 'privy',
      id: input.subjectId,
    });
    await this.persistStatus({
      accountId: input.accountId,
      userId: input.userId,
      subjectId: input.subjectId,
      subjectType: input.subjectType,
      next: snapshot.status,
      capabilities: snapshot.capabilities,
      providerStatus: snapshot.providerStatus,
      snapshot: {
        ...snapshotCapabilities(snapshot),
        ...(input.tosAccepted !== undefined ? { tos_accepted: input.tosAccepted } : {}),
      },
    });
    return snapshot;
  }

  private async persistStatus(input: {
    accountId: string | null;
    userId: string | null;
    subjectId: string;
    subjectType: VerificationSubjectType;
    next: VerificationStatus;
    capabilities: readonly MovementCapability[];
    providerStatus: string | VerificationStatus;
    snapshot: Record<string, unknown>;
  }): Promise<void> {
    if (input.subjectType === VerificationSubjectType.Individual && input.userId) {
      const identity = await privyIdentitiesRepo.findByUserId(input.userId);
      const from = identity?.kycStatus ?? VerificationStatus.NotStarted;
      const steps = planVerificationReconciliation(from, input.next);
      const finalStatus = steps.at(-1)?.status ?? from;
      await privyIdentitiesRepo.updateKycStatus({
        privyDid: input.subjectId,
        kycStatus: finalStatus,
        capabilities: {
          granted: [...input.capabilities],
        },
        providerSnapshot: input.snapshot,
      });
    }

    if (!input.accountId) {
      return;
    }
    const existing = await providerConnectionsRepo.find(
      input.accountId,
      'privy',
      ProviderCapability.Kyc,
    );
    const from = existing?.verificationStatus ?? VerificationStatus.NotStarted;
    const steps = planVerificationReconciliation(from, input.next);
    const finalStatus = steps.at(-1)?.status ?? from;
    await providerConnectionsRepo.upsert({
      accountId: input.accountId,
      provider: 'privy',
      capability: ProviderCapability.Kyc,
      externalRef: input.subjectId,
      status: connectionStatusFor(finalStatus),
      verificationStatus: finalStatus,
      providerStatus: String(input.providerStatus),
      metadata: {
        ...(existing?.metadata ?? {}),
        ...input.snapshot,
        granted: [...input.capabilities],
      },
      connectedAt: finalStatus === VerificationStatus.Approved ? new Date() : null,
      failureReason: finalStatus === VerificationStatus.Rejected
        ? String(input.snapshot.rejection_reason ?? 'provider_rejected')
        : null,
    });

    if (steps.length > 0) {
      await auditService.record({
        actorType: 'webhook',
        action: 'verification.status_changed',
        resourceType: 'account',
        resourceId: input.accountId,
        changes: {
          from,
          to: finalStatus,
          steps: steps.map((step) => step.reason),
        },
      });
    }
  }

  private toView(input: {
    subjectType: VerificationSubjectType;
    snapshot: VerificationSnapshot;
    tosAccepted: boolean;
    tosUrl: string | null;
    hostedUrl: string | null;
  }): AccountVerificationView {
    return {
      subjectType: input.subjectType,
      status: input.snapshot.status,
      providerStatus: input.snapshot.providerStatus,
      hostedUrl: input.hostedUrl,
      tosAccepted: input.tosAccepted,
      tosUrl: input.tosUrl,
      capabilities: input.snapshot.capabilities,
      outstandingRequirements: input.snapshot.outstandingRequirements,
      rejectionReason: input.snapshot.rejectionReason,
      retryable: input.snapshot.retryable,
    };
  }
}

export const verificationService = new VerificationService();
