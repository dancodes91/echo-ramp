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
  const claimed = await webhooksRepo.claimForProcessing(inboxId);
  if (!claimed) {
    return false;
  }

  try {
    const result = await complianceService.handleKycWebhook(claimed.payload);
    if (!result.processed) {
      // Not an event we act on (yet) — leave it retryable, as before.
      await webhooksRepo.releaseClaim(inboxId);
    }
    return result.processed;
  } catch (err) {
    await webhooksRepo.releaseClaim(inboxId);
    throw err;
  }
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

  // Only swallow duplicates that were fully processed; redeliveries of an event
  // that previously failed mid-processing must be retried.
  if (duplicate && record.processedAt) {
    return {
      inboxId: record.id,
      duplicate: true,
      processed: true,
      queued: false,
    };
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.INBOUND_SUMSUB, { inboxId: record.id }, {
      jobId: `inbound-sumsub:${record.id}`,
    });
    return { inboxId: record.id, duplicate, processed: false, queued: true };
  }

  const processed = await processSumsubInbox(record.id);
  return { inboxId: record.id, duplicate, processed, queued: false };
}
