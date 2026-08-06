import { describe, expect, it } from 'vitest';

import {
  computeOutboundWebhookIdempotencyKey,
  computeRequestHash,
  isUuid,
  stableStringify,
} from '../../src/lib/idempotency.js';

describe('idempotency helpers', () => {
  it('stableStringify sorts object keys', () => {
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
  });

  it('computeRequestHash changes when body changes', () => {
    const a = computeRequestHash('POST', '/v1/server/sessions', { amount: '1' });
    const b = computeRequestHash('POST', '/v1/server/sessions', { amount: '2' });
    expect(a).not.toBe(b);
  });

  it('outbound webhook keys are stable for the same logical event', () => {
    const input = {
      subscriptionId: '00000000-0000-4000-8000-000000000001',
      eventType: 'order.submitted',
      sessionId: '00000000-0000-4000-8000-000000000002',
      data: { order_id: 'o1' },
    };
    expect(computeOutboundWebhookIdempotencyKey(input)).toBe(
      computeOutboundWebhookIdempotencyKey({ ...input, data: { order_id: 'o1' } }),
    );
    expect(computeOutboundWebhookIdempotencyKey(input)).not.toBe(
      computeOutboundWebhookIdempotencyKey({ ...input, data: { order_id: 'o2' } }),
    );
  });

  it('isUuid validates UUID shape', () => {
    expect(isUuid('00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });
});
