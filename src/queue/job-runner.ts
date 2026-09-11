import type { QueueName } from './types.js';

export async function runJobInline(queueName: QueueName, payload: unknown): Promise<void> {
  switch (queueName) {
    case 'webhook-delivery': {
      const { executeWebhookDelivery } = await import('./processors/webhook-delivery.processor.js');
      await executeWebhookDelivery((payload as { deliveryId: string }).deliveryId, {
        fastRetry: true,
      });
      break;
    }
    case 'bcb-deposit': {
      const { processBcbInbox } = await import('../services/bcb-webhook.service.js');
      await processBcbInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-sumsub': {
      const { processSumsubInbox } = await import('../services/sumsub-webhook.service.js');
      await processSumsubInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-privy': {
      const { processPrivyInbox } = await import('../services/privy-webhook.service.js');
      await processPrivyInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-honeycoin': {
      const { processHoneycoinInbox } = await import('../services/honeycoin-webhook.service.js');
      await processHoneycoinInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-avenia': {
      const { processAveniaInbox } = await import('../services/avenia-webhook.service.js');
      await processAveniaInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-onmeta': {
      const { processOnmetaInbox } = await import('../services/onmeta-webhook.service.js');
      await processOnmetaInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-bank-aggregator': {
      const { processBankAggregatorInbox } = await import(
        '../services/bank-aggregator-webhook.service.js'
      );
      await processBankAggregatorInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'inbound-lydiam': {
      const { processLydiamInbox } = await import('../services/lydiam-webhook.service.js');
      await processLydiamInbox((payload as { inboxId: string }).inboxId);
      break;
    }
    case 'order-status': {
      const { processOrderStatusUpdate } = await import('./processors/order-status.processor.js');
      await processOrderStatusUpdate(payload as { providerOrderId: string; attempt?: number });
      break;
    }
    case 'transfer-confirm': {
      const { processTransferConfirmationJob } = await import(
        './processors/transfer-confirm.processor.js'
      );
      await processTransferConfirmationJob(payload);
      break;
    }
    case 'evm-confirm': {
      const { processEvmConfirmationJob } = await import(
        './processors/evm-confirm.processor.js'
      );
      await processEvmConfirmationJob(
        payload as { chainTransactionId: string; attempt?: number },
      );
      break;
    }
    case 'privy-action-poll': {
      const { processPrivyActionPoll } = await import(
        './processors/privy-action-poll.processor.js'
      );
      await processPrivyActionPoll(
        payload as { walletActionId: string; attempt?: number },
      );
      break;
    }
    case 'rail-order-poll': {
      const { processRailOrderPoll } = await import(
        './processors/rail-order-poll.processor.js'
      );
      await processRailOrderPoll(
        payload as { railOrderId: string; attempt?: number },
      );
      break;
    }
    case 'rail-reconcile': {
      const { processRailReconcile } = await import(
        './processors/rail-reconcile.processor.js'
      );
      await processRailReconcile({
        triggeredBy: (payload as { triggeredBy?: 'schedule' | 'admin' }).triggeredBy ?? 'schedule',
      });
      break;
    }
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }
}

export async function runJob(queueName: QueueName, payload: unknown): Promise<void> {
  if (queueName === 'webhook-delivery') {
    const { attemptWebhookDelivery } = await import('./processors/webhook-delivery.processor.js');
    await attemptWebhookDelivery((payload as { deliveryId: string }).deliveryId);
    return;
  }

  await runJobInline(queueName, payload);
}
