import { AppError } from './app.error.js';
import { MovementStatus, VerificationStatus } from '../types/index.js';

/**
 * A refused money-movement transition. 409 because the caller is acting on a
 * stale view of the movement — typically a duplicate webhook or a late poll.
 */
export class MovementStateError extends AppError {
  constructor(
    message: string,
    details: { from: MovementStatus; to: MovementStatus; reason?: string },
  ) {
    super('invalid_movement_transition', message, 409, 'Invalid Movement Transition', details);
    this.name = 'MovementStateError';
  }
}

export class VerificationStateError extends AppError {
  constructor(
    message: string,
    details: { from: VerificationStatus; to: VerificationStatus; reason?: string },
  ) {
    super(
      'invalid_verification_transition',
      message,
      409,
      'Invalid Verification Transition',
      details,
    );
    this.name = 'VerificationStateError';
  }
}
