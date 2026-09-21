import { createHash } from 'node:crypto';

import { config } from '../config/index.js';
import { useSumsubLiveHttp, allowsDevBypass } from '../lib/adapter-mode.js';
import { signSumsubRequest, verifySumsubWebhookDigest } from '../lib/sumsub-signature.js';
import { BusinessKybRelationship, KycLevel, KycStatus } from '../types/index.js';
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

export class SumsubAdapter {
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

  verifyWebhookSignature(rawBody: string, digest: string | undefined): boolean {
    if (config.DEV_SKIP_SUMSUB_WEBHOOK_SIG && allowsDevBypass()) {
      return true;
    }

    if (!config.SUMSUB_SECRET_KEY) {
      return config.NODE_ENV === 'test';
    }

    return verifySumsubWebhookDigest(config.SUMSUB_SECRET_KEY, rawBody, digest);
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
