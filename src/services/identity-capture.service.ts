import { z } from 'zod';

import type {
  BusinessIdentityCaptureInput,
  IdentityCaptureInitiation,
  IdentityCaptureProviderId,
  IdentityCaptureStatus,
  IdentityCaptureWebhookResult,
} from '../adapters/contracts/identity-capture.provider.js';
import { getIdentityCaptureProvider } from '../adapters/identity-capture.registry.js';
import { identityCaptureRepo, type IdentityCaptureRecord } from '../db/repositories/identity-capture.repo.js';
import { businessKybRepo } from '../db/repositories/business-kyb.repo.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { AppError } from '../errors/app.error.js';
import type { BusinessKybRelationship, KycLevel } from '../types/index.js';
import { complianceScreeningService } from './compliance-screening.service.js';

export function resolveIdentityCaptureTransition(
  current: IdentityCaptureStatus | null,
  incoming: IdentityCaptureStatus,
): IdentityCaptureStatus {
  if (current === 'rejected') return 'rejected';
  if (current === 'approved') {
    return incoming === 'rejected' ? 'rejected' : 'approved';
  }
  return incoming;
}

const internalIdSchema = z.string().uuid();
const normalizedWebhookSchema = z.object({
  provider: z.literal('sumsub'),
  externalEventId: z.string().min(1).max(512),
  eventType: z.string().min(1).max(128),
  actionable: z.boolean(),
  subjectType: z.enum(['individual', 'business']),
  internalSubjectId: z.string().nullable(),
  providerSubjectId: z.string().nullable(),
  providerExternalUserId: z.string().nullable(),
  status: z
    .enum(['pending', 'awaiting_user', 'on_hold', 'retry_required', 'approved', 'rejected'])
    .nullable(),
  providerStatus: z.string().nullable(),
  reviewAnswer: z.string().nullable(),
  reviewRejectType: z.string().nullable(),
});

export class IdentityCaptureError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'IdentityCaptureError';
  }
}

export class IdentityCaptureService {
  async initiateIndividual(
    userId: string,
    level: KycLevel,
    provider: IdentityCaptureProviderId = 'sumsub',
  ): Promise<IdentityCaptureInitiation> {
    this.assertInternalId(userId);
    const adapter = getIdentityCaptureProvider(provider);
    const result = await adapter.initiate({
      subjectType: 'individual',
      internalSubjectId: userId,
      level,
    });
    await identityCaptureRepo.upsert({
      subjectType: 'individual',
      internalSubjectId: userId,
      provider,
      providerSubjectId: result.providerSubjectId,
      providerExternalUserId: result.providerExternalUserId,
      level,
      status: result.status,
      metadata: { initiated_at: new Date().toISOString() },
    });
    return result;
  }

  async initiateBusiness(
    input: Omit<BusinessIdentityCaptureInput, 'subjectType'>,
    provider: IdentityCaptureProviderId = 'sumsub',
  ): Promise<IdentityCaptureInitiation> {
    this.assertInternalId(input.internalSubjectId);
    const adapter = getIdentityCaptureProvider(provider);
    const result = await adapter.initiate({ ...input, subjectType: 'business' });
    await identityCaptureRepo.upsert({
      subjectType: 'business',
      internalSubjectId: input.internalSubjectId,
      provider,
      providerSubjectId: result.providerSubjectId,
      providerExternalUserId: result.providerExternalUserId,
      status: result.status,
      metadata: { initiated_at: new Date().toISOString() },
    });
    return result;
  }

  verifyWebhook(
    provider: IdentityCaptureProviderId,
    rawBody: string,
    signature: string | undefined,
    signatureAlgorithm?: string,
  ): boolean {
    return getIdentityCaptureProvider(provider).verifyWebhook(rawBody, signature, signatureAlgorithm);
  }

  normalizeWebhook(
    provider: IdentityCaptureProviderId,
    payload: unknown,
  ): IdentityCaptureWebhookResult {
    return getIdentityCaptureProvider(provider).normalizeWebhook(payload);
  }

  parseNormalizedWebhook(payload: unknown): IdentityCaptureWebhookResult {
    const parsed = normalizedWebhookSchema.safeParse(payload);
    if (!parsed.success) {
      throw new IdentityCaptureError(
        'invalid_normalized_identity_webhook',
        'Stored identity webhook is invalid',
        400,
      );
    }
    return parsed.data;
  }

