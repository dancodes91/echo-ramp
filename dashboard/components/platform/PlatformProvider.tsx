'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { createDevSession } from '@/lib/devApi';
import {
  listPlatformAccounts,
  switchPlatformAccount,
  type PlatformAccount,
} from '@/lib/platformApi';

const STORAGE_TOKEN = 'echo-platform-client-token';
const PLATFORM_USER = 'platform_ubo';

interface PlatformContextValue {
  token: string | null;
  accounts: PlatformAccount[];
  activeAccount: PlatformAccount | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  switchAccount: (accountId: string) => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used inside PlatformProvider');
  }
  return ctx;
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const ensureSession = useCallback(async (): Promise<string> => {
    const stored = typeof window !== 'undefined' ? sessionStorage.getItem(STORAGE_TOKEN) : null;
    if (stored) {
      return stored;
    }
    const created = await createDevSession({
      direction: 'wallet_to_wallet',
      amount: '100.00',
      currency: 'USD',
      integrator_user_id: PLATFORM_USER,
    });
    sessionStorage.setItem(STORAGE_TOKEN, created.client_token);
    return created.client_token;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextToken = await ensureSession();
      setToken(nextToken);
      const result = await listPlatformAccounts(nextToken);
      setAccounts(result.accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform session');
    } finally {
      setLoading(false);
    }
  }, [ensureSession]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const switchAccount = useCallback(
    async (accountId: string) => {
      if (!token) {
        return;
      }
      await switchPlatformAccount(token, accountId);
      await refresh();
    },
    [refresh, token],
  );

  const activeAccount = useMemo(
    () => accounts.find((account) => account.active) ?? accounts[0] ?? null,
    [accounts],
  );

  return (
    <PlatformContext.Provider
      value={{ token, accounts, activeAccount, loading, error, refresh, switchAccount }}
    >
      {children}
    </PlatformContext.Provider>
  );
}
