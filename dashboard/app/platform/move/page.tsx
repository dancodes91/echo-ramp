'use client';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import NorthEastIcon from '@mui/icons-material/NorthEast';
import PaymentsIcon from '@mui/icons-material/Payments';
import SouthWestIcon from '@mui/icons-material/SouthWest';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import NextLink from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PrivyTransferPanel } from '@/components/native/PrivyTransferPanel';
import { StatusDrawer } from '@/components/native/StatusDrawer';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { isPalisadeConfigured, usePalisadeWallet } from '@/lib/palisade';
import {
  confirmPlatformTransfer,
  getTransferPaymentInstructions,
  initiatePlatformTransfer,
  listPlatformActivity,
  listPlatformWallets,
  shortAddress,
  type PlatformAccount,
  type PlatformActivityItem,
  type PlatformWallet,
} from '@/lib/platformApi';
import { buildRlusdPayment, prepareEncodedTransaction } from '@/lib/xrpl-payment';

type Step = 'choose' | 'send' | 'review';

const QUICK_AMOUNTS = ['25.00', '50.00', '100.00', '250.00'];

function isValidAmount(value: string) {
  return /^\d+(\.\d{1,6})?$/.test(value.trim()) && Number(value) > 0;
}

export default function MovePage() {
  const { token, accounts, activeAccount, canMoveMoney, refresh } = usePlatform();
  const palisade = usePalisadeWallet();
  const { openFunds, openAddMoney, openCashOut } = useNativeUi();
  const [step, setStep] = useState<Step>('choose');
  const [destAccountId, setDestAccountId] = useState('');
  const [amount, setAmount] = useState('25.00');
  const [sourceWallets, setSourceWallets] = useState<PlatformWallet[]>([]);
  const [destWallets, setDestWallets] = useState<PlatformWallet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [activity, setActivity] = useState<PlatformActivityItem[]>([]);
  const [selectedActivity, setSelectedActivity] = useState<PlatformActivityItem | null>(null);

  const others = accounts.filter((account) => account.account_id !== activeAccount?.account_id);
  const destAccount = others.find((account) => account.account_id === destAccountId) ?? others[0] ?? null;
  const sourceWallet = sourceWallets[0] ?? null;
  const destWallet = destWallets[0] ?? null;
  const amountOk = isValidAmount(amount);
  const canContinue = Boolean(canMoveMoney && destAccount && sourceWallet && destWallet && amountOk);

  useEffect(() => {
    if (!destAccountId && others[0]) {
      setDestAccountId(others[0].account_id);
    }
  }, [destAccountId, others]);

  useEffect(() => {
    if (!token || !activeAccount) {
      return;
    }
    void listPlatformWallets(token, activeAccount.account_id).then((result) =>
      setSourceWallets(result.wallets),
    );
  }, [token, activeAccount?.account_id]);

  useEffect(() => {
    if (!token || !destAccountId) {
      setDestWallets([]);
      return;
    }
    void listPlatformWallets(token, destAccountId).then((result) => setDestWallets(result.wallets));
  }, [token, destAccountId]);

  useEffect(() => {
    if (!token) {
      return;
    }
    void listPlatformActivity(token).then((result) => {
      setActivity(result.items.filter((item) => item.kind === 'transfer' || item.kind === 'order').slice(0, 6));
    });
  }, [token, activeAccount?.account_id, success]);

  const send = async () => {
    if (!token || !canMoveMoney || !sourceWallet || !destWallet) {
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const transfer = await initiatePlatformTransfer(token, {
        source_wallet_id: sourceWallet.id,
        destination_wallet_id: destWallet.id,
        amount: amount.trim(),
      });
      const instructions = await getTransferPaymentInstructions(token, transfer.transfer_id);
      let hash = `stub-${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
      if (isPalisadeConfigured()) {
        if (!palisade.wallet?.Address) {
          palisade.connect('connect');
          throw new Error('Sign in with the source passkey, then send again.');
        }
        if (palisade.wallet.Address !== instructions.source_address) {
          throw new Error('Connected wallet does not match the source Echo wallet.');
        }
        const payment = buildRlusdPayment({
          account: palisade.wallet.Address,
          publicKey: palisade.wallet.PublicKey,
          destination: instructions.destination,
          amount: instructions.amount,
          currency: instructions.currency,
          issuer: instructions.issuer,
          destinationTag: instructions.destination_tag,
          memo: instructions.memo,
        });
        const { signingPayload } = await prepareEncodedTransaction(instructions.ws_url, payment);
        const approved = await palisade.submitEncodedTransaction(signingPayload);
        hash = approved.transactionId?.trim() || hash;
      }
      const confirmed = await confirmPlatformTransfer(token, transfer.transfer_id, hash);
      setLastTxHash(confirmed.tx_hash ?? hash);
      setSuccess(confirmed.status.replace(/_/g, ' '));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setStep('choose');
    setError(null);
    setSuccess(null);
    setLastTxHash(null);
    setBusy(false);
  };

  if (step === 'choose') {
    return (
      <Stack spacing={3}>
        <PendingBusinessPanel />
        <PageHeader
          title="Move"
          subtitle="Send between Echo accounts, receive, add money, or cash out."
        />
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, minmax(0, 1fr))' },
            gap: 2,
          }}
        >
          <ActionTile
            icon={<NorthEastIcon />}
            title="Send"
            body="Move RLUSD to another Echo account you can access."
            action="To another account"
            disabled={!canMoveMoney}
            onClick={() => {
              setError(null);
              setSuccess(null);
              setStep('send');
            }}
          />
          <ActionTile
            icon={<CallReceivedIcon />}
            title="Receive"
            body="Show cash details or your XRPL address and QR."
            action="Show details"
            onClick={() => openFunds('receive')}
          />
          <ActionTile
            icon={<PaymentsIcon />}
            title="Add money"
            body="Fund this Privy USDC wallet with card or bank. Fast retail path via Stripe/Bridge — not the cheap BCB rail."
            action="Add funds"
            onClick={() => openAddMoney()}
          />
          <ActionTile
            icon={<SouthWestIcon />}
            title="Cash out"
            body="Request a Bridge bank payout from USDC. Programme rail (Lydiam/BCB) is not live here."
            action="Request cash out"
            disabled={!canMoveMoney}
            onClick={() => openCashOut()}
          />
        </Box>
        <Card>
          <CardContent>
            <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Send from your Privy wallet</Typography>
            <PrivyTransferPanel />
          </CardContent>
        </Card>
        {!canMoveMoney ? (
          <Alert severity="warning">View-only access cannot send or cash out. Ask an owner to grant admin.</Alert>
        ) : null}
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
              <Typography sx={{ fontWeight: 700 }}>Recent moves</Typography>
              <Button component={NextLink} href="/platform/activity" variant="text">
                View all
              </Button>
            </Stack>
            <ActivityList
              items={activity}
              emptyTitle="No sends or adds yet"
              emptyDescription="Intergroup transfers and ramp orders for this account appear here."
              onSelect={setSelectedActivity}
            />
          </CardContent>
        </Card>
        <StatusDrawer
          open={Boolean(selectedActivity)}
          onClose={() => setSelectedActivity(null)}
          item={selectedActivity}
        />
      </Stack>
    );
  }

  if (success) {
    return (
      <Stack spacing={3} sx={{ maxWidth: 560 }}>
        <Button startIcon={<ArrowBackIcon />} onClick={reset} sx={{ alignSelf: 'flex-start' }}>
          Back to Move
        </Button>
        <Card>
          <CardContent>
            <Chip size="small" color="success" label={success} sx={{ mb: 2 }} />
            <Typography variant="h6">Transfer submitted</Typography>
            <Typography color="text.secondary" sx={{ mt: 0.75, mb: 3 }}>
              {amount.trim()} RLUSD from {activeAccount?.display_name} to {destAccount?.display_name}.
            </Typography>
            <Stack spacing={1.5} sx={{ mb: 3 }}>
              <ReceiptRow label="You sent" value={`${amount.trim()} RLUSD`} />
              <ReceiptRow label="Network fee" value="0.00 RLUSD (XRP paid at signing)" />
              <ReceiptRow label="Net" value={`${amount.trim()} RLUSD`} />
              <ReceiptRow label="From" value={activeAccount?.display_name ?? '—'} />
              <ReceiptRow label="To" value={destAccount?.display_name ?? '—'} />
              <ReceiptRow label="Network" value="XRPL · RLUSD" />
              {lastTxHash ? <ReceiptRow label="Tx hash" value={shortAddress(lastTxHash, 10)} /> : null}
            </Stack>
            <Stack direction="row" spacing={1}>
              <Button
                variant="contained"
                onClick={() => {
                  setSuccess(null);
                  setLastTxHash(null);
                  setError(null);
                  setStep('send');
                }}
              >
                Send another
              </Button>
              <Button variant="outlined" component={NextLink} href="/platform/activity">
                View activity
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Stack>
    );
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 640 }}>
      <Button
        startIcon={<ArrowBackIcon />}
        onClick={() => {
          setError(null);
          setStep(step === 'review' ? 'send' : 'choose');
        }}
        sx={{ alignSelf: 'flex-start' }}
      >
        Back
      </Button>
      <PageHeader
        title={step === 'review' ? 'Review send' : 'Send to an Echo account'}
        subtitle={
          step === 'review'
            ? 'Confirm the route. You will approve with a passkey if Palisade is connected.'
            : 'Intergroup RLUSD on XRPL. Both accounts need an Echo wallet.'
        }
      />
      {!canMoveMoney ? <Alert severity="warning">View-only access cannot send.</Alert> : null}
      {others.length === 0 ? (
        <Alert severity="info">You only have one account. Corporate access is granted by the integrator.</Alert>
      ) : step === 'send' ? (
        <Stack spacing={2.5}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
              gap: 2,
            }}
          >
            <AccountPick
              label="From"
              account={activeAccount}
              wallet={sourceWallet}
              locked
            />
            <Stack spacing={1}>
              {others.map((account) => (
                <AccountPick
                  key={account.account_id}
                  label={account.account_id === destAccount?.account_id ? 'To' : 'Also available'}
                  account={account}
                  wallet={account.account_id === destAccountId ? destWallet : null}
                  selected={account.account_id === destAccountId}
                  onSelect={() => setDestAccountId(account.account_id)}
                />
              ))}
            </Stack>
          </Box>
          {!sourceWallet ? (
            <Alert
              severity="warning"
              action={
                <Button component={NextLink} href="/platform/crypto" size="small">
                  Open Crypto
                </Button>
              }
            >
              This account needs an Echo wallet before you can send.
            </Alert>
          ) : null}
          {destAccount && !destWallet ? (
            <Alert severity="warning">
              {destAccount.display_name} has no Echo wallet yet. Register one on that account
              first.
            </Alert>
          ) : null}
          <Card>
            <CardContent>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 1 }}>
                Amount
              </Typography>
              <TextField
                fullWidth
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                error={amount.length > 0 && !amountOk}
                helperText={amount.length > 0 && !amountOk ? 'Enter an amount greater than 0.' : ' '}
                InputProps={{
                  endAdornment: (
                    <Typography sx={{ fontWeight: 700, color: 'text.secondary' }}>RLUSD</Typography>
                  ),
                  sx: {
                    fontSize: '1.75rem',
                    fontWeight: 650,
                    fontVariantNumeric: 'tabular-nums',
                  },
                }}
              />
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {QUICK_AMOUNTS.map((value) => (
                  <Chip
                    key={value}
                    label={`${Number(value).toFixed(0)} RLUSD`}
                    onClick={() => setAmount(value)}
                    variant={amount === value ? 'filled' : 'outlined'}
                    color={amount === value ? 'primary' : 'default'}
                  />
                ))}
              </Stack>
            </CardContent>
          </Card>
          <Button variant="contained" disabled={!canContinue} onClick={() => setStep('review')}>
            Continue
          </Button>
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Card>
            <CardContent>
              <Stack spacing={1.5}>
                <ReceiptRow label="You send" value={`${amount.trim()} RLUSD`} />
                <ReceiptRow label="Network fee" value="0.00 RLUSD (XRP at signing)" />
                <ReceiptRow label="They receive" value={`${amount.trim()} RLUSD`} />
                <ReceiptRow label="From" value={activeAccount?.display_name ?? '—'} />
                <ReceiptRow
                  label="From wallet"
                  value={sourceWallet ? shortAddress(sourceWallet.address, 8) : 'None'}
                />
                <ReceiptRow label="To" value={destAccount?.display_name ?? '—'} />
                <ReceiptRow
                  label="To wallet"
                  value={destWallet ? shortAddress(destWallet.address, 8) : 'None'}
                />
                <ReceiptRow label="Network" value="XRPL · RLUSD" />
              </Stack>
            </CardContent>
          </Card>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            {isPalisadeConfigured()
              ? 'You will approve this payment with the source passkey. Echo does not custody the key.'
              : 'Palisade is not configured on this origin, so this demo will confirm with a stub hash.'}
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Button variant="contained" disabled={busy || !canContinue} onClick={() => void send()}>
            {busy ? 'Sending…' : isPalisadeConfigured() ? 'Approve with passkey' : 'Send RLUSD'}
          </Button>
        </Stack>
      )}
      {step === 'send' && error ? <Alert severity="error">{error}</Alert> : null}
    </Stack>
  );
}

function ActionTile({
  icon,
  title,
  body,
  action,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Card
      sx={{
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'border-color 0.15s ease',
        '&:hover': disabled ? undefined : { borderColor: 'text.secondary' },
      }}
      onClick={disabled ? undefined : onClick}
    >
      <CardContent>
        <Box sx={{ color: 'text.secondary', mb: 1.5 }}>{icon}</Box>
        <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mt: 0.75, minHeight: 40 }}>
          {body}
        </Typography>
        <Typography sx={{ mt: 2, fontWeight: 650, fontSize: '0.85rem' }}>{action}</Typography>
      </CardContent>
    </Card>
  );
}

function AccountPick({
  label,
  account,
  wallet,
  selected,
  locked,
  onSelect,
}: {
  label: string;
  account: PlatformAccount | null;
  wallet: PlatformWallet | null;
  selected?: boolean;
  locked?: boolean;
  onSelect?: () => void;
}) {
  return (
    <Box
      onClick={locked ? undefined : onSelect}
      sx={{
        p: 1.75,
        borderRadius: 2,
        border: '1px solid',
        borderColor: selected || locked ? 'text.primary' : 'divider',
        bgcolor: 'background.paper',
        cursor: locked ? 'default' : 'pointer',
        '&:hover': locked ? undefined : { bgcolor: 'action.hover' },
      }}
    >
      <Typography color="text.secondary" sx={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: 0.6 }}>
        {label.toUpperCase()}
      </Typography>
      <Typography sx={{ fontWeight: 700, mt: 0.5 }}>{account?.display_name ?? '—'}</Typography>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
        {account?.role} · {wallet ? shortAddress(wallet.address, 6) : 'No wallet'}
      </Typography>
    </Box>
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: '0.85rem', fontWeight: 650, textAlign: 'right' }}>{value}</Typography>
    </Stack>
  );
}
