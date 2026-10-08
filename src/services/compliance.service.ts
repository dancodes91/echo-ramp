import { CompliancePack } from '../adapters/adapter.types.js';
import { getComplianceHandoffAdapter, getFiatRailsAdapter, getSumsubAdapter } from '../adapters/index.js';
import { isCompanySumsubPayload } from '../adapters/sumsub.adapter.js';
import { config } from '../config/index.js';
import { canProvisionNamedAccount } from '../lib/adapter-mode.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { namedAccountsRepo } from '../db/repositories/named-accounts.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { AppError } from '../errors/app.error.js';
import { accountService } from './account.service.js';
import { businessKybService } from './business-kyb.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';
import { auditService } from './audit.service.js';
import pino from 'pino';
import {
  ComplianceSubmissionStatus,
  KycLevel,
  KycStatus,
  NamedAccountStatus,
  SessionDirection,
  SessionState,
} from '../types/index.js';

const log = pino({ level: config.LOG_LEVEL, name: 'compliance' });

export interface KycRecord {
  userId: string;
  level: KycLevel;
  status: KycStatus;
  sumsubApplicantId: string | null;
}

export interface KycInitiateResult {
  kycProvider: 'sumsub';
  externalToken: string;
  applicantId: string;
  redirectUrl: string;
  level: KycLevel;
}

export class ComplianceService {
  async initiateKyc(userId: string, level: KycLevel = KycLevel.Basic): Promise<KycInitiateResult> {
    const adapter = getSumsubAdapter();
    const result = await adapter.createOrRefreshApplicant(userId, level);

    await complianceRepo.upsertKycProfile({
      userId,
      sumsubApplicantId: result.applicantId,
      level,
      status: KycStatus.Pending,
      rawSnapshot: { initiatedAt: new Date().toISOString() },
    });

    await auditService.record({
      actorType: 'user',
      actorId: userId,
      action: 'kyc.initiated',
      resourceType: 'user',
      resourceId: userId,
      changes: {
        level,
        applicant_id: result.applicantId,
      },
    });

    return {
      kycProvider: 'sumsub',
      externalToken: result.accessToken,
      applicantId: result.applicantId,
      redirectUrl: result.redirectUrl,
      level,
    };
  }

  async getKycStatus(userId: string): Promise<KycRecord | null> {
    const profile = await complianceRepo.findKycProfileByUserId(userId);
    if (!profile) {
      return null;
    }
    return {
      userId: profile.userId,
      level: profile.level,
      status: profile.status,
      sumsubApplicantId: profile.sumsubApplicantId,
    };
  }

  async buildCompliancePack(userId: string): Promise<CompliancePack> {
    const profile = await complianceRepo.findKycProfileByUserId(userId);
    if (!profile || profile.status !== KycStatus.Approved) {
      throw new ComplianceError('kyc_not_approved', 'KYC must be approved before building compliance pack', 422);
    }

    const snapshot = profile.rawSnapshot;
    const fixedInfo = (snapshot.fixedInfo ?? snapshot.info ?? {}) as Record<string, string>;

    return {
      userId,
      sumsubApplicantId: profile.sumsubApplicantId,
      firstName: fixedInfo.firstName ?? snapshot.firstName ?? 'Unknown',
      lastName: fixedInfo.lastName ?? snapshot.lastName ?? 'Unknown',
      dateOfBirth: fixedInfo.dob ?? snapshot.dob ?? '1970-01-01',
      nationality: fixedInfo.nationality ?? snapshot.nationality ?? 'US',
      addressLine1: fixedInfo.addressLine1 ?? snapshot.addressLine1 ?? '',
      city: fixedInfo.city ?? snapshot.city ?? '',
      postcode: fixedInfo.postcode ?? snapshot.postcode ?? '',
      country: fixedInfo.country ?? snapshot.country ?? 'US',
      documentType: snapshot.documentType as string | undefined,
    };
  }

