export type ScreeningProviderId = 'stub' | 'unavailable';
export type ScreeningDecision = 'clear' | 'review' | 'blocked' | 'pending' | 'error';
export type ScreeningSubjectType = 'individual' | 'business';

export interface SubjectScreeningRequest {
  readonly subjectType: ScreeningSubjectType;
  readonly internalSubjectId: string;
  readonly idempotencyKey: string;
  readonly checks: readonly ['sanctions', 'pep'];
  /** Provider-neutral identity reference; never raw PII. */
  readonly identityReference: string;
}

export interface AddressScreeningRequest {
  readonly transferId: string;
  readonly chain: string;
  readonly address: string;
  readonly role: 'source' | 'destination';
  readonly idempotencyKey: string;
}

export interface NormalizedScreeningResult {
  readonly provider: ScreeningProviderId;
  readonly decision: ScreeningDecision;
  readonly providerReference: string | null;
  readonly reasonCodes: readonly string[];
  readonly screenedAt: Date;
  readonly expiresAt: Date;
}

/** Webhook-ready normalized shape. No public route is exposed until authenticity can be verified. */
export interface NormalizedScreeningWebhook {
  readonly provider: ScreeningProviderId;
  readonly externalEventId: string;
  readonly providerReference: string;
  readonly decision: ScreeningDecision;
  readonly reasonCodes: readonly string[];
  readonly occurredAt: Date;
}

export interface ComplianceScreeningProvider {
  readonly provider: ScreeningProviderId;
  screenSubject(input: SubjectScreeningRequest): Promise<NormalizedScreeningResult>;
  screenAddress(input: AddressScreeningRequest): Promise<NormalizedScreeningResult>;
}
