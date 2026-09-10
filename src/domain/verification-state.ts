/**
 * Canonical KYC/KYB lifecycle shared by every provider that runs its own
 * onboarding (Privy/Bridge, Avenia, OnMeta, Sumsub).
 *
 * Echo does not make the compliance decision; it records the provider's. So
 * approval is never permanent here: it can lapse (OnMeta re-KYCs annually) or
 * be pulled back into review, and rejection can be retried where the provider
 * says it is retryable (Avenia returns a `retryable` flag).
 */
import { VerificationStateError } from '../errors/state-transition.error.js';
import { MovementCapability, VerificationStatus } from '../types/index.js';

export type VerificationTransitionReason =
  /** Subject submitted their details or documents to the provider. */
  | 'submitted'
  /** Provider escalated to manual review. */
  | 'provider_escalated'
  | 'provider_approved'
  | 'provider_rejected'
  /** Provider marked a previous approval as lapsed. */
  | 'provider_expired'
  /** Provider re-opened a live approval for periodic review. */
  | 'periodic_review'
  /** Subject resubmitted after a retryable rejection or an expiry. */
  | 'user_retry'
  | 'admin_intervention'
  | 'reconciliation';

const TRANSITIONS: Readonly<Record<VerificationStatus, readonly VerificationStatus[]>> = {
  [VerificationStatus.NotStarted]: [VerificationStatus.Pending, VerificationStatus.InReview],
  [VerificationStatus.Pending]: [
    VerificationStatus.InReview,
    VerificationStatus.Approved,
    VerificationStatus.Rejected,
    VerificationStatus.Expired,
  ],
  [VerificationStatus.InReview]: [
    VerificationStatus.Approved,
    VerificationStatus.Rejected,
    VerificationStatus.Expired,
  ],
  // Approval is revocable, not terminal.
  [VerificationStatus.Approved]: [VerificationStatus.InReview, VerificationStatus.Expired],
  [VerificationStatus.Rejected]: [VerificationStatus.Pending, VerificationStatus.InReview],
  [VerificationStatus.Expired]: [VerificationStatus.Pending, VerificationStatus.InReview],
};

export function allowedVerificationTargets(
  from: VerificationStatus,
): readonly VerificationStatus[] {
  return TRANSITIONS[from];
}

export function isRedundantVerificationTransition(
  from: VerificationStatus,
  to: VerificationStatus,
): boolean {
  return from === to;
}

export function canTransitionVerification(
  from: VerificationStatus,
  to: VerificationStatus,
): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertCanTransitionVerification(
  from: VerificationStatus,
  to: VerificationStatus,
  reason: VerificationTransitionReason,
): void {
  if (canTransitionVerification(from, to)) {
    return;
  }
  throw new VerificationStateError(
    `Verification cannot move from ${from} to ${to}`,
    { from, to, reason },
  );
}

/** The provider has reached a decision, whichever way it went. */
export function isVerificationDecided(status: VerificationStatus): boolean {
  return status === VerificationStatus.Approved || status === VerificationStatus.Rejected;
}

/** The subject has to do something before this can progress. */
export function requiresSubjectAction(status: VerificationStatus): boolean {
  return (
    status === VerificationStatus.NotStarted ||
    status === VerificationStatus.Rejected ||
    status === VerificationStatus.Expired
  );
}

/**
 * The only gate that matters at the money boundary: a provider must have an
 * approved subject *and* have granted the specific capability. Both come from
 * the provider, never from Echo's own judgement.
 */
export function permitsMovement(
  status: VerificationStatus,
  granted: readonly MovementCapability[],
  required: MovementCapability,
): boolean {
  return status === VerificationStatus.Approved && granted.includes(required);
}
