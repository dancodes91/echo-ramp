'use client';

import {
  Alert,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import NextLink from 'next/link';
import { useState } from 'react';
import { useFiatOnramp, useFundWalletWithBankDeposit } from '@privy-io/react-auth';

import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  fundingCaip2,
  fundingNetworkLabel,
  fundingUsdcAddress,
  fundingWalletChain,
  getPrivyBridgeProvider,
  getPrivyFundingEnv,
  isPalisadeXrplEnabled,
  isPrivyConfigured,
  useEchoPrivyWallet,
} from '@/lib/privy';
import {
  recordPlatformWalletFunding,
  registerPlatformAccountWallet,
  shortAddress,
} from '@/lib/platformApi';
import { findEvmWallet } from '@/lib/wallets';

import { useNativeUi } from './NativeUiContext';

function isValidAmount(value: string) {
  return /^\d+(\.\d{1,6})?$/.test(value.trim()) && Number(value) > 0;
}

export function FeeBandNotice() {
  return (
    <Alert severity="warning">
      This is the <strong>fast retail path</strong> via Privy Stripe/Bridge. All-in cost can be around{' '}
      <strong>100bp</strong>. Lydiam/BCB is the cheap HNW majors rail (~single-digit bp) and is{' '}
      <strong>not live here</strong>. Echo does not auto-pick the cheapest route.
    </Alert>
  );
}

export function PrivyFundingPanel({ direction }: { direction: 'on_ramp' | 'off_ramp' }) {
  if (!isPrivyConfigured()) {
    return <LegacyRampFallback direction={direction} />;
  }
  return <ConfiguredPrivyFundingPanel direction={direction} />;
}

function LegacyRampFallback({ direction }: { direction: 'on_ramp' | 'off_ramp' }) {
  const { openRamp } = useNativeUi();
  return (
    <Stack spacing={2}>
      <Typography color="text.secondary">
        Privy is not configured on this origin. Set <code>NEXT_PUBLIC_PRIVY_APP_ID</code> to add
        funds or cash out into a USDC wallet. The XRPL demo ramp remains available.
      </Typography>
      <Button variant="contained" onClick={() => openRamp(direction)}>
        {direction === 'off_ramp' ? 'Open demo cash out' : 'Open demo Add money'}
      </Button>
    </Stack>
  );
}

