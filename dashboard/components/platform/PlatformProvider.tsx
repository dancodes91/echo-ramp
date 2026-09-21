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
import { usePrivy } from '@privy-io/react-auth';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';

import { PageSkeleton } from '@/components/system/QueryState';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { API_BASE } from '@/lib/config';
import { isPrivyConfigured } from '@/lib/privy';
import {
  canMoveMoney,
  getPlatformSession,
  listPlatformAccounts,
  switchPlatformAuthAccount,
  type PlatformAccount,
  type PlatformSession,
} from '@/lib/platformApi';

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

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used inside PlatformProvider');
  }
  return ctx;
}

async function exchangePrivySession(privyAccessToken: string): Promise<string> {
  const response = await fetch(`${API_BASE}/v1/auth/privy/sessions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${privyAccessToken}`,
    },
  });
  const body = (await response.json().catch(() => ({}))) as {
    token?: string;
    detail?: string;
    message?: string;
  };
  if (!response.ok || !body.token) {
    throw new Error(body.detail ?? body.message ?? `Platform login failed (${response.status})`);
  }
  return body.token;
}

function PlatformLoginScreen({
  onLogin,
  error,
}: {
  onLogin: () => void;
  error: string | null;
}) {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        px: 2,
        bgcolor: 'background.default',
      }}
    >
      <Stack spacing={2} sx={{ maxWidth: 440, width: '100%' }}>
        <Typography variant="h4" sx={{ fontWeight: 700 }}>
          Sign in to Rheza
        </Typography>
        <Typography color="text.secondary">
          Use email, Google, or a passkey. Rheza then creates your personal account and wallet
          session.
        </Typography>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Button variant="contained" size="large" onClick={onLogin}>
          Continue
        </Button>
      </Stack>
    </Box>
  );
}

function AuthenticatedPlatformProvider({ children }: { children: ReactNode }) {
  const privy = usePrivy();
  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [session, setSession] = useState<PlatformSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const persistToken = useCallback((next: string) => {
    sessionStorage.setItem(STORAGE_TOKEN, next);
    setToken(next);
  }, []);

  const clearToken = useCallback(() => {
    sessionStorage.removeItem(STORAGE_TOKEN);
    setToken(null);
    setAccounts([]);
    setSession(null);
  }, []);

  const loadWithToken = useCallback(async (platformToken: string) => {
    const [accountResult, sessionResult] = await Promise.all([
      listPlatformAccounts(platformToken),
      getPlatformSession(platformToken),
    ]);
    persistToken(platformToken);
    setAccounts(accountResult.accounts);
    setSession(sessionResult);
  }, [persistToken]);

  const refresh = useCallback(async () => {
    if (!privy.ready) {
      return;
    }
    if (!privy.authenticated) {
      clearToken();
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const stored = sessionStorage.getItem(STORAGE_TOKEN);
      if (stored) {
        try {
          await loadWithToken(stored);
          return;
        } catch {
          sessionStorage.removeItem(STORAGE_TOKEN);
        }
      }

      const privyToken = await privy.getAccessToken();
      if (!privyToken) {
        throw new Error('Privy did not return an access token');
      }
      const platformToken = await exchangePrivySession(privyToken);
      await loadWithToken(platformToken);
    } catch (err) {
      clearToken();
      setError(err instanceof Error ? err.message : 'Failed to load platform session');
    } finally {
      setLoading(false);
    }
  }, [clearToken, loadWithToken, privy]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const switchAccount = useCallback(
    async (accountId: string) => {
      if (!token) {
        return;
      }
      const next = await switchPlatformAuthAccount(token, accountId);
      await loadWithToken(next.token);
    },
    [loadWithToken, token],
  );

  const signOut = useCallback(async () => {
    clearToken();
    await privy.logout();
  }, [clearToken, privy]);

  const activeAccount = useMemo(
    () => accounts.find((account) => account.active) ?? accounts[0] ?? null,
    [accounts],
  );

  if (!privy.ready) {
    return <PageSkeleton />;
  }

  if (!privy.authenticated) {
    return <PlatformLoginScreen onLogin={() => void privy.login()} error={error} />;
  }

  if (loading && !token) {
    return <PageSkeleton />;
  }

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
        signOut,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  if (!isPrivyConfigured()) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', px: 2 }}>
        <NotConfiguredState
          title="Wallet login is not configured"
          description="Set NEXT_PUBLIC_PRIVY_APP_ID (and matching server Privy credentials) to sign in to /platform. Demo /v1/dev/sessions is stub-only."
        />
      </Box>
    );
  }

  return <AuthenticatedPlatformProvider>{children}</AuthenticatedPlatformProvider>;
}
