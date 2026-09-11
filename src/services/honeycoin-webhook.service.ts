/**
 * Honeycoin inbound webhooks.
 *
 * Their "signature" is a shared-secret string compare, so we treat the payload
 * as a hint only. Money state changes after GET /api/b2b/transactions/{id}.
 */
import { getHoneycoinAdapter } from '../adapters/honeycoin/honeycoin.adapter.js';
import { PROVIDER } from '../adapters/honeycoin/honeycoin-map.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { WebhookSource } from '../types/index.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { withClaimedInbox } from './webhook-inbox.js';
import { railService } from './rail.service.js';
import { auditService } from './audit.service.js';

export class HoneycoinWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'HoneycoinWebhookError';
  }
}

export async function processHoneycoinInbox(inboxId: string): Promise<boolean> {
  return withClaimedInbox(inboxId, async (inbox) => {
    const adapter = getHoneycoinAdapter();
    const event = adapter.parseWebhook({
      rawBody: JSON.stringify(inbox.payload),
      headers: {},
    });

    if (event.kind !== 'movement') {
      await auditService.record({
        actorType: 'webhook',
        action: 'honeycoin.webhook_recorded',
        resourceType: 'webhook_inbox',
        resourceId: inbox.id,
        changes: { event_kind: event.kind, event_type: event.kind === 'unhandled' ? event.eventType : null },
      });
      return;
    }

    // Re-fetch is mandatory. The webhook body is never the source of money state.
    const movement = await adapter.getMovement(event.ref);
    const order =
      (await railOrdersRepo.findByProviderRef(PROVIDER, movement.ref.id)) ??
      (movement.externalReference
        ? await railOrdersRepo.findByExternalReference(PROVIDER, movement.externalReference)
        : null);

    if (!order) {
      await auditService.record({
        actorType: 'webhook',
        action: 'honeycoin.webhook_unmatched',
        resourceType: 'webhook_inbox',
        resourceId: inbox.id,
        changes: { provider_ref: movement.ref.id },
      });
      return;
    }

    await railService.applyFetchedMovement(order, movement, inbox.id);
  });
}

export async function handleHoneycoinWebhook(
  rawBody: string,
  payload: unknown,
  headers: Readonly<Record<string, string | string[] | undefined>>,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean; queued: boolean }> {
  const adapter = getHoneycoinAdapter();
  const verification = adapter.verifyWebhook({ rawBody, headers });
  const externalEventId = adapter.webhookEventId(payload);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    WebhookSource.Honeycoin,
    payload,
    verification.verified,
    externalEventId,
  );

  if (!verification.verified) {
    throw new HoneycoinWebhookError('invalid_signature', 'Invalid Honeycoin webhook signature', 401);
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
    await publishEvent(QUEUE_NAMES.INBOUND_HONEYCOIN, { inboxId: record.id }, {
      jobId: `inbound-honeycoin:${record.id}`,
    });
    return { inboxId: record.id, duplicate, processed: false, queued: true };
  }

  const processed = await processHoneycoinInbox(record.id);
  return { inboxId: record.id, duplicate, processed, queued: false };
}
