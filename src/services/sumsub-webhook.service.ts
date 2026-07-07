import { getSumsubAdapter } from '../adapters/sumsub.adapter.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { ComplianceService, complianceService } from '../services/compliance.service.js';

export class SumsubWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'SumsubWebhookError';
  }
}

export async function processSumsubInbox(inboxId: string): Promise<boolean> {
  const inbox = await webhooksRepo.findById(inboxId);
  if (!inbox || inbox.processedAt || !inbox.signatureVerified) {
    return false;
  }

  const result = await complianceService.handleKycWebhook(inbox.payload);
  if (result.processed) {
    await webhooksRepo.markProcessed(inboxId);
  }
  return result.processed;
}

export async function handleSumsubWebhook(
  rawBody: string,
  payload: unknown,
  digest: string | undefined,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean; queued: boolean }> {
  const sumsub = getSumsubAdapter();
  const signatureVerified = sumsub.verifyWebhookSignature(rawBody, digest);
  const externalEventId = ComplianceService.extractSumsubEventId(payload);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    'sumsub',
    payload,
    signatureVerified,
    externalEventId,
  );

  if (!signatureVerified) {
    throw new SumsubWebhookError('invalid_signature', 'Invalid Sumsub webhook signature', 401);
  }

  if (duplicate) {
    return {
      inboxId: record.id,
      duplicate: true,
      processed: record.processedAt !== null,
      queued: false,
    };
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.INBOUND_SUMSUB, { inboxId: record.id });
    return { inboxId: record.id, duplicate: false, processed: false, queued: true };
  }

  const processed = await processSumsubInbox(record.id);
  return { inboxId: record.id, duplicate: false, processed, queued: false };
}
