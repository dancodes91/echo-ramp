import { getBcbAdapter } from '../adapters/bcb.adapter.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { processBcbDeposit } from '../queue/processors/bcb-deposit.processor.js';
import { withClaimedInbox } from './webhook-inbox.js';

export class BcbWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'BcbWebhookError';
  }
}

export async function processBcbInbox(inboxId: string): Promise<void> {
  await withClaimedInbox(inboxId, async (inbox) => {
    const bcb = getBcbAdapter();
    const deposit = await bcb.handleFiatReceiptWebhook(inbox.payload, undefined);
    await processBcbDeposit(deposit);
  });
}

export async function handleBcbWebhook(
  rawBody: string,
  payload: unknown,
  signature: string | undefined,
): Promise<{ inboxId: string; queued: boolean }> {
  const bcb = getBcbAdapter();
  const signatureVerified = bcb.verifyWebhookSignature(rawBody, signature);

  const { record: inbox } = await webhooksRepo.storeInbound('bcb', payload, signatureVerified);

  if (!signatureVerified) {
    throw new BcbWebhookError('invalid_signature', 'Invalid BCB webhook signature', 401);
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.BCB_DEPOSIT, { inboxId: inbox.id }, {
      jobId: `bcb-deposit:${inbox.id}`,
    });
    return { inboxId: inbox.id, queued: true };
  }

  await processBcbInbox(inbox.id);
  return { inboxId: inbox.id, queued: false };
}
