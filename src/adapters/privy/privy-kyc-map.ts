/**
 * Maps Privy/Bridge verification envelopes onto Rheza's canonical types.
 *
 * Bridge statuses and capability strings stay in this file. Services persist
 * only {@link VerificationStatus} and {@link MovementCapability}.
 */
import { MovementCapability, MovementStatus, VerificationStatus } from '../../types/index.js';
import type { MovementTransitionReason } from '../../domain/movement-state.js';

const APPROVED = new Set(['approved', 'active', 'complete', 'completed']);
const REJECTED = new Set(['rejected', 'declined', 'offboarded', 'paused']);
const EXPIRED = new Set(['expired', 'outdated']);
const IN_REVIEW = new Set(['under_review', 'manual_review', 'pending_review', 'in_review']);
const NOT_STARTED = new Set(['not_started', 'not_initiated', 'uninitialized', '']);

export function mapBridgeVerificationStatus(raw: string | null | undefined): VerificationStatus {
  const status = (raw ?? '').trim().toLowerCase();
  if (NOT_STARTED.has(status)) {
    return VerificationStatus.NotStarted;
  }
  if (APPROVED.has(status)) {
    return VerificationStatus.Approved;
  }
  if (REJECTED.has(status)) {
    return VerificationStatus.Rejected;
  }
  if (EXPIRED.has(status)) {
    return VerificationStatus.Expired;
  }
  if (IN_REVIEW.has(status) || status.includes('review')) {
    return VerificationStatus.InReview;
  }
  return VerificationStatus.Pending;
}

const CAPABILITY_KEYS: ReadonlyArray<readonly [string, MovementCapability]> = [
  ['payin_fiat', MovementCapability.FiatIn],
  ['payout_fiat', MovementCapability.FiatOut],
  ['payin_crypto', MovementCapability.CryptoIn],
  ['payout_crypto', MovementCapability.CryptoOut],
];

export function mapBridgeCapabilities(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): readonly MovementCapability[] {
  if (!raw) {
    return [];
  }
  const granted: MovementCapability[] = [];
  for (const [key, capability] of CAPABILITY_KEYS) {
    const value = raw[key];
    if (typeof value === 'string' && value.toLowerCase() === 'active') {
      granted.push(capability);
    }
  }
  return granted;
}

export function outstandingFromStatus(input: {
  readonly requirementsDue?: readonly string[];
  readonly endorsements?: readonly { readonly missing?: readonly string[] | null }[];
}): readonly string[] {
  const outstanding = [...(input.requirementsDue ?? [])];
  for (const endorsement of input.endorsements ?? []) {
    for (const missing of endorsement.missing ?? []) {
      if (missing && !outstanding.includes(missing)) {
        outstanding.push(missing);
      }
    }
  }
  return outstanding;
}

/** Wallet-action / deposit webhook status → canonical movement status. */
export function mapPrivyActionStatus(raw: string | null | undefined): {
  status: MovementStatus;
  reason: MovementTransitionReason;
} {
  const status = (raw ?? '').trim().toLowerCase();
  if (status === 'succeeded' || status === 'completed' || status === 'confirmed') {
    return { status: MovementStatus.Confirmed, reason: 'provider_settled' };
  }
  if (status === 'failed' || status === 'reverted') {
    return { status: MovementStatus.Failed, reason: 'provider_rejected' };
  }
  if (status === 'rejected') {
    return { status: MovementStatus.Failed, reason: 'provider_rejected' };
  }
  if (status === 'cancelled' || status === 'canceled') {
    return { status: MovementStatus.Cancelled, reason: 'user_cancelled' };
  }
  if (status === 'expired') {
    return { status: MovementStatus.Expired, reason: 'payment_window_expired' };
  }
  if (status === 'submitted' || status === 'broadcast') {
    return { status: MovementStatus.Submitted, reason: 'user_broadcast' };
  }
  if (status === 'created' || status === 'queued' || status === 'pending') {
    return { status: MovementStatus.Pending, reason: 'provider_accepted' };
  }
  return { status: MovementStatus.Pending, reason: 'reconciliation' };
}
