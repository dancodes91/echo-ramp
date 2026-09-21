'use client';

import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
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
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import NextLink from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';

import { ActivityList } from '@/components/native/ActivityList';
import { CopyField } from '@/components/native/CopyField';
import { ChainIcon, TokenWithChainIcon } from '@/components/native/CryptoIcons';
import { DetailCopyRow, DetailLinkRow, DetailSheet } from '@/components/native/DetailSheet';
import { MoneyHero } from '@/components/native/MoneyHero';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { StatusDrawer } from '@/components/native/StatusDrawer';
import {
  EvmCryptoPanel,
  type LiveWalletHoldings,
} from '@/components/platform/crypto/EvmCryptoPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { QueryState } from '@/components/system/QueryState';
import { chainNetworkLabel, explorerAddressUrl } from '@/lib/explorer';
import { formatBaseUnits, formatDecimalDisplay } from '@/lib/forms/amount';
import {
  deriveWalletStepPhase,
  isPalisadeConfigured,
  usePalisadeWallet,
  walletStepHint,
} from '@/lib/palisade';
import {
  registerPlatformWallet,
  shortAddress,
  type PlatformActivityItem,
  type PlatformTokenBalance,
  type PlatformWallet,
} from '@/lib/platformApi';
import { usePlatformActivity, usePlatformBalances } from '@/lib/query/hooks';
import {
  echoCaip2,
  echoNetworkLabel,
  echoUsdcAddress,
  isPalisadeXrplEnabled,
  isPrivyConfigured,
  USDC_DECIMALS,
} from '@/lib/privy';
import { isEvmChain, preferAccountWallet } from '@/lib/wallets';
import { isValidXrplAddress } from '@/lib/xrpl';
import {
  checkAccountReadiness,
  resolveWidgetXrplConfig,
  type AccountReadiness,
} from '@/lib/xrpl-payment';

function formatBalance(value: string | null | undefined) {
  return formatDecimalDisplay(value);
}

function explorerUrl(network: string, address: string) {
  const host = network === 'mainnet' ? 'https://livenet.xrpl.org' : 'https://testnet.xrpl.org';
  return `${host}/accounts/${address}`;
}

function readinessLabel(readiness: AccountReadiness | null) {
  if (!readiness) {
    return 'Checking ledger…';
  }
  switch (readiness.status) {
    case 'ready':
      return 'Ready to receive';
    case 'needs_activation':
      return 'Not activated on XRPL';
    case 'needs_funding':
      return 'Needs XRP reserve';
    case 'needs_trustline':
      return 'Needs RLUSD trustline';
    case 'error':
      return 'Ledger unavailable';
    default:
      return 'Unknown';
  }
}

function readinessColor(status: AccountReadiness['status'] | undefined): 'success' | 'warning' | 'default' {
  if (status === 'ready') {
    return 'success';
  }
  if (status === 'error') {
    return 'default';
  }
  return 'warning';
}

