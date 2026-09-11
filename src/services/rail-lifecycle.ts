/**
 * Shared rail-order status machine, ledger append and poll enqueue.
 *
 * Honeycoin (and later Avenia/OnMeta) persist the same tables. Repeating the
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
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { LedgerEventType, MovementDirection, MovementStatus, type RailOrder } from '../types/index.js';
import { ledgerService } from './ledger.service.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';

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

function ledgerTypeFor(direction: MovementDirection): LedgerEventType {
  return direction === MovementDirection.FiatToCrypto
    ? LedgerEventType.OnRamp
    : LedgerEventType.OffRamp;
}

export async function applyRailOrderStatus(
  order: RailOrder,
  input: {
    target: MovementStatus;
    reason: MovementTransitionReason;
    providerStatus: string;
    providerRef?: string | null;
    instructions?: Record<string, unknown>;
    instructionsExpireAt?: Date | null;
    refundTxHash?: string | null;
    txHash?: string | null;
    failureReason?: string | null;
    webhookInboxId?: string | null;
    metadata?: Record<string, unknown>;
    settledAmount?: Money | null;
  },
): Promise<RailOrder> {
  const steps = planTransition(order.status, input.target);
  let current = order;
  for (const status of steps) {
    const fromStatus = current.status;
    const reason = status === input.target ? input.reason : 'provider_accepted';
    assertCanTransitionMovement(fromStatus, status, reason);
    current = await railOrdersRepo.update({
      id: current.id,
      providerRef: input.providerRef,
      status,
      providerStatus: input.providerStatus,
      instructions: input.instructions,
      instructionsExpireAt: input.instructionsExpireAt,
      refundTxHash: input.refundTxHash,
      failureReason:
        status === MovementStatus.Failed
          ? input.failureReason ?? current.failureReason ?? 'provider_failed'
          : current.failureReason,
      submittedAt:
        status === MovementStatus.Submitted || status === MovementStatus.Pending
          ? current.submittedAt ?? new Date()
          : current.submittedAt,
      confirmedAt: status === MovementStatus.Confirmed ? new Date() : current.confirmedAt,
      failedAt:
        status === MovementStatus.Failed || status === MovementStatus.Expired
          ? new Date()
          : current.failedAt,
    });
    await railOrdersRepo.appendEvent({
      railOrderId: current.id,
      fromStatus,
      toStatus: status,
      reason,
      providerStatus: input.providerStatus,
      webhookInboxId: input.webhookInboxId,
      metadata: {
        ...input.metadata,
        ...(input.txHash ? { tx_hash: input.txHash } : {}),
      },
    });
  }

  if (current.status === MovementStatus.Confirmed) {
    await appendRailOrderLedger(current, input.settledAmount, input.txHash);
  }
  return current;
}

export async function appendRailOrderLedger(
  order: RailOrder,
  settledAmount?: Money | null,
  txHash?: string | null,
): Promise<void> {
  if (await ledgerRepo.findByRailOrderId(order.id)) {
    return;
  }
  const amount = settledAmount ?? order.crypto;
  try {
    await ledgerService.appendEvent({
      eventType: ledgerTypeFor(order.direction),
      asset: amount.asset,
      amount: formatMoney(amount),
      amountBase: amount.base,
      amountDecimals: amount.decimals,
      counterparty: order.provider,
      referenceId: order.providerRef ?? order.externalReference,
      accountId: order.accountId,
      userId: order.userId,
      railOrderId: order.id,
      txHash: txHash ?? null,
      status: 'completed',
      metadata: { direction: order.direction, corridor: order.corridor },
    });
  } catch (error) {
    if (await ledgerRepo.findByRailOrderId(order.id)) {
      return;
    }
    throw error;
  }
}

export async function enqueueRailOrderPoll(order: RailOrder): Promise<void> {
  if (!isQueueProcessingEnabled() || isTerminalMovementStatus(order.status)) {
    return;
  }
  await publishEvent(
    QUEUE_NAMES.RAIL_ORDER_POLL,
    { railOrderId: order.id, attempt: 1 },
    { delay: 8_000, jobId: `rail-order:${order.id}:1` },
  );
}
