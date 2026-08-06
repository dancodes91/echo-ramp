import { decryptField } from '../../lib/field-encryption.js';
import { signWebhookPayload } from '../../lib/webhook-signature.js';
import { config } from '../../config/index.js';
import { integratorWebhooksRepo } from '../../db/repositories/integrator-webhooks.repo.js';

const RESPONSE_BODY_LIMIT = 4_000;

export class WebhookDeliveryError extends Error {
  constructor(
    message: string,
    public readonly responseCode: number | null = null,
  ) {
    super(message);
    this.name = 'WebhookDeliveryError';
  }
}

async function postWebhook(
  url: string,
  body: string,
  secret: string | null,
  idempotencyKey: string | null,
): Promise<{ status: number; body: string }> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'Echo-Ramp-Webhook/1.0',
  };

  if (idempotencyKey) {
    headers['idempotency-key'] = idempotencyKey;
  }

  if (secret) {
    headers['x-echo-signature'] = signWebhookPayload(secret, body);
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(config.WEBHOOK_DELIVERY_TIMEOUT_MS),
  });

  const responseBody = (await response.text()).slice(0, RESPONSE_BODY_LIMIT);
  return { status: response.status, body: responseBody };
}

export async function attemptWebhookDelivery(deliveryId: string): Promise<void> {
  const delivery = await integratorWebhooksRepo.findDeliveryById(deliveryId);
  if (!delivery || delivery.status !== 'pending') {
    return;
  }

  const subscription = await integratorWebhooksRepo.findSubscriptionById(delivery.subscriptionId);
  if (!subscription || !subscription.enabled) {
    await integratorWebhooksRepo.markDeliveryFailed(deliveryId, 'subscription_disabled_or_missing');
    return;
  }

  const secret = subscription.secretEncrypted ? decryptField(subscription.secretEncrypted) : null;
  const body = JSON.stringify(delivery.payload);
  const attemptNumber = delivery.attempts + 1;

  try {
    const result = await postWebhook(
      subscription.url,
      body,
      secret,
      delivery.idempotencyKey,
    );

    await integratorWebhooksRepo.recordDeliveryAttempt(deliveryId, {
      attempts: attemptNumber,
      responseCode: result.status,
      responseBody: result.body,
      lastError: result.status >= 200 && result.status < 300 ? null : `HTTP ${result.status}`,
    });

    if (result.status < 200 || result.status >= 300) {
      throw new WebhookDeliveryError(`Webhook endpoint returned HTTP ${result.status}`, result.status);
    }

    await integratorWebhooksRepo.markDeliveryDelivered(deliveryId);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown_delivery_error';
    const responseCode = err instanceof WebhookDeliveryError ? err.responseCode : null;

    await integratorWebhooksRepo.recordDeliveryAttempt(deliveryId, {
      attempts: attemptNumber,
      responseCode,
      responseBody: null,
      lastError: message,
    });

    if (attemptNumber >= config.WEBHOOK_MAX_ATTEMPTS) {
      await integratorWebhooksRepo.markDeliveryFailed(deliveryId, message);
      return;
    }

    throw err;
  }
}

export async function executeWebhookDelivery(
  deliveryId: string,
  options?: { fastRetry?: boolean },
): Promise<void> {
  const maxAttempts = config.WEBHOOK_MAX_ATTEMPTS;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const delivery = await integratorWebhooksRepo.findDeliveryById(deliveryId);
    if (!delivery || delivery.status !== 'pending') {
      return;
    }

    try {
      await attemptWebhookDelivery(deliveryId);
      return;
    } catch {
      if (attempt >= maxAttempts) {
        return;
      }
      if (options?.fastRetry) {
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    }
  }
}

export async function processWebhookDelivery(payload: unknown): Promise<void> {
  const deliveryId = (payload as { deliveryId: string }).deliveryId;
  await attemptWebhookDelivery(deliveryId);
}
