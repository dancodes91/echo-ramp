import { isTerminalMovementStatus } from '../../domain/movement-state.js';
import { isQueueProcessingEnabled, publishEvent } from '../client.js';
import { QUEUE_NAMES, type RailOrderPollJob } from '../types.js';
import { railOrdersRepo } from '../../db/repositories/rail-orders.repo.js';
import { railService } from '../../services/rail.service.js';

const MAX_ATTEMPTS = 40;
const BASE_DELAY_MS = 8_000;
const MAX_DELAY_MS = 5 * 60_000;

export async function processRailOrderPoll(job: RailOrderPollJob): Promise<void> {
  const current = await railOrdersRepo.findById(job.railOrderId);
  if (!current) {
    return;
  }
  const order = await railService.refreshOrder(current.id);
  if (isTerminalMovementStatus(order.status)) {
    return;
  }
  if (!isQueueProcessingEnabled()) {
    return;
  }
  const attempt = (job.attempt ?? 1) + 1;
  if (attempt > MAX_ATTEMPTS) {
    return;
  }
  const delay = Math.min(BASE_DELAY_MS * attempt, MAX_DELAY_MS);
  await publishEvent(
    QUEUE_NAMES.RAIL_ORDER_POLL,
    { railOrderId: job.railOrderId, attempt },
    { delay, jobId: `rail-order:${job.railOrderId}:${attempt}` },
  );
}
