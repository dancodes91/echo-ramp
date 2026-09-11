import { getPrivyKycAdapter } from '../adapters/privy/privy-kyc.adapter.js';
import { getPrivyFiatAdapter } from '../adapters/privy/privy-fiat.adapter.js';
import { getPrivySwapAdapter } from '../adapters/privy/privy-swap.adapter.js';
import { getPrivyTransferAdapter } from '../adapters/privy/privy-transfer.adapter.js';
import { getPrivyEarnAdapter } from '../adapters/privy/privy-earn.adapter.js';
import { extractPrivyEventId } from '../adapters/privy/privy-webhook.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { WebhookSource } from '../types/index.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { withClaimedInbox } from './webhook-inbox.js';
import { verificationService } from './verification.service.js';
import { fiatService } from './fiat.service.js';
import { swapService } from './swap.service.js';
import { walletTransferService } from './wallet-transfer.service.js';
import { earnService } from './earn.service.js';
import { auditService } from './audit.service.js';

export class PrivyWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'PrivyWebhookError';
  }
}

export async function processPrivyInbox(inboxId: string): Promise<boolean> {
  return withClaimedInbox(inboxId, async (inbox) => {
    const adapter = getPrivyKycAdapter();
    const event = adapter.parseWebhook({
      rawBody: JSON.stringify(inbox.payload),
      headers: {},
    });

    if (event.kind === 'verification') {
      await verificationService.applyVerificationEvent(event);
      return;
    }

    const fiatEvent = getPrivyFiatAdapter().parseWebhook(inbox.payload);
    if (fiatEvent) {
      await fiatService.applyPrivyEvent(fiatEvent);
      return;
    }

    const swapEvent = getPrivySwapAdapter().parseWebhook(inbox.payload);
    if (swapEvent) {
      await swapService.applyPrivyEvent(swapEvent);
      return;
    }

    const transferEvent = getPrivyTransferAdapter().parseWebhook(inbox.payload);
    if (transferEvent) {
      await walletTransferService.applyPrivyEvent(transferEvent);
      return;
    }

    const earnEvent = getPrivyEarnAdapter().parseWebhook(inbox.payload);
    if (earnEvent) {
      await earnService.applyPrivyEvent(earnEvent);
      return;
    }

    await auditService.record({
      actorType: 'webhook',
      action: 'privy.webhook_recorded',
      resourceType: 'webhook_inbox',
      resourceId: inbox.id,
      changes: { event_kind: event.kind, event_type: event.kind === 'unhandled' ? event.eventType : event.ref.id },
    });
  });
}

export async function handlePrivyWebhook(
  rawBody: string,
  payload: unknown,
  headers: Readonly<Record<string, string | string[] | undefined>>,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean; queued: boolean }> {
  const adapter = getPrivyKycAdapter();
  const verification = adapter.verifyWebhook({ rawBody, headers });
  const externalEventId = extractPrivyEventId(headers);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    WebhookSource.Privy,
    payload,
    verification.verified,
    externalEventId,
  );

  if (!verification.verified) {
    throw new PrivyWebhookError('invalid_signature', 'Invalid Privy webhook signature', 401);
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
    await publishEvent(QUEUE_NAMES.INBOUND_PRIVY, { inboxId: record.id }, {
      jobId: `inbound-privy:${record.id}`,
    });
    return { inboxId: record.id, duplicate, processed: false, queued: true };
  }

  const processed = await processPrivyInbox(record.id);
  return { inboxId: record.id, duplicate, processed, queued: false };
}