  async submitToPartner(userId: string, partner = 'lydiam'): Promise<{
    packId: string;
    submissionId: string;
    status: ComplianceSubmissionStatus;
  }> {
    const pack = await this.buildCompliancePack(userId);
    const packRecord = await complianceRepo.createPack(userId, pack);

    const adapter = getComplianceHandoffAdapter(partner);
    const result = await adapter.submitPack(pack);

    const submission = await complianceRepo.createSubmission({
      packId: packRecord.id,
      userId,
      partner: result.partner,
      externalRef: result.externalRef,
      status: result.status as ComplianceSubmissionStatus,
    });

    await sessionStateMachine.transitionEligibleSessionsForUser(
      userId,
      SessionState.Onboarding,
      'compliance_pack_submitted',
      (s) => s.state === SessionState.KycApproved,
      { compliance_handoff: 'pending' },
    );

    if (result.status === 'approved') {
      await complianceRepo.updateSubmissionStatus(submission.id, ComplianceSubmissionStatus.Approved);
      await sessionStateMachine.transitionEligibleSessionsForUser(
        userId,
        SessionState.Onboarding,
        'compliance_partner_approved',
        (s) =>
          s.state === SessionState.Onboarding && s.subStatus.compliance_handoff === 'pending',
        { compliance_handoff: 'ok' },
      );
      await this.provisionNamedAccountIfNeeded(userId, pack);
    }

    await auditService.record({
      actorType: 'system',
      actorId: userId,
      action: 'compliance.pack_submitted',
      resourceType: 'compliance_submission',
      resourceId: submission.id,
      changes: {
        user_id: userId,
        pack_id: packRecord.id,
        partner: result.partner,
        status: result.status,
        external_ref: result.externalRef,
      },
    });

    return {
      packId: packRecord.id,
      submissionId: submission.id,
      status: result.status as ComplianceSubmissionStatus,
    };
  }

  async provisionNamedAccountIfNeeded(
    userId: string,
    pack: CompliancePack,
    accountId?: string,
  ): Promise<void> {
    const user = await usersRepo.findById(userId);
    if (!user) {
      return;
    }
    const account = accountId
      ? await accountService.requireActiveAccount(accountId)
      : await accountService.ensurePersonalAccount(userId, user.integratorId);
    const existing = await namedAccountsRepo.findByAccountId(account.id);
    if (existing?.status === NamedAccountStatus.Active) {
      await this.transitionAfterNamedAccountActive(userId);
      return;
    }

    if (!canProvisionNamedAccount()) {
      return;
    }

    await sessionStateMachine.transitionEligibleSessionsForUser(
      userId,
      SessionState.Onboarding,
      'named_account_provision_started',
      (s) =>
        s.state === SessionState.Onboarding && s.subStatus.compliance_handoff === 'ok',
      { named_account: 'pending' },
    );

    const correlationId = `echo-${userId.slice(0, 8)}`;
    const fiatAdapter = getFiatRailsAdapter();

    try {
      const result = await fiatAdapter.provisionNamedAccount({
        userId,
        currency: 'USD',
        correlationId,
        name: `${pack.firstName} ${pack.lastName}`,
        dateOfBirth: pack.dateOfBirth,
        addressLine1: pack.addressLine1,
        city: pack.city,
        postcode: pack.postcode,
        country: pack.country,
        nationality: pack.nationality,
      });

      if (existing) {
        await namedAccountsRepo.updateStatus(
          existing.id,
          result.status === 'active' ? NamedAccountStatus.Active : NamedAccountStatus.Pending,
          result.accountIdentifier || undefined,
        );
      } else {
        await namedAccountsRepo.create({
          userId,
          accountId: account.id,
          accountIdentifier: result.accountIdentifier,
          currency: result.currency,
          bcbCorrelationId: result.correlationId,
          status: result.status === 'active' ? NamedAccountStatus.Active : NamedAccountStatus.Pending,
        });
      }

      if (result.status === 'active') {
        await this.transitionAfterNamedAccountActive(userId);
      }
    } catch (err) {
      log.warn({ err, userId }, 'BCB named account provision failed');
      await sessionStateMachine.transitionEligibleSessionsForUser(
        userId,
        SessionState.Onboarding,
        'named_account_provision_failed',
        (s) =>
          s.state === SessionState.Onboarding &&
          (s.subStatus.named_account === 'pending' || s.subStatus.compliance_handoff === 'ok'),
        { named_account: 'failed' },
      );
      await sessionsRepo.mergeMetadataForUser(userId, {
        named_account_error: {
          code: 'provider_unavailable',
          retriable: true,
          at: new Date().toISOString(),
        },
      });
    }
  }

