import { describe, expect, it } from 'vitest';

import {
  allowedMovementTargets,
  assertCanTransitionMovement,
  canTransitionMovement,
  isRedundantMovementTransition,
  isTerminalMovementStatus,
} from '../../src/domain/movement-state.js';
import { MovementStateError } from '../../src/errors/state-transition.error.js';
import { MovementStatus } from '../../src/types/index.js';

const ALL_STATUSES = Object.values(MovementStatus);

describe('movement transition table', () => {
  it('covers every status', () => {
    for (const status of ALL_STATUSES) {
      expect(allowedMovementTargets(status)).toBeDefined();
    }
  });

  it('never allows a self-transition', () => {
    for (const status of ALL_STATUSES) {
      expect(allowedMovementTargets(status)).not.toContain(status);
    }
  });

  it('walks the happy path for a fiat deposit', () => {
    expect(canTransitionMovement(MovementStatus.Created, MovementStatus.Pending)).toBe(true);
    expect(canTransitionMovement(MovementStatus.Pending, MovementStatus.Submitted)).toBe(true);
    expect(canTransitionMovement(MovementStatus.Submitted, MovementStatus.Confirmed)).toBe(true);
  });

  it('allows a provider to settle straight from pending', () => {
    expect(canTransitionMovement(MovementStatus.Pending, MovementStatus.Confirmed)).toBe(true);
  });
});

describe('terminal statuses', () => {
  const terminal = [
    MovementStatus.Confirmed,
    MovementStatus.Failed,
    MovementStatus.Cancelled,
    MovementStatus.Expired,
  ];

  it('marks settled and dead states as terminal', () => {
    for (const status of terminal) {
      expect(isTerminalMovementStatus(status)).toBe(true);
      expect(allowedMovementTargets(status)).toHaveLength(0);
    }
  });

  it('leaves in-flight states open', () => {
    for (const status of [
      MovementStatus.Created,
      MovementStatus.Pending,
      MovementStatus.Submitted,
      MovementStatus.PartiallyConfirmed,
    ]) {
      expect(isTerminalMovementStatus(status)).toBe(false);
    }
  });

  it('refuses to revive a terminal movement', () => {
    for (const from of terminal) {
      expect(() =>
        assertCanTransitionMovement(from, MovementStatus.Confirmed, 'reconciliation'),
      ).toThrow(MovementStateError);
    }
  });

  it('does not treat a late arrival as a settlement', () => {
    expect(canTransitionMovement(MovementStatus.Expired, MovementStatus.Confirmed)).toBe(false);
    expect(canTransitionMovement(MovementStatus.Failed, MovementStatus.Confirmed)).toBe(false);
  });
});

describe('cancellation', () => {
  it('is allowed before value is in flight', () => {
    expect(canTransitionMovement(MovementStatus.Created, MovementStatus.Cancelled)).toBe(true);
    expect(canTransitionMovement(MovementStatus.Pending, MovementStatus.Cancelled)).toBe(true);
  });

  it('is refused once value is in flight', () => {
    expect(canTransitionMovement(MovementStatus.Submitted, MovementStatus.Cancelled)).toBe(false);
    expect(
      canTransitionMovement(MovementStatus.PartiallyConfirmed, MovementStatus.Cancelled),
    ).toBe(false);
  });
});

describe('partial delivery', () => {
  it('is reachable from pending and submitted', () => {
    expect(
      canTransitionMovement(MovementStatus.Pending, MovementStatus.PartiallyConfirmed),
    ).toBe(true);
    expect(
      canTransitionMovement(MovementStatus.Submitted, MovementStatus.PartiallyConfirmed),
    ).toBe(true);
  });

  it('resolves to confirmed or failed and nothing else', () => {
    expect(allowedMovementTargets(MovementStatus.PartiallyConfirmed)).toEqual([
      MovementStatus.Confirmed,
      MovementStatus.Failed,
    ]);
  });
});

describe('assertCanTransitionMovement', () => {
  it('passes a legal transition', () => {
    expect(() =>
      assertCanTransitionMovement(
        MovementStatus.Submitted,
        MovementStatus.Confirmed,
        'chain_confirmed',
      ),
    ).not.toThrow();
  });

  it('reports both states and the reason on refusal', () => {
    try {
      assertCanTransitionMovement(
        MovementStatus.Confirmed,
        MovementStatus.Pending,
        'reconciliation',
      );
      expect.unreachable('expected a MovementStateError');
    } catch (error) {
      expect(error).toBeInstanceOf(MovementStateError);
      const problem = (error as MovementStateError).toProblemDetails();
      expect(problem.status).toBe(409);
      expect(problem.error_code).toBe('invalid_movement_transition');
      expect(problem.details).toEqual({
        from: MovementStatus.Confirmed,
        to: MovementStatus.Pending,
        reason: 'reconciliation',
      });
    }
  });
});

describe('isRedundantMovementTransition', () => {
  it('flags a redelivered webhook so it can be a no-op', () => {
    expect(isRedundantMovementTransition(MovementStatus.Pending, MovementStatus.Pending)).toBe(
      true,
    );
    expect(isRedundantMovementTransition(MovementStatus.Pending, MovementStatus.Confirmed)).toBe(
      false,
    );
  });
});
