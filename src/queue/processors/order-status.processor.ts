import { getRoutingAdapter } from '../../adapters/index.js';
import { LydiamRoutingAdapter } from '../../adapters/routing.adapter.js';
import { config } from '../../config/index.js';
import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { isQueueProcessingEnabled } from '../client.js';
import { enqueueOrderStatusCheck } from '../order-status.js';
import { sessionStateMachine } from '../../services/session-state-machine.service.js';
import { webhookDispatcherService } from '../../services/webhook-dispatcher.service.js';
import {
  ComplianceCheckpointStatus,
  OrderStatus,
  SessionState,
} from '../../types/index.js';

export interface OrderStatusPayload {
  providerOrderId: string;
  attempt?: number;
}

function isTerminalCompliance(
  complianceStatus: ComplianceCheckpointStatus | string | undefined,
): boolean {
  return complianceStatus === 'cleared' || complianceStatus === 'rejected';
}

export async function processOrderStatusUpdate(payload: OrderStatusPayload): Promise<void> {
  const attempt = payload.attempt ?? 1;
  const order = await ordersRepo.findByProviderOrderId(payload.providerOrderId);
  if (!order || !order.providerOrderId) {
    return;
  }

  // Already past compliance gate — nothing to poll.
  if (
    order.complianceStatus === ComplianceCheckpointStatus.Cleared ||
    order.complianceStatus === ComplianceCheckpointStatus.Rejected ||
    order.status === OrderStatus.Failed ||
    order.status === OrderStatus.Filled ||
    order.status === OrderStatus.Settled
  ) {
    return;
  }

  const routing = getRoutingAdapter();
  const status = await routing.getOrderStatus(order.providerOrderId);
  const session = await sessionsRepo.findById(order.sessionId);

  if (status.complianceStatus === 'cleared') {
    await ordersRepo.updateComplianceStatus(
      order.id,
      ComplianceCheckpointStatus.Cleared,
      OrderStatus.Submitted,
    );

    if (session) {
      await webhookDispatcherService.dispatch(session.integratorId, {
        eventType: 'status_change',
        sessionId: session.id,
        data: {
          order_id: order.id,
          compliance_status: 'cleared',
          tx_hash: order.txHash,
        },
        timestamp: new Date(),
      });
    }
    return;
  }

  if (status.complianceStatus === 'rejected') {
    await ordersRepo.updateComplianceStatus(
      order.id,
      ComplianceCheckpointStatus.Rejected,
      OrderStatus.Failed,
    );
    await sessionStateMachine.transition(order.sessionId, SessionState.Failed, 'compliance_rejected');
    return;
  }

  // Still pending — schedule another poll when running on BullMQ.
  if (
    isQueueProcessingEnabled() &&
    !isTerminalCompliance(status.complianceStatus) &&
    attempt < config.ORDER_STATUS_MAX_ATTEMPTS
  ) {
    await enqueueOrderStatusCheck(payload.providerOrderId, attempt + 1);
  }
}

/** Test helper — simulate Lydiam clearing compliance for an order. */
export async function simulateComplianceCleared(providerOrderId: string): Promise<void> {
  LydiamRoutingAdapter.setOrderCleared(providerOrderId);
  await processOrderStatusUpdate({ providerOrderId });
}
