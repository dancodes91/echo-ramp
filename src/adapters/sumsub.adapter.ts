import { createHash } from 'node:crypto';

import { config } from '../config/index.js';
import { useSumsubLiveHttp } from '../lib/adapter-mode.js';
import { signSumsubRequest, verifySumsubWebhookDigest } from '../lib/sumsub-signature.js';
import { KycLevel, KycStatus } from '../types/index.js';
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

const SUMSUB_WEBSDK_BASE = 'https://in.sumsub.com/websdk/p';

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

  verifyWebhookSignature(rawBody: string, digest: string | undefined): boolean {
    if (config.DEV_SKIP_SUMSUB_WEBHOOK_SIG) {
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
      const body = (await response.json()) as { description?: string; errorName?: string };
      message = body.description ?? body.errorName ?? message;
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
