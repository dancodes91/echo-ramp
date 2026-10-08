import { bcbCreditEventId, getBcbAdapter, parseBcbCreditReceipt } from '../adapters/bcb.adapter.js';
import { AdapterError } from '../adapters/adapter.types.js';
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
    const deposit = parseBcbCreditReceipt(inbox.payload);
    await processBcbDeposit(deposit);
  });
}

function storedCredit(deposit: ReturnType<typeof parseBcbCreditReceipt>) {
  return {
    transactions: [
      {
        id: deposit.transactionId,
        amount_actual: deposit.amount,
        currency: deposit.currency,
        credit: true,
        iban: deposit.iban,
        reference: deposit.correlationId,
        correlationId: deposit.correlationId,
      },
    ],
  };
}

export async function handleBcbWebhook(
  rawBody: string,
  payload: unknown,
  signature: string | undefined,
): Promise<{ inboxId: string; queued: boolean; duplicate: boolean }> {
  const bcb = getBcbAdapter();
  const signatureVerified = bcb.verifyWebhookSignature(rawBody, signature);

  if (!signatureVerified) {
    await webhooksRepo.storeInbound('bcb', payload, false);
    throw new BcbWebhookError('invalid_signature', 'Invalid BCB webhook signature', 401);
  }

  let deposit;
  try {
    deposit = parseBcbCreditReceipt(rawBody);
  } catch (err) {
    await webhooksRepo.storeInbound('bcb', payload, true);
    if (err instanceof AdapterError) {
      throw new BcbWebhookError(err.code ?? 'invalid_payload', err.message, err.statusCode ?? 400);
    }
    throw err;
  }

  const { record, duplicate } = await webhooksRepo.storeInbound(
    'bcb',
    storedCredit(deposit),
    true,
    bcbCreditEventId(deposit.transactionId),
  );

  if (duplicate && record.processedAt) {
    return { inboxId: record.id, queued: false, duplicate: true };
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.BCB_DEPOSIT, { inboxId: record.id }, {
      jobId: `bcb-deposit:${record.id}`,
    });
    return { inboxId: record.id, queued: true, duplicate };
  }

  await processBcbInbox(record.id);
  return { inboxId: record.id, queued: false, duplicate };
}
