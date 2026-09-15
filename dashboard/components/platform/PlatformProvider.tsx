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

import { PlatformLogin } from '@/components/platform/PlatformLogin';
import {
  canMoveMoney,
  exchangePrivyForPlatform,
  getPlatformSession,
  listPlatformAccounts,
  switchPlatformAuthAccount,
  type PlatformAccount,
  type PlatformSession,
} from '@/lib/platformApi';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';

const STORAGE_TOKEN = 'echo-platform-token';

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
  signOut: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

function readStoredToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage.getItem(STORAGE_TOKEN);
}

function writeStoredToken(token: string | null): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (token) {
    window.localStorage.setItem(STORAGE_TOKEN, token);
  } else {
    window.localStorage.removeItem(STORAGE_TOKEN);
  }
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  if (!isPrivyConfigured()) {
    return (
      <PlatformContext.Provider
        value={{
          token: null,
          accounts: [],
          activeAccount: null,
          session: null,
          loading: false,
          error: null,
          canMoveMoney: false,
          refresh: async () => undefined,
          switchAccount: async () => undefined,
          signOut: async () => undefined,
        }}
      >
        <PlatformLogin
          ready
          configured={false}
          busy={false}
          error={null}
          onLogin={() => undefined}
        />
      </PlatformContext.Provider>
    );
  }

  return <AuthenticatedPlatformProvider>{children}</AuthenticatedPlatformProvider>;
}

function AuthenticatedPlatformProvider({ children }: { children: ReactNode }) {
  const { ready, authenticated, getAccessToken, login, logout } = useEchoPrivyWallet();
  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [session, setSession] = useState<PlatformSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyLogin, setBusyLogin] = useState(false);

  const applyToken = useCallback(async (nextToken: string) => {
    writeStoredToken(nextToken);
    setToken(nextToken);
    const [accountResult, sessionResult] = await Promise.all([
      listPlatformAccounts(nextToken),
      getPlatformSession(nextToken),
    ]);
    setAccounts(accountResult.accounts);
    setSession(sessionResult);
  }, []);

  const exchange = useCallback(async () => {
    const privyToken = await getAccessToken();
    if (!privyToken) {
      throw new Error('Privy did not return an access token');
    }
    const exchanged = await exchangePrivyForPlatform(privyToken);
    await applyToken(exchanged.token);
  }, [applyToken, getAccessToken]);

  const refresh = useCallback(async () => {
    if (!authenticated) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const stored = readStoredToken();
      if (stored) {
        try {
          await applyToken(stored);
          return;
        } catch {
          writeStoredToken(null);
        }
      }
      await exchange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open a platform session');
      writeStoredToken(null);
      setToken(null);
      setSession(null);
      setAccounts([]);
    } finally {
      setLoading(false);
    }
  }, [applyToken, authenticated, exchange]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    if (!authenticated) {
      writeStoredToken(null);
      setToken(null);
      setSession(null);
      setAccounts([]);
      setLoading(false);
      return;
    }
    void refresh();
  }, [authenticated, ready, refresh]);

  const switchAccount = useCallback(
    async (accountId: string) => {
      if (!token) {
        return;
      }
      const switched = await switchPlatformAuthAccount(token, accountId);
      await applyToken(switched.token);
    },
    [applyToken, token],
  );

  const signOut = useCallback(async () => {
    writeStoredToken(null);
    setToken(null);
    setSession(null);
    setAccounts([]);
    await logout();
  }, [logout]);

  const onLogin = useCallback(async () => {
    setBusyLogin(true);
    setError(null);
    try {
      await login();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Privy login failed');
    } finally {
      setBusyLogin(false);
    }
  }, [login]);

  const activeAccount = useMemo(
    () => accounts.find((account) => account.active) ?? accounts[0] ?? null,
    [accounts],
  );

  const value = useMemo(
    () => ({
      token,
      accounts,
      activeAccount,
      session,
      loading,
      error,
      canMoveMoney: canMoveMoney(activeAccount?.role, activeAccount?.status),
      refresh,
      switchAccount,
      signOut,
    }),
    [accounts, activeAccount, error, loading, refresh, session, signOut, switchAccount, token],
  );

  if (!ready || (authenticated && loading && !session)) {
    return (
      <PlatformContext.Provider value={value}>
        <PlatformLogin
          ready={ready}
          configured
          busy
          error={error}
          onLogin={() => undefined}
        />
      </PlatformContext.Provider>
    );
  }

  if (!authenticated || !token || !session) {
    return (
      <PlatformContext.Provider value={value}>
        <PlatformLogin
          ready={ready}
          configured
          busy={busyLogin}
          error={error}
          onLogin={() => void onLogin()}
        />
      </PlatformContext.Provider>
    );
  }

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
}

export function usePlatform(): PlatformContextValue {
  const value = useContext(PlatformContext);
  if (!value) {
    throw new Error('usePlatform must be used within PlatformProvider');
  }
  return value;
}
