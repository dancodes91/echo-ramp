import { describe, expect, it } from 'vitest';

import { subscriptionMatchesEvent, toCanonicalEventType } from '../../src/lib/webhook-events.js';
import { signWebhookPayload, verifyWebhookPayload } from '../../src/lib/webhook-signature.js';

describe('webhook-events', () => {
  it('maps internal events to canonical names', () => {
    expect(toCanonicalEventType('compliance_pending')).toBe('order.submitted');
    expect(toCanonicalEventType('order_filled')).toBe('order.filled');
    expect(toCanonicalEventType('transfer_completed')).toBe('transfer.completed');
    expect(toCanonicalEventType('transfer_screening_passed')).toBe('transfer.screening_passed');
  });

  it('matches subscriptions with empty events list to all events', () => {
    expect(subscriptionMatchesEvent([], 'order.submitted')).toBe(true);
    expect(subscriptionMatchesEvent(['order.filled'], 'order.submitted')).toBe(false);
  });
});

describe('webhook-signature', () => {
  it('signs and verifies outbound webhook bodies', () => {
    const body = JSON.stringify({ event: 'test', data: { ok: true } });
    const signature = signWebhookPayload('secret', body);
    expect(verifyWebhookPayload('secret', body, signature)).toBe(true);
    expect(verifyWebhookPayload('wrong', body, signature)).toBe(false);
  });
});
