import { createHash } from 'node:crypto';
import { z } from 'zod';

import { config } from '../config/index.js';
import { useSumsubLiveHttp, allowsDevBypass } from '../lib/adapter-mode.js';
import { signSumsubRequest, verifySumsubWebhookDigest } from '../lib/sumsub-signature.js';
import { BusinessKybRelationship, KycLevel, KycStatus } from '../types/index.js';
import type {
  IdentityCaptureInitiation,
  IdentityCaptureInitiationInput,
  IdentityCaptureProvider,
  IdentityCaptureStatus,
  IdentityCaptureWebhookResult,
} from './contracts/identity-capture.provider.js';
import { AdapterError, NOT_IMPLEMENTED } from './adapter.types.js';

export interface SumsubApplicantResult {
  applicantId: string;
  accessToken: string;
  redirectUrl: string;
}

export interface SumsubApplicantStatus {
  status: KycStatus;
  level: KycLevel;
}

export interface SumsubCompanyInfo {
  companyName: string;
  registrationNumber: string;
  country: string;
}

export interface SumsubCompanyApplicantResult extends SumsubApplicantResult {
  externalUserId: string;
}

export interface SumsubCompanyApplicantStatus {
  reviewStatus: string | null;
  reviewAnswer: string | null;
  reviewRejectType: string | null;
}

export const SUMSUB_UK_MOCK_COMPANIES = ['99999999', '88888888', '77777777'] as const;

const SUMSUB_WEBSDK_BASE = 'https://in.sumsub.com/websdk/p';
const sumsubWebhookSchema = z
  .object({
    type: z.string().min(1).max(128),
    correlationId: z.string().min(1).max(255).optional(),
    applicantId: z.string().min(1).max(255).optional(),
    externalUserId: z.string().min(1).max(255).optional(),
    applicantType: z.enum(['individual', 'company']).optional(),
    reviewStatus: z.string().max(64).optional(),
    reviewResult: z
      .object({
        reviewAnswer: z.enum(['GREEN', 'RED']).optional(),
        reviewRejectType: z.string().max(32).optional(),
      })
      .optional(),
    applicant: z
      .object({
        id: z.string().min(1).max(255).optional(),
        externalUserId: z.string().min(1).max(255).optional(),
        type: z.enum(['individual', 'company']).optional(),
      })
      .optional(),
  })
  .passthrough();

const HANDLED_SUMSUB_EVENTS = new Set([
  'applicantPending',
  'applicantAwaitingUser',
  'applicantOnHold',
  'applicantReviewed',
  'applicantWorkflowCompleted',
]);

export function businessExternalUserId(accountId: string): string {
  return `business:${accountId}`;
}

export function parseBusinessAccountId(externalUserId: string | undefined | null): string | null {
  if (!externalUserId?.startsWith('business:')) {
    return null;
  }
  return externalUserId.slice('business:'.length) || null;
}

export function isCompanySumsubPayload(payload: unknown): boolean {
  const body = payload as {
    applicantType?: string;
    externalUserId?: string;
    applicant?: { type?: string; externalUserId?: string };
  };
  if (body.applicantType === 'company' || body.applicant?.type === 'company') {
    return true;
  }
  const externalUserId = body.externalUserId ?? body.applicant?.externalUserId;
  return Boolean(parseBusinessAccountId(externalUserId));
}

function relationshipToBeneficiaryTypes(relationship: BusinessKybRelationship): string[] {
  switch (relationship) {
    case BusinessKybRelationship.Director:
      return ['director', 'representative'];
    case BusinessKybRelationship.Ubo:
      return ['ubo', 'shareholder'];
    default:
      return ['representative'];
  }
}

export class SumsubAdapter implements IdentityCaptureProvider {
  readonly provider = 'sumsub' as const;

  private get isLive(): boolean {
    return useSumsubLiveHttp();
  }

  levelNameFor(level: KycLevel): string {
    return level === KycLevel.Advanced
      ? config.SUMSUB_LEVEL_ADVANCED
      : config.SUMSUB_LEVEL_BASIC;
  }

  kybLevelName(): string {
    return config.SUMSUB_LEVEL_KYB;
  }

