/**
 * OnMeta end-user KYC for a Rheza account.
 *
 * OnMeta identifies users by email. Rheza stores that email on
 * `provider_connections` and records OnMeta's verdict. It does not decide.
 */
import { getOnmetaAdapter, stubApproveOnmetaKyc } from '../adapters/onmeta/onmeta.adapter.js';
import { PROVIDER } from '../adapters/onmeta/onmeta-map.js';
import { isProviderEnabled } from '../adapters/registry.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { planVerificationReconciliation } from '../domain/verification-state.js';
import { providerConnectionsRepo } from '../db/repositories/provider-connections.repo.js';
import {
  AccountAccessRole,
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
import { AppError } from '../errors/app.error.js';
import type { VerificationEvent } from '../adapters/contracts/common.js';
import type { VerificationSnapshot } from '../adapters/contracts/kyc.provider.js';

export class OnmetaKycError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'OnmetaKycError';
  }
}

export interface OnmetaKycView {
  readonly subjectType: VerificationSubjectType;
  readonly status: VerificationStatus;
  readonly providerStatus: string;
  readonly hostedUrl: string | null;
  readonly email: string | null;
  readonly capabilities: readonly MovementCapability[];
  readonly outstandingRequirements: readonly string[];
  readonly rejectionReason: string | null;
  readonly retryable: boolean;
}

