/**
 * Shared wallet-action status machine, ledger append and poll enqueue.
 *
 * Fiat, swap, transfer and Earn all persist the same table. Repeating the
 * transition + once-only ledger write in each service is how amounts get
 * double-counted.
 */
import { formatMoney, type Money } from '../domain/money.js';
import {
  assertCanTransitionMovement,
  canTransitionMovement,
  isRedundantMovementTransition,
  isTerminalMovementStatus,
  type MovementTransitionReason,
} from '../domain/movement-state.js';
import { ledgerRepo } from '../db/repositories/ledger.repo.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { LedgerEventType, MovementStatus, WalletAction, WalletActionKind } from '../types/index.js';
import { ledgerService } from './ledger.service.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';

export interface WalletActionView {
  readonly id: string;
  readonly kind: WalletActionKind;
  readonly status: MovementStatus;
  readonly providerStatus: string | null;
  readonly amount: string | null;
  readonly asset: string | null;
  readonly decimals: number | null;
  readonly targetAmount: string | null;
  readonly targetAsset: string | null;
  readonly targetDecimals: number | null;
  readonly targetChain: string | null;
  readonly chain: string | null;
  readonly txHash: string | null;
  readonly failureReason: string | null;
  readonly retryable: boolean;
  readonly expiresAt: string | null;
  readonly createdAt: Date;
  readonly confirmedAt: Date | null;
}

export function toWalletActionView(action: WalletAction): WalletActionView {
  const expiresAt = action.metadata.expires_at;
  return {
    id: action.id,
    kind: action.kind,
    status: action.status,
    providerStatus: action.providerStatus,
    amount: action.amount ? formatMoney(action.amount) : null,
    asset: action.amount?.asset ?? null,
    decimals: action.amount?.decimals ?? null,
    targetAmount: action.targetAmount ? formatMoney(action.targetAmount) : null,
    targetAsset: action.targetAmount?.asset ?? null,
    targetDecimals: action.targetAmount?.decimals ?? null,
    targetChain: action.targetChain,
    chain: action.chain,
    txHash: action.txHash,
    failureReason: action.failureReason,
    retryable: action.metadata.retryable === true,
    expiresAt: typeof expiresAt === 'string' ? expiresAt : null,
    createdAt: action.createdAt,
    confirmedAt: action.confirmedAt,
  };
}

function planTransition(from: MovementStatus, to: MovementStatus): MovementStatus[] {
  if (isRedundantMovementTransition(from, to)) {
    return [];
  }
  if (canTransitionMovement(from, to)) {
    return [to];
  }
  if (
    canTransitionMovement(from, MovementStatus.Pending) &&
    canTransitionMovement(MovementStatus.Pending, to)
  ) {
    return [MovementStatus.Pending, to];
  }
  if (
    canTransitionMovement(from, MovementStatus.Submitted) &&
    canTransitionMovement(MovementStatus.Submitted, to)
  ) {
    return [MovementStatus.Submitted, to];
  }
  assertCanTransitionMovement(from, to, 'reconciliation');
  return [to];
}

function ledgerTypeFor(kind: WalletActionKind): LedgerEventType {
  switch (kind) {
    case WalletActionKind.Transfer:
      return LedgerEventType.CryptoWithdrawal;
    case WalletActionKind.IncentiveClaim:
      return LedgerEventType.CryptoDeposit;
    default:
      return LedgerEventType.InternalTransfer;
  }
}

export async function applyWalletActionStatus(
  action: WalletAction,
  input: {
    target: MovementStatus;
    reason: MovementTransitionReason;
    providerStatus: string;
    providerActionId?: string | null;
    amount?: Money | null;
    targetAmount?: Money | null;
    txHash?: string | null;
    failureReason?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<WalletAction> {
  const steps = planTransition(action.status, input.target);
  let current = action;
  for (const status of steps) {
    const reason = status === input.target ? input.reason : 'provider_accepted';
    assertCanTransitionMovement(current.status, status, reason);
    current = await walletActionsRepo.update({
      id: current.id,
      providerActionId: input.providerActionId,
      status,
      providerStatus: input.providerStatus,
      amount: input.amount ?? current.amount,
      targetAmount: input.targetAmount ?? current.targetAmount,
      txHash: input.txHash ?? current.txHash,
      failureReason:
        status === MovementStatus.Failed
          ? input.failureReason ?? current.failureReason ?? 'provider_failed'
          : null,
      metadata: input.metadata,
      submittedAt:
        status === MovementStatus.Submitted || status === MovementStatus.Pending
          ? current.submittedAt ?? new Date()
          : current.submittedAt,
      confirmedAt: status === MovementStatus.Confirmed ? new Date() : current.confirmedAt,
    });
  }

  if (current.status === MovementStatus.Confirmed) {
    await appendWalletActionLedger(current);
  }
  return current;
}

export async function appendWalletActionLedger(action: WalletAction): Promise<void> {
  if (await ledgerRepo.findByWalletActionId(action.id)) {
    return;
  }
  const amount = action.amount;
  if (!amount) {
    return;
  }
  try {
    await ledgerService.appendEvent({
      eventType: ledgerTypeFor(action.kind),
      asset: amount.asset,
      amount: formatMoney(amount),
      amountBase: amount.base,
      amountDecimals: amount.decimals,
      counterparty: action.provider,
      referenceId: action.providerActionId ?? action.id,
      accountId: action.accountId,
      userId: action.userId,
      walletActionId: action.id,
      txHash: action.txHash,
      status: 'completed',
      metadata: { kind: action.kind },
    });
  } catch (error) {
    if (await ledgerRepo.findByWalletActionId(action.id)) {
      return;
    }
    throw error;
  }
}

export async function enqueueWalletActionPoll(action: WalletAction): Promise<void> {
  if (!isQueueProcessingEnabled() || isTerminalMovementStatus(action.status)) {
    return;
  }
  await publishEvent(
    QUEUE_NAMES.PRIVY_ACTION_POLL,
    { walletActionId: action.id, attempt: 1 },
    { delay: 8_000, jobId: `privy-action:${action.id}:1` },
  );
}
