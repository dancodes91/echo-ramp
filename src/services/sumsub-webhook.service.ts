import { getSumsubAdapter } from '../adapters/sumsub.adapter.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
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

export async function handleSumsubWebhook(
  rawBody: string,
  payload: unknown,
  digest: string | undefined,
): Promise<{ inboxId: string; duplicate: boolean; processed: boolean }> {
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
    return { inboxId: record.id, duplicate: true, processed: record.processedAt !== null };
  }

  const result = await complianceService.handleKycWebhook(payload);
  if (result.processed) {
    await webhooksRepo.markProcessed(record.id);
  }

  return { inboxId: record.id, duplicate: false, processed: result.processed };
}