function connectionStatusFor(verification: VerificationStatus): ProviderConnectionStatus {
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

function assertReady(): void {
  if (!isStubMode() && !isProviderEnabled(PROVIDER)) {
    throw new OnmetaKycError('provider_disabled', 'OnMeta is not enabled for this deployment', 503);
  }
}

export class OnmetaKycService {
  async startVerification(input: {
    userId: string;
    accountId: string;
    email?: string;
    redirectUrl?: string;
  }): Promise<OnmetaKycView> {
    assertReady();
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.SetupFiatProvider,
    });
    const email = (
      input.email?.trim() ||
      (await kybPackService.contactEmail(input.accountId)) ||
      ''
    ).toLowerCase();
    if (!email) {
      throw new OnmetaKycError(
        'email_required',
        'OnMeta KYC needs an email. Save one on the Echo KYB pack or pass it here.',
        422,
      );
    }
    const adapter = getOnmetaAdapter();
    const session = await adapter.startVerification({
      subjectId: email,
      subjectType: VerificationSubjectType.Individual,
      email,
      redirectUrl: input.redirectUrl,
      idempotencyKey: `onmeta-kyc-${input.accountId}`,
    });
    const snapshot = await this.refreshAndPersist({
      accountId: input.accountId,
      email,
      hostedUrl: session.hostedUrl,
    });
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'onmeta.kyc_started',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { email, status: snapshot.status },
    });
    return this.toView(snapshot, session.hostedUrl, email);
  }

  async getVerification(input: { userId: string; accountId: string }): Promise<OnmetaKycView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    assertReady();
    const connection = await providerConnectionsRepo.find(input.accountId, PROVIDER, ProviderCapability.Kyc);
    if (!connection?.externalRef) {
      const packed = await kybPackService.contactEmail(input.accountId);
      return {
        subjectType: VerificationSubjectType.Individual,
        status: VerificationStatus.NotStarted,
        providerStatus: 'NOT_STARTED',
        hostedUrl: null,
        email: packed,
        capabilities: [],
        outstandingRequirements: ['Start OnMeta KYC with the user email'],
        rejectionReason: null,
        retryable: true,
      };
    }
    const snapshot = await this.refreshAndPersist({
      accountId: input.accountId,
      email: connection.externalRef,
      hostedUrl: typeof connection.metadata.hosted_url === 'string' ? connection.metadata.hosted_url : null,
    });
    return this.toView(
      snapshot,
      typeof connection.metadata.hosted_url === 'string' ? connection.metadata.hosted_url : null,
      connection.externalRef,
    );
  }

  async requireApproved(accountId: string): Promise<string> {
    const connection = await providerConnectionsRepo.find(accountId, PROVIDER, ProviderCapability.Kyc);
    if (!connection?.externalRef) {
      throw new OnmetaKycError('onmeta_kyc_required', 'OnMeta KYC must be started before this rail can move funds', 403);
    }
    if (isStubMode()) {
      return connection.externalRef;
    }
    if (connection.verificationStatus !== VerificationStatus.Approved) {
      throw new OnmetaKycError(
        'onmeta_kyc_required',
        'OnMeta must approve this account before INR orders can be created',
        403,
        { status: connection.verificationStatus },
      );
    }
    return connection.externalRef;
  }

  async requireEmail(accountId: string): Promise<string> {
    const connection = await providerConnectionsRepo.find(accountId, PROVIDER, ProviderCapability.Kyc);
    if (!connection?.externalRef) {
      throw new OnmetaKycError('onmeta_kyc_required', 'Start OnMeta KYC with an email before quoting', 403);
    }
    return connection.externalRef;
  }

  async applyVerificationEvent(event: VerificationEvent): Promise<boolean> {
    if (event.subject.provider !== PROVIDER) {
      return false;
    }
    const connections = await providerConnectionsRepo.findByExternalRef(
      PROVIDER,
      ProviderCapability.Kyc,
      event.subject.id,
    );
    if (connections.length === 0) {
      return false;
    }
    if (isStubMode()) {
      if (event.status === VerificationStatus.Approved) {
        stubApproveOnmetaKyc(event.subject.id);
      } else if (event.status === VerificationStatus.Rejected) {
        getOnmetaAdapter().applyStubKyc(event.subject.id, false);
      }
    }
    for (const connection of connections) {
      const snapshot = await getOnmetaAdapter().getVerification({
        provider: PROVIDER,
        id: event.subject.id,
      });
      await this.persist(
        connection.accountId,
        event.subject.id,
        {
          ...snapshot,
          status: event.status,
          capabilities: event.capabilities,
        },
        typeof connection.metadata.hosted_url === 'string' ? connection.metadata.hosted_url : null,
      );
    }
    return true;
  }

  private async refreshAndPersist(input: {
    accountId: string;
    email: string;
    hostedUrl: string | null;
  }): Promise<VerificationSnapshot> {
    const snapshot = await getOnmetaAdapter().getVerification({
      provider: PROVIDER,
      id: input.email,
    });
    await this.persist(input.accountId, input.email, snapshot, input.hostedUrl);
    return snapshot;
  }

  private async persist(
    accountId: string,
    email: string,
    snapshot: VerificationSnapshot,
    hostedUrl: string | null,
  ): Promise<void> {
    const existing = await providerConnectionsRepo.find(accountId, PROVIDER, ProviderCapability.Kyc);
    const from = existing?.verificationStatus ?? VerificationStatus.NotStarted;
    const steps = planVerificationReconciliation(from, snapshot.status);
    const finalStatus = steps.at(-1)?.status ?? from;
    await providerConnectionsRepo.upsert({
      accountId,
      provider: PROVIDER,
      capability: ProviderCapability.Kyc,
      externalRef: email,
      status: connectionStatusFor(finalStatus),
      verificationStatus: finalStatus,
      providerStatus: snapshot.providerStatus,
      metadata: {
        ...(existing?.metadata ?? {}),
        email,
        granted: [...snapshot.capabilities],
        outstanding_requirements: [...snapshot.outstandingRequirements],
        rejection_reason: snapshot.rejectionReason,
        ...(hostedUrl ? { hosted_url: hostedUrl } : {}),
      },
      connectedAt: finalStatus === VerificationStatus.Approved ? new Date() : existing?.connectedAt ?? null,
      failureReason:
        finalStatus === VerificationStatus.Rejected ? snapshot.rejectionReason ?? 'provider_rejected' : null,
    });
    if (steps.length > 0) {
      await auditService.record({
        actorType: 'webhook',
        action: 'onmeta.kyc_status_changed',
        resourceType: 'account',
        resourceId: accountId,
        changes: { from, to: finalStatus, steps: steps.map((step) => step.reason) },
      });
    }
  }

  private toView(snapshot: VerificationSnapshot, hostedUrl: string | null, email: string): OnmetaKycView {
    return {
      subjectType: snapshot.subjectType,
      status: snapshot.status,
      providerStatus: snapshot.providerStatus,
      hostedUrl,
      email,
      capabilities: snapshot.capabilities,
      outstandingRequirements: snapshot.outstandingRequirements,
      rejectionReason: snapshot.rejectionReason,
      retryable: snapshot.retryable,
    };
  }
}

export const onmetaKycService = new OnmetaKycService();
