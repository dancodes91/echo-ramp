import { ComplianceSubmissionStatus } from '../types/index.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { withClaimedInbox } from './webhook-inbox.js';
import { processCryptoDeposit } from '../queue/processors/crypto-deposit.processor.js';
import { processCryptoSent } from '../queue/processors/crypto-sent.processor.js';
import { ComplianceError, complianceService } from './compliance.service.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';

export function extractLydiamEventId(payload: {
  event_type?: string;
  submission_id?: string;
  external_ref?: string;
  provider_order_id?: string;
  tx_hash?: string;
}): string | null {
  if (payload.event_type === 'crypto_received' && payload.provider_order_id && payload.tx_hash) {
    return `crypto_received:${payload.provider_order_id}:${payload.tx_hash}`;
  }
  if (payload.event_type === 'crypto_sent' && payload.provider_order_id && payload.tx_hash) {
    return `crypto_sent:${payload.provider_order_id}:${payload.tx_hash}`;
  }
  if (payload.event_type === 'order_compliance_cleared' && payload.provider_order_id) {
    return `order_compliance_cleared:${payload.provider_order_id}`;
  }
  if (payload.event_type === 'compliance_submission_updated' && payload.external_ref) {
    return `compliance_submission_updated:${payload.external_ref}`;
  }
  return payload.event_type ?? null;
}

export async function processLydiamInbox(inboxId: string): Promise<void> {
  await withClaimedInbox(inboxId, async (inbox) => {
    const payload = inbox.payload as {
      event_type: string;
      submission_id?: string;
      external_ref?: string;
      provider_order_id?: string;
      status?: ComplianceSubmissionStatus;
      tx_hash?: string;
    };

    if (payload.event_type === 'crypto_sent') {
      if (!payload.provider_order_id || !payload.tx_hash) {
        throw new ComplianceError(
          'invalid_webhook',
          'crypto_sent requires provider_order_id and tx_hash',
          400,
        );
      }
      await processCryptoSent({
        providerOrderId: payload.provider_order_id,
        txHash: payload.tx_hash,
      });
      return;
    }

    if (payload.event_type === 'crypto_received') {
      if (!payload.provider_order_id || !payload.tx_hash) {
        throw new ComplianceError(
          'invalid_webhook',
          'crypto_received requires provider_order_id and tx_hash',
          400,
        );
      }
      await processCryptoDeposit({
        providerOrderId: payload.provider_order_id,
        txHash: payload.tx_hash,
        source: 'lydiam_webhook',
      });
      return;
    }

    await complianceService.handleLydiamComplianceWebhook(payload);
  });
}

export async function handleLydiamWebhook(payload: {
  event_type: string;
  submission_id?: string;
  external_ref?: string;
  provider_order_id?: string;
  status?: ComplianceSubmissionStatus;
  tx_hash?: string;
}): Promise<{ inboxId: string; duplicate: boolean; queued: boolean }> {
  const externalEventId = extractLydiamEventId(payload);
  const { record, duplicate } = await webhooksRepo.storeInbound(
    'lydiam',
    payload,
    true,
    externalEventId,
  );

  // Redeliveries of an event that previously failed mid-processing (processed_at
  // still null) must be retried, not swallowed by the dedupe.
  if (duplicate && record.processedAt) {
    return { inboxId: record.id, duplicate: true, queued: false };
  }

  if (isQueueProcessingEnabled()) {
    await publishEvent(QUEUE_NAMES.INBOUND_LYDIAM, { inboxId: record.id }, {
      jobId: `inbound-lydiam:${record.id}`,
    });
    return { inboxId: record.id, duplicate, queued: true };
  }

  await processLydiamInbox(record.id);
  return { inboxId: record.id, duplicate, queued: false };
}
