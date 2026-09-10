import { AppError } from './app.error.js';

/**
 * Something the operator has to fix: a missing credential, an unsupported
 * chain, a provider enabled without its keys.
 *
 * Thrown at startup wherever possible so the process fails loudly instead of
 * serving a degraded or stubbed money path (rule 6). Never carries the value of
 * a secret — only the name of the setting that is missing.
 */
export class ConfigurationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('configuration_error', message, 500, 'Configuration Error', details);
    this.name = 'ConfigurationError';
  }
}
