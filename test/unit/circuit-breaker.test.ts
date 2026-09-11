import { afterEach, describe, expect, it } from 'vitest';

import { HoneycoinApiError } from '../../src/adapters/honeycoin/honeycoin.client.js';
import { AveniaApiError } from '../../src/adapters/avenia/avenia.client.js';
import {
  assertCircuitClosed,
  CircuitOpenError,
  isCircuitOpen,
  recordFailure,
  recordSuccess,
  resetCircuitBreakers,
} from '../../src/lib/circuit-breaker.js';
import { isCircuitFailure, withProviderGuard } from '../../src/lib/provider-guard.js';
import {
  consumeProviderToken,
  ProviderRateLimitError,
  resetProviderRateLimits,
} from '../../src/lib/provider-rate-limit.js';

describe('per-provider circuit breaker', () => {
  afterEach(() => {
    resetCircuitBreakers();
    resetProviderRateLimits();
  });

  it('opens only the failing provider', () => {
    for (let i = 0; i < 5; i += 1) {
      recordFailure('honeycoin');
    }
    expect(isCircuitOpen('honeycoin')).toBe(true);
    expect(isCircuitOpen('avenia')).toBe(false);
    expect(() => assertCircuitClosed('honeycoin')).toThrow(CircuitOpenError);
    expect(() => assertCircuitClosed('avenia')).not.toThrow();
  });

  it('closes again after a successful probe', () => {
    for (let i = 0; i < 5; i += 1) {
      recordFailure('onmeta');
    }
    recordSuccess('onmeta');
    expect(isCircuitOpen('onmeta')).toBe(false);
  });

  it('does not trip on 4xx validation errors', () => {
    const clientError = new HoneycoinApiError('bad request', false, 400);
    expect(isCircuitFailure(clientError)).toBe(false);
    expect(isCircuitFailure(new HoneycoinApiError('down', true, 503))).toBe(true);
    expect(isCircuitFailure(new AveniaApiError('timeout', true, 0))).toBe(true);
  });

  it('fails before execute when the circuit is open, so creates never leave the process', async () => {
    for (let i = 0; i < 5; i += 1) {
      recordFailure('honeycoin');
    }
    let ran = false;
    await expect(
      withProviderGuard('honeycoin', async () => {
        ran = true;
        return 'created';
      }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(ran).toBe(false);
  });

  it('isolates outbound rate limits per provider', () => {
    for (let i = 0; i < 30; i += 1) {
      consumeProviderToken('honeycoin');
    }
    expect(() => consumeProviderToken('honeycoin')).toThrow(ProviderRateLimitError);
    expect(() => consumeProviderToken('avenia')).not.toThrow();
  });
});
