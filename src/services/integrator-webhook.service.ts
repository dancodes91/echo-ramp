import { randomBytes } from 'node:crypto';

import { NotFoundError } from '../errors/app.error.js';
import { encryptWebhookSecret, generateWebhookSecret, webhookDispatcherService } from './webhook-dispatcher.service.js';
import { integratorWebhooksRepo } from '../db/repositories/integrator-webhooks.repo.js';

export class IntegratorWebhookService {
  async registerEndpoint(input: {
    integratorId: string;
    url: string;
    events: string[];
    secret?: string;
  }): Promise<{ subscriptionId: string; secret: string }> {
    const secret = input.secret ?? generateWebhookSecret();
    const subscription = await integratorWebhooksRepo.createSubscription({
      integratorId: input.integratorId,
      url: input.url,
      events: input.events,
      secretEncrypted: encryptWebhookSecret(secret),
    });

    return { subscriptionId: subscription.id, secret };
  }

  async listEndpoints(integratorId: string) {
    const subscriptions = await integratorWebhooksRepo.listSubscriptionsByIntegrator(integratorId);
    return subscriptions.map((sub) => ({
      id: sub.id,
      url: sub.url,
      events: sub.events,
      enabled: sub.enabled,
      created_at: sub.createdAt.toISOString(),
      updated_at: sub.updatedAt.toISOString(),
    }));
  }

  async updateEndpoint(
    integratorId: string,
    subscriptionId: string,
    input: { url?: string; events?: string[]; enabled?: boolean; secret?: string },
  ) {
    const updated = await integratorWebhooksRepo.updateSubscription(subscriptionId, integratorId, {
      url: input.url,
      events: input.events,
      enabled: input.enabled,
      secretEncrypted: input.secret ? encryptWebhookSecret(input.secret) : undefined,
    });

    if (!updated) {
      throw new NotFoundError('Webhook endpoint not found');
    }

    return {
      id: updated.id,
      url: updated.url,
      events: updated.events,
      enabled: updated.enabled,
      updated_at: updated.updatedAt.toISOString(),
    };
  }

  async deleteEndpoint(integratorId: string, subscriptionId: string): Promise<void> {
    const deleted = await integratorWebhooksRepo.deleteSubscription(subscriptionId, integratorId);
    if (!deleted) {
      throw new NotFoundError('Webhook endpoint not found');
    }
  }

  async sendTestPing(integratorId: string, subscriptionId: string): Promise<{ delivery_id: string }> {
    const subscription = await integratorWebhooksRepo.findSubscriptionById(subscriptionId, integratorId);
    if (!subscription) {
      throw new NotFoundError('Webhook endpoint not found');
    }

    const idempotencyKey = `echo_wh_test_${randomBytes(16).toString('hex')}`;
    const body = {
      event: 'test',
      idempotency_key: idempotencyKey,
      timestamp: new Date().toISOString(),
      data: { ping: true, nonce: randomBytes(8).toString('hex') },
    };

    const { delivery, created } = await integratorWebhooksRepo.createDelivery({
      subscriptionId: subscription.id,
      eventType: 'test',
      idempotencyKey,
      payload: body,
    });

    if (created) {
      const { publishEvent } = await import('../queue/client.js');
      const { QUEUE_NAMES } = await import('../queue/types.js');
      await publishEvent(QUEUE_NAMES.WEBHOOK_DELIVERY, { deliveryId: delivery.id });
    }

    return { delivery_id: delivery.id };
  }

  async listDeliveries(
    integratorId: string,
    subscriptionId: string,
    options: { startingAfter?: string; limit: number },
  ) {
    const subscription = await integratorWebhooksRepo.findSubscriptionById(subscriptionId, integratorId);
    if (!subscription) {
      throw new NotFoundError('Webhook endpoint not found');
    }

    const deliveries = await integratorWebhooksRepo.listDeliveries(
      subscriptionId,
      integratorId,
      options,
    );

    return deliveries.map((delivery) => ({
      id: delivery.id,
      event_type: delivery.eventType,
      idempotency_key: delivery.idempotencyKey,
      status: delivery.status,
      attempts: delivery.attempts,
      response_code: delivery.responseCode,
      last_error: delivery.lastError,
      dlq_at: delivery.dlqAt?.toISOString() ?? null,
      created_at: delivery.createdAt.toISOString(),
      last_attempt_at: delivery.lastAttemptAt?.toISOString() ?? null,
    }));
  }

  async dispatchTestEvent(
    integratorId: string,
    sessionId: string,
    eventType: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    await webhookDispatcherService.dispatch(integratorId, {
      eventType,
      sessionId,
      data,
      timestamp: new Date(),
    });
  }
}

export const integratorWebhookService = new IntegratorWebhookService();
