'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useModalStatus, usePrivy } from '@privy-io/react-auth';
import { Alert, Box, Button, Stack } from '@mui/material';
import { useRouter } from 'next/navigation';

import { PageSkeleton } from '@/components/system/QueryState';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { API_BASE } from '@/lib/config';
import { isPrivyConfigured } from '@/lib/privy';
import {
  getPlatformAccountCapabilities,
  getPlatformSession,
  listPlatformAccounts,
  switchPlatformAuthAccount,
  type PlatformAccount,
  type PlatformAccountCapabilities,
  type PlatformSession,
} from '@/lib/platformApi';
import {
  capabilityDecision,
  type PortalAction,
} from '@/lib/account-capabilities';

const STORAGE_TOKEN = 'echo-platform-token';
const PENDING_INVITE = 'rheza.pending-workspace-invite';

interface PlatformContextValue {
  token: string | null;
  accounts: PlatformAccount[];
  activeAccount: PlatformAccount | null;
  capabilities: PlatformAccountCapabilities | null;
  session: PlatformSession | null;
  loading: boolean;
  error: string | null;
  canMoveMoney: boolean;
  can: (action: PortalAction, provider?: string) => boolean;
  denialCodes: (action: PortalAction, provider?: string) => string[];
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
  const invitationToken = window.sessionStorage.getItem(PENDING_INVITE);
  const response = await fetch(`${API_BASE}/v1/auth/privy/sessions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${privyAccessToken}`,
      ...(invitationToken ? { 'content-type': 'application/json' } : {}),
    },
    body: invitationToken ? JSON.stringify({ invitation_token: invitationToken }) : undefined,
  });
  const body = (await response.json().catch(() => ({}))) as {
    token?: string;
    detail?: string;
    message?: string;
    invitation_joined?: boolean;
    error?: { message?: string };
  };
  if (!response.ok || !body.token) {
    const detail =
      body.detail ?? body.message ?? body.error?.message ?? `Platform login failed (${response.status})`;
    throw new Error(detail);
  }
  if (body.invitation_joined) {
    window.sessionStorage.removeItem(PENDING_INVITE);
  }
  return body.token;
}

function AuthenticatedPlatformProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { ready, authenticated, getAccessToken, login, logout } = usePrivy();
  const { isOpen: loginModalOpen } = useModalStatus();
  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [capabilities, setCapabilities] = useState<PlatformAccountCapabilities | null>(null);
  const [session, setSession] = useState<PlatformSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  /** Stops retry storms after a failed exchange (e.g. rate limit). */
  const blockedRef = useRef(false);
  const signingOutRef = useRef(false);
  const loginStartedRef = useRef(false);
  const sawLoginModalRef = useRef(false);

  const persistToken = useCallback((next: string) => {
    sessionStorage.setItem(STORAGE_TOKEN, next);
    setToken(next);
  }, []);

  const clearToken = useCallback(() => {
    sessionStorage.removeItem(STORAGE_TOKEN);
    setToken(null);
    setAccounts([]);
    setCapabilities(null);
    setSession(null);
  }, []);

  const loadWithToken = useCallback(
    async (platformToken: string) => {
      const [accountResult, sessionResult] = await Promise.all([
        listPlatformAccounts(platformToken),
        getPlatformSession(platformToken),
      ]);
      const capabilityAccountId =
        accountResult.accounts.find((account) => account.active)?.account_id ??
        sessionResult.account_id ??
        accountResult.accounts[0]?.account_id;
      const capabilityResult = capabilityAccountId
        ? await getPlatformAccountCapabilities(platformToken, capabilityAccountId)
        : null;
      persistToken(platformToken);
      setAccounts(accountResult.accounts);
      setCapabilities(capabilityResult);
      setSession(sessionResult);
    },
    [persistToken],
  );

  const refresh = useCallback(async () => {
    if (!ready) {
      return;
    }
    if (!authenticated) {
      blockedRef.current = false;
      clearToken();
      setLoading(false);
      setError(null);
      return;
    }
    if (blockedRef.current || inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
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

      const privyToken = await getAccessToken();
      if (!privyToken) {
        throw new Error('Privy did not return an access token');
      }
      const platformToken = await exchangePrivySession(privyToken);
      await loadWithToken(platformToken);
    } catch (err) {
      // Keep Privy session; do not clear and re-exchange in a loop.
      blockedRef.current = true;
      clearToken();
      setError(err instanceof Error ? err.message : 'Failed to load platform session');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [authenticated, clearToken, getAccessToken, loadWithToken, ready]);

  useEffect(() => {
    const invite = new URLSearchParams(window.location.search).get('invite');
    if (invite) {
      window.sessionStorage.setItem(PENDING_INVITE, invite);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (loginModalOpen) {
      sawLoginModalRef.current = true;
    }
  }, [loginModalOpen]);

  useEffect(() => {
    if (!ready || authenticated || signingOutRef.current || loginStartedRef.current) {
      return;
    }
    loginStartedRef.current = true;
    login();
  }, [authenticated, login, ready]);

  useEffect(() => {
    if (!ready || authenticated || signingOutRef.current) {
      return;
    }
    if (!sawLoginModalRef.current || loginModalOpen) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!signingOutRef.current) {
        router.replace('/');
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [authenticated, loginModalOpen, ready, router]);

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
    signingOutRef.current = true;
    blockedRef.current = false;
    clearToken();
    try {
      await logout();
    } finally {
      router.replace('/');
    }
  }, [clearToken, logout, router]);

  const retry = useCallback(() => {
    blockedRef.current = false;
    void refresh();
  }, [refresh]);

  const activeAccount = useMemo(
    () => accounts.find((account) => account.active) ?? accounts[0] ?? null,
    [accounts],
  );

  if (!ready) {
    return <PageSkeleton />;
  }

  if (!authenticated) {
    return <PageSkeleton />;
  }

  if (error && !token) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 2,
        }}
      >
        <Stack spacing={2} sx={{ maxWidth: 440, width: '100%' }}>
          <Alert severity="error">{error}</Alert>
          <Button variant="contained" onClick={() => void retry()}>
            Try again
          </Button>
          <Button variant="text" onClick={() => void signOut()}>
            Sign out
          </Button>
        </Stack>
      </Box>
    );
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
        capabilities,
        session,
        loading,
        error,
        canMoveMoney: capabilities?.capabilities['money.move']?.allowed === true,
        can: (action, provider) => capabilityDecision(capabilities, action, provider).allowed,
        denialCodes: (action, provider) => [
          ...capabilityDecision(capabilities, action, provider).denial_codes,
        ],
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
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 2,
        }}
      >
        <NotConfiguredState
          title="Wallet login is not configured"
          description="This environment does not have wallet sign-in enabled. Ask an operator to finish Privy setup, then reload."
        />
      </Box>
    );
  }

  return <AuthenticatedPlatformProvider>{children}</AuthenticatedPlatformProvider>;
}
