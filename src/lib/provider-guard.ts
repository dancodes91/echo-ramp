/**
 * Outbound provider call guard: circuit then rate limit, then the HTTP call.
 *
 * Failures that indicate the partner is unhealthy trip the breaker. 4xx
 * validation and configuration errors do not. POST creates are still executed
 * at most once — this wrapper never retries (rule 17).
 */
import { AdapterError } from '../adapters/adapter.types.js';
import {
  assertCircuitClosed,
  CircuitOpenError,
  recordFailure,
  recordSuccess,
} from './circuit-breaker.js';
import { consumeProviderToken, ProviderRateLimitError } from './provider-rate-limit.js';

export function isCircuitFailure(error: unknown): boolean {
  if (error instanceof CircuitOpenError || error instanceof ProviderRateLimitError) {
    return false;
  }
  if (!(error instanceof AdapterError)) {
    return false;
  }
  const status = error.statusCode ?? 0;
  if (status === 0 || status === 429 || status >= 500) {
    return true;
  }
  return 'retryable' in error && (error as { retryable?: boolean }).retryable === true;
}

export async function withProviderGuard<T>(
  provider: string,
  execute: () => Promise<T>,
): Promise<T> {
  assertCircuitClosed(provider);
  consumeProviderToken(provider);
  try {
    const result = await execute();
    recordSuccess(provider);
    return result;
  } catch (error) {
    if (isCircuitFailure(error)) {
      recordFailure(provider);
    }
    throw error;
  }
}
