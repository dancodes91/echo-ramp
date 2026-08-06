import { config } from '../config/index.js';
import { isQueueProcessingEnabled, publishEvent } from './client.js';
import { QUEUE_NAMES } from './types.js';

/**
 * Enqueue (or inline) a provider order-status check.
 * When the queue is enabled, pending orders are re-polled with backoff until
 * cleared/rejected or ORDER_STATUS_MAX_ATTEMPTS is reached.
 */
export async function enqueueOrderStatusCheck(
  providerOrderId: string,
  attempt = 1,
): Promise<void> {
  if (!providerOrderId) {
    return;
  }

  const delay =
    attempt <= 1 || !isQueueProcessingEnabled()
      ? undefined
      : config.ORDER_STATUS_POLL_DELAY_MS;

  await publishEvent(
    QUEUE_NAMES.ORDER_STATUS,
    { providerOrderId, attempt },
    {
      delay,
      jobId: `order-status:${providerOrderId}:${attempt}`,
    },
  );
}
