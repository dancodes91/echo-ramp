import { AppError } from './app.error.js';
import { SessionState } from '../types/index.js';

export class SessionStateError extends AppError {
  constructor(
    code: 'invalid_transition' | 'session_not_found' | 'prerequisite_missing',
    message: string,
    statusCode: number,
    details?: {
      from: SessionState;
      to: SessionState;
      missing?: string[];
    },
  ) {
    super(code, message, statusCode, undefined, details);
    this.name = 'SessionStateError';
  }
}
