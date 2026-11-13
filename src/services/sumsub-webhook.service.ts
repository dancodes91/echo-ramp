import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import { businessKybService } from './business-kyb.service.js';
import { complianceService } from './compliance.service.js';
import { identityCaptureService } from './identity-capture.service.js';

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
    const event = identityCaptureService.parseNormalizedWebhook(claimed.payload);
    const recorded = await identityCaptureService.recordWebhook(event);
    const result =
      recorded.subjectType === 'business'
        ? await businessKybService.handleIdentityWebhook(recorded)
        : await complianceService.handleIdentityWebhook(recorded);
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
  digestAlgorithm?: string,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean; queued: boolean }> {
  const signatureVerified = identityCaptureService.verifyWebhook(
    'sumsub',
    rawBody,
    digest,
    digestAlgorithm,
  );

  if (!signatureVerified) {
    throw new SumsubWebhookError('invalid_signature', 'Invalid Sumsub webhook signature', 401);
  }

  const event = identityCaptureService.normalizeWebhook('sumsub', payload);
  const { record, duplicate } = await webhooksRepo.storeInbound(
    'sumsub',
    event,
    true,
    event.externalEventId,
  );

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