  async initiate(input: IdentityCaptureInitiationInput): Promise<IdentityCaptureInitiation> {
    if (input.subjectType === 'individual') {
      const result = await this.createOrRefreshApplicant(input.internalSubjectId, input.level);
      return {
        provider: this.provider,
        subjectType: input.subjectType,
        internalSubjectId: input.internalSubjectId,
        providerSubjectId: result.applicantId,
        providerExternalUserId: input.internalSubjectId,
        externalToken: result.accessToken,
        redirectUrl: result.redirectUrl,
        status: 'pending',
      };
    }

    const result = await this.createOrRefreshCompanyApplicant({
      accountId: input.internalSubjectId,
      company: {
        companyName: input.company.legalName,
        registrationNumber: input.company.registrationNumber,
        country: input.company.country,
      },
    });
    return {
      provider: this.provider,
      subjectType: input.subjectType,
      internalSubjectId: input.internalSubjectId,
      providerSubjectId: result.applicantId,
      providerExternalUserId: result.externalUserId,
      externalToken: result.accessToken,
      redirectUrl: result.redirectUrl,
      status: 'pending',
    };
  }

  verifyWebhook(
    rawBody: string,
    signature: string | undefined,
    signatureAlgorithm?: string,
  ): boolean {
    return this.verifyWebhookSignature(rawBody, signature, signatureAlgorithm);
  }

  normalizeWebhook(payload: unknown): IdentityCaptureWebhookResult {
    const parsed = sumsubWebhookSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AdapterError('Invalid Sumsub webhook payload', this.provider, 'invalid_webhook', 400);
    }

    const body = parsed.data;
    const providerSubjectId = body.applicantId ?? body.applicant?.id ?? null;
    const providerExternalUserId =
      body.externalUserId ?? body.applicant?.externalUserId ?? null;
    const accountId = parseBusinessAccountId(providerExternalUserId);
    const subjectType =
      body.applicantType === 'company' || body.applicant?.type === 'company' || accountId
        ? 'business'
        : 'individual';
    const internalSubjectId =
      subjectType === 'business' ? accountId : providerExternalUserId;
    const reviewAnswer = body.reviewResult?.reviewAnswer ?? null;
    const reviewRejectType = body.reviewResult?.reviewRejectType ?? null;
    const status = this.mapWebhookStatus(body.type, reviewAnswer, reviewRejectType);
    const eventIdentity = providerSubjectId ?? providerExternalUserId;

    if (!eventIdentity) {
      throw new AdapterError(
        'Sumsub webhook is missing applicant identity',
        this.provider,
        'invalid_webhook',
        400,
      );
    }

