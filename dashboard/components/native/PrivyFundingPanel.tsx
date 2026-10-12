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
import { clearPayoutAttempt, payoutAttemptFor } from '@/lib/idempotency-attempt';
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
    return 'Card or bank is not enabled for this account yet. Turn on card and bank in the account dashboard, then retry.';
  }
  return message || fallback;
}

function isProductDisabledError(message: string): boolean {
  return /not enabled for this account/i.test(message);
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
      Card and bank on the US account. The fee is shown before you pay. Rheza does not choose a
      cheaper method for you.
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
      <Callout tone="warning" title="Card and bank are unavailable">
        This origin cannot open card or bank checkout. Use Africa, Brazil, or India, or sign in
        where card and bank are enabled.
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
  const { token, session, activeAccount, can, refresh } = usePlatform();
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
  const locked = !can(direction === 'on_ramp' ? 'fiat.in' : 'fiat.out', 'privy');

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
      throw new Error('Set up the account first.');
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
          ? 'Card payment confirmed. The account is credited when the payment settles.'
          : 'Card payment submitted. The account is credited when the payment settles.',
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
    const fingerprint = `${accountId}:${selectedPayoutId}:${amount.trim()}`;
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
        throw new Error('Sign in again to approve this payout.');
      }
      const attempt = payoutAttemptFor(fingerprint, userToken);
      const action = await createPlatformPayout(token, accountId, {
        payout_account_id: selectedPayoutId,
        amount: amount.trim(),
        user_token: attempt.userToken,
        idempotency_key: attempt.key,
      });
      setDone(
        action.status === 'confirmed'
          ? `${action.amount} payout settled to the bank.`
          : `${action.amount} payout ${action.status}. Rheza will track it until the bank settles.`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cash out request failed';
      if (/sign in/i.test(message)) {
        clearPayoutAttempt(fingerprint);
      }
      setError(message);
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
          Sign in, then add money or cash out on this account.
        </Typography>
        <Button variant="contained" onClick={() => void privy.login()}>
          Continue
        </Button>
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <FeeBandNotice />
      <Callout tone="info" title="Settlement">
        Card and bank credit this account. Standing bank details belong to this account. No memo
        is required.
      </Callout>
      {privy.address ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          Settlement reference · {shortAddress(privy.address, 6)}
        </Typography>
      ) : (
        <Callout
          tone="warning"
          title="Account setup needed"
          action={
            <Button variant="outlined" disabled={busy} onClick={() => void privy.ensureWallet()}>
              Set up account
            </Button>
          }
        >
          Finish account setup before adding money.
        </Callout>
      )}
      {locked ? (
        <Callout tone="warning">Owner or admin access is required to add funds or cash out.</Callout>
      ) : null}
      <AmountField
        label={direction === 'off_ramp' ? 'Amount' : 'Amount (optional)'}
        value={amount}
        onChange={setAmount}
        disabled={busy || locked}
        helperText={
          direction === 'off_ramp'
            ? 'Amount to cash out. This is not a quote.'
            : 'Hint for card checkout. Bank deposits reuse the standing details after identity is confirmed.'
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
            Cash out sends money from this account to a registered bank. You approve the payment.
            Rheza cannot send it without you.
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
          <Callout tone="warning" title="Turn on card and bank">
            {error}
          </Callout>
        ) : (
          <Alert severity="error">{error}</Alert>
        )
      ) : null}
      {done ? <Callout tone="success">{done}</Callout> : null}
      {isPalisadeXrplEnabled() ? (
        <Button component={NextLink} href="/platform/crypto" variant="text">
          Demo account tools are on Account
        </Button>
      ) : null}
      <Button component={NextLink} href="/platform/crypto" variant="text">
        Open account
      </Button>
      <ConfirmMoneyDialog
        open={confirmKind !== null}
        busy={busy}
        confirmLabel={confirmKind === 'cashout' ? 'Pay out to bank' : 'Open card checkout'}
        rows={
          confirmKind === 'cashout'
            ? [
                { label: 'Method', value: 'US account' },
                { label: 'Amount', value: amount },
                { label: 'Destination', value: selectedPayoutId || 'Registered bank' },
              ]
            : [
                { label: 'Method', value: 'Card' },
                { label: 'Amount', value: amount || 'Checkout amount' },
                { label: 'Credits', value: 'This account' },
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
