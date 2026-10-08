import {
  getComplianceHandoffAdapter,
  getFiatRailsAdapter,
} from '../adapters/index.js';
import type { BusinessCompliancePack } from '../adapters/adapter.types.js';
import {
  businessExternalUserId,
  getSumsubAdapter,
  isCompanySumsubPayload,
  parseBusinessAccountId,
} from '../adapters/sumsub.adapter.js';
import { config } from '../config/index.js';
import { canProvisionNamedAccount } from '../lib/adapter-mode.js';
import { AppError } from '../errors/app.error.js';
import { businessKybRepo } from '../db/repositories/business-kyb.repo.js';
import { kybPackRepo } from '../db/repositories/kyb-pack.repo.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { namedAccountsRepo } from '../db/repositories/named-accounts.repo.js';
import type { KybPackDraft } from '../schemas/kyb-pack.schema.js';
import { accountService } from './account.service.js';
import { auditService } from './audit.service.js';
import {
  AccountAccessRole,
  AccountType,
  BusinessKybApplication,
  BusinessKybIntent,
  BusinessKybRelationship,
  BusinessKybStatus,
  BusinessKycCountry,
  ComplianceSubmissionStatus,
  KycStatus,
  NamedAccountStatus,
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

function iso2FromKybCountry(country: BusinessKycCountry): string {
  switch (country) {
    case 'GBR':
      return 'GB';
    case 'IMN':
      return 'IM';
    default:
      return 'US';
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
      sumsubExternalUserId: businessExternalUserId(account.id),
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

    const adapter = getSumsubAdapter();
    const result = await adapter.createOrRefreshCompanyApplicant({
      accountId,
      company: {
        companyName: application.legalName,
        registrationNumber: application.registrationNumber,
        country: application.country,
      },
    });

    const personProfile = await complianceRepo.findKycProfileByUserId(userId);
    if (personProfile?.sumsubApplicantId) {
      await adapter.linkPersonToCompany({
        companyApplicantId: result.applicantId,
        personApplicantId: personProfile.sumsubApplicantId,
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
      sumsubApplicantId: result.applicantId,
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
      accessToken: result.accessToken,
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

  async handleSumsubWebhook(payload: unknown): Promise<{ processed: boolean; skipped: boolean }> {
    if (!isCompanySumsubPayload(payload)) {
      return { processed: false, skipped: true };
    }

    const body = payload as {
      type?: string;
      applicantId?: string;
      externalUserId?: string;
      applicantType?: string;
      reviewResult?: { reviewAnswer?: string; reviewRejectType?: string };
      reviewStatus?: string;
      applicant?: { id?: string; externalUserId?: string };
    };

    const eventType = body.type ?? '';
    const handledEvents = new Set([
      'applicantPending',
      'applicantAwaitingUser',
      'applicantOnHold',
      'applicantReviewed',
      'applicantWorkflowCompleted',
    ]);
    if (!handledEvents.has(eventType)) {
      return { processed: false, skipped: true };
    }

    const externalUserId = body.externalUserId ?? body.applicant?.externalUserId;
    const applicantId = body.applicantId ?? body.applicant?.id;
    const accountId = parseBusinessAccountId(externalUserId);
    const application = accountId
      ? await businessKybRepo.findByAccountId(accountId)
      : applicantId
        ? await businessKybRepo.findBySumsubApplicantId(applicantId)
        : null;

    if (!application) {
      return { processed: false, skipped: true };
    }

    if (
      application.status === BusinessKybStatus.Approved ||
      application.status === BusinessKybStatus.Rejected ||
      application.status === BusinessKybStatus.PartnerReview ||
      application.status === BusinessKybStatus.SumsubApproved
    ) {
      return { processed: false, skipped: true };
    }

    const reviewAnswer = body.reviewResult?.reviewAnswer ?? null;
    const reviewRejectType = body.reviewResult?.reviewRejectType ?? null;
    const reviewStatus = body.reviewStatus ?? eventType;
    let nextStatus: BusinessKybStatus = application.status;
    let rejectionReason: string | null = application.rejectionReason;

    if (eventType === 'applicantPending') {
      nextStatus = BusinessKybStatus.Pending;
    } else if (eventType === 'applicantAwaitingUser') {
      nextStatus = BusinessKybStatus.AwaitingUser;
    } else if (eventType === 'applicantOnHold') {
      nextStatus = BusinessKybStatus.OnHold;
    } else if (eventType === 'applicantReviewed' || eventType === 'applicantWorkflowCompleted') {
      if (reviewAnswer === 'GREEN') {
        nextStatus = BusinessKybStatus.SumsubApproved;
      } else if (reviewAnswer === 'RED' && reviewRejectType === 'RETRY') {
        nextStatus = BusinessKybStatus.RetryRequired;
        rejectionReason = 'Additional information is required to continue verification.';
      } else if (reviewAnswer === 'RED') {
        nextStatus = BusinessKybStatus.Rejected;
        rejectionReason = 'Business verification was not approved.';
      } else {
        return { processed: false, skipped: true };
      }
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
        lastWebhookType: eventType,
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
        event_type: eventType,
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
        status: BusinessKybStatus.Approved,
        partnerStatus: ComplianceSubmissionStatus.Approved,
        rejectionReason: null,
      });
      await accountService.activateAccount(application.accountId);
      await this.provisionNamedAccount(updated);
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
      if (application.status === BusinessKybStatus.Rejected) {
        return application;
      }
      const updated = await businessKybRepo.update(application.id, {
        status: BusinessKybStatus.Rejected,
        partnerStatus: ComplianceSubmissionStatus.Rejected,
        rejectionReason: 'Partner review did not approve this business.',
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

    if (TERMINAL_STATUSES.has(application.status)) {
      return application;
    }

    return businessKybRepo.update(application.id, {
      status: BusinessKybStatus.PartnerReview,
      partnerStatus: status,
    });
  }

  async submitEchoPackIfReady(applicationId: string): Promise<void> {
    const application = await businessKybRepo.findById(applicationId);
    if (!application) {
      return;
    }
    if (TERMINAL_STATUSES.has(application.status) || application.status === BusinessKybStatus.PartnerReview) {
      return;
    }
    await this.submitBusinessPack(application);
  }

  private async submitBusinessPack(application: BusinessKybApplication): Promise<void> {
    const echoPack = await kybPackRepo.findByAccountId(application.accountId);
    const pack = this.buildBusinessPack(application, echoPack?.pack);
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
    const nextStatus =
      partnerStatus === ComplianceSubmissionStatus.Approved
        ? BusinessKybStatus.Approved
        : partnerStatus === ComplianceSubmissionStatus.Rejected
          ? BusinessKybStatus.Rejected
          : BusinessKybStatus.PartnerReview;

    await businessKybRepo.update(application.id, {
      status: nextStatus,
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

    if (partnerStatus === ComplianceSubmissionStatus.Approved) {
      await this.applyPartnerDecision(application.accountId, ComplianceSubmissionStatus.Approved);
    }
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

  private async provisionNamedAccount(application: BusinessKybApplication): Promise<void> {
    await accountService.requireActiveAccount(application.accountId);
    const existing = await namedAccountsRepo.findByAccountId(application.accountId);
    if (existing?.status === NamedAccountStatus.Active) {
      return;
    }

    if (!canProvisionNamedAccount()) {
      return;
    }

    const fiatAdapter = getFiatRailsAdapter();
    const correlationId = `echo-biz-${application.accountId.slice(0, 8)}`;
    const country = iso2FromKybCountry(application.country);

    try {
      const result = await fiatAdapter.provisionNamedAccount({
        userId: application.applicantUserId,
        currency: 'USD',
        correlationId,
        name: application.legalName,
        dateOfBirth: '1970-01-01',
        addressLine1: '',
        city: '',
        postcode: '',
        country,
        nationality: country,
      });

      if (existing) {
        await namedAccountsRepo.updateStatus(
          existing.id,
          result.status === 'active' ? NamedAccountStatus.Active : NamedAccountStatus.Pending,
          result.accountIdentifier || undefined,
        );
        return;
      }

      await namedAccountsRepo.create({
        userId: application.applicantUserId,
        accountId: application.accountId,
        accountIdentifier: result.accountIdentifier,
        currency: result.currency,
        bcbCorrelationId: result.correlationId,
        status: result.status === 'active' ? NamedAccountStatus.Active : NamedAccountStatus.Pending,
      });
    } catch {
      // Named-account provision is best-effort after partner approval; the account is already active.
    }
  }

  private async requireApprovedPersonKyc(userId: string): Promise<void> {
    const profile = await complianceRepo.findKycProfileByUserId(userId);
    if (!profile || profile.status !== KycStatus.Approved) {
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
