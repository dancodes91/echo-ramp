/**
 * Provider-run KYC/KYB.
 *
 * Echo is not the regulated party and does not decide anything here. Each
 * provider owns its own verification, and this contract only starts a flow and
 * reads back the provider's verdict plus the capabilities it granted.
 */
import type {
  IdempotentRequest,
  ProviderEvent,
  ProviderId,
  ProviderRef,
  WebhookRequest,
  WebhookVerification,
} from './common.js';
import type {
  MovementCapability,
  VerificationStatus,
  VerificationSubjectType,
} from '../../types/index.js';

export interface StartVerificationInput extends IdempotentRequest {
  /**
   * Provider subject id: a Privy DID for an individual, or a Privy
   * organization id for a business. The service maps Echo ids first.
   */
  readonly subjectId: string;
  readonly subjectType: VerificationSubjectType;
  /** Where the provider returns the user once the hosted flow completes. */
  readonly redirectUrl?: string;
  readonly email?: string;
  /** Legal name, required by some business (KYB) hosted flows. */
  readonly businessName?: string;
  /** Provider endorsements to request, e.g. Privy/Bridge `base`. */
  readonly endorsements?: readonly string[];
  /** ISO 3166-1 alpha-3, which determines the flow some providers serve. */
  readonly countryCode?: string;
}

export interface VerificationSession {
  readonly subject: ProviderRef;
  readonly status: VerificationStatus;
  /** Hosted flow to hand the user, when the provider supplies one. */
  readonly hostedUrl: string | null;
  readonly expiresAt: Date | null;
}

export interface VerificationSnapshot {
  readonly subject: ProviderRef;
  readonly subjectType: VerificationSubjectType;
  readonly status: VerificationStatus;
  readonly capabilities: readonly MovementCapability[];
  /** What the provider still wants, verbatim, for the UI to render. */
  readonly outstandingRequirements: readonly string[];
  readonly rejectionReason: string | null;
  /** True when the provider says the subject may resubmit. */
  readonly retryable: boolean;
  readonly expiresAt: Date | null;
  /**
   * The provider's own status string, kept for support and audit only. It is
   * never the authoritative state.
   */
  readonly providerStatus: string;
}

/** Terms the provider requires the user to accept before verification. */
export interface TermsAcceptanceInput extends IdempotentRequest {
  readonly subjectId: string;
  readonly subjectType: VerificationSubjectType;
  readonly acceptedAt: Date;
  readonly ipAddress: string | null;
  readonly email?: string;
  readonly businessName?: string;
}

export interface TermsAcceptanceResult {
  readonly accepted: boolean;
  readonly hostedUrl: string | null;
  readonly providerStatus: string;
}

export interface KycProvider {
  readonly provider: ProviderId;

  /** Terms of service, where the provider gates verification behind them. */
  acceptTerms?(input: TermsAcceptanceInput): Promise<TermsAcceptanceResult>;

  startVerification(input: StartVerificationInput): Promise<VerificationSession>;

  getVerification(subject: ProviderRef): Promise<VerificationSnapshot>;

  /**
   * Hand over an existing verification pack where the provider accepts one,
   * so a user already verified elsewhere is not re-onboarded from scratch.
   */
  importVerification?(input: {
    readonly subject: ProviderRef;
    readonly token: string;
  }): Promise<VerificationSnapshot>;

  verifyWebhook(input: WebhookRequest): WebhookVerification | Promise<WebhookVerification>;

  parseWebhook(input: WebhookRequest): ProviderEvent;
}
