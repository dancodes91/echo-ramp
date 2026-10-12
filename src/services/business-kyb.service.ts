import {
  getComplianceHandoffAdapter,
} from '../adapters/index.js';
import type { IdentityCaptureWebhookResult } from '../adapters/contracts/identity-capture.provider.js';
import { isProviderEnabled } from '../adapters/registry.js';
import type { BusinessCompliancePack } from '../adapters/adapter.types.js';
import { config } from '../config/index.js';
import { AppError } from '../errors/app.error.js';
import { businessKybRepo } from '../db/repositories/business-kyb.repo.js';
import { kybPackRepo } from '../db/repositories/kyb-pack.repo.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import type { KybPackDraft } from '../schemas/kyb-pack.schema.js';
import { accountService } from './account.service.js';
import { auditService } from './audit.service.js';
import { identityCaptureService } from './identity-capture.service.js';
import {
  AccountAccessRole,
  AccountType,
  BusinessKybApplication,
  BusinessKybIntent,
  BusinessKybRelationship,
  BusinessKybStatus,
  BusinessKycCountry,
  ComplianceSubmissionStatus,
} from '../types/index.js';

const TERMINAL_STATUSES = new Set([BusinessKybStatus.Approved, BusinessKybStatus.Rejected]);
const TOKENABLE_STATUSES = new Set([
  BusinessKybStatus.Collecting,
  BusinessKybStatus.Submitted,
  BusinessKybStatus.Pending,
  BusinessKybStatus.AwaitingUser,
  BusinessKybStatus.OnHold,
  BusinessKybStatus.RetryRequired,
]);

export interface CreateBusinessApplicationInput {
  userId: string;
  integratorId: string;
  legalName: string;
  registrationNumber: string;
  country: BusinessKycCountry;
  applicantRelationship: BusinessKybRelationship;
  intent: BusinessKybIntent;
}

export interface BusinessApplicationView {
  application_id: string;
  account_id: string;
  legal_name: string;
  registration_number: string;
  country: BusinessKycCountry;
  applicant_relationship: BusinessKybRelationship;
  status: BusinessKybStatus;
  partner_status: ComplianceSubmissionStatus;
  product_intent: BusinessKybIntent;
  rejection_reason: string | null;
  identity_provider: string | null;
  provider_applicant_id: string | null;
  /** @deprecated Compatibility alias. */
  sumsub_applicant_id: string | null;
  can_continue: boolean;
  can_retry: boolean;
  created_at: string;
  updated_at: string;
}

export class BusinessKybError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'BusinessKybError';
  }
}

export class BusinessKybService {
  toView(application: BusinessKybApplication): BusinessApplicationView {
    return {
      application_id: application.id,
      account_id: application.accountId,
      legal_name: application.legalName,
      registration_number: application.registrationNumber,
      country: application.country,
      applicant_relationship: application.applicantRelationship,
      status: application.status,
      partner_status: application.partnerStatus,
      product_intent: application.productIntent,
      rejection_reason: application.rejectionReason,
      identity_provider: application.identityProvider,
      provider_applicant_id: application.providerApplicantId,
      sumsub_applicant_id: application.sumsubApplicantId,
      can_continue: TOKENABLE_STATUSES.has(application.status),
      can_retry: application.status === BusinessKybStatus.RetryRequired,
      created_at: application.createdAt.toISOString(),
      updated_at: application.updatedAt.toISOString(),
    };
  }

