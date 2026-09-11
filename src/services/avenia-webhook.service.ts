/**
 * Avenia inbound webhooks.
 *
 * Signatures are RSA-PSS over the raw body. Money state still changes only
 * after GET /v2/account/tickets/{id}. KYC events persist Avenia's verdict.
 */
import { getAveniaAdapter } from '../adapters/avenia/avenia.adapter.js';
import { PROVIDER } from '../adapters/avenia/avenia-map.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { WebhookSource } from '../types/index.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { withClaimedInbox } from './webhook-inbox.js';
import { aveniaKycService } from './avenia-kyc.service.js';
import { railService } from './rail.service.js';
import { auditService } from './audit.service.js';

export class AveniaWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'AveniaWebhookError';
  }
}

export async function processAveniaInbox(inboxId: string): Promise<boolean> {
  return withClaimedInbox(inboxId, async (inbox) => {
    const adapter = getAveniaAdapter();
    const event = adapter.parseWebhook({
      rawBody: JSON.stringify(inbox.payload),
      headers: {},
    });

    if (event.kind === 'verification') {
      await aveniaKycService.applyVerificationEvent(event);
      return;
    }

    if (event.kind !== 'movement') {
      await auditService.record({
        actorType: 'webhook',
        action: 'avenia.webhook_recorded',
        resourceType: 'webhook_inbox',
        resourceId: inbox.id,
        changes: { event_kind: event.kind, event_type: event.kind === 'unhandled' ? event.eventType : null },
      });
      return;
    }

    const movement = await adapter.getMovement(event.ref);
    const order =
      (await railOrdersRepo.findByProviderRef(PROVIDER, movement.ref.id)) ??
      (movement.externalReference
        ? await railOrdersRepo.findByExternalReference(PROVIDER, movement.externalReference)
        : null);

    if (!order) {
      await auditService.record({
        actorType: 'webhook',
        action: 'avenia.webhook_unmatched',
        resourceType: 'webhook_inbox',
        resourceId: inbox.id,
        changes: { provider_ref: movement.ref.id },
      });
      return;
    }

    await railService.applyFetchedMovement(order, movement, inbox.id);
  });
}

export async function handleAveniaWebhook(
  rawBody: string,
  payload: unknown,
  headers: Readonly<Record<string, string | string[] | undefined>>,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean; queued: boolean }> {
  const adapter = getAveniaAdapter();
  const verification = await adapter.verifyWebhook({ rawBody, headers });
  const externalEventId = adapter.webhookEventId(payload);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    WebhookSource.Avenia,
    payload,
    verification.verified,
    externalEventId,
  );

  if (!verification.verified) {
    throw new AveniaWebhookError('invalid_signature', 'Invalid Avenia webhook signature', 401);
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
    await publishEvent(QUEUE_NAMES.INBOUND_AVENIA, { inboxId: record.id }, {
      jobId: `inbound-avenia:${record.id}`,
    });
    return { inboxId: record.id, duplicate, processed: false, queued: true };
  }

  const processed = await processAveniaInbox(record.id);
  return { inboxId: record.id, duplicate, processed, queued: false };
}
