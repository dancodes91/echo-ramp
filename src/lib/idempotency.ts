import { createHash } from 'node:crypto';

/** Stable JSON for hashing (sorted object keys; arrays keep order). */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = sortValue(obj[key]);
  }
  return sorted;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Fingerprint for idempotent HTTP requests. */
export function computeRequestHash(method: string, path: string, body: unknown): string {
  return sha256Hex(`${method.toUpperCase()}|${path}|${stableStringify(body ?? null)}`);
}

/**
 * Deterministic outbound webhook idempotency key so integrators can dedupe
 * and duplicate dispatch of the same logical event does not create a second delivery.
 */
export function computeOutboundWebhookIdempotencyKey(input: {
  subscriptionId: string;
  eventType: string;
  sessionId: string;
  data: Record<string, unknown>;
}): string {
  const material = [
    input.subscriptionId,
    input.eventType,
    input.sessionId,
    stableStringify(input.data),
  ].join('|');
  return `echo_wh_${sha256Hex(material).slice(0, 32)}`;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
