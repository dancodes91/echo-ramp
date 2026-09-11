import { beforeEach, describe, expect, it, vi } from 'vitest';

const listOpenOrders = vi.fn();
const refreshOrder = vi.fn();
const listOpenActions = vi.fn();
const enqueueWalletActionPoll = vi.fn();
const auditRecord = vi.fn();
const enabled = vi.fn();

vi.mock('../../src/db/repositories/rail-orders.repo.js', () => ({
  railOrdersRepo: {
    listOpen: (...args: unknown[]) => listOpenOrders(...args),
  },
}));

vi.mock('../../src/db/repositories/wallet-actions.repo.js', () => ({
  walletActionsRepo: {
    listOpen: (...args: unknown[]) => listOpenActions(...args),
  },
}));

vi.mock('../../src/services/rail.service.js', () => ({
  railService: {
    refreshOrder: (...args: unknown[]) => refreshOrder(...args),
  },
}));

vi.mock('../../src/services/wallet-action-lifecycle.js', () => ({
  enqueueWalletActionPoll: (...args: unknown[]) => enqueueWalletActionPoll(...args),
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: {
    record: (...args: unknown[]) => auditRecord(...args),
  },
}));

vi.mock('../../src/adapters/registry.js', () => ({
  enabledProviders: () => enabled(),
}));

import { MovementStatus } from '../../src/types/index.js';
import { recordFailure, resetCircuitBreakers } from '../../src/lib/circuit-breaker.js';
import { reconcileService } from '../../src/services/reconcile.service.js';

describe('reconcile sweep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCircuitBreakers();
    enabled.mockReturnValue([{ id: 'honeycoin' }, { id: 'avenia' }]);
    listOpenActions.mockResolvedValue([]);
    auditRecord.mockResolvedValue(null);
  });

  it('refreshes open orders with GET and never creates', async () => {
    const honey = {
      id: 'ro-h',
      provider: 'honeycoin',
      status: MovementStatus.Pending,
      refundTxHash: null,
    };
    const avenia = {
      id: 'ro-a',
      provider: 'avenia',
      status: MovementStatus.Submitted,
      refundTxHash: null,
    };
    listOpenOrders.mockImplementation(async (provider: string) => {
      if (provider === 'honeycoin') return [honey];
      if (provider === 'avenia') return [avenia];
      return [];
    });
    refreshOrder.mockImplementation(async (id: string) => {
      if (id === 'ro-h') {
        return { ...honey, status: MovementStatus.Confirmed };
      }
      return avenia;
    });

    const result = await reconcileService.sweep();

    expect(refreshOrder).toHaveBeenCalledWith('ro-h');
    expect(refreshOrder).toHaveBeenCalledWith('ro-a');
    expect(refreshOrder).toHaveBeenCalledTimes(2);
    expect(result.scanned).toBe(2);
    expect(result.refreshed).toBe(2);
    expect(result.drifted).toBe(1);
    expect(result.errors).toBe(0);
  });

  it('skips a provider whose circuit is open without blocking the others', async () => {
    for (let i = 0; i < 5; i += 1) {
      recordFailure('honeycoin');
    }
    listOpenOrders.mockImplementation(async (provider: string) => {
      if (provider === 'honeycoin') {
        return [{ id: 'ro-h', status: MovementStatus.Pending, refundTxHash: null }];
      }
      return [{ id: 'ro-a', status: MovementStatus.Pending, refundTxHash: null }];
    });
    refreshOrder.mockResolvedValue({
      id: 'ro-a',
      status: MovementStatus.Pending,
      refundTxHash: null,
    });

    const result = await reconcileService.sweep();

    expect(refreshOrder).toHaveBeenCalledTimes(1);
    expect(refreshOrder).toHaveBeenCalledWith('ro-a');
    expect(result.skipped).toBe(1);
    expect(result.refreshed).toBe(1);
  });
});
