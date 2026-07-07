import { getRoutingAdapter } from '../../adapters/index.js';
import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { ledgerService } from '../../services/ledger.service.js';
import {
  ComplianceCheckpointStatus,
  LedgerEventType,
  OrderStatus,
  SessionDirection,
} from '../../types/index.js';

export interface CryptoDepositInput {
  providerOrderId: string;
  txHash: string;
  source: 'client' | 'lydiam_webhook';
}

export class CryptoDepositError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'CryptoDepositError';
  }
}

export async function processCryptoDeposit(input: CryptoDepositInput): Promise<void> {
  const order = await ordersRepo.findByProviderOrderId(input.providerOrderId);
  if (!order || !order.providerOrderId) {
    throw new CryptoDepositError('order_not_found', 'Order not found for provider reference', 404);
  }

  const session = await sessionsRepo.findById(order.sessionId);
  if (!session || session.direction !== SessionDirection.OffRamp) {
    throw new CryptoDepositError(
      'invalid_direction',
      'Crypto deposit processing applies to off-ramp orders only',
      422,
    );
  }

  if (
    order.status !== OrderStatus.CompliancePending &&
    order.status !== OrderStatus.Submitted
  ) {
    throw new CryptoDepositError(
      'invalid_order_state',
      `Cannot record crypto deposit while order is ${order.status}`,
      409,
    );
  }

  if (order.txHash && order.txHash !== input.txHash) {
    throw new CryptoDepositError(
      'tx_hash_conflict',
      'Order already has a different transaction hash recorded',
      409,
    );
  }

  if (!order.txHash) {
    await ordersRepo.updateTxHash(order.id, input.txHash);

    await ledgerService.appendEvent({
      sessionId: order.sessionId,
      eventType: LedgerEventType.CryptoDeposit,
      asset: session.sourceAsset,
      amount: order.cryptoAmount,
      counterparty: 'lydiam',
      referenceId: input.txHash,
      metadata: {
        provider_order_id: order.providerOrderId,
        source: input.source,
        programme_deposit_address: order.programmeDepositAddress,
      },
    });
  }

  const routing = getRoutingAdapter();
  await routing.reportCryptoDeposit(order.providerOrderId, input.txHash);

  if (order.complianceStatus === ComplianceCheckpointStatus.Cleared) {
    await ordersRepo.updateComplianceStatus(
      order.id,
      ComplianceCheckpointStatus.Cleared,
      OrderStatus.Submitted,
    );
  }
}
