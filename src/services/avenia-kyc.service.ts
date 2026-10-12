/**
 * Avenia end-user KYC for a Rheza account.
 *
 * One INDIVIDUAL subaccount is created per account and stored on
 * `provider_connections`. Rheza records Avenia's verdict; it does not decide.
 */
import { getAveniaAdapter, stubApproveAveniaKyc } from '../adapters/avenia/avenia.adapter.js';
import { PROVIDER } from '../adapters/avenia/avenia-map.js';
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
import { AppError } from '../errors/app.error.js';
import type { VerificationEvent } from '../adapters/contracts/common.js';
import type { VerificationSnapshot } from '../adapters/contracts/kyc.provider.js';

export class AveniaKycError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'AveniaKycError';
  }
}

export interface AveniaKycView {
  readonly subjectType: VerificationSubjectType;
  readonly status: VerificationStatus;
  readonly providerStatus: string;
  readonly hostedUrl: string | null;
  readonly subAccountId: string | null;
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
    throw new AveniaKycError('provider_disabled', 'Avenia is not enabled for this deployment', 503);
  }
}

export class AveniaKycService {
  async ensureSubaccount(input: { userId: string; accountId: string }): Promise<string> {
    assertReady();
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.SetupFiatProvider,
    });
    const account = await accountService.requireAccount(input.accountId);
    const existing = await providerConnectionsRepo.find(input.accountId, PROVIDER, ProviderCapability.Kyc);
    if (existing?.externalRef) {
      return existing.externalRef;
    }

    const adapter = getAveniaAdapter();
    const name = account.displayName.trim().slice(0, 64) || `echo-${input.accountId.slice(0, 8)}`;
    const subAccountId = await adapter.createSubaccount(name);
    await providerConnectionsRepo.upsert({
      accountId: input.accountId,
      provider: PROVIDER,
      capability: ProviderCapability.Kyc,
      externalRef: subAccountId,
      status: ProviderConnectionStatus.Pending,
      verificationStatus: existing?.verificationStatus ?? VerificationStatus.NotStarted,
      providerStatus: existing?.providerStatus ?? 'not_started',
      metadata: { ...(existing?.metadata ?? {}), account_type: 'INDIVIDUAL' },
    });
    return subAccountId;
  }

  async startVerification(input: {
    userId: string;
    accountId: string;
    redirectUrl?: string;
  }): Promise<AveniaKycView> {
    const subAccountId = await this.ensureSubaccount(input);
    const adapter = getAveniaAdapter();
    const session = await adapter.startVerification({
      subjectId: subAccountId,
      subjectType: VerificationSubjectType.Individual,
      redirectUrl: input.redirectUrl,
      idempotencyKey: `avenia-kyc-${input.accountId}`,
    });
    const snapshot = await this.refreshAndPersist({
      accountId: input.accountId,
      subAccountId,
      hostedUrl: session.hostedUrl,
    });
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'avenia.kyc_started',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { sub_account_id: subAccountId, status: snapshot.status },
    });
    return this.toView(snapshot, session.hostedUrl, subAccountId);
  }

  async importSumsubToken(input: {
    userId: string;
    accountId: string;
    importToken: string;
  }): Promise<AveniaKycView> {
    const subAccountId = await this.ensureSubaccount(input);
    const adapter = getAveniaAdapter();
    const snapshot = await adapter.importVerification({
      subject: { provider: PROVIDER, id: subAccountId },
      token: input.importToken,
    });
    await this.persist(input.accountId, subAccountId, snapshot, null);
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'avenia.kyc_imported',
      resourceType: 'account',
      resourceId: input.accountId,
      changes: { sub_account_id: subAccountId, status: snapshot.status },
    });
    return this.toView(snapshot, null, subAccountId);
  }

  async getVerification(input: { userId: string; accountId: string }): Promise<AveniaKycView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    assertReady();
    const connection = await providerConnectionsRepo.find(input.accountId, PROVIDER, ProviderCapability.Kyc);
    if (!connection?.externalRef) {
      return {
        subjectType: VerificationSubjectType.Individual,
        status: VerificationStatus.NotStarted,
        providerStatus: 'NOT_STARTED',
        hostedUrl: null,
        subAccountId: null,
        capabilities: [],
        outstandingRequirements: ['Create an Avenia subaccount and start Level 1 KYC'],
        rejectionReason: null,
        retryable: true,
      };
    }
    const snapshot = await this.refreshAndPersist({
      accountId: input.accountId,
      subAccountId: connection.externalRef,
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
      throw new AveniaKycError('avenia_kyc_required', 'Avenia KYC must be started before this rail can move funds', 403);
    }
    if (isStubMode()) {
      return connection.externalRef;
    }
    if (connection.verificationStatus !== VerificationStatus.Approved) {
      throw new AveniaKycError(
        'avenia_kyc_required',
        'Avenia must approve this account before PIX tickets can be created',
        403,
        { status: connection.verificationStatus },
      );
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
        stubApproveAveniaKyc(event.subject.id);
      } else if (event.status === VerificationStatus.Rejected) {
        getAveniaAdapter().applyStubKyc(event.subject.id, 'COMPLETED', 'REJECTED');
      }
    }
    for (const connection of connections) {
      const snapshot = await getAveniaAdapter().getVerification({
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
    subAccountId: string;
    hostedUrl: string | null;
  }): Promise<VerificationSnapshot> {
    const snapshot = await getAveniaAdapter().getVerification({
      provider: PROVIDER,
      id: input.subAccountId,
    });
    await this.persist(input.accountId, input.subAccountId, snapshot, input.hostedUrl);
    return snapshot;
  }

  private async persist(
    accountId: string,
    subAccountId: string,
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
      externalRef: subAccountId,
      status: connectionStatusFor(finalStatus),
      verificationStatus: finalStatus,
      providerStatus: snapshot.providerStatus,
      metadata: {
        ...(existing?.metadata ?? {}),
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
        action: 'avenia.kyc_status_changed',
        resourceType: 'account',
        resourceId: accountId,
        changes: { from, to: finalStatus, steps: steps.map((step) => step.reason) },
      });
    }
  }

  private toView(snapshot: VerificationSnapshot, hostedUrl: string | null, subAccountId: string): AveniaKycView {
    return {
      subjectType: snapshot.subjectType,
      status: snapshot.status,
      providerStatus: snapshot.providerStatus,
      hostedUrl,
      subAccountId,
      capabilities: snapshot.capabilities,
      outstandingRequirements: snapshot.outstandingRequirements,
      rejectionReason: snapshot.rejectionReason,
      retryable: snapshot.retryable,
    };
  }
}

export const aveniaKycService = new AveniaKycService();
