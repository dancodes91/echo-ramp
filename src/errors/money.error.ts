import { AppError } from './app.error.js';

export type MoneyErrorCode =
  | 'money_invalid_amount'
  | 'money_invalid_decimals'
  | 'money_invalid_asset'
  | 'money_invalid_rate'
  | 'money_asset_mismatch'
  | 'money_precision_loss';

/**
 * Money maths never fails silently: a rejected amount, an asset mismatch or an
 * unrequested rounding is a 500-class programming error, not a user error.
 */
export class MoneyError extends AppError {
  constructor(code: MoneyErrorCode, message: string, details?: Record<string, unknown>) {
    super(code, message, 500, 'Money Error', details);
    this.name = 'MoneyError';
  }
}
