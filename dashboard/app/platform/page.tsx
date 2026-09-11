'use client';

import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { MoneyHero } from '@/components/native/MoneyHero';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer, isInFlightStatus } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { MovementChart } from '@/components/system/MovementChart';
import { QueryState } from '@/components/system/QueryState';
import { formatBaseUnits } from '@/lib/forms/amount';
import {
  isPendingBusinessAccount,
  shortAddress,
  type PlatformActivityItem,
} from '@/lib/platformApi';
import { usePlatformActivity, usePlatformBalances, useEarnPositions } from '@/lib/query/hooks';
import { preferAccountWallet, isEvmChain } from '@/lib/wallets';

export default function PlatformHomePage() {
  const { activeAccount, session, canMoveMoney } = usePlatform();
  const { openFunds, openAddMoney, openCashOut } = useNativeUi();
  const activityQuery = usePlatformActivity();
  const balancesQuery = usePlatformBalances();
  const earnQuery = useEarnPositions();
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);

  const activity = activityQuery.data?.items ?? [];
  const named = session?.named_account ?? null;
  const wallet = preferAccountWallet(session?.wallets ?? []);
  const kycOk = session?.kyc.status === 'approved';
  const locked = isPendingBusinessAccount(activeAccount);
  const moneyDisabled = locked || !kycOk;
  const sendDisabled = !canMoveMoney || locked;

  const usdc = (balancesQuery.data?.balances ?? []).find((row) => row.asset === 'USDC');
  const cryptoAmount = usdc ? formatBaseUnits(usdc.amount, usdc.decimals) : null;

  const inFlight = useMemo(
    () =>
      activity.filter(
        (item) =>
          (item.kind === 'transfer' || item.kind === 'order' || item.kind === 'rail_order') &&
          isInFlightStatus(item.status),
      ),
    [activity],
  );

  const recent = activity.slice(0, 5);

  let sendReason: string | undefined;
  if (locked) {
    sendReason = 'Business account is locked until KYB and partner approval finish.';
  } else if (!canMoveMoney) {
    sendReason = 'Send requires an owner or admin role.';
  }

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Home"
        subtitle={
          activeAccount
            ? `${activeAccount.display_name} · ${activeAccount.type}`
            : 'Your Echo balances and recent activity'
        }
      />

      <PendingBusinessPanel />

      {!kycOk && !locked ? (
        <Alert
          severity="warning"
          action={
            <Button component={Link} href="/platform/verification" color="inherit" size="small">
              Continue
            </Button>
          }
        >
          Complete identity verification to move money and open a USD account.
        </Alert>
      ) : null}

      {inFlight.length > 0 ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {inFlight.slice(0, 3).map((item) => (
            <Chip
              key={item.id}
              color="warning"
              label={`In progress · ${item.title}`}
              onClick={() => setSelected(item)}
              sx={{ cursor: 'pointer' }}
            />
          ))}
        </Stack>
      ) : null}

      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        <MoneyHero
          label="Cash"
          amount={named?.available_balance}
          currency={named?.currency ?? 'USD'}
          icon={<AccountBalanceIcon color="primary" fontSize="small" />}
          subtitle={
            named
              ? named.pending_balance && named.pending_balance !== '0' && named.pending_balance !== '0.00'
                ? `${named.status} · ${named.pending_balance} pending`
                : `Echo USD · ${named.status}`
              : 'USD account opens when you add money'
          }
          actions={
            <>
              <Button
                size="small"
                variant="contained"
                onClick={() => openAddMoney()}
                disabled={moneyDisabled}
              >
                Add money
              </Button>
              <Button size="small" variant="text" component={Link} href="/platform/cash">
                Details
              </Button>
            </>
          }
        />
        <MoneyHero
          label="Crypto"
          amount={cryptoAmount}
          currency={usdc?.asset ?? (wallet && isEvmChain(wallet.chain) ? 'USDC' : 'RLUSD')}
          icon={<AccountBalanceWalletIcon color="primary" fontSize="small" />}
          subtitle={
            wallet
              ? `${isEvmChain(wallet.chain) ? 'USDC' : 'XRPL'} · ${shortAddress(wallet.address, 8)}`
              : 'Create an Echo wallet to hold USDC'
          }
          actions={
            <>
              <Button size="small" variant="contained" component={Link} href="/platform/crypto">
                {wallet ? 'View wallet' : 'Create wallet'}
              </Button>
              <Button
                size="small"
                variant="outlined"
                onClick={() => openFunds('receive')}
                disabled={locked || !wallet}
              >
                Receive
              </Button>
            </>
          }
        />
      </Box>

      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button
          variant="contained"
          onClick={() => openFunds('receive')}
          disabled={locked}
          title={locked ? 'Account locked' : undefined}
        >
          Receive
        </Button>
        <Button
          variant="outlined"
          component={Link}
          href="/platform/move"
          disabled={sendDisabled}
          title={sendReason}
        >
          Send
        </Button>
        <Button variant="text" onClick={() => openAddMoney()} disabled={moneyDisabled}>
          Add money
        </Button>
        <Button variant="text" onClick={() => openCashOut()} disabled={sendDisabled}>
          Cash out
        </Button>
      </Stack>

      {earnQuery.data?.positions?.length ? (
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="h6">Earn</Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                  {earnQuery.data.positions
                    .slice(0, 2)
                    .map((row) => `${row.balance} ${row.asset} in ${row.vault_name ?? row.protocol}`)
                    .join(' · ')}
                </Typography>
              </Box>
              <Button component={Link} href="/platform/earn" size="small">
                View
              </Button>
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Movement
          </Typography>
          <QueryState
            isPending={activityQuery.isPending}
            isError={activityQuery.isError}
            error={activityQuery.error}
            onRetry={() => void activityQuery.refetch()}
            skeleton={<Typography color="text.secondary">Loading chart…</Typography>}
          >
            <MovementChart items={activity} />
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">Recent activity</Typography>
            <Button component={Link} href="/platform/activity" variant="text">
              View all
            </Button>
          </Stack>
          <QueryState
            isPending={activityQuery.isPending}
            isError={activityQuery.isError}
            error={activityQuery.error}
            onRetry={() => void activityQuery.refetch()}
            isEmpty={recent.length === 0}
            emptyTitle="No activity yet"
            emptyDescription="Add money or send between your accounts to see a ledger here."
          >
            <ActivityList items={recent} onSelect={setSelected} />
          </QueryState>
        </CardContent>
      </Card>

      <StatusDrawer open={Boolean(selected)} onClose={() => setSelected(null)} item={selected} />
    </Stack>
  );
}
