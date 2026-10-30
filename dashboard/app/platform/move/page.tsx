'use client';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import NorthEastIcon from '@mui/icons-material/NorthEast';
import PaymentsIcon from '@mui/icons-material/Payments';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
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
import { ReceiptCard } from '@/components/system/ReceiptCard';
import { QueryState } from '@/components/system/QueryState';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { AmountField } from '@/components/system/AmountField';
import { isValidAmount } from '@/lib/forms/amount';
import { isPalisadeConfigured, usePalisadeWallet } from '@/lib/palisade';
import {
  confirmPlatformTransfer,
  executePlatformWalletTransfer,
  getTransferPaymentInstructions,
  initiatePlatformTransfer,
  shortAddress,
  synchronizePlatformPrivyWallet,
  type PlatformAccount,
  type PlatformActivityItem,
  type PlatformWallet,
  type PlatformWalletAction,
} from '@/lib/platformApi';
import { isPalisadeXrplEnabled, isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
import { usePlatformActivity, usePlatformWallets } from '@/lib/query/hooks';
import { accountUsdcWallet, BASE_USDC_CHAIN } from '@/lib/wallets';
import { buildRlusdPayment, prepareEncodedTransaction } from '@/lib/xrpl-payment';
import { capabilityDecision, firstDenialMessage } from '@/lib/account-capabilities';
import { explorerTxUrl } from '@/lib/explorer';

type Step = 'choose' | 'send' | 'review';

const QUICK_AMOUNTS = ['25.00', '50.00', '100.00', '250.00'];

export default function MovePage() {
  const { token, accounts, activeAccount, capabilities, refresh } = usePlatform();
  const walletDecision = capabilityDecision(capabilities, 'wallet.transfer');
  const canTransfer = walletDecision.allowed;
  const transferDenial = firstDenialMessage(walletDecision);
  const palisade = usePalisadeWallet();
  const { openFunds, openAddMoney } = useNativeUi();
  const [step, setStep] = useState<Step>('choose');
  const [usdcOpen, setUsdcOpen] = useState(false);
  const [destAccountId, setDestAccountId] = useState('');
  const [amount, setAmount] = useState('25.00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<PlatformActivityItem | null>(null);
  const sourceQuery = usePlatformWallets();
  const destQuery = usePlatformWallets(destAccountId || null);
  const activityQuery = usePlatformActivity();

  const others = accounts.filter((account) => account.account_id !== activeAccount?.account_id);
  const destAccount = others.find((account) => account.account_id === destAccountId) ?? others[0] ?? null;
  const sourceWallets = (sourceQuery.data?.wallets ?? []).filter(
    (wallet) => wallet.chain.toLowerCase() === 'xrpl',
  );
  const destWallets = (destQuery.data?.wallets ?? []).filter(
    (wallet) => wallet.chain.toLowerCase() === 'xrpl',
  );
  const sourceWallet = sourceWallets[0] ?? null;
  const destWallet = destWallets[0] ?? null;
  const amountOk = isValidAmount(amount);
  const canContinue = Boolean(canTransfer && destAccount && sourceWallet && destWallet && amountOk);
  const activity = (activityQuery.data?.items ?? []).filter(
    (item) =>
      item.kind === 'transfer' ||
      item.kind === 'order' ||
      item.kind === 'rail_order' ||
      item.kind === 'business_payment',
  ).slice(0, 6);

  useEffect(() => {
    if (!destAccountId && others[0]) {
      setDestAccountId(others[0].account_id);
    }
  }, [destAccountId, others]);

  const send = async () => {
    if (!token || !activeAccount || !canTransfer || !sourceWallet || !destWallet) {
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const transfer = await initiatePlatformTransfer(token, activeAccount.account_id, {
        source_wallet_id: sourceWallet.id,
        destination_wallet_id: destWallet.id,
        amount: amount.trim(),
      });
      const instructions = await getTransferPaymentInstructions(
        token,
        activeAccount.account_id,
        transfer.transfer_id,
      );
      if (!isPalisadeConfigured() || !isPalisadeXrplEnabled()) {
        throw new Error('XRPL send is not enabled on this origin.');
      }
      if (!palisade.wallet?.Address) {
        palisade.connect('connect');
        throw new Error('Sign in with the source passkey, then send again.');
      }
      if (palisade.wallet.Address !== instructions.source_address) {
        throw new Error('Connected wallet does not match the source Rheza wallet.');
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
      const hash = approved.transactionId?.trim();
      if (!hash) {
        throw new Error('Passkey did not return a transaction hash.');
      }
      const confirmed = await confirmPlatformTransfer(
        token,
        activeAccount.account_id,
        transfer.transfer_id,
        hash,
      );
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

  if (usdcOpen && isPrivyConfigured()) {
    return (
      <AccountUsdcSend
        token={token}
        accounts={accounts}
        activeAccount={activeAccount}
        canTransfer={canTransfer}
        transferDenial={transferDenial}
        onClose={() => setUsdcOpen(false)}
        onSent={() => refresh()}
      />
    );
  }

  if (step === 'choose') {
    return (
      <Stack spacing={3}>
        <PendingBusinessPanel />
        <PageHeader
          title="Move"
          subtitle="Send from this account, or receive. Confirm before every send."
        />
        <Card>
          <CardContent>
            <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Send</Typography>
            <PrivyTransferPanel />
          </CardContent>
        </Card>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            gap: 2,
          }}
        >
          <ActionTile
            icon={<CallReceivedIcon />}
            title="Receive"
            body="Show the settlement reference and QR."
            action="Show details"
            onClick={() => openFunds('receive')}
          />
          <ActionTile
            icon={<PaymentsIcon />}
            title="Add money"
            body="Card, bank, or a corridor you pick."
            action="Add funds"
            onClick={() => openAddMoney()}
          />
        </Box>
        {isPrivyConfigured() || isPalisadeXrplEnabled() ? (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
              gap: 2,
            }}
          >
            {isPrivyConfigured() ? (
              <ActionTile
                icon={<NorthEastIcon />}
                title="Send USDC"
                body="Move USDC to another Rheza account on Base."
                action="To another account"
                disabled={!canTransfer}
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setUsdcOpen(true);
                }}
              />
            ) : null}
            {isPalisadeXrplEnabled() ? (
              <ActionTile
                icon={<NorthEastIcon />}
                title="Send RLUSD"
                body="Move RLUSD to another Rheza account on XRPL."
                action="To another account"
                disabled={!canTransfer}
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setStep('send');
                }}
              />
            ) : null}
          </Box>
        ) : null}
        {!canTransfer ? (
          <Alert severity="warning">{transferDenial ?? 'Wallet transfers are not available.'}</Alert>
        ) : null}
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
              <Typography sx={{ fontWeight: 700 }}>Recent moves</Typography>
              <Button component={NextLink} href="/platform/activity" variant="text">
                View all
              </Button>
            </Stack>
            <QueryState
              isPending={activityQuery.isPending}
              isError={activityQuery.isError}
              error={activityQuery.error}
              onRetry={() => void activityQuery.refetch()}
              isEmpty={activity.length === 0}
              emptyTitle="No sends or adds yet"
              emptyDescription="Intergroup transfers and ramp orders for this account appear here."
            >
              <ActivityList items={activity} onSelect={setSelectedActivity} />
            </QueryState>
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
        <ReceiptCard
          title="Transfer submitted"
          status={success}
          rows={[
            { label: 'You sent', value: `${amount.trim()} RLUSD` },
            { label: 'Network fee', value: '0.00 RLUSD (XRP paid at signing)' },
            { label: 'Net', value: `${amount.trim()} RLUSD` },
            { label: 'From', value: activeAccount?.display_name ?? '—' },
            { label: 'To', value: destAccount?.display_name ?? '—' },
            { label: 'Network', value: 'XRPL · RLUSD' },
            { label: 'Tx hash', value: lastTxHash ?? '', copy: true },
          ]}
        />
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
        title={step === 'review' ? 'Review send' : 'Send to a Rheza account'}
        subtitle={
          step === 'review'
            ? 'Confirm the route. You will approve with a passkey if Palisade is connected.'
            : 'Intergroup RLUSD on XRPL. Both accounts need a Rheza wallet.'
        }
      />
      {!canTransfer ? <Alert severity="warning">{transferDenial ?? 'Wallet transfers are not available.'}</Alert> : null}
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
              This account needs a Rheza wallet before you can send.
            </Alert>
          ) : null}
          {destAccount && !destWallet ? (
            <Alert severity="warning">
              {destAccount.display_name} has no Rheza wallet yet. Register one on that account
              first.
            </Alert>
          ) : null}
          <Card>
            <CardContent>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 1 }}>
                Amount
              </Typography>
              <AmountField label="Amount (RLUSD)" value={amount} onChange={setAmount} />
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {QUICK_AMOUNTS.map((value) => (
                  <Chip
                    key={value}
                    label={`${value} RLUSD`}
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
            You will approve this payment with the source passkey. Rheza does not custody the key.
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Button variant="contained" disabled={busy || !canContinue} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Approve with passkey'}
          </Button>
        </Stack>
      )}
      {step === 'send' && error ? <Alert severity="error">{error}</Alert> : null}
    </Stack>
  );
}

