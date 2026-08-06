import { randomBytes } from 'node:crypto';

import { encryptField } from '../lib/field-encryption.js';
import { computeOutboundWebhookIdempotencyKey } from '../lib/idempotency.js';
import { toCanonicalEventType, subscriptionMatchesEvent } from '../lib/webhook-events.js';
import { integratorWebhooksRepo } from '../db/repositories/integrator-webhooks.repo.js';
import { publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';

export interface OutboundWebhookPayload {
  eventType: string;
  sessionId: string;
  data: Record<string, unknown>;
  timestamp: Date;
}

const deliveryLog: OutboundWebhookPayload[] = [];

function buildDeliveryBody(
  canonicalEvent: string,
  payload: OutboundWebhookPayload,
  idempotencyKey: string,
): Record<string, unknown> {
  return {
    event: canonicalEvent,
    session_id: payload.sessionId,
    idempotency_key: idempotencyKey,
    timestamp: payload.timestamp.toISOString(),
    data: payload.data,
  };
}

export function generateWebhookSecret(): string {
  return `wh_sec_${randomBytes(24).toString('base64url')}`;
}

export class WebhookDispatcherService {
  async dispatch(integratorId: string, payload: OutboundWebhookPayload): Promise<void> {
    deliveryLog.push({ ...payload });

    const canonicalEvent = toCanonicalEventType(payload.eventType);
    const subscriptions = await integratorWebhooksRepo.listActiveSubscriptionsForIntegrator(
      integratorId,
    );

    const matching = subscriptions.filter((sub) =>
      subscriptionMatchesEvent(sub.events, canonicalEvent),
    );

    if (matching.length === 0) {
      return;
    }

    for (const subscription of matching) {
      const idempotencyKey = computeOutboundWebhookIdempotencyKey({
        subscriptionId: subscription.id,
        eventType: canonicalEvent,
        sessionId: payload.sessionId,
        data: payload.data,
      });
      const body = buildDeliveryBody(canonicalEvent, payload, idempotencyKey);

      const { delivery, created } = await integratorWebhooksRepo.createDelivery({
        subscriptionId: subscription.id,
        eventType: canonicalEvent,
        idempotencyKey,
        payload: body,
      });

      // Only enqueue when we created a new pending delivery (dedupe skips re-queue).
      if (created && delivery.status === 'pending') {
        await publishEvent(QUEUE_NAMES.WEBHOOK_DELIVERY, { deliveryId: delivery.id });
      }
    }
  }

  async enqueueDelivery(integratorId: string, payload: OutboundWebhookPayload): Promise<void> {
    await this.dispatch(integratorId, payload);
  }

  /**
   * Test helper — inspect dispatch intents regardless of subscriptions.
   * Returns a live view so callers can hold a reference across dispatches.
   */
  static getDeliveryLog(): OutboundWebhookPayload[] {
    return deliveryLog;
  }

  static clearDeliveryLog(): void {
    deliveryLog.length = 0;
  }
}

export const webhookDispatcherService = new WebhookDispatcherService();

export function encryptWebhookSecret(secret: string): string {
  return encryptField(secret);
}