  private async transitionAfterNamedAccountActive(userId: string): Promise<void> {
    await sessionStateMachine.transitionEligibleSessionsForUser(
      userId,
      SessionState.Onboarding,
      'named_account_active',
      (s) =>
        s.state === SessionState.Onboarding &&
        s.subStatus.named_account === 'pending' &&
        s.direction === SessionDirection.OffRamp,
      { named_account: 'active', wallet: 'required' },
    );

    await sessionStateMachine.transitionEligibleSessionsForUser(
      userId,
      SessionState.Onboarding,
      'named_account_active',
      (s) =>
        s.state === SessionState.Onboarding &&
        s.subStatus.named_account === 'pending' &&
        s.direction !== SessionDirection.OffRamp,
      { named_account: 'active', bank_link: 'required' },
    );
  }

  async handleKycWebhook(payload: unknown, options?: { skipProcessing?: boolean }): Promise<{
    processed: boolean;
    skipped: boolean;
  }> {
    if (options?.skipProcessing) {
      return { processed: false, skipped: true };
    }

    if (isCompanySumsubPayload(payload)) {
      return businessKybService.handleSumsubWebhook(payload);
    }

    const body = payload as {
      type?: string;
      applicantId?: string;
      externalUserId?: string;
      correlationId?: string;
      reviewResult?: { reviewAnswer?: string };
      applicant?: { id?: string; externalUserId?: string };
    };

    if (body.type !== 'applicantReviewed' && body.type !== 'applicantWorkflowCompleted') {
      return { processed: false, skipped: true };
    }

    const reviewAnswer = body.reviewResult?.reviewAnswer;
    if (reviewAnswer !== 'GREEN') {
      return { processed: false, skipped: true };
    }

    const userId = body.externalUserId ?? body.applicant?.externalUserId;
    const applicantId = body.applicantId ?? body.applicant?.id;

    if (!userId || !applicantId) {
      throw new ComplianceError('invalid_webhook', 'Missing userId or applicantId in Sumsub webhook', 400);
    }

    const user = await usersRepo.findById(userId);
    if (!user) {
      return { processed: false, skipped: true };
    }

    await complianceRepo.upsertKycProfile({
      userId,
      sumsubApplicantId: applicantId,
      status: KycStatus.Approved,
      rawSnapshot: body as Record<string, unknown>,
    });

    await auditService.record({
      actorType: 'webhook',
      action: 'kyc.approved',
      resourceType: 'user',
      resourceId: userId,
      changes: {
        applicant_id: applicantId,
        event_type: body.type,
      },
    });

    await sessionStateMachine.transitionEligibleSessionsForUser(
      userId,
      SessionState.KycApproved,
      'kyc_webhook_approved',
      (s) => s.state === SessionState.KycPending,
    );
    await this.submitToPartner(userId);
    return { processed: true, skipped: false };
  }