  async createOrResume(input: CreateBusinessApplicationInput): Promise<BusinessKybApplication> {
    await this.requireApprovedPersonKyc(input.userId);
    this.assertCountryAllowed(input.country);

    const inProgress = await businessKybRepo.findInProgressByApplicant(input.userId);
    if (inProgress) {
      return inProgress;
    }

    const account = await accountService.createPendingBusinessAccount({
      integratorId: input.integratorId,
      ownerUserId: input.userId,
      displayName: input.legalName,
    });

    const application = await businessKybRepo.create({
      accountId: account.id,
      applicantUserId: input.userId,
      legalName: input.legalName,
      registrationNumber: input.registrationNumber,
      country: input.country,
      applicantRelationship: input.applicantRelationship,
      sumsubExternalUserId: `business:${account.id}`,
      productIntent: input.intent,
    });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'business_kyb.started',
      resourceType: 'business_kyb_application',
      resourceId: application.id,
      changes: {
        account_id: account.id,
        country: input.country,
        relationship: input.applicantRelationship,
      },
    });

    return application;
  }

  async getForUser(userId: string, accountId: string): Promise<BusinessKybApplication> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    const application = await businessKybRepo.findByAccountId(accountId);
    if (!application) {
      throw new BusinessKybError('application_not_found', 'Business application not found', 404);
    }
    return application;
  }

  async issueSdkToken(userId: string, accountId: string): Promise<{
    application: BusinessKybApplication;
    accessToken: string;
    redirectUrl: string;
  }> {
    const application = await this.requireOwnerApplication(userId, accountId);
    if (!TOKENABLE_STATUSES.has(application.status)) {
      throw new BusinessKybError(
        'verification_not_available',
        'Verification cannot be continued in the current application state',
        422,
        { status: application.status },
      );
    }

    const result = await identityCaptureService.initiateBusiness({
      internalSubjectId: accountId,
      company: {
        legalName: application.legalName,
        registrationNumber: application.registrationNumber,
        country: application.country,
      },
    });

    const personProfile = await identityCaptureService.findIndividual(userId, result.provider);
    if (personProfile?.providerSubjectId) {
      await identityCaptureService.linkIndividualToBusiness({
        provider: result.provider,
        businessProviderSubjectId: result.providerSubjectId,
        individualProviderSubjectId: personProfile.providerSubjectId,
        relationship: application.applicantRelationship,
      });
    }

    const nextStatus =
      application.status === BusinessKybStatus.RetryRequired
        ? BusinessKybStatus.Submitted
        : application.status === BusinessKybStatus.Collecting
          ? BusinessKybStatus.Submitted
          : application.status;

    const updated = await businessKybRepo.update(application.id, {
      status: nextStatus,
      sumsubApplicantId: result.providerSubjectId,
      providerSnapshot: {
        ...application.providerSnapshot,
        lastTokenIssuedAt: new Date().toISOString(),
      },
    });

    await auditService.record({
      actorType: 'user',
      actorId: userId,
      action: 'business_kyb.token_issued',
      resourceType: 'business_kyb_application',
      resourceId: application.id,
      changes: { account_id: accountId, status: updated.status },
    });

    return {
      application: updated,
      accessToken: result.externalToken,
      redirectUrl: result.redirectUrl,
    };
  }

  async retry(userId: string, accountId: string): Promise<{
    application: BusinessKybApplication;
    accessToken: string;
    redirectUrl: string;
  }> {
    const application = await this.requireOwnerApplication(userId, accountId);
    if (application.status !== BusinessKybStatus.RetryRequired) {
      throw new BusinessKybError(
        'retry_not_allowed',
        'This application cannot be resubmitted',
        422,
        { status: application.status },
      );
    }
    return this.issueSdkToken(userId, accountId);
  }

  async handleIdentityWebhook(
    event: IdentityCaptureWebhookResult,
  ): Promise<{ processed: boolean; skipped: boolean }> {
    if (!event.actionable || event.subjectType !== 'business' || !event.status) {
      return { processed: false, skipped: true };
    }

    const applicantId = event.providerSubjectId;
    const accountId = event.internalSubjectId;
    const application = accountId
      ? await businessKybRepo.findByAccountId(accountId)
      : applicantId
        ? await businessKybRepo.findBySumsubApplicantId(applicantId)
        : null;

    if (!application) {
      return { processed: false, skipped: true };
    }

    if (
      application.status === BusinessKybStatus.Rejected ||
      (event.status !== 'rejected' &&
        (application.status === BusinessKybStatus.Approved ||
          application.status === BusinessKybStatus.PartnerReview ||
          application.status === BusinessKybStatus.SumsubApproved))
    ) {
      return { processed: false, skipped: true };
    }

    const reviewAnswer = event.reviewAnswer;
    const reviewRejectType = event.reviewRejectType;
    const reviewStatus = event.providerStatus ?? event.eventType;
    let nextStatus: BusinessKybStatus = application.status;
    let rejectionReason: string | null = application.rejectionReason;

    if (event.status === 'pending') {
      nextStatus = BusinessKybStatus.Pending;
    } else if (event.status === 'awaiting_user') {
      nextStatus = BusinessKybStatus.AwaitingUser;
    } else if (event.status === 'on_hold') {
      nextStatus = BusinessKybStatus.OnHold;
    } else if (event.status === 'approved') {
      nextStatus = BusinessKybStatus.SumsubApproved;
    } else if (event.status === 'retry_required') {
      nextStatus = BusinessKybStatus.RetryRequired;
      rejectionReason = 'Additional information is required to continue verification.';
    } else if (event.status === 'rejected') {
      nextStatus = BusinessKybStatus.Rejected;
      rejectionReason = 'Business verification was not approved.';
    }

    const updated = await businessKybRepo.update(application.id, {
      status: nextStatus,
      sumsubApplicantId: applicantId ?? application.sumsubApplicantId,
      sumsubReviewStatus: reviewStatus,
      sumsubReviewAnswer: reviewAnswer,
      sumsubReviewRejectType: reviewRejectType,
      rejectionReason,
      providerSnapshot: {
        ...application.providerSnapshot,
        lastWebhookType: event.eventType,
        lastWebhookAt: new Date().toISOString(),
      },
    });

    await auditService.record({
      actorType: 'webhook',
      action: `business_kyb.${nextStatus}`,
      resourceType: 'business_kyb_application',
      resourceId: application.id,
      changes: {
        account_id: application.accountId,
        event_type: event.eventType,
        review_answer: reviewAnswer,
        review_reject_type: reviewRejectType,
      },
    });

    if (nextStatus === BusinessKybStatus.SumsubApproved) {
      await this.submitBusinessPack(updated);
    }

    return { processed: true, skipped: false };
  }

  async applyPartnerDecision(
    accountId: string,
    status: ComplianceSubmissionStatus,
  ): Promise<BusinessKybApplication | null> {
    const application = await businessKybRepo.findByAccountId(accountId);
    if (!application) {
      return null;
    }

    if (status === ComplianceSubmissionStatus.Approved) {
      const updated = await businessKybRepo.update(application.id, {
        partnerStatus: ComplianceSubmissionStatus.Approved,
        rejectionReason: null,
      });
      await auditService.record({
        actorType: 'webhook',
        action: 'business_kyb.partner_approved',
        resourceType: 'business_kyb_application',
        resourceId: application.id,
        changes: { account_id: application.accountId },
      });
      return updated;
    }

    if (status === ComplianceSubmissionStatus.Rejected) {
      if (application.partnerStatus === ComplianceSubmissionStatus.Rejected) {
        return application;
      }
      const updated = await businessKybRepo.update(application.id, {
        partnerStatus: ComplianceSubmissionStatus.Rejected,
      });
      await auditService.record({
        actorType: 'webhook',
        action: 'business_kyb.partner_rejected',
        resourceType: 'business_kyb_application',
        resourceId: application.id,
        changes: { account_id: application.accountId },
      });
      return updated;
    }

    return businessKybRepo.update(application.id, {
      partnerStatus: status,
    });
  }

  async submitEchoPackIfReady(applicationId: string): Promise<void> {
    const application = await businessKybRepo.findById(applicationId);
    if (!application) {
      return;
    }
    if (
      TERMINAL_STATUSES.has(application.status) ||
      application.status !== BusinessKybStatus.SumsubApproved
    ) {
      return;
    }
    await this.submitBusinessPack(application);
  }

  private async submitBusinessPack(application: BusinessKybApplication): Promise<void> {
    const echoPack = await kybPackRepo.findByAccountId(application.accountId);
    if (echoPack?.status !== 'submitted' || !isProviderEnabled('lydiam')) {
      return;
    }

    const existingSubmission = await complianceRepo.findLatestSubmissionByAccountAndPartner(
      application.accountId,
      'lydiam',
    );
    if (existingSubmission) {
      return;
    }

    const pack = this.buildBusinessPack(application, echoPack.pack);
    const packRecord = await complianceRepo.createPack(
      application.applicantUserId,
      pack,
      1,
      application.accountId,
    );

    const adapter = getComplianceHandoffAdapter('lydiam');
    const result = await adapter.submitPack(pack);

    const submission = await complianceRepo.createSubmission({
      packId: packRecord.id,
      userId: application.applicantUserId,
      accountId: application.accountId,
      partner: result.partner,
      externalRef: result.externalRef,
      status: result.status as ComplianceSubmissionStatus,
    });

    const partnerStatus = result.status as ComplianceSubmissionStatus;
    await businessKybRepo.update(application.id, {
      partnerStatus,
    });

    await auditService.record({
      actorType: 'system',
      action: 'business_kyb.pack_submitted',
      resourceType: 'compliance_submission',
      resourceId: submission.id,
      changes: {
        account_id: application.accountId,
        pack_id: packRecord.id,
        partner: result.partner,
        status: result.status,
      },
    });

  }

  buildBusinessPack(
    application: BusinessKybApplication,
    echoPack?: KybPackDraft | null,
  ): BusinessCompliancePack {
    const legalName = echoPack?.legalBusinessName?.trim() || application.legalName;
    const registrationNumber =
      echoPack?.businessRegistrationNumber?.trim() || application.registrationNumber;
    return {
      kind: 'business',
      userId: application.applicantUserId,
      accountId: application.accountId,
      identityProvider: application.identityProvider ?? 'sumsub',
      providerApplicantId: application.providerApplicantId ?? '',
      sumsubApplicantId: application.sumsubApplicantId ?? '',
      legalName,
      registrationNumber,
      country: application.country,
      applicantRelationship: application.applicantRelationship,
      intent: {
        ...application.productIntent,
        ...(echoPack ? { echo_pack: echoPack } : {}),
      },
    };
  }

  private async requireApprovedPersonKyc(userId: string): Promise<void> {
    const profile = await identityCaptureService.findIndividual(userId);
    if (!profile || profile.status !== 'approved') {
      throw new BusinessKybError(
        'person_kyc_required',
        'Complete personal identity verification before applying for a business account',
        422,
      );
    }
  }

  private assertCountryAllowed(country: BusinessKycCountry): void {
    if (country === 'IMN' && !config.KYB_ALLOW_ISLE_OF_MAN) {
      throw new BusinessKybError(
        'country_not_enabled',
        'Isle of Man business verification is not enabled until Sumsub registry coverage is confirmed',
        422,
        { country },
      );
    }
  }

  private async requireOwnerApplication(
    userId: string,
    accountId: string,
  ): Promise<BusinessKybApplication> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Owner);
    const application = await businessKybRepo.findByAccountId(accountId);
    if (!application) {
      throw new BusinessKybError('application_not_found', 'Business application not found', 404);
    }
    if (application.applicantUserId !== userId) {
      throw new BusinessKybError('application_access_denied', 'Only the applicant can continue verification', 403);
    }
    return application;
  }
}

export const businessKybService = new BusinessKybService();

export function isBusinessAccountType(type: AccountType | string): boolean {
  return type === AccountType.Business || type === 'business';
}
