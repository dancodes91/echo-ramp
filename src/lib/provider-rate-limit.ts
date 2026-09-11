/**
 * Per-provider outbound token bucket.
 *
 * Inbound Fastify limits protect Echo. This protects partners from a noisy
 * neighbour inside one Echo process. Honeycoin's bucket is independent of
 * Avenia's. Not financial math — token counts are integers.
 */
import { AdapterError } from '../adapters/adapter.types.js';
import { config } from '../config/index.js';

export class ProviderRateLimitError extends AdapterError {
  readonly retryable = true;

  constructor(provider: string) {
    super(
      `${provider} outbound rate limit exceeded`,
      provider,
      'provider_rate_limited',
      429,
    );
    this.name = 'ProviderRateLimitError';
  }
}

interface Bucket {
  tokens: number;
  updatedAtMs: number;
}

const buckets = new Map<string, Bucket>();

function maxTokens(): number {
  return config.PROVIDER_RATE_LIMIT_MAX;
}

function windowMs(): number {
  return config.PROVIDER_RATE_LIMIT_WINDOW_MS;
}

function bucketFor(provider: string, now: number): Bucket {
  const existing = buckets.get(provider);
  if (existing) {
    return existing;
  }
  const created = { tokens: maxTokens(), updatedAtMs: now };
  buckets.set(provider, created);
  return created;
}

function refill(bucket: Bucket, now: number): void {
  const elapsed = now - bucket.updatedAtMs;
  if (elapsed <= 0) {
    return;
  }
  const add = Math.floor((elapsed * maxTokens()) / windowMs());
  if (add > 0) {
    bucket.tokens = Math.min(maxTokens(), bucket.tokens + add);
    bucket.updatedAtMs = now;
  }
}

export function consumeProviderToken(provider: string, now = Date.now()): void {
  const bucket = bucketFor(provider, now);
  refill(bucket, now);
  if (bucket.tokens <= 0) {
    throw new ProviderRateLimitError(provider);
  }
  bucket.tokens -= 1;
}

/** Test helper — not used in request paths. */
export function resetProviderRateLimits(): void {
  buckets.clear();
}
