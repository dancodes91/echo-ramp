import { isTerminalMovementStatus } from '../../domain/movement-state.js';
import { isQueueProcessingEnabled, publishEvent } from '../client.js';
import { QUEUE_NAMES, type PrivyActionPollJob } from '../types.js';
import { walletActionsRepo } from '../../db/repositories/wallet-actions.repo.js';
import { fiatService } from '../../services/fiat.service.js';
import { swapService } from '../../services/swap.service.js';
import { walletTransferService } from '../../services/wallet-transfer.service.js';
import { earnService } from '../../services/earn.service.js';
import { WalletActionKind, type WalletAction } from '../../types/index.js';

const MAX_ATTEMPTS = 40;
const BASE_DELAY_MS = 8_000;
const MAX_DELAY_MS = 5 * 60_000;

async function refreshByKind(action: WalletAction): Promise<WalletAction | null> {
  switch (action.kind) {
    case WalletActionKind.FiatPayout:
      return fiatService.refreshPayout(action.id);
    case WalletActionKind.Swap:
      return swapService.refresh(action.id);
    case WalletActionKind.Transfer:
      return walletTransferService.refresh(action.id);
    case WalletActionKind.EarnDeposit:
    case WalletActionKind.EarnWithdraw:
    case WalletActionKind.IncentiveClaim:
      return earnService.refresh(action.id);
    default:
      return action;
  }
}

export async function processPrivyActionPoll(job: PrivyActionPollJob): Promise<void> {
  const current = await walletActionsRepo.findById(job.walletActionId);
  if (!current) {
    return;
  }
  const action = await refreshByKind(current);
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
