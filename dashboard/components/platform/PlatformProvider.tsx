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
  canMoveMoney,
  getPlatformSession,
  listPlatformAccounts,
  switchPlatformAccount,
  type PlatformAccount,
  type PlatformSession,
} from '@/lib/platformApi';

const STORAGE_TOKEN = 'echo-platform-client-token';
const PLATFORM_USER = 'platform_ubo';

interface PlatformContextValue {
  token: string | null;
  accounts: PlatformAccount[];
  activeAccount: PlatformAccount | null;
  session: PlatformSession | null;
  loading: boolean;
  error: string | null;
  canMoveMoney: boolean;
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
  const [session, setSession] = useState<PlatformSession | null>(null);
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
      const [accountResult, sessionResult] = await Promise.all([
        listPlatformAccounts(nextToken),
        getPlatformSession(nextToken),
      ]);
      setAccounts(accountResult.accounts);
      setSession(sessionResult);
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
      const next = await switchPlatformAccount(token, accountId);
      setSession(next);
      const accountResult = await listPlatformAccounts(token);
      setAccounts(accountResult.accounts);
    },
    [token],
  );

  const activeAccount = useMemo(
    () => accounts.find((account) => account.active) ?? accounts[0] ?? null,
    [accounts],
  );

  return (
    <PlatformContext.Provider
      value={{
        token,
        accounts,
        activeAccount,
        session,
        loading,
        error,
        canMoveMoney: canMoveMoney(activeAccount?.role, activeAccount?.status),
        refresh,
        switchAccount,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}
