/**
 * OnMeta inbound webhooks.
 *
 * HMAC is over the raw body. Money state still changes only after
 * POST /v1/orders/status. KYC events persist OnMeta's verdict.
 */
import { getOnmetaAdapter } from '../adapters/onmeta/onmeta.adapter.js';
import { PROVIDER } from '../adapters/onmeta/onmeta-map.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { railQuotesRepo } from '../db/repositories/rail-quotes.repo.js';
import { WebhookSource } from '../types/index.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { withClaimedInbox } from './webhook-inbox.js';
import { onmetaKycService } from './onmeta-kyc.service.js';
import { railService } from './rail.service.js';
import { auditService } from './audit.service.js';

export class OnmetaWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'OnmetaWebhookError';
  }
}

function emailFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const body = payload as Record<string, unknown>;
  if (typeof body.email === 'string' && body.email.includes('@')) {
    return body.email;
  }
  const customer = body.customer;
  if (customer && typeof customer === 'object' && typeof (customer as { email?: unknown }).email === 'string') {
    return (customer as { email: string }).email;
  }
  return null;
}

export async function processOnmetaInbox(inboxId: string): Promise<boolean> {
  return withClaimedInbox(inboxId, async (inbox) => {
    const adapter = getOnmetaAdapter();
    const event = adapter.parseWebhook({
      rawBody: JSON.stringify(inbox.payload),
      headers: {},
    });

    if (event.kind === 'verification') {
      await onmetaKycService.applyVerificationEvent(event);
      return;
    }

    if (event.kind !== 'movement') {
      await auditService.record({
        actorType: 'webhook',
        action: 'onmeta.webhook_recorded',
        resourceType: 'webhook_inbox',
        resourceId: inbox.id,
        changes: { event_kind: event.kind, event_type: event.kind === 'unhandled' ? event.eventType : null },
      });
      return;
    }

    const email = emailFromPayload(inbox.payload);
    if (email) {
      adapter.rememberEmail(event.ref.id, email);
    }

    const order =
      (await railOrdersRepo.findByProviderRef(PROVIDER, event.ref.id)) ??
      (event.externalReference
        ? await railOrdersRepo.findByExternalReference(PROVIDER, event.externalReference)
        : null);

    if (order?.railQuoteId) {
      const quote = await railQuotesRepo.findById(order.railQuoteId);
      const storedEmail = quote?.providerSnapshot.email;
      if (typeof storedEmail === 'string' && storedEmail.includes('@')) {
        adapter.rememberEmail(event.ref.id, storedEmail);
      }
    }

    const movement = await adapter.getMovement(event.ref);

    if (!order) {
      await auditService.record({
        actorType: 'webhook',
        action: 'onmeta.webhook_unmatched',
        resourceType: 'webhook_inbox',
        resourceId: inbox.id,
        changes: { provider_ref: movement.ref.id },
      });
      return;
    }

    await railService.applyFetchedMovement(order, movement, inbox.id);
  });
}

export async function handleOnmetaWebhook(
  rawBody: string,
  payload: unknown,
  headers: Readonly<Record<string, string | string[] | undefined>>,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean; queued: boolean }> {
  const adapter = getOnmetaAdapter();
  const verification = await adapter.verifyWebhook({ rawBody, headers });
  const externalEventId = adapter.webhookEventId(payload);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    WebhookSource.Onmeta,
    payload,
    verification.verified,
    externalEventId,
  );

  if (!verification.verified) {
    throw new OnmetaWebhookError('invalid_signature', 'Invalid OnMeta webhook signature', 401);
  }

  if (duplicate && record.processedAt) {
    return {
      inboxId: record.id,
      duplicate: true,
      processed: true,
      queued: false,
    };
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.INBOUND_ONMETA, { inboxId: record.id }, {
      jobId: `inbound-onmeta:${record.id}`,
    });
    return { inboxId: record.id, duplicate, processed: false, queued: true };
  }

  const processed = await processOnmetaInbox(record.id);
  return { inboxId: record.id, duplicate, processed, queued: false };
}