  async recordWebhook(
    event: IdentityCaptureWebhookResult,
  ): Promise<IdentityCaptureWebhookResult> {
    if (!event.actionable || !event.status || !event.providerSubjectId) {
      return event;
    }

    const existing = await identityCaptureRepo.findByProviderSubjectId(
      event.provider,
      event.providerSubjectId,
    );
    const internalSubjectId =
      event.internalSubjectId ??
      (event.subjectType === 'individual' ? existing?.userId : existing?.accountId) ??
      null;
    if (!internalSubjectId) {
      return { ...event, actionable: false };
    }
    this.assertInternalId(internalSubjectId);
    const current =
      existing ??
      (event.subjectType === 'individual'
        ? await identityCaptureRepo.findByUserId(internalSubjectId, event.provider)
        : await identityCaptureRepo.findByAccountId(internalSubjectId, event.provider));
    const effectiveStatus = resolveIdentityCaptureTransition(
      current?.status ?? null,
      event.status,
    );

    await identityCaptureRepo.upsert({
      subjectType: event.subjectType,
      internalSubjectId,
      provider: event.provider,
      providerSubjectId: event.providerSubjectId,
      providerExternalUserId: event.providerExternalUserId,
      status: effectiveStatus,
      providerStatus: event.providerStatus,
      reviewAnswer: event.reviewAnswer,
      reviewRejectType: event.reviewRejectType,
      metadata: {
        last_webhook_type: event.eventType,
        last_webhook_at: new Date().toISOString(),
      },
    });
    if (effectiveStatus === 'approved' && current?.status !== 'approved') {
      await complianceScreeningService.screenSubject({
        subjectType: event.subjectType,
        internalSubjectId,
        identityReference: event.providerSubjectId,
        idempotencyKey: `identity:${event.provider}:${event.externalEventId}`,
      });
    }
    return { ...event, internalSubjectId, status: effectiveStatus };
  }

  async linkIndividualToBusiness(input: {
    provider: IdentityCaptureProviderId;
    businessProviderSubjectId: string;
    individualProviderSubjectId: string;
    relationship: BusinessKybRelationship;
  }): Promise<void> {
    const adapter = getIdentityCaptureProvider(input.provider);
    await adapter.linkRelatedSubjects?.(input);
  }

  async findIndividual(
    userId: string,
    provider: IdentityCaptureProviderId = 'sumsub',
  ): Promise<IdentityCaptureRecord | null> {
    const current = await identityCaptureRepo.findByUserId(userId, provider);
    if (current) return current;

    const legacy = await complianceRepo.findKycProfileByUserId(userId);
    if (!legacy?.sumsubApplicantId || provider !== 'sumsub') return null;
    return identityCaptureRepo.upsert({
      subjectType: 'individual',
      internalSubjectId: userId,
      provider,
      providerSubjectId: legacy.sumsubApplicantId,
      providerExternalUserId: userId,
      level: legacy.level,
      status: legacy.status,
      metadata: { compatibility_backfill: 'sumsub_kyc_profiles' },
    });
  }

  async findBusiness(
    accountId: string,
    provider: IdentityCaptureProviderId = 'sumsub',
  ): Promise<IdentityCaptureRecord | null> {
    const current = await identityCaptureRepo.findByAccountId(accountId, provider);
    if (current) return current;

    const legacy = await businessKybRepo.findByAccountId(accountId);
    if (!legacy?.sumsubApplicantId || provider !== 'sumsub') return null;
    return identityCaptureRepo.upsert({
      subjectType: 'business',
      internalSubjectId: accountId,
      provider,
      providerSubjectId: legacy.sumsubApplicantId,
      providerExternalUserId: legacy.sumsubExternalUserId,
      status:
        legacy.status === 'sumsub_approved' || legacy.status === 'approved'
          ? 'approved'
          : legacy.status === 'awaiting_user' ||
              legacy.status === 'on_hold' ||
              legacy.status === 'retry_required' ||
              legacy.status === 'rejected'
            ? legacy.status
            : 'pending',
      providerStatus: legacy.sumsubReviewStatus,
      reviewAnswer: legacy.sumsubReviewAnswer,
      reviewRejectType: legacy.sumsubReviewRejectType,
      metadata: { compatibility_backfill: 'business_kyb_applications' },
    });
  }

  private assertInternalId(value: string): void {
    if (!internalIdSchema.safeParse(value).success) {
      throw new IdentityCaptureError(
        'invalid_identity_subject',
        'Identity capture subject must be an internal UUID',
        400,
      );
    }
  }
}

export const identityCaptureService = new IdentityCaptureService();