export default function CryptoPage() {
  const { token, session, refresh, canMoveMoney, activeAccount } = usePlatform();
  const palisade = usePalisadeWallet();
  const xrpl = useMemo(() => {
    try {
      return resolveWidgetXrplConfig();
    } catch {
      return resolveWidgetXrplConfig({ network: 'testnet' });
    }
  }, []);
  const [manual, setManual] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<AccountReadiness | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [selectedActivity, setSelectedActivity] = useState<PlatformActivityItem | null>(null);
  const [liveHoldings, setLiveHoldings] = useState<LiveWalletHoldings | null>(null);
  const onLiveHoldings = useCallback((holdings: LiveWalletHoldings | null) => {
    setLiveHoldings(holdings);
  }, []);
  const balancesQuery = usePlatformBalances();
  const holdings = useMemo(
    () => mergeLiveHoldings(balancesQuery.data?.balances ?? [], liveHoldings),
    [balancesQuery.data?.balances, liveHoldings],
  );
  const activityQuery = usePlatformActivity();
  const activity = (activityQuery.data?.items ?? [])
    .filter((item) => item.kind === 'wallet' || item.kind === 'transfer')
    .slice(0, 6);

  const wallets = session?.wallets ?? [];
  const selected = wallets.find((wallet) => wallet.id === selectedId) ?? preferAccountWallet(wallets);
  const selectedIsEvm = selected ? isEvmChain(selected.chain) : false;
  const connected = palisade.wallet?.Address ?? null;
  const alreadyRegistered = connected
    ? wallets.some((wallet) => wallet.address === connected)
    : false;
  const phase = deriveWalletStepPhase({
    configured: palisade.configured,
    status: palisade.status,
    intent: palisade.intent,
  });
  const connecting = palisade.status === 'connecting';

  useEffect(() => {
    if (!selected || isEvmChain(selected.chain)) {
      setReadiness(null);
      return;
    }
    let cancelled = false;
    setReadiness(null);
    void checkAccountReadiness({
      wsUrl: xrpl.wsUrl,
      address: selected.address,
      currency: xrpl.currency,
      issuer: xrpl.issuer,
    }).then((result) => {
      if (!cancelled) {
        setReadiness(result);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selected, xrpl.currency, xrpl.issuer, xrpl.wsUrl]);

  const register = async (address: string) => {
    if (!token) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!isValidXrplAddress(address)) {
        throw new Error('Enter a valid XRPL address (starts with r).');
      }
      const wallet = await registerPlatformWallet(token, address.trim());
      await refresh();
      setSelectedId(wallet.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register wallet');
    } finally {
      setBusy(false);
    }
  };

  const rlusdRaw = readiness && readiness.status === 'ready' ? readiness.iouBalance : null;
  const xrp = readiness && 'balanceXrp' in readiness ? formatBalance(readiness.balanceXrp) : '—';

  return (
    <Stack spacing={3}>
      <PendingBusinessPanel />
      <PageHeader
        title="Crypto"
        subtitle={`USDC on the ${echoNetworkLabel()} network via Privy. Keys stay with you.`}
        actions={
          selected && !selectedIsEvm ? (
            <>
              <Button variant="outlined" onClick={() => setReceiveOpen(true)}>
                Receive
              </Button>
              <Button variant="contained" component={NextLink} href="/platform/move">
                Send
              </Button>
            </>
          ) : null
        }
      />

      {error ? <Alert severity="error">{error}</Alert> : null}

      <Box>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'baseline' }}
          spacing={0.5}
          sx={{ mb: 1.5 }}
        >
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: '1.05rem' }}>Assets</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.25 }}>
              Tokens on wallets linked to this account, including USDC, USDT, and gas.
            </Typography>
          </Box>
          {holdings.length > 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.75rem', fontWeight: 600 }}>
              {holdings.length} {holdings.length === 1 ? 'asset' : 'assets'}
            </Typography>
          ) : null}
        </Stack>
        <QueryState
          isPending={balancesQuery.isPending && holdings.length === 0}
          isError={balancesQuery.isError && holdings.length === 0}
          error={balancesQuery.error}
          onRetry={() => void balancesQuery.refetch()}
          isEmpty={holdings.length === 0}
          emptyTitle="No balances yet"
          emptyDescription="Create or register a Rheza wallet. USDC, USDT, and other tokens appear here once observed on-chain."
        >
          <Card>
            <CardContent sx={{ py: 1, px: { xs: 1.5, sm: 2 } }}>
              <Stack>
                {holdings.map((row, index) => (
                  <Box
                    key={`${row.wallet_id}:${row.chain}:${row.token}:${row.asset}`}
                    sx={{
                      borderBottom: index < holdings.length - 1 ? '1px solid' : 'none',
                      borderColor: 'divider',
                    }}
                  >
                    <AssetHoldingRow row={row} />
                  </Box>
                ))}
              </Stack>
            </CardContent>
          </Card>
        </QueryState>
      </Box>

      <EvmCryptoPanel
        token={token}
        accountId={activeAccount?.account_id ?? session?.account_id ?? null}
        wallets={wallets}
        canMoveMoney={canMoveMoney}
        onRegistered={refresh}
        onLiveHoldings={onLiveHoldings}
      />

      {selected && !selectedIsEvm ? (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.15fr) minmax(320px, 0.85fr)' },
            gap: 2.5,
          }}
        >
          <Stack spacing={2.5}>
            <MoneyHero
              label={`${selected.asset} · ${selected.chain}`}
              amount={rlusdRaw}
              currency="RLUSD"
              icon={<TokenWithChainIcon asset={selected.asset} chain={selected.chain} size={28} chainSize={14} />}
              subtitle={`XRP reserve ${xrp} · XRPL ${xrpl.network} · ${readinessLabel(readiness)}`}
              actions={
                <>
                  <Button size="small" variant="contained" onClick={() => setReceiveOpen(true)}>
                    Receive
                  </Button>
                  <Button size="small" variant="outlined" component={NextLink} href="/platform/move">
                    Send
                  </Button>
                  <Chip
                    size="small"
                    color={readinessColor(readiness?.status)}
                    label={readinessLabel(readiness)}
                  />
                </>
              }
            />

            {readiness?.status === 'needs_activation' ? (
              <Alert
                severity="info"
                action={
                  <Button color="inherit" size="small" onClick={() => setReceiveOpen(true)}>
                    Show address
                  </Button>
                }
              >
                This address is not funded on XRPL yet. Receive a small amount of XRP to activate
                it, then RLUSD.
              </Alert>
            ) : null}
            {readiness?.status === 'needs_funding' ? (
              <Alert severity="info">
                Needs about {readiness.minReserveXrp} XRP reserved on-ledger before RLUSD can settle.
                Receive XRP first, then return here.
              </Alert>
            ) : null}
            {readiness?.status === 'needs_trustline' ? (
              <Alert
                severity="info"
                action={
                  <Button color="inherit" size="small" component={NextLink} href="/platform/move">
                    Continue on Move
                  </Button>
                }
              >
                Wallet is active. Set an RLUSD trustline (via Palisade on Move / off-ramp) before
                issued balance can show.
              </Alert>
            ) : null}

            {wallets.length > 1 ? (
              <Card>
                <CardContent>
                  <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Wallets on this account</Typography>
                  <Stack spacing={1}>
                    {wallets.map((wallet) => (
                      <WalletRow
                        key={wallet.id}
                        wallet={wallet}
                        selected={wallet.id === selected.id}
                        onSelect={() => setSelectedId(wallet.id)}
                      />
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardContent>
                <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Recent wallet activity</Typography>
                <ActivityList
                  items={activity}
                  emptyTitle="No wallet activity yet"
                  emptyDescription="Transfers and wallet registrations for this account appear here."
                  onSelect={setSelectedActivity}
                />
              </CardContent>
            </Card>
          </Stack>

          <Stack spacing={2.5}>
            <Card>
              <CardContent>
                <Typography sx={{ fontWeight: 700 }}>Receive</Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mt: 0.5, mb: 2 }}>
                  Send only {selected.asset} on {selected.chain} to this address.
                </Typography>
                <Stack alignItems="center" spacing={2}>
                  <Box
                    sx={{
                      p: 1.5,
                      bgcolor: '#FFFFFF',
                      borderRadius: 2,
                      border: '1px solid',
                      borderColor: 'divider',
                    }}
                  >
                    <QRCodeSVG value={selected.address} size={168} />
                  </Box>
                  <CopyField label="Address" value={selected.address} onCopied={() => setCopied(true)} />
                </Stack>
                <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
                  <Button variant="outlined" size="small" onClick={() => setReceiveOpen(true)}>
                    Open receive sheet
                  </Button>
                  <Button
                    component={MuiLink}
                    href={explorerUrl(xrpl.network, selected.address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="text"
                    startIcon={<OpenInNewIcon />}
                  >
                    Explorer
                  </Button>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Passkey</Typography>
                <Stack spacing={1.25}>
                  <Detail
                    label="Connected device"
                    value={connected ? shortAddress(connected, 8) : 'Not signed in'}
                  />
                  <Detail
                    label="Matches this wallet"
                    value={connected && connected === selected.address ? 'Yes' : 'No'}
                  />
                </Stack>
                {connected && connected !== selected.address ? (
                  <Alert severity="info" sx={{ mt: 1.5 }}>
                    A different passkey is connected. Sign in with the wallet that owns this
                    address before sending.
                  </Alert>
                ) : null}
                {!connected && isPalisadeConfigured() ? (
                  <Button
                    sx={{ mt: 2 }}
                    variant="outlined"
                    disabled={connecting}
                    onClick={() => palisade.connect('connect')}
                  >
                    {connecting ? 'Opening passkey…' : 'Sign in with passkey'}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          </Stack>
        </Box>
      ) : isPalisadeXrplEnabled() && !isPrivyConfigured() ? (
        <EmptyWallet
          palisadeConfigured={palisade.configured}
          phaseHint={walletStepHint(phase)}
          connecting={connecting}
          connected={connected}
          alreadyRegistered={alreadyRegistered}
          busy={busy}
          canMoveMoney={canMoveMoney}
          manual={manual}
          onManual={setManual}
          onCreate={() => palisade.connect('create')}
          onConnect={() => palisade.connect('connect')}
          onRegister={(address) => void register(address)}
          palisadeError={palisade.error}
        />
      ) : null}

      <DetailSheet
        open={receiveOpen && Boolean(selected)}
        onClose={() => setReceiveOpen(false)}
        title="Receive RLUSD"
        subtitle="Only send RLUSD on XRPL to this address"
        footer={
          <Alert severity="warning">
            Wrong network or asset can permanently lose funds. Double-check XRPL + RLUSD.
          </Alert>
        }
      >
        {selected ? (
          <Stack spacing={2} alignItems="center">
            <Box
              sx={{
                p: 1.5,
                bgcolor: '#FFFFFF',
                borderRadius: 2,
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <QRCodeSVG value={selected.address} size={180} />
            </Box>
            <Box sx={{ width: '100%' }}>
              <DetailCopyRow label="Address" value={selected.address} mono />
              <DetailCopyRow label="Asset" value={selected.asset} />
              <DetailCopyRow label="Network" value={`XRPL ${xrpl.network}`} />
              <DetailLinkRow
                label="Explorer"
                href={explorerUrl(xrpl.network, selected.address)}
                text="Open account on XRPL explorer"
              />
            </Box>
          </Stack>
        ) : null}
      </DetailSheet>

      <StatusDrawer
        open={Boolean(selectedActivity)}
        onClose={() => setSelectedActivity(null)}
        item={selectedActivity}
      />

      <Snackbar open={copied} autoHideDuration={1800} onClose={() => setCopied(false)} message="Copied" />
    </Stack>
  );
}

function sameWallet(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function sameNetwork(a: string, b: string) {
  return chainNetworkLabel(a) === chainNetworkLabel(b);
}

function mergeLiveHoldings(
  rows: PlatformTokenBalance[],
  live: LiveWalletHoldings | null,
): PlatformTokenBalance[] {
  if (!live) {
    return rows;
  }
  const next = [...rows];
  const upsert = (asset: string, amount: string, decimals: number, token: string) => {
    const index = next.findIndex(
      (row) =>
        row.asset.trim().toUpperCase() === asset &&
        sameNetwork(row.chain, live.chain) &&
        sameWallet(row.wallet_address, live.address),
    );
    const merged: PlatformTokenBalance = {
      wallet_id: live.walletId ?? next[index]?.wallet_id ?? 'privy',
      wallet_address: live.address,
      chain: live.chain,
      token: next[index]?.token ?? token,
      asset,
      amount,
      decimals,
      observed_at: new Date().toISOString(),
    };
    if (index >= 0) {
      next[index] = { ...next[index], amount, decimals };
    } else {
      next.push(merged);
    }
  };
  if (live.usdcAmount != null) {
    upsert('USDC', live.usdcAmount, USDC_DECIMALS, echoUsdcAddress());
  }
  if (live.ethAmount != null) {
    upsert('ETH', live.ethAmount, 18, 'native');
  }
  const rank = (asset: string) => {
    const key = asset.trim().toUpperCase();
    if (key === 'USDC') return 0;
    if (key === 'USDT') return 1;
    if (key === 'ETH') return 2;
    return 3;
  };
  return next.sort((a, b) => rank(a.asset) - rank(b.asset) || a.asset.localeCompare(b.asset));
}

function AssetHoldingRow({ row }: { row: PlatformTokenBalance }) {
  const network = chainNetworkLabel(row.chain);
  const explorer = explorerAddressUrl(row.chain, row.wallet_address);
  return (
    <Stack
      direction="row"
      spacing={1.5}
      alignItems="center"
      sx={{ py: 1.5, px: 0.5, minWidth: 0 }}
    >
      <TokenWithChainIcon asset={row.asset} chain={row.chain} size={40} chainSize={16} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.95rem', lineHeight: 1.2 }}>
          {row.asset}
        </Typography>
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mt: 0.25, minWidth: 0 }}>
          <ChainIcon chain={row.chain} size={14} />
          <Typography
            color="text.secondary"
            sx={{ fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {network}
          </Typography>
        </Stack>
      </Box>
      <Stack alignItems="flex-end" spacing={0.35} sx={{ flexShrink: 0 }}>
        <Typography
          sx={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 700,
            fontSize: '1.05rem',
            letterSpacing: '-0.02em',
          }}
        >
          {formatBaseUnits(row.amount, row.decimals)}
        </Typography>
        {explorer ? (
          <MuiLink
            href={explorer}
            target="_blank"
            rel="noopener noreferrer"
            underline="hover"
            sx={{ fontSize: '0.7rem', fontWeight: 650, lineHeight: 1 }}
          >
            {shortAddress(row.wallet_address, 4)}
          </MuiLink>
        ) : (
          <Typography color="text.secondary" sx={{ fontSize: '0.7rem', fontFamily: 'ui-monospace, monospace' }}>
            {shortAddress(row.wallet_address, 4)}
          </Typography>
        )}
      </Stack>
    </Stack>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: '0.85rem', fontWeight: 650 }}>{value}</Typography>
    </Stack>
  );
}

function WalletRow({
  wallet,
  selected,
  onSelect,
}: {
  wallet: PlatformWallet;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Box
      onClick={onSelect}
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        px: 1.5,
        py: 1.25,
        borderRadius: 2,
        cursor: 'pointer',
        border: '1px solid',
        borderColor: selected ? 'text.primary' : 'divider',
        bgcolor: selected ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0 }}>
        <TokenWithChainIcon asset={wallet.asset} chain={wallet.chain} size={32} chainSize={14} />
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>
            {wallet.asset} · {wallet.chain}
          </Typography>
          <Typography
            color="text.secondary"
            sx={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.75rem' }}
          >
            {shortAddress(wallet.address, 8)}
          </Typography>
        </Box>
      </Stack>
      <Chip size="small" label={selected ? 'Selected' : wallet.status} />
    </Box>
  );
}

function EmptyWallet({
  palisadeConfigured,
  phaseHint,
  connecting,
  connected,
  alreadyRegistered,
  busy,
  canMoveMoney,
  manual,
  onManual,
  onCreate,
  onConnect,
  onRegister,
  palisadeError,
}: {
  palisadeConfigured: boolean;
  phaseHint: string;
  connecting: boolean;
  connected: string | null;
  alreadyRegistered: boolean;
  busy: boolean;
  canMoveMoney: boolean;
  manual: string;
  onManual: (value: string) => void;
  onCreate: () => void;
  onConnect: () => void;
  onRegister: (address: string) => void;
  palisadeError: string | null;
}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.1fr) minmax(280px, 0.9fr)' },
        gap: 2.5,
      }}
    >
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
                color: 'text.primary',
              }}
            >
              <WalletIcon />
            </Box>
            <Box>
              <Typography variant="h6">Create your Rheza wallet</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>
                A non-custodial XRPL wallet for RLUSD. Rheza never holds the key — you approve with
                a passkey on this device.
              </Typography>
            </Box>
            <Stack spacing={1.5}>
              <Step
                icon={<FingerprintIcon fontSize="small" />}
                title="Passkey stays on device"
                body="Create or sign in. The private key never leaves Palisade on your hardware."
              />
              <Step
                icon={<VpnKeyIcon fontSize="small" />}
                title="Register the XRPL address"
                body="Rheza stores the public address on this account so you can receive and send."
              />
              <Step
                icon={<CheckCircleOutlineIcon fontSize="small" />}
                title="Receive RLUSD"
                body="Share the address or QR, then move value to Cash or another Rheza account."
              />
            </Stack>
            {palisadeConfigured ? (
              <>
                <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                  {phaseHint}
                </Typography>
                {connected && !alreadyRegistered ? (
                  <>
                    <Alert severity="info">
                      Connected {shortAddress(connected, 8)}. Register it for this account.
                    </Alert>
                    <Button
                      variant="contained"
                      disabled={busy || !canMoveMoney}
                      onClick={() => onRegister(connected)}
                    >
                      {busy ? 'Registering…' : 'Register Rheza wallet'}
                    </Button>
                  </>
                ) : (
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                    <Button variant="contained" disabled={connecting} onClick={onCreate}>
                      {connecting ? <CircularProgress size={16} color="inherit" /> : 'Create Rheza wallet'}
                    </Button>
                    <Button variant="outlined" disabled={connecting} onClick={onConnect}>
                      Sign in with passkey
                    </Button>
                  </Stack>
                )}
                {palisadeError ? <Alert severity="error">{palisadeError}</Alert> : null}
              </>
            ) : (
              <Alert severity="info">
                Passkeys are not configured on this origin. Register an XRPL address you already
                control.
              </Alert>
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography sx={{ fontWeight: 700 }}>Use an existing address</Typography>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mt: 0.75, mb: 2 }}>
            Advanced. Paste a classic XRPL address you control. You will still need the matching
            key to send.
          </Typography>
          <Stack spacing={1.5}>
            <TextField
              fullWidth
              label="XRPL address"
              placeholder="r..."
              value={manual}
              onChange={(event) => onManual(event.target.value)}
            />
            <Button
              variant="outlined"
              disabled={busy || !canMoveMoney || !manual.trim()}
              onClick={() => onRegister(manual)}
            >
              Register address
            </Button>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

function Step({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="flex-start">
      <Box sx={{ color: 'text.secondary', mt: 0.25 }}>{icon}</Box>
      <Box>
        <Typography sx={{ fontWeight: 700, fontSize: '0.9rem' }}>{title}</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {body}
        </Typography>
      </Box>
    </Stack>
  );
}
