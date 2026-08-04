import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { walletsRepo } from '../../db/repositories/wallets.repo.js';
import { ledgerService } from '../../services/ledger.service.js';
import { sessionStateMachine } from '../../services/session-state-machine.service.js';
import { webhookDispatcherService } from '../../services/webhook-dispatcher.service.js';
import {
  ComplianceCheckpointStatus,
  LedgerEventType,
  OrderStatus,
  SessionDirection,
  SessionState,
} from '../../types/index.js';

export class CryptoSentError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'CryptoSentError';
  }
}

export interface CryptoSentInput {
  providerOrderId: string;
  txHash: string;
}

export async function processCryptoSent(input: CryptoSentInput): Promise<void> {
  const order = await ordersRepo.findByProviderOrderId(input.providerOrderId);
  if (!order || !order.providerOrderId) {
    throw new CryptoSentError('order_not_found', 'Order not found for provider reference', 404);
  }

  const session = await sessionsRepo.findById(order.sessionId);
  if (!session || session.direction !== SessionDirection.OnRamp) {
    throw new CryptoSentError(
      'invalid_direction',
      'Crypto outbound confirmation applies to on-ramp orders only',
      422,
    );
  }

  if (order.status === OrderStatus.Filled || order.status === OrderStatus.Settled) {
    return;
  }

  if (order.complianceStatus !== ComplianceCheckpointStatus.Cleared) {
    throw new CryptoSentError(
      'compliance_not_cleared',
      'Crypto cannot be sent until compliance is cleared',
      409,
    );
  }

  await ordersRepo.updateTxHash(order.id, input.txHash);
  await ordersRepo.updateComplianceStatus(
    order.id,
    ComplianceCheckpointStatus.Cleared,
    OrderStatus.Filled,
  );

  const wallet = order.userWalletId ? await walletsRepo.findById(order.userWalletId) : null;

  await ledgerService.appendEvent({
    sessionId: session.id,
    eventType: LedgerEventType.CryptoWithdrawal,
    asset: session.targetAsset,
    amount: order.cryptoAmount,
    counterparty: 'lydiam',
    referenceId: input.txHash,
    metadata: {
      provider_order_id: order.providerOrderId,
      destination_wallet: wallet?.address ?? null,
      direction: 'outbound',
    },
  });

  await ledgerService.appendEvent({
    sessionId: session.id,
    eventType: LedgerEventType.OnRamp,
    asset: session.targetAsset,
    amount: order.cryptoAmount,
    counterparty: 'lydiam',
    referenceId: order.id,
    metadata: {
      tx_hash: input.txHash,
      fiat_amount: order.fiatAmount,
      provider_order_id: order.providerOrderId,
    },
  });

  if (session.state === SessionState.FundingPending) {
    await sessionStateMachine.transition(session.id, SessionState.Settling, 'order_filled', {
      metadata: { tx_hash: input.txHash },
    });
  }

  const current = await sessionsRepo.findById(session.id);
  if (current?.state === SessionState.Settling) {
    await sessionStateMachine.transition(session.id, SessionState.Completed, 'crypto_sent', {
      metadata: { tx_hash: input.txHash },
    });
  }

  await ordersRepo.markSettled(order.id);

  await webhookDispatcherService.dispatch(session.integratorId, {
    eventType: 'completed',
    sessionId: session.id,
    data: {
      order_id: order.id,
      tx_hash: input.txHash,
      crypto_amount: order.cryptoAmount,
      fiat_amount: order.fiatAmount,
    },
    timestamp: new Date(),
  });
}
