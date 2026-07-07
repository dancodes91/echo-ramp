import { AppError } from './app.error.js';

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('validation_error', message, 400, 'Validation Error', details);
    this.name = 'ValidationError';
  }
}
