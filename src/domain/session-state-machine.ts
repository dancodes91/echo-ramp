/**
 * Provider-agnostic session lifecycle.
 * Programme-specific steps (Lydiam handoff, BCB VA, bank/wallet capture) live in sub_status.
 */
import { SessionStateError } from '../errors/session-state.error.js';
import {
  EchoSession,
  SessionDirection,
  SessionState,
  SessionSubStatus,
} from '../types/index.js';

export interface TransitionContext {
  session: EchoSession;
  kycApproved: boolean;
  complianceSubmissionApproved: boolean;
  namedAccountActive: boolean;
  hasWallet: boolean;
  hasBankLink: boolean;
  /** Completed user_payment_authorisations for the session's active order. */
  paymentAuthCompleted: boolean;
  activeOrderId?: string;
}

export type TransitionReason =
  | 'kyc_webhook_approved'
  | 'compliance_pack_submitted'
  | 'compliance_partner_approved'
  | 'named_account_provision_started'
  | 'named_account_active'
  | 'named_account_provision_failed'
  | 'bank_link_completed'
  | 'wallet_registered'
  | 'quote_requested'
  | 'quote_created'
  | 'order_submitted'
  | 'payment_authorisation_completed'
  | 'compliance_cleared'
  | 'compliance_rejected'
  | 'fiat_deposit_matched'
  | 'order_filled'
  | 'payout_completed'
  | 'crypto_sent'
  | 'transfer_completed'
  | 'manual_admin';

export interface TransitionOptions {
  relaxStateGuards?: boolean;
  reason?: TransitionReason;
  /** Replace or merge into session.sub_status when applying the transition. */
  subStatus?: SessionSubStatus;
  mergeSubStatus?: boolean;
}

const TERMINAL_STATES = new Set<SessionState>([
  SessionState.Completed,
  SessionState.Failed,
  SessionState.Cancelled,
]);

const BASE_TRANSITIONS: Record<SessionState, SessionState[]> = {
  [SessionState.Created]: [SessionState.KycPending, SessionState.Onboarding],
  [SessionState.KycPending]: [SessionState.KycApproved, SessionState.Failed, SessionState.Cancelled],
  [SessionState.KycApproved]: [SessionState.Onboarding, SessionState.Failed, SessionState.Cancelled],
  [SessionState.Onboarding]: [
    SessionState.Onboarding,
    SessionState.ReadyForQuote,
    SessionState.QuotePending,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.ReadyForQuote]: [
    SessionState.QuotePending,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.QuotePending]: [
    SessionState.QuoteReceived,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.QuoteReceived]: [
    SessionState.QuotePending,
    SessionState.FundingPending,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.FundingPending]: [
    SessionState.Funded,
    SessionState.Screening,
    SessionState.Settling,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.Funded]: [
    SessionState.Screening,
    SessionState.Converting,
    SessionState.Settling,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.Screening]: [
    SessionState.Converting,
    SessionState.Settling,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.Converting]: [
    SessionState.Converted,
    SessionState.Settling,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.Converted]: [SessionState.Settling, SessionState.Failed, SessionState.Cancelled],
  [SessionState.Settling]: [
    SessionState.Settled,
    SessionState.Completed,
    SessionState.Failed,
    SessionState.Cancelled,
  ],
  [SessionState.Settled]: [SessionState.Completed, SessionState.Failed, SessionState.Cancelled],
  [SessionState.Completed]: [],
  [SessionState.Failed]: [],
  [SessionState.Cancelled]: [],
};

const SETTLEMENT_REASONS = new Set<TransitionReason>(['fiat_deposit_matched', 'order_filled']);

export function allowedTargets(from: SessionState, relaxStateGuards = false): SessionState[] {
  const base = BASE_TRANSITIONS[from] ?? [];
  if (!relaxStateGuards || TERMINAL_STATES.has(from)) {
    return [...base];
  }

  const relaxed = new Set(base);
  for (const target of Object.keys(BASE_TRANSITIONS) as SessionState[]) {
    if (target !== from) {
      relaxed.add(target);
    }
  }
  return [...relaxed];
}

