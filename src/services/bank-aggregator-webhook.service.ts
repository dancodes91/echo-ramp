import { getBankAggregatorAdapter } from '../adapters/index.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { withClaimedInbox } from './webhook-inbox.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { BankLinkStatus } from '../types/index.js';

export class BankAggregatorWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'BankAggregatorWebhookError';
  }
}

export async function processBankAggregatorInbox(inboxId: string): Promise<void> {
  await withClaimedInbox(inboxId, async (inbox) => {
    const body = inbox.payload as {
      webhook_type?: string;
      webhook_code?: string;
      item_id?: string;
      transfer_id?: string;
      payment_id?: string;
    };

    if (body.webhook_code === 'ITEM_LOGIN_REQUIRED' && body.item_id) {
      const link = await bankLinksRepo.findByProviderItemId(body.item_id);
      if (link) {
        await bankLinksRepo.updateStatus(link.id, BankLinkStatus.Unlinked);
      }
    }

    if (
      body.webhook_type === 'TRANSFER' &&
      (body.webhook_code === 'TRANSFER_COMPLETED' || body.webhook_code === 'POSTED')
    ) {
      const paymentIntentId = body.transfer_id ?? body.payment_id;
      if (paymentIntentId) {
        const { completePaymentAuthorisation } = await import(
          '../services/payout-completion.service.js'
        );
        await completePaymentAuthorisation(paymentIntentId);
      }
    }
  });
}

export async function handleBankAggregatorWebhook(
  rawBody: string,
  payload: unknown,
  signature: string | undefined,
): Promise<{ inboxId: string; duplicate: boolean; queued: boolean }> {
  const plaid = getBankAggregatorAdapter('plaid_us');
  const signatureVerified = plaid.verifyWebhookSignature(rawBody, signature);

  const body = payload as {
    webhook_type?: string;
    webhook_code?: string;
    item_id?: string;
    transfer_id?: string;
  };

  const externalEventId =
    body.transfer_id ??
    (body.item_id && body.webhook_code
      ? `${body.webhook_type ?? 'ITEM'}:${body.webhook_code}:${body.item_id}`
      : null);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    'plaid',
    payload,
    signatureVerified,
    externalEventId,
  );

  if (!signatureVerified) {
    throw new BankAggregatorWebhookError('invalid_signature', 'Invalid Plaid webhook signature', 401);
  }

  // Only swallow duplicates that were fully processed; redeliveries of an event
  // that previously failed mid-processing must be retried.
  if (duplicate && record.processedAt) {
    return { inboxId: record.id, duplicate: true, queued: false };
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.INBOUND_BANK, { inboxId: record.id }, {
      jobId: `inbound-bank:${record.id}`,
    });
    return { inboxId: record.id, duplicate, queued: true };
  }

  await processBankAggregatorInbox(record.id);
  return { inboxId: record.id, duplicate, queued: false };
}
