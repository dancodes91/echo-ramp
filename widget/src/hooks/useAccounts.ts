import { useCallback, useEffect, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import type { AccountSummary } from '../types.js';

export function useAccounts(api: ApiClient | null) {
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!api) {
      return [];
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.listAccounts();
      setAccounts(result.accounts);
      return result.accounts;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load accounts');
      return [];
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { accounts, loading, error, refresh };
}
