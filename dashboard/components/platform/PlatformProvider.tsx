'use client';

import { usePasswordless } from 'amazon-cognito-passwordless-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { useCognitoBootstrap } from '@/components/platform/CognitoAuthBootstrap';
import { exchangeCognitoSession, logoutClientSession } from '@/lib/authApi';
import { createDevSession } from '@/lib/devApi';
import {
  canMoveMoney,
  getPlatformSession,
  listPlatformAccounts,
  switchPlatformAccount,
  type PlatformAccount,
  type PlatformSession,
} from '@/lib/platformApi';

export const STORAGE_TOKEN = 'echo-platform-client-token';
const PLATFORM_STUB_USER = 'platform_ubo';

interface PlatformContextValue {
  token: string | null;
  accounts: PlatformAccount[];
  activeAccount: PlatformAccount | null;
  session: PlatformSession | null;
  loading: boolean;
  error: string | null;
  canMoveMoney: boolean;
  cognitoConfigured: boolean;
  refresh: () => Promise<void>;
  switchAccount: (accountId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used inside PlatformProvider');
  }
  return ctx;
}

function extractIdToken(tokens: unknown, tokensParsed: unknown): string | null {
  if (tokens && typeof tokens === 'object' && 'idToken' in tokens) {
    const raw = (tokens as { idToken?: unknown }).idToken;
    if (typeof raw === 'string' && raw) {
      return raw;
    }
  }
  if (tokensParsed && typeof tokensParsed === 'object' && 'idToken' in tokensParsed) {
    const parsed = (tokensParsed as { idToken?: { raw?: unknown } }).idToken;
    if (parsed && typeof parsed === 'object' && typeof parsed.raw === 'string' && parsed.raw) {
      return parsed.raw;
    }
  }
  return null;
}

function StubPlatformProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthPage = pathname === '/platform/auth' || pathname?.startsWith('/platform/auth/');

  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [session, setSession] = useState<PlatformSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWithToken = useCallback(async (nextToken: string) => {
    setToken(nextToken);
    const [accountResult, sessionResult] = await Promise.all([
      listPlatformAccounts(nextToken),
      getPlatformSession(nextToken),
    ]);
    setAccounts(accountResult.accounts);
    setSession(sessionResult);
  }, []);

  const ensureStubSession = useCallback(async (): Promise<string> => {
    const stored = typeof window !== 'undefined' ? sessionStorage.getItem(STORAGE_TOKEN) : null;
    if (stored) {
      return stored;
    }
    const created = await createDevSession({
      direction: 'wallet_to_wallet',
      amount: '100.00',
      currency: 'USD',
      integrator_user_id: PLATFORM_STUB_USER,
    });
    sessionStorage.setItem(STORAGE_TOKEN, created.client_token);
    return created.client_token;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextToken = await ensureStubSession();
      await loadWithToken(nextToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform session');
    } finally {
      setLoading(false);
    }
  }, [ensureStubSession, loadWithToken]);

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

  const logout = useCallback(async () => {
    const current = token ?? sessionStorage.getItem(STORAGE_TOKEN);
    if (current) {
      try {
        await logoutClientSession(current);
      } catch {
        // best-effort
      }
    }
    sessionStorage.removeItem(STORAGE_TOKEN);
    setToken(null);
    setAccounts([]);
    setSession(null);
    router.replace('/platform/auth');
  }, [router, token]);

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
        loading: isAuthPage ? false : loading,
        error: isAuthPage ? null : error,
        canMoveMoney: canMoveMoney(activeAccount?.role, activeAccount?.status),
        cognitoConfigured: false,
        refresh,
        switchAccount,
        logout,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}

function CognitoPlatformProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthPage = pathname === '/platform/auth' || pathname?.startsWith('/platform/auth/');
  const { signInStatus, tokens, tokensParsed, signOut } = usePasswordless();

  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [session, setSession] = useState<PlatformSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWithToken = useCallback(async (nextToken: string) => {
    setToken(nextToken);
    const [accountResult, sessionResult] = await Promise.all([
      listPlatformAccounts(nextToken),
      getPlatformSession(nextToken),
    ]);
    setAccounts(accountResult.accounts);
    setSession(sessionResult);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (signInStatus === 'CHECKING' || signInStatus === 'REFRESHING' || !signInStatus) {
        // Keep loading true while Cognito resolves.
        return;
      }

      if (signInStatus !== 'SIGNED_IN') {
        sessionStorage.removeItem(STORAGE_TOKEN);
        setToken(null);
        setAccounts([]);
        setSession(null);
        setLoading(false);
        if (!isAuthPage) {
          router.replace('/platform/auth');
        }
        return;
      }

      const idToken = extractIdToken(tokens, tokensParsed);
      if (!idToken) {
        setError('Signed in but Cognito ID token is missing');
        setLoading(false);
        return;
      }

      const exchanged = await exchangeCognitoSession(idToken);
      sessionStorage.setItem(STORAGE_TOKEN, exchanged.client_token);
      await loadWithToken(exchanged.client_token);
      setLoading(false);

      if (isAuthPage) {
        router.replace('/platform');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform session');
      sessionStorage.removeItem(STORAGE_TOKEN);
      setLoading(false);
    }
  }, [isAuthPage, loadWithToken, router, signInStatus, tokens, tokensParsed]);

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

  const logout = useCallback(async () => {
    const current = token ?? sessionStorage.getItem(STORAGE_TOKEN);
    if (current) {
      try {
        await logoutClientSession(current);
      } catch {
        // best-effort
      }
    }
    sessionStorage.removeItem(STORAGE_TOKEN);
    setToken(null);
    setAccounts([]);
    setSession(null);
    try {
      await Promise.resolve(signOut());
    } catch {
      // ignore
    }
    router.replace('/platform/auth');
  }, [router, signOut, token]);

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
        loading: isAuthPage ? false : loading,
        error: isAuthPage ? null : error,
        canMoveMoney: canMoveMoney(activeAccount?.role, activeAccount?.status),
        cognitoConfigured: true,
        refresh,
        switchAccount,
        logout,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  const { config, ready } = useCognitoBootstrap();
  if (!ready || !config) {
    return null;
  }
  if (config.configured) {
    return <CognitoPlatformProvider>{children}</CognitoPlatformProvider>;
  }
  return <StubPlatformProvider>{children}</StubPlatformProvider>;
}
