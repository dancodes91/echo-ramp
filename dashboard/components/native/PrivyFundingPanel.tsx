'use client';

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import NextLink from 'next/link';
import { useEffect, useState } from 'react';
import { useFiatOnramp } from '@privy-io/react-auth';

import { Callout } from '@/components/native/Callout';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { isValidAmount } from '@/lib/forms/amount';
import { readLastUsed, writeLastUsed } from '@/lib/lastUsed';
import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  isPalisadeXrplEnabled,
  isPrivyConfigured,
  useEchoPrivyWallet,
} from '@/lib/privy';
import {
  createPlatformPayout,
  ensurePlatformDepositAccount,
  getPlatformCardOnramp,
  listPlatformPayoutAccounts,
  registerPlatformPayoutAccount,
  synchronizePlatformPrivyWallet,
  type PlatformDepositAccount,
  type PlatformPayoutAccount,
  shortAddress,
} from '@/lib/platformApi';

function describeFundingError(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : '';
  const lower = message.toLowerCase();
  if (
    /not enabled|not available|funding method|no funding methods|product(?:s)? (?:are|is) not configured|has not been enabled/.test(
      lower,
    )
  ) {
    return 'Card or bank is not enabled on this Privy app yet. In the Privy Dashboard, turn on Stripe onramp and Bridge, then retry.';
  }
  return message || fallback;
}

function isProductDisabledError(message: string): boolean {
  return /not enabled on this Privy app/i.test(message);
}

function asCaip2(chain: string): `${string}:${string}` {
  return chain.includes(':') ? (chain as `${string}:${string}`) : `eip155:${chain}`;
}

const CARD_ASSETS = ['usd', 'eur', 'gbp'] as const;
type CardAsset = (typeof CARD_ASSETS)[number];

function asCardAssets(assets: string[]): CardAsset[] {
  const allowed = new Set<string>(CARD_ASSETS);
  return assets
    .map((asset) => asset.toLowerCase())
    .filter((asset): asset is CardAsset => allowed.has(asset));
}

export function FeeBandNotice() {
  return (
    <Callout tone="info" title="Card and bank">
      Fast retail path via Privy Bridge. All-in cost can be around 100bp. Rheza does not auto-pick a
      cheaper rail.
    </Callout>
  );
}

export function PrivyFundingPanel({ direction }: { direction: 'on_ramp' | 'off_ramp' }) {
  if (!isPrivyConfigured()) {
    return <LegacyRampFallback direction={direction} />;
  }
  return <ConfiguredPrivyFundingPanel direction={direction} />;
}

function LegacyRampFallback({ direction }: { direction: 'on_ramp' | 'off_ramp' }) {
  return (
    <Stack spacing={2}>
      <Callout tone="warning" title="Wallet funding is unavailable">
        This origin cannot open card or bank checkout. Use Honeycoin, Avenia, or OnMeta from the
        rail picker, or sign in on an environment where Privy is enabled.
      </Callout>
      <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
        Direction: {direction === 'off_ramp' ? 'cash out' : 'add money'}.
      </Typography>
    </Stack>
  );
}

