'use client';

import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import WalletIcon from '@mui/icons-material/AccountBalanceWallet';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Link as MuiLink,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  http,
  isAddress,
  parseUnits,
} from 'viem';

import { CopyField } from '@/components/native/CopyField';
import { TokenWithChainIcon } from '@/components/native/CryptoIcons';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { readLastUsed, writeLastUsed } from '@/lib/lastUsed';
import {
  echoCaip2,
  echoChain,
  echoExplorerAddressUrl,
  echoExplorerTxUrl,
  echoFaucetUrl,
  echoNetworkLabel,
  echoUsdcAddress,
  getEvmRpcUrl,
  isPrivyConfigured,
  USDC_DECIMALS,
  useEchoPrivyWallet,
} from '@/lib/privy';
import { formatBaseUnits } from '@/lib/forms/amount';
import {
  recordPlatformEvmTransfer,
  registerPlatformAccountWallet,
  shortAddress,
  type PlatformWallet,
} from '@/lib/platformApi';
import { isEvmChain } from '@/lib/wallets';

/** Live chain reads merged into the Assets list on the crypto page. */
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
        Wallet funding is not enabled on this origin. Sign in on an environment where Privy is
        available to create a Rheza EVM wallet.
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
  const { openAddMoney, openCashOut } = useNativeUi();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [usdcRaw, setUsdcRaw] = useState<bigint | null>(null);
  const [ethRaw, setEthRaw] = useState<bigint | null>(null);
  const [toAddress, setToAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [txHash, setTxHash] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const registerAttempted = useRef<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const saved = readLastUsed(accountId, 'evmSend', { toAddress: '', amount: '' });
    if (saved.toAddress) {
      setToAddress(saved.toAddress);
    }
    if (saved.amount) {
      setAmount(saved.amount);
    }
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, 'evmSend', { toAddress, amount });
  }, [accountId, toAddress, amount, hydrated]);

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
  const network = echoNetworkLabel();
  const faucet = echoFaucetUrl();
  const ethDisplay = ethRaw == null ? null : formatBaseUnits(ethRaw.toString(), 18);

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
  }, [privy.address, usdc, txHash]);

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
      setError(err instanceof Error ? err.message : 'Privy login failed');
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

  const onSend = async () => {
    if (!privy.address || !registered || !token || !accountId) {
      return;
    }
    if (!isAddress(toAddress)) {
      setError('Enter a valid EVM destination address.');
      return;
    }
    setBusy(true);
    setError(null);
    setTxHash(null);
    try {
      const data = encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [toAddress as `0x${string}`, parseUnits(amount, USDC_DECIMALS)],
      });
      const result = await privy.sendTransaction({
        to: usdc,
        data,
        chainId: privy.chainId,
      });
      const hash =
        typeof result === 'string'
          ? result
          : result && typeof result === 'object' && 'hash' in result
            ? String((result as { hash?: string }).hash ?? '')
            : '';
      if (!hash) {
        throw new Error('Privy did not return a transaction hash');
      }
      setTxHash(hash);
      await recordPlatformEvmTransfer(token, accountId, {
        wallet_id: registered.id,
        tx_hash: hash,
        to_address: toAddress,
        amount,
        chain: echoCaip2(),
        asset: 'USDC',
      });
      await onRegistered();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'USDC transfer failed');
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
    return (
      <Card>
        <CardContent>
          <Stack spacing={2.5}>
            <Box
              sx={{
                width: 48,
                height: 48,
                borderRadius: 2,
                bgcolor: 'background.paperElevation',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <WalletIcon />
            </Box>
            <Box>
              <Typography variant="h6">Create your Rheza wallet</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>
                A non-custodial EVM wallet for USDC. Rheza never holds the key — Privy keeps it on
                your device after you sign in.
              </Typography>
            </Box>
            <Stack spacing={1.25}>
              <Step title="Sign in with Privy" body="Email, Google, or a passkey. This is separate from the demo Palisade XRPL path." />
              <Step title="Embedded EVM wallet" body={`Rheza registers the public address on this account for ${network}.`} />
              <Step title="Send USDC" body="Approve an ERC-20 transfer from this wallet. Sepolia first, then mainnet." />
            </Stack>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Button variant="contained" onClick={() => void onLogin()} disabled={!canMoveMoney}>
              Continue with Privy
            </Button>
            {!canMoveMoney ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Registering a wallet needs an owner or admin role on this account.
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
            <Typography variant="h6">Wallet almost ready</Typography>
            <Typography color="text.secondary">
              You are signed in with Privy. Create the embedded Ethereum wallet for this account.
            </Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Stack direction="row" spacing={1}>
              <Button variant="contained" disabled={busy} onClick={() => void onCreate()}>
                {busy ? 'Creating…' : 'Create EVM wallet'}
              </Button>
              <Button variant="outlined" onClick={() => void privy.logout()}>
                Sign out
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    );
  }

  return (
    <Stack spacing={2.5} sx={{ width: '100%', minWidth: 0 }}>
      {error ? <Alert severity="error">{error}</Alert> : null}

      <Box
        sx={{
          p: 2.75,
          minWidth: 0,
          borderRadius: 1,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'center' }}
        >
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
            <TokenWithChainIcon asset="USDC" chain={echoCaip2()} size={40} chainSize={16} />
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Typography sx={{ fontWeight: 700 }}>Rheza wallet</Typography>
                <Chip
                  size="small"
                  variant="outlined"
                  label={registered ? 'Ready' : 'Register pending'}
                  sx={{
                    height: 22,
                    borderRadius: 1.5,
                    fontWeight: 600,
                    fontSize: '0.68rem',
                    bgcolor: registered ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                    borderColor: registered ? 'rgba(16, 185, 129, 0.35)' : 'rgba(245, 158, 11, 0.4)',
                    color: registered ? 'success.dark' : 'warning.dark',
                    '& .MuiChip-label': { px: 1 },
                  }}
                />
              </Stack>
              <Typography
                color="text.secondary"
                sx={{
                  mt: 0.25,
                  fontSize: '0.8rem',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {shortAddress(privy.address, 8)} · {network}
              </Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {registered && canMoveMoney ? (
              <>
                <Button variant="contained" onClick={() => openAddMoney()}>
                  Add money
                </Button>
                <Button variant="outlined" onClick={() => openCashOut()}>
                  Cash out
                </Button>
              </>
            ) : null}
            {ethDisplay != null && Number(ethDisplay) === 0 && faucet ? (
              <Button href={faucet} target="_blank" rel="noopener noreferrer">
                Get Sepolia ETH
              </Button>
            ) : null}
          </Stack>
        </Stack>
      </Box>

      {ethDisplay != null && Number(ethDisplay) === 0 ? (
        <Alert severity="info">
          This address needs a little ETH for gas on {network} before a USDC transfer can confirm.
          {faucet ? ' Use a public Sepolia faucet, then return here.' : ''}
        </Alert>
      ) : null}
      {!registered && canMoveMoney ? (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" disabled={busy} onClick={() => void registerConnected()}>
              {busy ? 'Registering…' : 'Register'}
            </Button>
          }
        >
          Privy wallet {shortAddress(privy.address, 6)} is not on this Rheza account yet.
        </Alert>
      ) : null}

      <Card sx={{ minWidth: 0 }}>
        <CardContent sx={{ minWidth: 0 }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' },
              gap: { xs: 3, md: 0 },
              alignItems: 'stretch',
            }}
          >
            <Box
              sx={{
                minWidth: 0,
                pr: { md: 3 },
                pb: { xs: 3, md: 0 },
                borderRight: { md: '1px solid' },
                borderBottom: { xs: '1px solid', md: 'none' },
                borderColor: 'divider',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <Typography sx={{ fontWeight: 700 }}>Send</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mt: 0.5, mb: 2 }}>
                ERC-20 transfer from this wallet on {network}. Keys stay with you.
              </Typography>
              {registered ? (
                <Stack spacing={1.5} sx={{ minWidth: 0, flex: 1 }}>
                  <TextField
                    fullWidth
                    label="Destination"
                    placeholder="0x…"
                    value={toAddress}
                    onChange={(event) => setToAddress(event.target.value)}
                    sx={{ minWidth: 0, '& .MuiInputBase-root': { minWidth: 0 } }}
                  />
                  <TextField
                    fullWidth
                    label="Amount (USDC)"
                    placeholder="1.00"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    sx={{ minWidth: 0, '& .MuiInputBase-root': { minWidth: 0 } }}
                  />
                  <Button
                    variant="contained"
                    disabled={busy || !canMoveMoney || !toAddress.trim() || !amount.trim()}
                    onClick={() => setConfirmSend(true)}
                    sx={{ mt: 'auto', alignSelf: { xs: 'stretch', sm: 'flex-start' } }}
                  >
                    {busy ? 'Sending…' : 'Send USDC'}
                  </Button>
                  <ConfirmMoneyDialog
                    open={confirmSend}
                    busy={busy}
                    confirmLabel="Send USDC"
                    rows={[
                      { label: 'Asset', value: 'USDC' },
                      { label: 'Network', value: network },
                      { label: 'Amount', value: amount },
                      { label: 'Destination', value: toAddress },
                    ]}
                    onClose={() => setConfirmSend(false)}
                    onConfirm={() => {
                      setConfirmSend(false);
                      void onSend();
                    }}
                  />
                  {txHash ? (
                    <Alert severity="success">
                      Sent.{' '}
                      <MuiLink href={echoExplorerTxUrl(txHash)} target="_blank" rel="noopener noreferrer">
                        View transaction
                      </MuiLink>
                    </Alert>
                  ) : null}
                </Stack>
              ) : (
                <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                  Register this wallet on the account to send USDC.
                </Typography>
              )}
            </Box>

            <Box
              sx={{
                minWidth: 0,
                pl: { md: 3 },
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <Typography sx={{ fontWeight: 700 }}>Receive</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mt: 0.5, mb: 2 }}>
                Send only USDC on {network} to this address.
              </Typography>
              <Stack spacing={1.5} sx={{ flex: 1 }}>
                <Box
                  sx={{
                    alignSelf: 'flex-start',
                    p: 1.25,
                    bgcolor: '#FFFFFF',
                    borderRadius: 2,
                    border: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <QRCodeSVG value={privy.address} size={132} />
                </Box>
                <CopyField label="Address" value={privy.address} onCopied={() => setCopied(true)} />
                {copied ? (
                  <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
                    Copied
                  </Typography>
                ) : null}
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 'auto' }}>
                  <Button
                    component={MuiLink}
                    href={echoExplorerAddressUrl(privy.address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="text"
                    size="small"
                    startIcon={<OpenInNewIcon />}
                  >
                    Explorer
                  </Button>
                  <Button variant="text" size="small" onClick={() => void privy.logout()}>
                    Sign out
                  </Button>
                </Stack>
              </Stack>
            </Box>
          </Box>
        </CardContent>
      </Card>
    </Stack>
  );
}

function Step({ title, body }: { title: string; body: string }) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="flex-start">
      <Box sx={{ color: 'text.secondary', mt: 0.25 }}>
        <CheckCircleOutlineIcon fontSize="small" />
      </Box>
      <Box>
        <Typography sx={{ fontWeight: 700, fontSize: '0.9rem' }}>{title}</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {body}
        </Typography>
      </Box>
    </Stack>
  );
}