    return {
      provider: this.provider,
      externalEventId:
        body.correlationId ??
        `${body.type}:${eventIdentity}:${reviewAnswer ?? body.reviewStatus ?? 'unknown'}`,
      eventType: body.type,
      actionable: HANDLED_SUMSUB_EVENTS.has(body.type) && status !== null,
      subjectType,
      internalSubjectId,
      providerSubjectId,
      providerExternalUserId,
      status,
      providerStatus: body.reviewStatus ?? body.type,
      reviewAnswer,
      reviewRejectType,
    };
  }

  async linkRelatedSubjects(input: {
    businessProviderSubjectId: string;
    individualProviderSubjectId: string;
    relationship: BusinessKybRelationship;
  }): Promise<void> {
    await this.linkPersonToCompany({
      companyApplicantId: input.businessProviderSubjectId,
      personApplicantId: input.individualProviderSubjectId,
      relationship: input.relationship,
    });
  }

  async createOrRefreshApplicant(userId: string, level: KycLevel): Promise<SumsubApplicantResult> {
    if (!this.isLive) {
      return this.stubApplicant(userId, level);
    }

    const levelName = this.levelNameFor(level);
    let applicantId: string;

    try {
      applicantId = await this.createApplicant(userId, levelName);
    } catch (err) {
      if (err instanceof AdapterError && err.code === 'applicant_exists') {
        applicantId = await this.getApplicantIdByExternalUserId(userId);
      } else {
        throw err;
      }
    }

    const accessToken = await this.generateAccessToken(userId, levelName);
    return {
      applicantId,
      accessToken,
      redirectUrl: `${SUMSUB_WEBSDK_BASE}/${encodeURIComponent(accessToken)}`,
    };
  }

  async createOrRefreshCompanyApplicant(input: {
    accountId: string;
    company: SumsubCompanyInfo;
  }): Promise<SumsubCompanyApplicantResult> {
    const externalUserId = businessExternalUserId(input.accountId);
    if (!this.isLive) {
      return this.stubCompanyApplicant(externalUserId);
    }

    const levelName = this.kybLevelName();
    let applicantId: string;
    try {
      applicantId = await this.createCompanyApplicant(externalUserId, levelName, input.company);
    } catch (err) {
      if (err instanceof AdapterError && err.code === 'applicant_exists') {
        applicantId = await this.getApplicantIdByExternalUserId(externalUserId);
      } else {
        throw err;
      }
    }

    const accessToken = await this.generateAccessToken(externalUserId, levelName);
    return {
      applicantId,
      accessToken,
      externalUserId,
      redirectUrl: `${SUMSUB_WEBSDK_BASE}/${encodeURIComponent(accessToken)}`,
    };
  }

  async refreshCompanyAccessToken(accountId: string): Promise<SumsubCompanyApplicantResult> {
    const externalUserId = businessExternalUserId(accountId);
    if (!this.isLive) {
      return this.stubCompanyApplicant(externalUserId);
    }

    const applicantId = await this.getApplicantIdByExternalUserId(externalUserId);
    const accessToken = await this.generateAccessToken(externalUserId, this.kybLevelName());
    return {
      applicantId,
      accessToken,
      externalUserId,
      redirectUrl: `${SUMSUB_WEBSDK_BASE}/${encodeURIComponent(accessToken)}`,
    };
  }

  async linkPersonToCompany(input: {
    companyApplicantId: string;
    personApplicantId: string;
    relationship: BusinessKybRelationship;
  }): Promise<void> {
    if (!this.isLive) {
      return;
    }

    const types = relationshipToBeneficiaryTypes(input.relationship);
    const path = `/resources/applicants/${encodeURIComponent(input.companyApplicantId)}/fixedInfo/companyInfo/beneficiaries`;
    const body = JSON.stringify({
      applicantId: input.personApplicantId,
      types,
    });
    const response = await this.signedRequest('POST', path, body);
    if (!response.ok && response.status !== 409) {
      throw await this.toAdapterError(response, 'link_beneficiary_failed');
    }
  }

  async getApplicantStatus(applicantId: string): Promise<SumsubApplicantStatus> {
    if (!this.isLive) {
      return { status: KycStatus.Pending, level: KycLevel.Basic };
    }

    const path = `/resources/applicants/${applicantId}/one`;
    const response = await this.signedRequest('GET', path);

    const body = (await response.json()) as {
      review?: { reviewResult?: { reviewAnswer?: string } };
      levelName?: string;
    };

    const reviewAnswer = body.review?.reviewResult?.reviewAnswer;
    const status =
      reviewAnswer === 'GREEN'
        ? KycStatus.Approved
        : reviewAnswer === 'RED'
          ? KycStatus.Rejected
          : KycStatus.Pending;

    const level = body.levelName === config.SUMSUB_LEVEL_ADVANCED ? KycLevel.Advanced : KycLevel.Basic;
    return { status, level };
  }

  async getCompanyApplicantStatus(applicantId: string): Promise<SumsubCompanyApplicantStatus> {
    if (!this.isLive) {
      return { reviewStatus: 'pending', reviewAnswer: null, reviewRejectType: null };
    }

    const path = `/resources/applicants/${encodeURIComponent(applicantId)}/one`;
    const response = await this.signedRequest('GET', path);
    if (!response.ok) {
      throw await this.toAdapterError(response, 'company_status_failed');
    }

    const body = (await response.json()) as {
      review?: {
        reviewStatus?: string;
        reviewResult?: { reviewAnswer?: string; reviewRejectType?: string };
      };
    };

    return {
      reviewStatus: body.review?.reviewStatus ?? null,
      reviewAnswer: body.review?.reviewResult?.reviewAnswer ?? null,
      reviewRejectType: body.review?.reviewResult?.reviewRejectType ?? null,
    };
  }

  buildCompanyApplicantPayload(externalUserId: string, company: SumsubCompanyInfo): Record<string, unknown> {
    return {
      externalUserId,
      type: 'company',
      fixedInfo: {
        companyInfo: {
          companyName: company.companyName,
          registrationNumber: company.registrationNumber,
          country: company.country,
        },
      },
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    digest: string | undefined,
    digestAlgorithm?: string,
  ): boolean {
    if (config.DEV_SKIP_SUMSUB_WEBHOOK_SIG && allowsDevBypass()) {
      return true;
    }

    // The API secret key signs outbound requests only; it must never verify inbound webhooks.
    if (!config.SUMSUB_WEBHOOK_SECRET) {
      return config.NODE_ENV === 'test';
    }

    return verifySumsubWebhookDigest(config.SUMSUB_WEBHOOK_SECRET, rawBody, digest, digestAlgorithm);
  }

  private mapWebhookStatus(
    eventType: string,
    reviewAnswer: string | null,
    reviewRejectType: string | null,
  ): IdentityCaptureStatus | null {
    if (eventType === 'applicantPending') return 'pending';
    if (eventType === 'applicantAwaitingUser') return 'awaiting_user';
    if (eventType === 'applicantOnHold') return 'on_hold';
    if (eventType !== 'applicantReviewed' && eventType !== 'applicantWorkflowCompleted') {
      return null;
    }
    if (reviewAnswer === 'GREEN') return 'approved';
    if (reviewAnswer === 'RED' && reviewRejectType === 'RETRY') return 'retry_required';
    if (reviewAnswer === 'RED') return 'rejected';
    return null;
  }

  private stubApplicant(userId: string, level: KycLevel): SumsubApplicantResult {
    const applicantId = `sumsub-stub-${createHash('sha256').update(userId).digest('hex').slice(0, 12)}`;
    const accessToken = `stub-sumsub-token-${userId}`;
    return {
      applicantId,
      accessToken,
      redirectUrl: `${SUMSUB_WEBSDK_BASE}/${encodeURIComponent(accessToken)}?level=${level}`,
    };
  }

  private stubCompanyApplicant(externalUserId: string): SumsubCompanyApplicantResult {
    const applicantId = `sumsub-stub-company-${createHash('sha256').update(externalUserId).digest('hex').slice(0, 12)}`;
    const accessToken = `stub-sumsub-token-${externalUserId}`;
    return {
      applicantId,
      accessToken,
      externalUserId,
      redirectUrl: `${SUMSUB_WEBSDK_BASE}/${encodeURIComponent(accessToken)}?level=kyb`,
    };
  }

  private async createApplicant(userId: string, levelName: string): Promise<string> {
    const path = `/resources/applicants?levelName=${encodeURIComponent(levelName)}`;
    const body = JSON.stringify({ externalUserId: userId });
    const response = await this.signedRequest('POST', path, body);

    if (response.status === 409) {
      throw new AdapterError('Applicant already exists', this.provider, 'applicant_exists', 409);
    }

    if (!response.ok) {
      throw await this.toAdapterError(response, 'create_applicant_failed');
    }

    const result = (await response.json()) as { id: string };
    return result.id;
  }

  private async createCompanyApplicant(
    externalUserId: string,
    levelName: string,
    company: SumsubCompanyInfo,
  ): Promise<string> {
    const path = `/resources/applicants?levelName=${encodeURIComponent(levelName)}`;
    const body = JSON.stringify(this.buildCompanyApplicantPayload(externalUserId, company));
    const response = await this.signedRequest('POST', path, body);

    if (response.status === 409) {
      throw new AdapterError('Applicant already exists', this.provider, 'applicant_exists', 409);
    }

    if (!response.ok) {
      throw await this.toAdapterError(response, 'create_company_applicant_failed');
    }

    const result = (await response.json()) as { id: string };
    return result.id;
  }

  private async getApplicantIdByExternalUserId(userId: string): Promise<string> {
    const path = `/resources/applicants/-;externalUserId=${encodeURIComponent(userId)}/one`;
    const response = await this.signedRequest('GET', path);

    if (!response.ok) {
      throw await this.toAdapterError(response, 'applicant_lookup_failed');
    }

    const result = (await response.json()) as { id: string };
    return result.id;
  }

  private async generateAccessToken(userId: string, levelName: string): Promise<string> {
    const path = '/resources/accessTokens/sdk';
    const body = JSON.stringify({
      userId,
      levelName,
      ttlInSecs: config.SUMSUB_TOKEN_TTL_SECS,
    });
    const response = await this.signedRequest('POST', path, body);

    if (!response.ok) {
      throw await this.toAdapterError(response, 'access_token_failed');
    }

    const result = (await response.json()) as { token: string };
    return result.token;
  }

  private async signedRequest(
    method: string,
    path: string,
    body = '',
  ): Promise<Response> {
    if (!config.SUMSUB_APP_TOKEN || !config.SUMSUB_SECRET_KEY) {
      throw new AdapterError(NOT_IMPLEMENTED, this.provider, 'missing_credentials');
    }

    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signSumsubRequest(
      config.SUMSUB_SECRET_KEY,
      method,
      path,
      body,
      timestamp,
    );

    return fetch(`${config.SUMSUB_BASE_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-App-Token': config.SUMSUB_APP_TOKEN,
        'X-App-Access-Sig': signature,
        'X-App-Access-Ts': timestamp,
      },
      ...(body ? { body } : {}),
    });
  }

  private async toAdapterError(response: Response, code: string): Promise<AdapterError> {
    let message = `Sumsub API error: ${response.status}`;
    try {
      const parsed = (await response.json()) as { description?: string; errorName?: string };
      message = parsed.description ?? parsed.errorName ?? message;
    } catch {
      // ignore parse errors
    }
    return new AdapterError(message, this.provider, code, response.status);
  }
}

let sumsubInstance: SumsubAdapter | null = null;

export function getSumsubAdapter(): SumsubAdapter {
  if (!sumsubInstance) {
    sumsubInstance = new SumsubAdapter();
  }
  return sumsubInstance;
}

export function resetSumsubAdapterForTests(): void {
  sumsubInstance = null;
}
