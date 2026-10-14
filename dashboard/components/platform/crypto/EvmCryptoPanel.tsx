'use client';

import {
  Alert,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPublicClient, erc20Abi, http, isAddress } from 'viem';

import {
  echoCaip2,
  echoChain,
  echoFaucetUrl,
  echoUsdcAddress,
  getEvmRpcUrl,
  isPrivyConfigured,
  useEchoPrivyWallet,
} from '@/lib/privy';
import { registerPlatformAccountWallet, type PlatformWallet } from '@/lib/platformApi';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { isEvmChain } from '@/lib/wallets';

/** Live chain reads merged into the balance on the Account page. */
export type LiveWalletHoldings = {
  address: string;
  chain: string;
  walletId: string | null;
  usdcAmount: string | null;
  ethAmount: string | null;
};

export function EvmCryptoPanel({
  token,
  accountId,
  wallets,
  canMoveMoney,
  onRegistered,
  onLiveHoldings,
}: {
  token: string | null;
  accountId: string | null;
  wallets: PlatformWallet[];
  canMoveMoney: boolean;
  onRegistered: () => Promise<void>;
  onLiveHoldings?: (holdings: LiveWalletHoldings | null) => void;
}) {
  if (!isPrivyConfigured()) {
    return (
      <Alert severity="info">
        Account setup is not enabled on this origin. Sign in on an environment where the account
        provider is available.
      </Alert>
    );
  }

  return (
    <ConfiguredEvmCryptoPanel
      token={token}
      accountId={accountId}
      wallets={wallets}
      canMoveMoney={canMoveMoney}
      onRegistered={onRegistered}
      onLiveHoldings={onLiveHoldings}
    />
  );
}

function ConfiguredEvmCryptoPanel({
  token,
  accountId,
  wallets,
  canMoveMoney,
  onRegistered,
  onLiveHoldings,
}: {
  token: string | null;
  accountId: string | null;
  wallets: PlatformWallet[];
  canMoveMoney: boolean;
  onRegistered: () => Promise<void>;
  onLiveHoldings?: (holdings: LiveWalletHoldings | null) => void;
}) {
  const privy = useEchoPrivyWallet();
  const { signOut } = usePlatform();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [usdcRaw, setUsdcRaw] = useState<bigint | null>(null);
  const [ethRaw, setEthRaw] = useState<bigint | null>(null);
  const registerAttempted = useRef<string | null>(null);

  const registered = useMemo(() => {
    if (!privy.address) {
      return wallets.find((wallet) => isEvmChain(wallet.chain)) ?? null;
    }
    const lower = privy.address.toLowerCase();
    return (
      wallets.find((wallet) => wallet.address.toLowerCase() === lower) ??
      wallets.find((wallet) => isEvmChain(wallet.chain)) ??
      null
    );
  }, [privy.address, wallets]);

  const usdc = echoUsdcAddress();
  const faucet = echoFaucetUrl();

  useEffect(() => {
    if (!onLiveHoldings) {
      return;
    }
    if (!privy.address || !isAddress(privy.address)) {
      onLiveHoldings(null);
      return;
    }
    onLiveHoldings({
      address: privy.address,
      chain: echoCaip2(),
      walletId: registered?.id ?? null,
      usdcAmount: usdcRaw?.toString() ?? null,
      ethAmount: ethRaw?.toString() ?? null,
    });
  }, [onLiveHoldings, privy.address, registered?.id, usdcRaw, ethRaw]);

  useEffect(() => {
    return () => {
      onLiveHoldings?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear overlay on unmount only
  }, []);

  useEffect(() => {
    if (!privy.address || !isAddress(privy.address)) {
      setUsdcRaw(null);
      setEthRaw(null);
      return;
    }
    const client = createPublicClient({
      chain: echoChain(),
      transport: http(getEvmRpcUrl()),
    });
    let cancelled = false;
    void Promise.all([
      client.readContract({
        address: usdc,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [privy.address as `0x${string}`],
      }),
      client.getBalance({ address: privy.address as `0x${string}` }),
    ])
      .then(([tokenBalance, ethBalance]) => {
        if (!cancelled) {
          setUsdcRaw(tokenBalance);
          setEthRaw(ethBalance);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUsdcRaw(null);
          setEthRaw(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [privy.address, usdc]);

  useEffect(() => {
    if (!token || !accountId || !privy.address || !canMoveMoney || !privy.authenticated) {
      return;
    }
    if (wallets.some((wallet) => wallet.address.toLowerCase() === privy.address!.toLowerCase())) {
      return;
    }
    if (registerAttempted.current === privy.address.toLowerCase()) {
      return;
    }
    registerAttempted.current = privy.address.toLowerCase();
    void registerConnected();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register once per new Privy address
  }, [token, accountId, privy.address, privy.authenticated, canMoveMoney, wallets]);

  const registerConnected = async () => {
    if (!token || !accountId || !privy.address) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await registerPlatformAccountWallet(token, accountId, {
        address: privy.address,
        chain: echoCaip2(),
        asset: 'USDC',
        provider: 'privy',
        external_wallet_id: privy.externalWalletId ?? privy.address,
      });
      await onRegistered();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register EVM wallet');
    } finally {
      setBusy(false);
    }
  };

  const onLogin = async () => {
    setError(null);
    try {
      await privy.login();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    }
  };

  const onCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      await privy.ensureWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create embedded wallet');
    } finally {
      setBusy(false);
    }
  };

  if (!privy.ready) {
    return (
      <Stack alignItems="center" sx={{ py: 6 }}>
        <CircularProgress />
      </Stack>
    );
  }

  if (!privy.authenticated) {
    const hasEvmWallet = wallets.some((wallet) => isEvmChain(wallet.chain));
    return (
      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Typography variant="h6">{hasEvmWallet ? 'Sign in' : 'Set up this account'}</Typography>
            <Typography color="text.secondary">
              {hasEvmWallet
                ? 'Sign in to send from this account. Rheza does not hold the money.'
                : 'Sign in to open the account. Rheza does not hold the money.'}
            </Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Button variant="contained" onClick={() => void onLogin()} disabled={!canMoveMoney} sx={{ alignSelf: 'flex-start' }}>
              Continue
            </Button>
            {!canMoveMoney ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Opening the account needs an owner or admin role.
              </Typography>
            ) : null}
          </Stack>
        </CardContent>
      </Card>
    );
  }

  if (!privy.address) {
    return (
      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Typography variant="h6">Account almost ready</Typography>
            <Typography color="text.secondary">
              You are signed in. Finish opening the account for this business.
            </Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Stack direction="row" spacing={1}>
              <Button variant="contained" disabled={busy} onClick={() => void onCreate()}>
                {busy ? 'Creating…' : 'Open account'}
              </Button>
              <Button variant="outlined" onClick={() => void signOut()}>
                Sign out
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    );
  }

  const needsFee = ethRaw === 0n;
  const needsRegister = !registered && canMoveMoney;
  if (!error && !needsFee && !needsRegister) {
    return null;
  }

  return (
    <Stack spacing={1.5}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {needsFee ? (
        <Alert
          severity="info"
          action={
            faucet ? (
              <Button color="inherit" size="small" href={faucet} target="_blank" rel="noopener noreferrer">
                Add a network fee
              </Button>
            ) : undefined
          }
        >
          A network fee is required before a payment can be sent.
        </Alert>
      ) : null}
      {needsRegister ? (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" disabled={busy} onClick={() => void registerConnected()}>
              {busy ? 'Registering…' : 'Register'}
            </Button>
          }
        >
          This settlement reference is not on the business yet.
        </Alert>
      ) : null}
    </Stack>
  );
}