function ConfiguredPrivyFundingPanel({ direction }: { direction: 'on_ramp' | 'off_ramp' }) {
  const privy = useEchoPrivyWallet();
  const { fund: fundCard } = useFiatOnramp();
  const { fund: fundBank } = useFundWalletWithBankDeposit();
  const { token, session, activeAccount, canMoveMoney, refresh } = usePlatform();
  const { openRamp } = useNativeUi();
  const [amount, setAmount] = useState('100.00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const accountId = activeAccount?.account_id ?? session?.account_id ?? null;
  const wallets = session?.wallets ?? [];
  const fundingChain = fundingWalletChain();
  const registered = findEvmWallet(wallets, privy.address, fundingChain);
  const amountOk = amount.trim() === '' || isValidAmount(amount);
  const cashOutAmountOk = isValidAmount(amount);
  const locked = !canMoveMoney;

  const ensureFundingWallet = async () => {
    if (!token || !accountId) {
      throw new Error('Sign in to an Echo account first.');
    }
    const address = privy.address ?? (await privy.ensureWallet());
    if (!address) {
      throw new Error('Create a Privy wallet first.');
    }
    const existing = findEvmWallet(wallets, address, fundingChain);
    if (existing?.chain.toUpperCase() === fundingChain) {
      return existing;
    }
    const created = await registerPlatformAccountWallet(token, accountId, {
      address,
      chain: fundingChain,
      asset: 'USDC',
      provider: 'privy',
      external_wallet_id: privy.externalWalletId ?? address,
    });
    await refresh();
    return created;
  };

  const record = async (input: {
    walletId: string;
    method: 'stripe_card' | 'bridge_bank';
    status: 'started' | 'submitted' | 'confirmed' | 'requested';
    providerStatus?: string;
  }) => {
    if (!token || !accountId) {
      return;
    }
    await recordPlatformWalletFunding(token, accountId, {
      wallet_id: input.walletId,
      direction,
      method: input.method,
      chain: fundingChain,
      asset: 'USDC',
      amount: isValidAmount(amount) ? amount.trim() : undefined,
      status: input.status,
      provider_status: input.providerStatus,
    });
  };

  const onCard = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const wallet = await ensureFundingWallet();
      await record({ walletId: wallet.id, method: 'stripe_card', status: 'started' });
      const result = await fundCard({
        source: { assets: ['usd'], defaultAsset: 'usd' },
        destination: {
          asset: fundingUsdcAddress(),
          chain: fundingCaip2(),
          address: wallet.address,
        },
        environment: getPrivyFundingEnv(),
        defaultAmount: isValidAmount(amount) ? amount.trim() : undefined,
      });
      await record({
        walletId: wallet.id,
        method: 'stripe_card',
        status: result.status === 'confirmed' ? 'confirmed' : 'submitted',
        providerStatus: result.status,
      });
      setDone(
        result.status === 'confirmed'
          ? 'Card onramp confirmed. USDC should arrive on Ethereum mainnet.'
          : 'Card onramp submitted. USDC credits Ethereum mainnet when Stripe settles.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Card funding failed');
    } finally {
      setBusy(false);
    }
  };

  const onBank = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const wallet = await ensureFundingWallet();
      await record({ walletId: wallet.id, method: 'bridge_bank', status: 'started' });
      await fundBank({
        source: { assets: ['usd'], defaultAsset: 'usd' },
        destination: {
          asset: 'usdc',
          chain: fundingCaip2(),
          address: wallet.address,
        },
        provider: getPrivyBridgeProvider(),
      });
      await record({
        walletId: wallet.id,
        method: 'bridge_bank',
        status: 'submitted',
        providerStatus: 'submitted',
      });
      setDone('Bank deposit flow submitted. USDC credits Ethereum mainnet after Bridge converts.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bank funding failed');
    } finally {
      setBusy(false);
    }
  };

  const onCashOut = async () => {
    if (!cashOutAmountOk) {
      setError('Enter an amount greater than 0.');
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const wallet = await ensureFundingWallet();
      await record({
        walletId: wallet.id,
        method: 'bridge_bank',
        status: 'requested',
        providerStatus: 'requested',
      });
      setDone(
        `${amount.trim()} USDC cash-out requested. Enable Bridge payouts in the Privy Dashboard to settle to a bank. Echo does not hold the funds or send the on-chain transfer.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cash out request failed');
    } finally {
      setBusy(false);
    }
  };

  if (!privy.ready) {
    return (
      <Stack alignItems="center" sx={{ py: 4 }}>
        <CircularProgress size={28} />
      </Stack>
    );
  }

  if (!privy.authenticated) {
    return (
      <Stack spacing={2}>
        <FeeBandNotice />
        <Typography color="text.secondary">
          Sign in with Privy, then fund or cash out USDC on Ethereum mainnet.
        </Typography>
        <Button variant="contained" onClick={() => void privy.login()}>
          Continue with Privy
        </Button>
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <FeeBandNotice />
      <Alert severity="info">
        Card and bank funding credit <strong>USDC on {fundingNetworkLabel()} mainnet</strong>. Stripe
        does not support testnets. Sepolia remains the send-proof network on this env — same Privy
        address, different chain.
      </Alert>
      {privy.address ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          Destination · {shortAddress(privy.address, 6)} · {fundingNetworkLabel()} USDC
        </Typography>
      ) : (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" disabled={busy} onClick={() => void privy.ensureWallet()}>
              Create wallet
            </Button>
          }
        >
          Create an embedded Privy wallet before funding.
        </Alert>
      )}
      {!registered && privy.address && canMoveMoney ? (
        <Alert severity="info">
          This address will be registered on {fundingWalletChain()} when you continue.
        </Alert>
      ) : null}
      {locked ? (
        <Alert severity="warning">Owner or admin access is required to add funds or cash out.</Alert>
      ) : null}
      <TextField
        label={direction === 'off_ramp' ? 'Amount (USDC)' : 'Amount (optional)'}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        error={!amountOk || (direction === 'off_ramp' && amount.length > 0 && !cashOutAmountOk)}
        helperText={
          direction === 'off_ramp'
            ? 'Requested USDC to convert via Bridge. Not a quote.'
            : 'Hint for Stripe. Bank deposits use Bridge instructions after KYC.'
        }
        disabled={busy || locked}
      />
      {direction === 'on_ramp' ? (
        <Stack spacing={1}>
          <Button variant="contained" disabled={busy || locked || !privy.address} onClick={() => void onCard()}>
            {busy ? 'Opening…' : 'Add funds with card'}
          </Button>
          <Button variant="outlined" disabled={busy || locked || !privy.address} onClick={() => void onBank()}>
            Add funds by bank (Bridge)
          </Button>
          <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
            Enable Stripe onramp and Bridge deposits in the Privy Dashboard for this app ID. Funding
            env: {getPrivyFundingEnv()} ({getPrivyBridgeProvider()}).
          </Typography>
        </Stack>
      ) : (
        <Stack spacing={1}>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Bridge payouts convert USDC in your Privy wallet to a bank. There is no Stripe card cash
            out. Completing a live payout still needs Bridge KYC, a registered bank, and a send of
            USDC to Bridge’s deposit address — Echo only records this request.
          </Typography>
          <Button
            variant="contained"
            disabled={busy || locked || !privy.address || !cashOutAmountOk}
            onClick={() => void onCashOut()}
          >
            {busy ? 'Recording…' : 'Request Bridge cash out'}
          </Button>
        </Stack>
      )}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {done ? <Alert severity="success">{done}</Alert> : null}
      {isPalisadeXrplEnabled() ? (
        <Button variant="text" onClick={() => openRamp(direction)}>
          Use XRPL demo ramp
        </Button>
      ) : null}
      <Button component={NextLink} href="/platform/crypto" variant="text">
        Open Crypto wallet
      </Button>
    </Stack>
  );
}
