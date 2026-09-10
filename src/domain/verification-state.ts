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

export interface VerificationStep {
  readonly status: VerificationStatus;
  readonly reason: VerificationTransitionReason;
}

function reasonFor(
  from: VerificationStatus,
  to: VerificationStatus,
): VerificationTransitionReason {
  if (to === VerificationStatus.Approved) {
    return 'provider_approved';
  }
  if (to === VerificationStatus.Rejected) {
    return 'provider_rejected';
  }
  if (to === VerificationStatus.Expired) {
    return 'provider_expired';
  }
  if (to === VerificationStatus.InReview) {
    return from === VerificationStatus.Approved ? 'periodic_review' : 'provider_escalated';
  }
  if (to === VerificationStatus.Pending) {
    return from === VerificationStatus.NotStarted ? 'submitted' : 'user_retry';
  }
  return 'reconciliation';
}

/**
 * Walk the provider's reported status onto the canonical table.
 *
 * Webhooks can jump (e.g. `not_started` → `approved`) because we never saw
 * the intermediate events. Those jumps are applied as an explicit sequence
 * rather than written as an illegal transition.
 */
export function planVerificationReconciliation(
  from: VerificationStatus,
  to: VerificationStatus,
): readonly VerificationStep[] {
  if (isRedundantVerificationTransition(from, to)) {
    return [];
  }
  if (canTransitionVerification(from, to)) {
    return [{ status: to, reason: reasonFor(from, to) }];
  }
  if (to === VerificationStatus.NotStarted) {
    return [];
  }
  if (
    from === VerificationStatus.NotStarted &&
    (to === VerificationStatus.Approved ||
      to === VerificationStatus.Rejected ||
      to === VerificationStatus.Expired)
  ) {
    return [
      { status: VerificationStatus.Pending, reason: 'submitted' },
      { status: to, reason: reasonFor(VerificationStatus.Pending, to) },
    ];
  }
  if (
    (from === VerificationStatus.Rejected || from === VerificationStatus.Expired) &&
    to === VerificationStatus.Approved
  ) {
    return [
      { status: VerificationStatus.Pending, reason: 'user_retry' },
      { status: VerificationStatus.Approved, reason: 'provider_approved' },
    ];
  }
  if (from === VerificationStatus.Approved && to === VerificationStatus.Rejected) {
    return [
      { status: VerificationStatus.InReview, reason: 'periodic_review' },
      { status: VerificationStatus.Rejected, reason: 'provider_rejected' },
    ];
  }
  if (from === VerificationStatus.Approved && to === VerificationStatus.Pending) {
    return [{ status: VerificationStatus.InReview, reason: 'periodic_review' }];
  }
  if (from === VerificationStatus.InReview && to === VerificationStatus.Pending) {
    return [];
  }
  throw new VerificationStateError(
    `Verification cannot reconcile from ${from} to ${to}`,
    { from, to, reason: 'reconciliation' },
  );
}
