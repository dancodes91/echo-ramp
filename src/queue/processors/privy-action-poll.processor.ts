import { isTerminalMovementStatus } from '../../domain/movement-state.js';
import { isQueueProcessingEnabled, publishEvent } from '../client.js';
import { QUEUE_NAMES, type PrivyActionPollJob } from '../types.js';
import { fiatService } from '../../services/fiat.service.js';

const MAX_ATTEMPTS = 40;
const BASE_DELAY_MS = 8_000;
const MAX_DELAY_MS = 5 * 60_000;

export async function processPrivyActionPoll(job: PrivyActionPollJob): Promise<void> {
  const action = await fiatService.refreshPayout(job.walletActionId);
  if (!action || isTerminalMovementStatus(action.status)) {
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
    QUEUE_NAMES.PRIVY_ACTION_POLL,
    { walletActionId: job.walletActionId, attempt },
    { delay, jobId: `privy-action:${job.walletActionId}:${attempt}` },
  );
}
