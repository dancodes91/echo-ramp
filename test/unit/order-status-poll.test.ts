import { beforeEach, describe, expect, it, vi } from 'vitest';

const findByProviderOrderId = vi.fn();
const updateComplianceStatus = vi.fn();
const findById = vi.fn();
const dispatch = vi.fn();
const transition = vi.fn();
const getOrderStatus = vi.fn();
const enqueueOrderStatusCheck = vi.fn();
const isQueueProcessingEnabled = vi.fn(() => true);

vi.mock('../../src/db/repositories/orders.repo.js', () => ({
  ordersRepo: {
    findByProviderOrderId: (...args: unknown[]) => findByProviderOrderId(...args),
    updateComplianceStatus: (...args: unknown[]) => updateComplianceStatus(...args),
  },
}));

vi.mock('../../src/db/repositories/sessions.repo.js', () => ({
  sessionsRepo: {
    findById: (...args: unknown[]) => findById(...args),
  },
}));

vi.mock('../../src/services/webhook-dispatcher.service.js', () => ({
  webhookDispatcherService: {
    dispatch: (...args: unknown[]) => dispatch(...args),
  },
}));

vi.mock('../../src/services/session-state-machine.service.js', () => ({
  sessionStateMachine: {
    transition: (...args: unknown[]) => transition(...args),
  },
}));

vi.mock('../../src/adapters/index.js', () => ({
  getRoutingAdapter: () => ({
    getOrderStatus: (...args: unknown[]) => getOrderStatus(...args),
  }),
}));

vi.mock('../../src/adapters/routing.adapter.js', () => ({
  LydiamRoutingAdapter: {
    setOrderCleared: vi.fn(),
  },
}));

vi.mock('../../src/queue/order-status.js', () => ({
  enqueueOrderStatusCheck: (...args: unknown[]) => enqueueOrderStatusCheck(...args),
}));

vi.mock('../../src/queue/client.js', () => ({
  isQueueProcessingEnabled: () => isQueueProcessingEnabled(),
}));

import { processOrderStatusUpdate } from '../../src/queue/processors/order-status.processor.js';
import { ComplianceCheckpointStatus, OrderStatus } from '../../src/types/index.js';

describe('processOrderStatusUpdate polling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isQueueProcessingEnabled.mockReturnValue(true);
    findByProviderOrderId.mockResolvedValue({
      id: 'ord-1',
      sessionId: 'sess-1',
      providerOrderId: 'prov-1',
      complianceStatus: ComplianceCheckpointStatus.Pending,
      status: OrderStatus.CompliancePending,
      txHash: null,
    });
    findById.mockResolvedValue({ id: 'sess-1', integratorId: 'int-1' });
  });

  it('re-enqueues when compliance is still pending', async () => {
    getOrderStatus.mockResolvedValue({ status: 'open', complianceStatus: 'pending' });

    await processOrderStatusUpdate({ providerOrderId: 'prov-1', attempt: 2 });

    expect(enqueueOrderStatusCheck).toHaveBeenCalledWith('prov-1', 3);
    expect(updateComplianceStatus).not.toHaveBeenCalled();
  });

  it('clears compliance and does not re-enqueue', async () => {
    getOrderStatus.mockResolvedValue({ status: 'open', complianceStatus: 'cleared' });

    await processOrderStatusUpdate({ providerOrderId: 'prov-1', attempt: 1 });

    expect(updateComplianceStatus).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalled();
    expect(enqueueOrderStatusCheck).not.toHaveBeenCalled();
  });

  it('does not re-enqueue when queue processing is disabled', async () => {
    isQueueProcessingEnabled.mockReturnValue(false);
    getOrderStatus.mockResolvedValue({ status: 'open', complianceStatus: 'pending' });

    await processOrderStatusUpdate({ providerOrderId: 'prov-1', attempt: 1 });

    expect(enqueueOrderStatusCheck).not.toHaveBeenCalled();
  });
});
