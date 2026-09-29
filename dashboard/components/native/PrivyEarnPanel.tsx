'use client';

import { Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { QueryState } from '@/components/system/QueryState';
import { useToast } from '@/components/system/ToastProvider';
import { YieldChart } from '@/components/system/YieldChart';
import { isValidAmount } from '@/lib/forms/amount';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
import {
  createPlatformEarnClaim,
  createPlatformEarnDeposit,
  createPlatformEarnWithdraw,
  synchronizePlatformPrivyWallet,
} from '@/lib/platformApi';
import { useEarnPositions, useEarnVaults } from '@/lib/query/hooks';
import { queryKeys } from '@/lib/query/keys';

function apyLabel(bps: number | null) {
  if (bps === null) {
    return 'APY unavailable';
  }
  const whole = Math.trunc(bps / 100);
  const frac = Math.abs(bps % 100)
    .toString()
    .padStart(2, '0');
  return `${whole}.${frac}% APY as reported`;
}

export function PrivyEarnPanel() {
  const privy = useEchoPrivyWallet();
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const vaultsQuery = useEarnVaults();
  const positionsQuery = useEarnPositions();
  const [vaultId, setVaultId] = useState<string>('');
  const [amount, setAmount] = useState('25.00');
  const [busy, setBusy] = useState(false);
  const [confirmKind, setConfirmKind] = useState<'deposit' | 'withdraw' | 'claim' | null>(null);

  const vaults = vaultsQuery.data?.vaults ?? [];
  const positions = positionsQuery.data?.positions ?? [];
  const vault = vaults.find((entry) => entry.id === vaultId) ?? vaults[0] ?? null;
  const position = positions.find((entry) => entry.vault_id === vault?.id) ?? null;

  if (!isPrivyConfigured()) {
    return (
      <NotConfiguredState
        title="Earn is not available"
        description="Yield vaults are not enabled in this environment."
      />
    );
  }

  const refreshEarn = async () => {
    const accountId = activeAccount?.account_id ?? null;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.earnVaults(accountId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.earnPositions(accountId) }),
    ]);
  };

  const submit = async (kind: 'deposit' | 'withdraw') => {
    if (!token || !activeAccount || !vault || !isValidAmount(amount)) {
      return;
    }
    setBusy(true);
    try {
      await synchronizePlatformPrivyWallet(token, activeAccount.account_id);
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        throw new Error('Sign in to approve this payment');
      }
      const input = {
        vault_id: vault.id,
        amount: amount.trim(),
        user_token: userToken,
        idempotency_key: crypto.randomUUID(),
      };
      const action =
        kind === 'deposit'
          ? await createPlatformEarnDeposit(token, activeAccount.account_id, input)
          : await createPlatformEarnWithdraw(token, activeAccount.account_id, input);
      toast.success(`${kind === 'deposit' ? 'Deposit' : 'Withdrawal'} ${action.status}.`);
      await refreshEarn();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Earn action failed');
    } finally {
      setBusy(false);
    }
  };

  const onClaim = async () => {
    if (!token || !activeAccount || !vault) {
      return;
    }
    setBusy(true);
    try {
      await synchronizePlatformPrivyWallet(token, activeAccount.account_id);
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        throw new Error('Sign in to approve this payment');
      }
      const action = await createPlatformEarnClaim(token, activeAccount.account_id, {
        vault_id: vault.id,
        user_token: userToken,
        idempotency_key: crypto.randomUUID(),
      });
      toast.success(`Incentive claim ${action.status}.`);
      await refreshEarn();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Claim failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
        Interest comes from a third-party vault. You keep control of the
        assets. APY is a snapshot, not a promise.
      </Typography>
      <QueryState
        isPending={vaultsQuery.isPending || positionsQuery.isPending}
        isError={vaultsQuery.isError || positionsQuery.isError}
        error={vaultsQuery.error ?? positionsQuery.error}
        onRetry={() => {
          void vaultsQuery.refetch();
          void positionsQuery.refetch();
        }}
      >
        <YieldChart vaults={vaults} />
        {vaults.length > 1 ? (
          <TextField
            select
            label="Vault"
            value={vault?.id ?? ''}
            onChange={(event) => setVaultId(event.target.value)}
          >
            {vaults.map((entry) => (
              <MenuItem key={entry.id} value={entry.id}>
                {entry.name} · {entry.protocol}
              </MenuItem>
            ))}
          </TextField>
        ) : null}
        {vault ? (
          <Callout tone="info" title={vault.name}>
            {vault.protocol} · {apyLabel(vault.apy_bps)} observed{' '}
            {new Date(vault.apy_observed_at).toLocaleString()}
            {vault.available_liquidity_usd
              ? ` · ${vault.available_liquidity_usd} USD withdrawable liquidity`
              : ''}
          </Callout>
        ) : (
          <Callout tone="warning">No Earn vault is configured for this environment.</Callout>
        )}
        {position ? (
          <Typography>
            Position {position.balance} {position.asset} (principal {position.principal}, yield{' '}
            {position.yield_amount})
          </Typography>
        ) : (
          <Typography color="text.secondary">No open position in this vault yet.</Typography>
        )}
        <AmountField label="Amount" value={amount} onChange={setAmount} />
        <Stack direction="row" spacing={1} flexWrap="wrap">
          <Button
            variant="contained"
            onClick={() => setConfirmKind('deposit')}
            disabled={busy || !canMoveMoney || !vault || !isValidAmount(amount)}
          >
            {busy ? <CircularProgress size={18} /> : 'Deposit'}
          </Button>
          <Button
            variant="outlined"
            onClick={() => setConfirmKind('withdraw')}
            disabled={busy || !canMoveMoney || !vault || !isValidAmount(amount)}
          >
            Withdraw
          </Button>
          <Button variant="text" onClick={() => setConfirmKind('claim')} disabled={busy || !canMoveMoney || !vault}>
            Claim incentives
          </Button>
        </Stack>
        <ConfirmMoneyDialog
          open={Boolean(confirmKind)}
          busy={busy}
          confirmLabel={
            confirmKind === 'withdraw' ? 'Withdraw' : confirmKind === 'claim' ? 'Claim' : 'Deposit'
          }
          rows={
            confirmKind === 'claim'
              ? [{ label: 'Vault', value: vault?.name ?? '—' }]
              : [
                  { label: 'Vault', value: vault?.name ?? '—' },
                  { label: 'Amount', value: amount },
                  { label: 'Action', value: confirmKind ?? '—' },
                ]
          }
          onClose={() => setConfirmKind(null)}
          onConfirm={() => {
            const kind = confirmKind;
            setConfirmKind(null);
            if (kind === 'claim') {
              void onClaim();
            } else if (kind) {
              void submit(kind);
            }
          }}
        />
      </QueryState>
    </Stack>
  );
}
