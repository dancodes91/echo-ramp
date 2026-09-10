/**
 * The single state machine every money movement obeys, whatever the rail.
 *
 * Two deliberate rules encoded here:
 *
 * - Once value is in flight (`submitted`) a movement can no longer be
 *   cancelled, only confirmed, partially confirmed, failed or expired.
 * - `failed`, `cancelled` and `expired` are terminal. A refund is not a state
 *   change; it is recorded against the movement as its own transaction, because
 *   a failed Honeycoin off-ramp and a *refunded* failed off-ramp are different
 *   facts and collapsing them loses the one that matters for reconciliation.
 */
import { MovementStateError } from '../errors/state-transition.error.js';
import { MovementStatus } from '../types/index.js';

/**
 * Why a movement changed state, in provider-neutral terms. Adapters map their
 * own event names onto these so the ledger reads the same for every rail.
 */
export type MovementTransitionReason =
  /** Echo recorded the intent. */
  | 'created'
  /** Provider acknowledged the instruction and issued payment details. */
  | 'provider_accepted'
  /** User signed and broadcast the on-chain leg. */
  | 'user_broadcast'
  /** Required confirmations reached on-chain. */
  | 'chain_confirmed'
  /** Provider reported the fiat or crypto leg as settled. */
  | 'provider_settled'
  /** Provider delivered part of the value only. */
  | 'partial_delivery'
  /** Provider declined or its payout failed. */
  | 'provider_rejected'
  /** Transaction reverted or dropped on-chain. */
  | 'chain_reverted'
  /** Received amount did not match the quoted amount. */
  | 'amount_mismatch'
  /** Deposit window closed with nothing received. */
  | 'payment_window_expired'
  | 'user_cancelled'
  /** Operator acted manually; always paired with an audit entry. */
  | 'admin_intervention'
  /** Corrected by a reconciliation job against provider state. */
  | 'reconciliation';

const TERMINAL: ReadonlySet<MovementStatus> = new Set([
  MovementStatus.Confirmed,
  MovementStatus.Failed,
  MovementStatus.Cancelled,
  MovementStatus.Expired,
]);

const TRANSITIONS: Readonly<Record<MovementStatus, readonly MovementStatus[]>> = {
  [MovementStatus.Created]: [
    MovementStatus.Pending,
    MovementStatus.Submitted,
    MovementStatus.Failed,
    MovementStatus.Cancelled,
    MovementStatus.Expired,
  ],
  [MovementStatus.Pending]: [
    MovementStatus.Submitted,
    MovementStatus.PartiallyConfirmed,
    MovementStatus.Confirmed,
    MovementStatus.Failed,
    MovementStatus.Cancelled,
    MovementStatus.Expired,
  ],
  // No cancellation once value is in flight.
  [MovementStatus.Submitted]: [
    MovementStatus.PartiallyConfirmed,
    MovementStatus.Confirmed,
    MovementStatus.Failed,
    MovementStatus.Expired,
  ],
  [MovementStatus.PartiallyConfirmed]: [MovementStatus.Confirmed, MovementStatus.Failed],
  [MovementStatus.Confirmed]: [],
  [MovementStatus.Failed]: [],
  [MovementStatus.Cancelled]: [],
  [MovementStatus.Expired]: [],
};

export function isTerminalMovementStatus(status: MovementStatus): boolean {
  return TERMINAL.has(status);
}

export function allowedMovementTargets(from: MovementStatus): readonly MovementStatus[] {
  return TRANSITIONS[from];
}

/**
 * True when a provider is telling us something we already know.
 *
 * Providers redeliver webhooks, and Honeycoin retries three times, so a repeat
 * of the current state must be a no-op rather than an error.
 */
export function isRedundantMovementTransition(
  from: MovementStatus,
  to: MovementStatus,
): boolean {
  return from === to;
}

export function canTransitionMovement(from: MovementStatus, to: MovementStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertCanTransitionMovement(
  from: MovementStatus,
  to: MovementStatus,
  reason: MovementTransitionReason,
): void {
  if (canTransitionMovement(from, to)) {
    return;
  }

  const message = isTerminalMovementStatus(from)
    ? `Movement is already terminal in ${from} and cannot move to ${to}`
    : `Movement cannot move from ${from} to ${to}`;
  throw new MovementStateError(message, { from, to, reason });
}
