import { getRoutingAdapter } from '../../adapters/index.js';
import { getXrplMonitorAdapter } from '../../adapters/xrpl-monitor.adapter.js';
import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { walletsRepo } from '../../db/repositories/wallets.repo.js';
import { tryResolveRlusdNetworkConfig } from '../../lib/xrpl-rlusd.js';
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
    public readonly retryable = false,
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

  // Idempotent: same hash already recorded — skip verify/ledger/report.
  if (order.txHash && order.txHash === input.txHash) {
    return;
  }

  const wallet = order.userWalletId
    ? await walletsRepo.findById(order.userWalletId)
    : await walletsRepo.findPrimaryByAccountId(session.accountId);

  if (!wallet) {
    throw new CryptoDepositError('wallet_required', 'A registered wallet is required', 422);
  }

  if (!order.programmeDepositAddress) {
    throw new CryptoDepositError(
      'deposit_address_missing',
      'Order has no programme deposit address',
      422,
    );
  }

  const resolved = tryResolveRlusdNetworkConfig();
  const currency = resolved.ok ? resolved.config.currency : null;
  const issuer = resolved.ok ? resolved.config.issuer : null;

  const meta = session.metadata ?? {};
  const destinationTag =
    typeof meta.destination_tag === 'number'
      ? meta.destination_tag
      : typeof meta.destinationTag === 'number'
        ? meta.destinationTag
        : null;

  const monitor = getXrplMonitorAdapter();
  const verification = await monitor.verifyPayment({
    txHash: input.txHash,
    sourceAddress: wallet.address,
    destinationAddress: order.programmeDepositAddress,
    amount: order.cryptoAmount,
    currency,
    issuer,
    destinationTag,
  });

  if (!verification.valid) {
    throw new CryptoDepositError(
      verification.reason ?? 'transaction_invalid',
      verification.retryable
        ? 'Transaction is not yet validated on XRPL — try again shortly'
        : `On-chain verification failed: ${verification.reason ?? 'invalid'}`,
      verification.retryable ? 409 : 422,
      verification.retryable ?? false,
    );
  }

  await ordersRepo.updateTxHash(order.id, input.txHash);

  await ledgerService.appendEvent({
    sessionId: order.sessionId,
    eventType: LedgerEventType.CryptoDeposit,
    asset: session.sourceAsset,
    amount: order.cryptoAmount,
    counterparty: 'lydiam',
    referenceId: input.txHash,
    orderId: order.id,
    txHash: input.txHash,
    metadata: {
      provider_order_id: order.providerOrderId,
      source: input.source,
      programme_deposit_address: order.programmeDepositAddress,
      currency,
      issuer,
    },
  });

  const routing = getRoutingAdapter();
  await routing.reportCryptoDeposit(order.providerOrderId, input.txHash);

  if (order.complianceStatus === ComplianceCheckpointStatus.Cleared) {
    await ordersRepo.updateComplianceStatus(
      order.id,
      ComplianceCheckpointStatus.Cleared,
      OrderStatus.Submitted,
    );
  }

  const { enqueueOrderStatusCheck } = await import('../order-status.js');
  await enqueueOrderStatusCheck(order.providerOrderId);
}