function isWalletToWallet(session: EchoSession): boolean {
  return session.direction === SessionDirection.WalletToWallet;
}

function checkPrerequisites(
  from: SessionState,
  to: SessionState,
  ctx: TransitionContext,
  reason: TransitionReason,
  relaxStateGuards: boolean,
  nextSubStatus: SessionSubStatus,
): string[] {
  const missing: string[] = [];
  if (relaxStateGuards) {
    return missing;
  }

  if (to === SessionState.KycApproved && !ctx.kycApproved) {
    missing.push('kyc_approved');
  }

  if (
    to === SessionState.Onboarding &&
    nextSubStatus.compliance_handoff === 'ok' &&
    reason === 'compliance_partner_approved' &&
    !ctx.complianceSubmissionApproved
  ) {
    missing.push('compliance_submission_approved');
  }

  if (
    to === SessionState.Onboarding &&
    reason === 'named_account_active' &&
    !ctx.namedAccountActive
  ) {
    missing.push('named_account_active');
  }

  if (to === SessionState.QuotePending && !ctx.hasWallet) {
    missing.push('wallet');
  }

  if (
    to === SessionState.Funded &&
    ctx.session.direction === SessionDirection.OnRamp &&
    !ctx.paymentAuthCompleted
  ) {
    missing.push('payment_authorisation_completed');
  }

  if (
    to === SessionState.Completed &&
    (ctx.session.direction === SessionDirection.OnRamp ||
      ctx.session.direction === SessionDirection.OffRamp) &&
    !ctx.paymentAuthCompleted
  ) {
    missing.push('payment_authorisation_completed');
  }

  if (
    to === SessionState.Settling &&
    from === SessionState.FundingPending &&
    !SETTLEMENT_REASONS.has(reason)
  ) {
    missing.push('settlement_signal');
  }

  return missing;
}

function isGraphEdgeAllowed(
  from: SessionState,
  to: SessionState,
  relaxStateGuards: boolean,
): boolean {
  if (from === to) {
    return from === SessionState.Onboarding;
  }
  return allowedTargets(from, relaxStateGuards).includes(to);
}

export function mergeSubStatus(
  current: SessionSubStatus,
  patch: SessionSubStatus | undefined,
  merge: boolean,
): SessionSubStatus {
  if (!patch) {
    return current;
  }
  if (!merge) {
    return { ...patch };
  }
  return { ...current, ...patch };
}

export function assertCanTransition(
  from: SessionState,
  to: SessionState,
  ctx: TransitionContext,
  options: TransitionOptions = {},
): void {
  const relaxStateGuards = options.relaxStateGuards ?? false;
  const reason = options.reason ?? 'manual_admin';
  const nextSubStatus = mergeSubStatus(
    ctx.session.subStatus,
    options.subStatus,
    options.mergeSubStatus ?? true,
  );

  if (TERMINAL_STATES.has(from)) {
    throw new SessionStateError(
      'invalid_transition',
      `Cannot transition from terminal state ${from}`,
      409,
      { from, to },
    );
  }

  if (
    to === SessionState.Completed &&
    reason === 'transfer_completed' &&
    isWalletToWallet(ctx.session)
  ) {
    return;
  }

  if (!isGraphEdgeAllowed(from, to, relaxStateGuards)) {
    throw new SessionStateError(
      'invalid_transition',
      `Cannot transition from ${from} to ${to}`,
      409,
      { from, to },
    );
  }

  const missing = checkPrerequisites(from, to, ctx, reason, relaxStateGuards, nextSubStatus);
  if (missing.length > 0) {
    throw new SessionStateError(
      'prerequisite_missing',
      `Missing prerequisites for transition from ${from} to ${to}: ${missing.join(', ')}`,
      422,
      { from, to, missing },
    );
  }
}
