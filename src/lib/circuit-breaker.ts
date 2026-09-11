/**
 * In-memory circuit breaker, keyed by provider id.
 *
 * A Honeycoin outage must not disable Avenia. State is process-local: each API
 * and worker process tracks its own outbound health. Opens on retryable 5xx /
 * 429 / network failures; never on 4xx validation. Creates still never retry
 * (rule 17) — an open circuit fails before the HTTP call leaves the process.
 */
import { AdapterError } from '../adapters/adapter.types.js';
import { config } from '../config/index.js';

export type CircuitState = 'closed' | 'open' | 'half_open';

export class CircuitOpenError extends AdapterError {
  readonly retryable = true;

  constructor(
    provider: string,
    readonly retryAfterMs: number,
  ) {
    super(
      `${provider} circuit is open; retry after ${retryAfterMs}ms`,
      provider,
      'provider_circuit_open',
      503,
    );
    this.name = 'CircuitOpenError';
  }
}

interface Breaker {
  state: CircuitState;
  failures: number;
  openedAtMs: number;
  halfOpenProbes: number;
}

const breakers = new Map<string, Breaker>();

function threshold(): number {
  return config.CIRCUIT_FAILURE_THRESHOLD;
}

function openMs(): number {
  return config.CIRCUIT_OPEN_MS;
}

function fresh(): Breaker {
  return { state: 'closed', failures: 0, openedAtMs: 0, halfOpenProbes: 0 };
}

function breakerFor(provider: string): Breaker {
  const existing = breakers.get(provider);
  if (existing) {
    return existing;
  }
  const created = fresh();
  breakers.set(provider, created);
  return created;
}

function maybeHalfOpen(provider: string, now: number): Breaker {
  const breaker = breakerFor(provider);
  if (breaker.state === 'open' && now - breaker.openedAtMs >= openMs()) {
    breaker.state = 'half_open';
    breaker.halfOpenProbes = 0;
  }
  return breaker;
}

export function assertCircuitClosed(provider: string, now = Date.now()): void {
  const breaker = maybeHalfOpen(provider, now);
  if (breaker.state === 'open') {
    throw new CircuitOpenError(provider, Math.max(0, openMs() - (now - breaker.openedAtMs)));
  }
}

export function recordSuccess(provider: string): void {
  const breaker = breakerFor(provider);
  breaker.state = 'closed';
  breaker.failures = 0;
  breaker.halfOpenProbes = 0;
  breaker.openedAtMs = 0;
}

export function recordFailure(provider: string, now = Date.now()): void {
  const breaker = maybeHalfOpen(provider, now);
  if (breaker.state === 'half_open') {
    breaker.state = 'open';
    breaker.openedAtMs = now;
    breaker.failures = threshold();
    breaker.halfOpenProbes = 0;
    return;
  }
  breaker.failures += 1;
  if (breaker.failures >= threshold()) {
    breaker.state = 'open';
    breaker.openedAtMs = now;
  }
}

export function isCircuitOpen(provider: string, now = Date.now()): boolean {
  const breaker = maybeHalfOpen(provider, now);
  return breaker.state === 'open';
}

export function getCircuitSnapshot(provider: string, now = Date.now()): {
  provider: string;
  state: CircuitState;
  failures: number;
  retryAfterMs: number;
} {
  const breaker = maybeHalfOpen(provider, now);
  return {
    provider,
    state: breaker.state,
    failures: breaker.failures,
    retryAfterMs:
      breaker.state === 'open' ? Math.max(0, openMs() - (now - breaker.openedAtMs)) : 0,
  };
}

export function listCircuitSnapshots(providers: readonly string[], now = Date.now()) {
  return providers.map((provider) => getCircuitSnapshot(provider, now));
}

/** Test helper — not used in request paths. */
export function resetCircuitBreakers(): void {
  breakers.clear();
}
