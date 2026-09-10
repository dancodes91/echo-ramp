import { describe, expect, it } from 'vitest';

import {
  allowedVerificationTargets,
  assertCanTransitionVerification,
  canTransitionVerification,
  isRedundantVerificationTransition,
  isVerificationDecided,
  permitsMovement,
  planVerificationReconciliation,
  requiresSubjectAction,
} from '../../src/domain/verification-state.js';
import { VerificationStateError } from '../../src/errors/state-transition.error.js';
import { MovementCapability, VerificationStatus } from '../../src/types/index.js';

const ALL_STATUSES = Object.values(VerificationStatus);

describe('verification transition table', () => {
  it('covers every status and never self-transitions', () => {
    for (const status of ALL_STATUSES) {
      expect(allowedVerificationTargets(status)).toBeDefined();
      expect(allowedVerificationTargets(status)).not.toContain(status);
    }
  });

  it('walks the happy path', () => {
    expect(
      canTransitionVerification(VerificationStatus.NotStarted, VerificationStatus.Pending),
    ).toBe(true);
    expect(canTransitionVerification(VerificationStatus.Pending, VerificationStatus.InReview)).toBe(
      true,
    );
    expect(
      canTransitionVerification(VerificationStatus.InReview, VerificationStatus.Approved),
    ).toBe(true);
  });

  it('lets a provider approve without a manual review step', () => {
    expect(canTransitionVerification(VerificationStatus.Pending, VerificationStatus.Approved)).toBe(
      true,
    );
  });

  it('treats approval as revocable rather than terminal', () => {
    expect(allowedVerificationTargets(VerificationStatus.Approved)).toEqual([
      VerificationStatus.InReview,
      VerificationStatus.Expired,
    ]);
  });

  it('allows a retry after rejection or expiry', () => {
    expect(canTransitionVerification(VerificationStatus.Rejected, VerificationStatus.Pending)).toBe(
      true,
    );
    expect(canTransitionVerification(VerificationStatus.Expired, VerificationStatus.Pending)).toBe(
      true,
    );
  });

  it('refuses to jump from rejected straight to approved', () => {
    expect(
      canTransitionVerification(VerificationStatus.Rejected, VerificationStatus.Approved),
    ).toBe(false);
    expect(() =>
      assertCanTransitionVerification(
        VerificationStatus.Rejected,
        VerificationStatus.Approved,
        'admin_intervention',
      ),
    ).toThrow(VerificationStateError);
  });

  it('refuses to start a verification at approved', () => {
    expect(
      canTransitionVerification(VerificationStatus.NotStarted, VerificationStatus.Approved),
    ).toBe(false);
  });

  it('reports both states and the reason on refusal', () => {
    try {
      assertCanTransitionVerification(
        VerificationStatus.NotStarted,
        VerificationStatus.Approved,
        'provider_approved',
      );
      expect.unreachable('expected a VerificationStateError');
    } catch (error) {
      expect(error).toBeInstanceOf(VerificationStateError);
      const problem = (error as VerificationStateError).toProblemDetails();
      expect(problem.status).toBe(409);
      expect(problem.error_code).toBe('invalid_verification_transition');
      expect(problem.details).toEqual({
        from: VerificationStatus.NotStarted,
        to: VerificationStatus.Approved,
        reason: 'provider_approved',
      });
    }
  });

  it('flags a redelivered webhook so it can be a no-op', () => {
    expect(
      isRedundantVerificationTransition(VerificationStatus.Approved, VerificationStatus.Approved),
    ).toBe(true);
  });
});

describe('verification predicates', () => {
  it('recognises a decided verification', () => {
    expect(isVerificationDecided(VerificationStatus.Approved)).toBe(true);
    expect(isVerificationDecided(VerificationStatus.Rejected)).toBe(true);
    expect(isVerificationDecided(VerificationStatus.InReview)).toBe(false);
    expect(isVerificationDecided(VerificationStatus.Pending)).toBe(false);
  });

  it('recognises when the ball is in the subject\u2019s court', () => {
    expect(requiresSubjectAction(VerificationStatus.NotStarted)).toBe(true);
    expect(requiresSubjectAction(VerificationStatus.Rejected)).toBe(true);
    expect(requiresSubjectAction(VerificationStatus.Expired)).toBe(true);
    expect(requiresSubjectAction(VerificationStatus.Pending)).toBe(false);
    expect(requiresSubjectAction(VerificationStatus.InReview)).toBe(false);
  });
});

describe('permitsMovement', () => {
  const granted = [MovementCapability.FiatIn, MovementCapability.CryptoOut];

  it('requires both approval and the specific capability', () => {
    expect(
      permitsMovement(VerificationStatus.Approved, granted, MovementCapability.FiatIn),
    ).toBe(true);
    expect(
      permitsMovement(VerificationStatus.Approved, granted, MovementCapability.FiatOut),
    ).toBe(false);
  });

  it('blocks every status other than approved', () => {
    for (const status of ALL_STATUSES.filter((s) => s !== VerificationStatus.Approved)) {
      expect(permitsMovement(status, granted, MovementCapability.FiatIn)).toBe(false);
    }
  });

  it('blocks when the provider granted nothing', () => {
    expect(permitsMovement(VerificationStatus.Approved, [], MovementCapability.FiatIn)).toBe(false);
  });
});

describe('planVerificationReconciliation', () => {
  it('is a no-op when the provider redelivers the same status', () => {
    expect(
      planVerificationReconciliation(VerificationStatus.Approved, VerificationStatus.Approved),
    ).toEqual([]);
  });

  it('walks not_started to approved through pending', () => {
    expect(
      planVerificationReconciliation(VerificationStatus.NotStarted, VerificationStatus.Approved),
    ).toEqual([
      { status: VerificationStatus.Pending, reason: 'submitted' },
      { status: VerificationStatus.Approved, reason: 'provider_approved' },
    ]);
  });

  it('revokes an approval as review then rejection', () => {
    expect(
      planVerificationReconciliation(VerificationStatus.Approved, VerificationStatus.Rejected),
    ).toEqual([
      { status: VerificationStatus.InReview, reason: 'periodic_review' },
      { status: VerificationStatus.Rejected, reason: 'provider_rejected' },
    ]);
  });
});