  async handleLydiamComplianceWebhook(payload: {
    event_type: string;
    submission_id?: string;
    external_ref?: string;
    provider_order_id?: string;
    status?: ComplianceSubmissionStatus;
  }): Promise<void> {
    if (payload.event_type === 'order_compliance_cleared' && payload.provider_order_id) {
      // Apply immediately — do not wait for a BullMQ worker. Demo consoles and
      // live Lydiam webhooks both need the order's compliance_status updated now.
      const { simulateComplianceCleared } = await import(
        '../queue/processors/order-status.processor.js'
      );
      await simulateComplianceCleared(payload.provider_order_id);
      return;
    }

    if (payload.event_type !== 'compliance_submission_updated') {
      return;
    }

    const externalRef = payload.external_ref;
    if (!externalRef || !payload.status) {
      throw new ComplianceError('invalid_webhook', 'Missing external_ref or status in Lydiam webhook', 400);
    }

    const submission = await complianceRepo.findSubmissionByExternalRef('lydiam', externalRef);
    if (!submission) {
      throw new ComplianceError('submission_not_found', 'Compliance submission not found', 404);
    }

    await complianceRepo.updateSubmissionStatus(submission.id, payload.status, externalRef);

    await auditService.record({
      actorType: 'webhook',
      action:
        payload.status === ComplianceSubmissionStatus.Approved
          ? 'compliance.partner_approved'
          : payload.status === ComplianceSubmissionStatus.Rejected
            ? 'compliance.partner_rejected'
            : 'compliance.partner_updated',
      resourceType: 'compliance_submission',
      resourceId: submission.id,
      changes: {
        user_id: submission.userId,
        account_id: submission.accountId,
        status: payload.status,
        external_ref: externalRef,
      },
    });

    if (submission.accountId) {
      const businessResult = await businessKybService.applyPartnerDecision(
        submission.accountId,
        payload.status,
      );
      if (businessResult) {
        return;
      }
    }

    if (payload.status === ComplianceSubmissionStatus.Rejected) {
      await this.handleComplianceRejection(submission.userId, submission.id, externalRef);
      return;
    }

    if (payload.status !== ComplianceSubmissionStatus.Approved) {
      return;
    }

    await sessionStateMachine.transitionEligibleSessionsForUser(
      submission.userId,
      SessionState.Onboarding,
      'compliance_partner_approved',
      (s) =>
        s.state === SessionState.Onboarding && s.subStatus.compliance_handoff === 'pending',
      { compliance_handoff: 'ok' },
    );

    const pack = await this.buildCompliancePack(submission.userId);
    await this.provisionNamedAccountIfNeeded(submission.userId, pack);
  }

  private async handleComplianceRejection(
    userId: string,
    submissionId: string,
    externalRef: string,
  ): Promise<void> {
    const activeSessions = await sessionsRepo.findActiveByUserId(userId);

    for (const session of activeSessions) {
      try {
        await sessionStateMachine.transition(
          session.id,
          SessionState.Failed,
          'compliance_rejected',
          { submission_id: submissionId, external_ref: externalRef },
        );
      } catch (err) {
        if (err instanceof AppError && err.code === 'invalid_transition') {
          continue;
        }
        throw err;
      }

      await webhookDispatcherService.dispatch(session.integratorId, {
        eventType: 'failed',
        sessionId: session.id,
        data: {
          reason: 'compliance_rejected',
          submission_id: submissionId,
          external_ref: externalRef,
        },
        timestamp: new Date(),
      });
    }
  }

  static extractSumsubEventId(payload: unknown): string | null {
    const body = payload as {
      correlationId?: string;
      type?: string;
      applicantId?: string;
      reviewResult?: { reviewAnswer?: string };
    };

    if (body.correlationId) {
      return body.correlationId;
    }

    if (body.type && body.applicantId) {
      const answer = body.reviewResult?.reviewAnswer ?? 'unknown';
      return `${body.type}:${body.applicantId}:${answer}`;
    }

    return null;
  }
}

export class ComplianceError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'ComplianceError';
  }
}

export const complianceService = new ComplianceService();