function AccountUsdcSend({
  token,
  accounts,
  activeAccount,
  canTransfer,
  transferDenial,
  onClose,
  onSent,
}: {
  token: string | null;
  accounts: PlatformAccount[];
  activeAccount: PlatformAccount | null;
  canTransfer: boolean;
  transferDenial: string | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const privy = useEchoPrivyWallet();
  const [step, setStep] = useState<'send' | 'review'>('send');
  const [destAccountId, setDestAccountId] = useState('');
  const [amount, setAmount] = useState('25.00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PlatformWalletAction | null>(null);
  const destQuery = usePlatformWallets(destAccountId || null);

  const others = accounts.filter((account) => account.account_id !== activeAccount?.account_id);
  const destAccount = others.find((account) => account.account_id === destAccountId) ?? others[0] ?? null;
  const destWallet = accountUsdcWallet(destQuery.data?.wallets ?? []);
  const amountOk = isValidAmount(amount);
  const walletsReady = Boolean(destAccountId) && !destQuery.isPending;
  const canContinue = Boolean(canTransfer && destAccount && destWallet && amountOk && walletsReady);

  useEffect(() => {
    if (!destAccountId && others[0]) {
      setDestAccountId(others[0].account_id);
    }
  }, [destAccountId, others]);

  const send = async () => {
    if (!token || !activeAccount || !canTransfer || !destWallet) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        privy.login();
        throw new Error('Sign in to approve this payment.');
      }
      await synchronizePlatformPrivyWallet(token, activeAccount.account_id, BASE_USDC_CHAIN);
      const action = await executePlatformWalletTransfer(token, activeAccount.account_id, {
        user_token: userToken,
        idempotency_key: crypto.randomUUID(),
        amount: amount.trim(),
        asset: 'USDC',
        chain: BASE_USDC_CHAIN,
        to_address: destWallet.address,
      });
      if (action.status === 'failed') {
        throw new Error(action.failure_reason ?? 'Transfer failed');
      }
      setDone(action);
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Stack spacing={3} sx={{ maxWidth: 560 }}>
        <Button startIcon={<ArrowBackIcon />} onClick={onClose} sx={{ alignSelf: 'flex-start' }}>
          Back to Move
        </Button>
        <ReceiptCard
          title="Transfer submitted"
          status={done.status}
          explorerUrl={explorerTxUrl(done.target_chain ?? done.chain ?? BASE_USDC_CHAIN, done.tx_hash)}
          rows={[
            { label: 'You sent', value: `${amount.trim()} USDC` },
            { label: 'From', value: activeAccount?.display_name ?? '—' },
            { label: 'To', value: destAccount?.display_name ?? '—' },
            { label: 'To wallet', value: destWallet ? shortAddress(destWallet.address, 8) : '—' },
            { label: 'Network', value: 'Base · USDC' },
            { label: 'Tx hash', value: done.tx_hash ?? '', copy: true },
          ]}
        />
        <Button variant="outlined" component={NextLink} href="/platform/activity">
          View activity
        </Button>
      </Stack>
    );
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 640 }}>
      <Button
        startIcon={<ArrowBackIcon />}
        onClick={() => {
          setError(null);
          if (step === 'review') {
            setStep('send');
            return;
          }
          onClose();
        }}
        sx={{ alignSelf: 'flex-start' }}
      >
        Back
      </Button>
      <PageHeader
        title={step === 'review' ? 'Review send' : 'Send to a Rheza account'}
        subtitle={
          step === 'review'
            ? 'Confirm the route. You will approve with your Privy wallet.'
            : 'USDC on Base. The other account needs an EVM wallet.'
        }
      />
      {!canTransfer ? <Alert severity="warning">{transferDenial ?? 'Wallet transfers are not available.'}</Alert> : null}
      {!privy.authenticated ? (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" onClick={() => privy.login()}>
              Sign in
            </Button>
          }
        >
          Sign in with Privy to approve this payment.
        </Alert>
      ) : null}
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
            <AccountPick label="From" account={activeAccount} locked />
            <Stack spacing={1}>
              {others.map((account) => (
                <AccountPick
                  key={account.account_id}
                  label={account.account_id === destAccount?.account_id ? 'To' : 'Also available'}
                  account={account}
                  wallet={
                    account.account_id === destAccountId && walletsReady ? destWallet : undefined
                  }
                  selected={account.account_id === destAccountId}
                  onSelect={() => setDestAccountId(account.account_id)}
                />
              ))}
            </Stack>
          </Box>
          {destQuery.isError ? (
            <Alert severity="error">Could not load wallets for {destAccount?.display_name ?? 'that account'}.</Alert>
          ) : null}
          {destAccount && walletsReady && !destWallet ? (
            <Alert severity="warning">
              {destAccount.display_name} has no wallet to receive USDC. Register an EVM wallet on that
              account first.
            </Alert>
          ) : null}
          {destWallet && destWallet.chain.toLowerCase() !== BASE_USDC_CHAIN ? (
            <Alert severity="info">
              USDC will be sent on Base to {shortAddress(destWallet.address, 8)}.
            </Alert>
          ) : null}
          <Card>
            <CardContent>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 1 }}>
                Amount
              </Typography>
              <AmountField label="Amount (USDC)" value={amount} onChange={setAmount} />
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {QUICK_AMOUNTS.map((value) => (
                  <Chip
                    key={value}
                    label={`${value} USDC`}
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
                <ReceiptRow label="You send" value={`${amount.trim()} USDC`} />
                <ReceiptRow label="They receive" value={`${amount.trim()} USDC`} />
                <ReceiptRow label="From" value={activeAccount?.display_name ?? '—'} />
                <ReceiptRow label="To" value={destAccount?.display_name ?? '—'} />
                <ReceiptRow
                  label="To wallet"
                  value={destWallet ? shortAddress(destWallet.address, 8) : 'None'}
                />
                <ReceiptRow label="Network" value="Base · USDC" />
              </Stack>
            </CardContent>
          </Card>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            You will approve this payment with your Privy wallet. Rheza does not custody the key.
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Button variant="contained" disabled={busy || !canContinue} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Approve payment'}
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
  wallet?: PlatformWallet | null;
  selected?: boolean;
  locked?: boolean;
  onSelect?: () => void;
}) {
  return (
    <Box
      onClick={locked ? undefined : onSelect}
      sx={{
        p: 2.25,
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
      {wallet !== undefined ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {account?.role} · {wallet ? shortAddress(wallet.address, 6) : 'No wallet'}
        </Typography>
      ) : (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {account?.role}
        </Typography>
      )}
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
