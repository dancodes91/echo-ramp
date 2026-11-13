import type { BusinessKybRelationship, KycLevel } from '../../types/index.js';

export type IdentityCaptureProviderId = 'sumsub';
export type IdentityCaptureSubjectType = 'individual' | 'business';
export type IdentityCaptureStatus =
  | 'pending'
  | 'awaiting_user'
  | 'on_hold'
  | 'retry_required'
  | 'approved'
  | 'rejected';

interface IdentityCaptureInitiationBase {
  readonly internalSubjectId: string;
}

export interface IndividualIdentityCaptureInput extends IdentityCaptureInitiationBase {
  readonly subjectType: 'individual';
  readonly level: KycLevel;
}

export interface BusinessIdentityCaptureInput extends IdentityCaptureInitiationBase {
  readonly subjectType: 'business';
  readonly company: {
    readonly legalName: string;
    readonly registrationNumber: string;
    readonly country: string;
  };
}

export type IdentityCaptureInitiationInput =
  | IndividualIdentityCaptureInput
  | BusinessIdentityCaptureInput;

export interface IdentityCaptureInitiation {
  readonly provider: IdentityCaptureProviderId;
  readonly subjectType: IdentityCaptureSubjectType;
  readonly internalSubjectId: string;
  readonly providerSubjectId: string;
  readonly providerExternalUserId: string;
  readonly externalToken: string;
  readonly redirectUrl: string;
  readonly status: IdentityCaptureStatus;
}

export interface IdentityCaptureWebhookResult {
  readonly provider: IdentityCaptureProviderId;
  readonly externalEventId: string;
  readonly eventType: string;
  readonly actionable: boolean;
  readonly subjectType: IdentityCaptureSubjectType;
  readonly internalSubjectId: string | null;
  readonly providerSubjectId: string | null;
  readonly providerExternalUserId: string | null;
  readonly status: IdentityCaptureStatus | null;
  readonly providerStatus: string | null;
  readonly reviewAnswer: string | null;
  readonly reviewRejectType: string | null;
}

export interface IdentityCaptureProvider {
  readonly provider: IdentityCaptureProviderId;

  initiate(input: IdentityCaptureInitiationInput): Promise<IdentityCaptureInitiation>;

  verifyWebhook(
    rawBody: string,
    signature: string | undefined,
    signatureAlgorithm?: string,
  ): boolean;

  normalizeWebhook(payload: unknown): IdentityCaptureWebhookResult;

  linkRelatedSubjects?(input: {
    readonly businessProviderSubjectId: string;
    readonly individualProviderSubjectId: string;
    readonly relationship: BusinessKybRelationship;
  }): Promise<void>;
}
