import { useEffect, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import type { RailOrder } from '../api/rails-types.js';

const INTERVAL_MS = 4000;

export function useRailOrderPoll(
  api: ApiClient,
  accountId: string,
  order: RailOrder | null,
): RailOrder | null {
  const [current, setCurrent] = useState<RailOrder | null>(order);

  useEffect(() => {
    setCurrent(order);
  }, [order]);

  useEffect(() => {
    if (!order) {
      return;
    }
    const terminal = ['completed', 'failed', 'cancelled', 'expired', 'settled'].includes(
      order.status.toLowerCase(),
    );
    if (terminal) {
      return;
    }
    const tick = async () => {
      try {
        const next = await api.getRailOrder(accountId, order.id);
        setCurrent(next);
      } catch {
        // Keep the last known order; the next poll retries.
      }
    };
    const id = window.setInterval(() => {
      void tick();
    }, INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [api, accountId, order]);

  return current;
}