function ConfiguredPrivyFundingPanel({ direction }: { direction: 'on_ramp' | 'off_ramp' }) {
  const privy = useEchoPrivyWallet();
  const { fund: fundCard } = useFiatOnramp();
  const { token, session, activeAccount, canMoveMoney, refresh } = usePlatform();
  const [amount, setAmount] = useState('100.00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [deposit, setDeposit] = useState<PlatformDepositAccount | null>(null);
  const [payoutAccounts, setPayoutAccounts] = useState<PlatformPayoutAccount[]>([]);
  const [selectedPayoutId, setSelectedPayoutId] = useState<string>('');
  const [holderName, setHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [routingNumber, setRoutingNumber] = useState('');
  const [streetLine1, setStreetLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [confirmKind, setConfirmKind] = useState<'card' | 'cashout' | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const accountId = activeAccount?.account_id ?? session?.account_id ?? null;
  const cashOutAmountOk = isValidAmount(amount);
  const locked = !canMoveMoney;

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const saved = readLastUsed(accountId, 'bridge', {
      amount: '100.00',
      holderName: '',
      accountNumber: '',
      routingNumber: '',
      streetLine1: '',
      city: '',
      stateCode: '',
      postalCode: '',
    });
    if (saved.amount) {
      setAmount(saved.amount);
    }
    setHolderName(saved.holderName);
    setAccountNumber(saved.accountNumber);
    setRoutingNumber(saved.routingNumber);
    setStreetLine1(saved.streetLine1);
    setCity(saved.city);
    setStateCode(saved.stateCode);
    setPostalCode(saved.postalCode);
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, 'bridge', {
      amount,
      holderName,
      accountNumber,
      routingNumber,
      streetLine1,
      city,
      stateCode,
      postalCode,
    });
  }, [
    accountId,
    amount,
    holderName,
    accountNumber,
    routingNumber,
    streetLine1,
    city,
    stateCode,
    postalCode,
    hydrated,
  ]);

  useEffect(() => {
    if (!token || !accountId || direction !== 'off_ramp') {
      return;
    }
    void listPlatformPayoutAccounts(token, accountId)
      .then((result) => {
        setPayoutAccounts(result.payout_accounts);
        setSelectedPayoutId((current) => current || result.payout_accounts[0]?.id || '');
      })
      .catch(() => undefined);
  }, [token, accountId, direction]);

  const ensureFundingWallet = async () => {
    if (!token || !accountId) {
      throw new Error('Sign in to a Rheza account first.');
    }
    const address = privy.address ?? (await privy.ensureWallet());
    if (!address) {
      throw new Error('Create a Privy wallet first.');
    }
    const created = await synchronizePlatformPrivyWallet(token, accountId);
    await refresh();
    return created;
  };

  const onCard = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      if (!token || !accountId) {
        throw new Error('Sign in to a Rheza account first.');
      }
      await ensureFundingWallet();
      const onramp = await getPlatformCardOnramp(token, accountId);
      const result = await fundCard({
        source: { assets: asCardAssets(onramp.source.assets), defaultAsset: 'usd' },
        destination: { ...onramp.destination, chain: asCaip2(onramp.destination.chain) },
        environment: onramp.environment,
        defaultAmount: isValidAmount(amount) ? amount.trim() : undefined,
      });
      setDone(
        result.status === 'confirmed'
          ? 'Card onramp confirmed. USDC credits the destination chain the API named (mainnet, not a testnet).'
          : 'Card onramp submitted. USDC credits the destination when the provider settles.',
      );
    } catch (err) {
      setError(describeFundingError(err, 'Card funding failed'));
    } finally {
      setBusy(false);
    }
  };

  const onBank = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      if (!token || !accountId) {
        throw new Error('Sign in to a Rheza account first.');
      }
      await ensureFundingWallet();
      const account = await ensurePlatformDepositAccount(token, accountId, 'USD');
      setDeposit(account);
      setDone('Standing bank details are ready. Send a transfer — no memo is required.');
    } catch (err) {
      setError(describeFundingError(err, 'Bank funding failed'));
    } finally {
      setBusy(false);
    }
  };

  const onRegisterPayoutAccount = async () => {
    if (!token || !accountId) {
      setError('Sign in to a Rheza account first.');
      return;
    }
    if (!holderName.trim() || !accountNumber.trim() || !routingNumber.trim()) {
      setError('Enter the account holder, account number, and routing number.');
      return;
    }
    if (!streetLine1.trim() || !city.trim() || !stateCode.trim() || !postalCode.trim()) {
      setError('Enter the bank account holder street, city, state, and postal code. Placeholders are not accepted.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await registerPlatformPayoutAccount(token, accountId, {
        rail: 'us_ach',
        currency: 'USD',
        country: 'USA',
        account_holder_name: holderName.trim(),
        details: {
          account_number: accountNumber.trim(),
          routing_number: routingNumber.trim(),
          checking_or_savings: 'checking',
        },
        address: {
          street_line_1: streetLine1.trim(),
          city: city.trim(),
          state: stateCode.trim().toUpperCase(),
          postal_code: postalCode.trim(),
          country: 'USA',
        },
      });
      setPayoutAccounts((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setSelectedPayoutId(created.id);
      setDone(`Bank destination ${created.masked_identifier} is ready.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register the bank account');
    } finally {
      setBusy(false);
    }
  };

  const onCashOut = async () => {
    if (!cashOutAmountOk) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (!selectedPayoutId) {
      setError('Register or select a bank destination first.');
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      if (!token || !accountId) {
        throw new Error('Sign in to a Rheza account first.');
      }
      await ensureFundingWallet();
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        throw new Error('Privy could not issue a user token to authorise this payout.');
      }
      const action = await createPlatformPayout(token, accountId, {
        payout_account_id: selectedPayoutId,
        amount: amount.trim(),
        user_token: userToken,
        idempotency_key: `payout-${accountId}-${selectedPayoutId}-${Date.now()}`,
      });
      setDone(
        action.status === 'confirmed'
          ? `${action.amount} USDC payout settled to the bank.`
          : `${action.amount} USDC payout ${action.status}. Rheza will track it until the bank settles.`,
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
          Sign in with Privy, then fund or cash out USDC on Base.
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
      <Callout tone="info" title="Settlement">
        Card and bank credit USDC on Base. Standing bank details are dedicated to this wallet — no
        memo required.
      </Callout>
      {privy.address ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          Destination · {shortAddress(privy.address, 6)} · Base USDC
        </Typography>
      ) : (
        <Callout
          tone="warning"
          title="Wallet needed"
          action={
            <Button variant="outlined" disabled={busy} onClick={() => void privy.ensureWallet()}>
              Create wallet
            </Button>
          }
        >
          Create an embedded wallet before funding.
        </Callout>
      )}
      {locked ? (
        <Callout tone="warning">Owner or admin access is required to add funds or cash out.</Callout>
      ) : null}
      <AmountField
        label={direction === 'off_ramp' ? 'Amount (USDC)' : 'Amount (optional)'}
        value={amount}
        onChange={setAmount}
        disabled={busy || locked}
        helperText={
          direction === 'off_ramp'
            ? 'Requested USDC to convert via Bridge. Not a quote.'
            : 'Hint for card checkout. Bank deposits reuse standing details after KYC.'
        }
      />
      {direction === 'on_ramp' ? (
        <Stack spacing={1}>
          <Button variant="contained" disabled={busy || locked || !privy.address} onClick={() => setConfirmKind('card')}>
            {busy ? 'Opening…' : 'Add funds with card'}
          </Button>
          <Button variant="outlined" disabled={busy || locked || !privy.address} onClick={() => void onBank()}>
            Show standing bank details
          </Button>
          {deposit?.instruction ? (
            <Callout tone="success" title={deposit.instruction.bank_name || 'Bank details'}>
              Account {deposit.instruction.account_number} · Routing {deposit.instruction.routing_number}
              {deposit.instruction.iban
                ? ` · IBAN ${deposit.instruction.iban} · BIC ${deposit.instruction.bic}`
                : ''}
            </Callout>
          ) : null}
        </Stack>
      ) : (
        <Stack spacing={1}>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Payouts convert USDC in your wallet to a registered bank. You authorise the move; Rheza
            cannot send it without your Privy session.
          </Typography>
          {payoutAccounts.length > 0 ? (
            <TextField
              select
              SelectProps={{ native: true }}
              label="Bank destination"
              value={selectedPayoutId}
              onChange={(event) => setSelectedPayoutId(event.target.value)}
              disabled={busy || locked}
            >
              {payoutAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.holder_name ?? 'Account'} · {account.masked_identifier}
                </option>
              ))}
            </TextField>
          ) : null}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              gap: 2,
            }}
          >
            <TextField
              label="Account holder"
              value={holderName}
              onChange={(event) => setHolderName(event.target.value)}
              disabled={busy || locked}
            />
            <TextField
              label="Account number"
              value={accountNumber}
              onChange={(event) => setAccountNumber(event.target.value)}
              disabled={busy || locked}
            />
            <TextField
              label="Routing number"
              value={routingNumber}
              onChange={(event) => setRoutingNumber(event.target.value)}
              disabled={busy || locked}
            />
            <TextField
              label="Street address"
              value={streetLine1}
              onChange={(event) => setStreetLine1(event.target.value)}
              disabled={busy || locked}
            />
            <TextField
              label="City"
              value={city}
              onChange={(event) => setCity(event.target.value)}
              disabled={busy || locked}
            />
            <TextField
              label="State"
              value={stateCode}
              onChange={(event) => setStateCode(event.target.value)}
              disabled={busy || locked}
              helperText="Two-letter US state, as registered on the bank account"
            />
            <TextField
              label="Postal code"
              value={postalCode}
              onChange={(event) => setPostalCode(event.target.value)}
              disabled={busy || locked}
            />
          </Box>
          <Button variant="outlined" disabled={busy || locked} onClick={() => void onRegisterPayoutAccount()}>
            Save US bank destination
          </Button>
          <Button
            variant="contained"
            disabled={busy || locked || !privy.address || !cashOutAmountOk || !selectedPayoutId}
            onClick={() => setConfirmKind('cashout')}
          >
            {busy ? 'Sending…' : 'Pay out to bank'}
          </Button>
        </Stack>
      )}
      {error ? (
        isProductDisabledError(error) ? (
          <Callout tone="warning" title="Enable Bridge in the Dashboard">
            {error}
          </Callout>
        ) : (
          <Alert severity="error">{error}</Alert>
        )
      ) : null}
      {done ? <Callout tone="success">{done}</Callout> : null}
      {isPalisadeXrplEnabled() ? (
        <Button component={NextLink} href="/platform/crypto" variant="text">
          XRPL demo is on Crypto
        </Button>
      ) : null}
      <Button component={NextLink} href="/platform/crypto" variant="text">
        Open Crypto wallet
      </Button>
      <ConfirmMoneyDialog
        open={confirmKind !== null}
        busy={busy}
        confirmLabel={confirmKind === 'cashout' ? 'Pay out to bank' : 'Open card checkout'}
        rows={
          confirmKind === 'cashout'
            ? [
                { label: 'Rail', value: 'Privy Bridge' },
                { label: 'Amount', value: `${amount} USDC` },
                { label: 'Destination', value: selectedPayoutId || 'Registered bank' },
              ]
            : [
                { label: 'Rail', value: 'Privy card' },
                { label: 'Amount', value: amount || 'Checkout amount' },
                { label: 'Credits', value: 'USDC on Base' },
              ]
        }
        onClose={() => setConfirmKind(null)}
        onConfirm={() => {
          const kind = confirmKind;
          setConfirmKind(null);
          if (kind === 'cashout') {
            void onCashOut();
          } else {
            void onCard();
          }
        }}
      />
    </Stack>
  );
}
